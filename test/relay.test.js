// v1.9.7 — the internet relay: room bookkeeping, and a real two-client round trip.
//
// These tests open a socket on an ephemeral port and talk to the actual server, because the
// thing that would break in production is not the room maths, it is the framing.

import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomRegistry, makeRoomCode, normalizeRoomCode, MAX_PEERS } from '../server/rooms.mjs';
import { createRelayServer } from '../server/relay.mjs';
import { RelayTransport } from '../src/net/RelayTransport.js';

test('room codes are unambiguous and normalised', () => {
  assert.equal(makeRoomCode(() => 0), 'AAAAA');
  const code = makeRoomCode(() => 0.999999);
  assert.match(code, /^[A-Z0-9]{5}$/);
  assert.equal(/[O0I1]/.test(code), false, 'no characters that read the same on a phone');
  assert.equal(normalizeRoomCode(' ab-cd2 '), 'ABCD2');
  assert.equal(normalizeRoomCode('ab'), null, 'too short');
  assert.equal(normalizeRoomCode('!!!!'), null);
});

test('the first peer hosts, the room fills up, and nobody can join without the code', () => {
  const reg = new RoomRegistry();
  assert.equal(reg.join('AAAAA', {}).ok, false, 'joining a room that does not exist fails');
  const host = reg.join('AAAAA', { name: 'host', create: true });
  assert.equal(host.ok, true);
  assert.equal(host.isHost, true);
  const guest = reg.join('AAAAA', { name: 'guest' });
  assert.equal(guest.isHost, false);
  assert.deepEqual(reg.peers('AAAAA').map(p => p.name), ['host', 'guest'], 'host is listed first');

  for (let i = 2; i < MAX_PEERS; i++) assert.equal(reg.join('AAAAA', { create: true }).ok, true, `peer ${i}`);
  assert.deepEqual(reg.join('AAAAA', { create: true }), { ok: false, error: 'room-full' });
});

test('a leaving host hands the room to the next player, and an empty room disappears', () => {
  const reg = new RoomRegistry();
  const a = reg.join('ROOM1', { create: true });
  const b = reg.join('ROOM1', {});
  const c = reg.join('ROOM1', {});

  const left = reg.leave('ROOM1', a.peer.id);
  assert.equal(left.hostMigrated, true);
  assert.equal(left.newHostId, b.peer.id, 'the oldest guest takes over');
  assert.equal(left.empty, false);

  assert.equal(reg.leave('ROOM1', b.peer.id).newHostId, c.peer.id);
  const last = reg.leave('ROOM1', c.peer.id);
  assert.equal(last.empty, true);
  assert.equal(reg.room('ROOM1'), null, 'no empty rooms are kept in memory');
});

test('a relayed frame reaches everyone but the sender, and sendTo stays private', () => {
  const reg = new RoomRegistry();
  const a = reg.join('ROOM2', { create: true });
  const b = reg.join('ROOM2', {});
  const c = reg.join('ROOM2', {});
  assert.deepEqual(reg.recipients('ROOM2', a.peer.id).sort(), [b.peer.id, c.peer.id].sort());
  assert.deepEqual(reg.recipients('ROOM2', a.peer.id, b.peer.id), [b.peer.id]);
  assert.deepEqual(reg.recipients('ROOM2', a.peer.id, a.peer.id), [], 'never echo to the sender');
  assert.deepEqual(reg.recipients('NOPE1', a.peer.id), []);
});

test('silent peers are swept after the idle window', () => {
  let clock = 0;
  const reg = new RoomRegistry({ now: () => clock });
  const a = reg.join('ROOM3', { create: true });
  const b = reg.join('ROOM3', {});
  clock = 40_000;
  reg.touch('ROOM3', b.peer.id);         // b keeps talking (40 s in)
  clock = 80_000;                        // a is 80 s silent, b only 40 s
  const dropped = reg.sweep({ idleMs: 60_000 });
  assert.deepEqual(dropped.map(d => d.peerId), [a.peer.id], 'only the silent host is dropped');
  assert.equal(reg.room('ROOM3').hostId, b.peer.id);
});

// ---------- end to end: a real server, two real clients ----------

async function withRelay(fn) {
  const relay = createRelayServer({ port: 0 });
  const address = await relay.listen();
  const url = `ws://127.0.0.1:${address.port}`;
  try { return await fn(url, relay); } finally { await relay.close(); }
}

const waitFor = (transport, event, timeout = 3000) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`timed out waiting for ${event}`)), timeout);
  transport.listen(event, (payload) => { clearTimeout(timer); resolve(payload); });
});

test('two clients meet in a room and a state frame arrives', async () => {
  await withRelay(async (url) => {
    const host = new RelayTransport({ url });
    await host.startHost();
    assert.match(host.roomCode, /^[A-Z0-9]{5}$/);
    assert.equal(host.isHost, true);

    const guest = new RelayTransport({ url, name: 'مهمان' });
    const joined = waitFor(host, 'peerConnected');
    const connected = await guest.connect(host.roomCode, 'مهمان');
    const peerEvent = await joined;
    assert.equal(peerEvent.peerId, connected.peerId);
    assert.equal(guest.isHost, false);

    const inframe = waitFor(guest, 'message');
    await host.send({ type: 'state', tick: 1 });
    const received = await inframe;
    assert.equal(received.peerId, host.peerId);
    assert.deepEqual(received.message, { type: 'state', tick: 1 });

    const left = waitFor(host, 'peerDisconnected');
    await guest.close();
    assert.equal((await left).peerId, connected.peerId);
    await host.close();
  });
});

test('a wrong room code is reported, not silently ignored', async () => {
  await withRelay(async (url) => {
    const guest = new RelayTransport({ url });
    const error = waitFor(guest, 'error');
    await guest.connect('ZZZZZ').then(
      () => { throw new Error('joining a non-existent room must fail'); },
      () => {},
    );
    const event = await error;
    assert.equal(event.code, 'no-such-room');
    await guest.close();
  });
});

test('when the host leaves, the remaining client is told it is the new host', async () => {
  await withRelay(async (url) => {
    const host = new RelayTransport({ url });
    await host.startHost();
    const guest = new RelayTransport({ url });
    await guest.connect(host.roomCode);
    const promoted = waitFor(guest, 'hostChanged');
    await host.close();
    const event = await promoted;
    assert.equal(event.isHost, true, 'without this the room would go silent');
    await guest.close();
  });
});

test('the transport refuses to run without a relay URL', async () => {
  const t = new RelayTransport({ url: '' });
  assert.equal(t.available, false);
  await assert.rejects(() => t.startHost(), /relay/);
});

test('the relay health endpoint answers, so a free host can probe it', async () => {
  await withRelay(async (url) => {
    const res = await fetch(url.replace('ws://', 'http://') + '/health');
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.rooms, 0);
    assert.equal(body.peers, 0);
  });
});

test('idle host rejoins the same room under the promoted guest', async () => {
  await withRelay(async (url, relay) => {
    const host = new RelayTransport({ url });
    const guest = new RelayTransport({ url });
    try {
      const {roomCode, peerId} = await host.startHost();
      await guest.connect(roomCode);
      const promoted = waitFor(guest, 'hostChanged');
      const back = waitFor(host, 'reconnected');
      relay.registry.room(roomCode).peers.get(peerId).lastSeen = 0;
      relay.sweepIdle();
      assert.equal((await promoted).isHost, true);
      assert.equal((await back).isHost, false);
      assert.equal(host.roomCode, roomCode);
      assert.notEqual(host.peerId, peerId);
      assert.deepEqual(relay.registry.recipients(roomCode,peerId), []);
      const received = waitFor(host,'message');
      await guest.send({tick:42});
      assert.equal((await received).message.tick,42);
    } finally { await host.close(); await guest.close(); }
  });
});

test('delayed handshake coalesces snapshots and preserves targeted delivery to one of three peers', async()=>{
  await withRelay(async url=>{
    const host=new RelayTransport({url});
    const guest=new RelayTransport({url});
    const observer=new RelayTransport({url});
    try {
      await host.startHost();
      await observer.connect(host.roomCode);
      const observed=[];
      await observer.listen('message',e=>observed.push(e.message));
      const received=waitFor(host,'message');
      const connecting=guest.connect(host.roomCode);
      for(let i=0;i<500;i++) await guest.sendTo(host.peerId,{type:'player',seq:i});
      assert.equal(guest.queue.length,1);
      await connecting;
      assert.equal((await received).message.seq,499);
      const migrated=waitFor(observer,'hostChanged');
      const stillGuest=waitFor(guest,'hostChanged');
      await host.close();
      assert.equal((await migrated).isHost,true);
      assert.equal((await stillGuest).isHost,false);
      assert.deepEqual(observed,[]);
      const pong=waitFor(guest,'message');
      await observer.listen('message',({peerId,message})=>{
        setTimeout(()=>observer.sendTo(peerId,{type:'pong',seq:message.seq}),80);
      });
      await guest.sendTo(observer.peerId,{type:'ping',seq:52});
      assert.deepEqual((await pong).message,{type:'pong',seq:52});
    }finally{await Promise.all([guest.close(),observer.close(),host.close()]);}
  });
});

test('session listener follows endpoint changes and detaches after late relay creation', async()=>{
  const {SessionTransport}=await import('../src/net/SessionTransport.js');
  const session=new SessionTransport();
  const seen=[];
  const handle=await session.listen('message',msg=>seen.push(msg));
  session.setMode('relay','wss://one.example');
  const first=session.relay;
  first.emit('message',1);
  session.setMode('relay','wss://two.example');
  first.emit('message',2);
  session.relay.emit('message',3);
  await handle.remove();
  session.relay.emit('message',4);
  assert.deepEqual(seen,[1,3]);
});

test('only the current host can deliver state to guests, including after migration',async()=>{
  await withRelay(async url=>{
    const [host,a,b]=Array.from({length:3},()=>new RelayTransport({url}));
    try {
      await host.startHost(); await a.connect(host.roomCode); await b.connect(host.roomCode);
      const seen=[];
      await b.listen('message',event=>seen.push(event.message.type));
      const ack=waitFor(host,'message');
      await a.sendTo(b.peerId,{type:'playerDamage',amount:10});
      await a.send({type:'state'});
      await ack;
      const delivered=waitFor(b,'message');
      await host.send({type:'welcome'}); await delivered;
      assert.deepEqual(seen,['welcome']);
      const changed=waitFor(b,'hostChanged');
      await host.close(); await changed;
      assert.equal(b.hostId,a.peerId);
      const fresh=waitFor(b,'message');
      await a.send({type:'state'}); await fresh;
      assert.deepEqual(seen,['welcome','state']);
    }finally{await Promise.all([host.close(),a.close(),b.close()]);}
  });
});

test('ordered relay pose and fire hit host geometry, never client-specified damage',async()=>{
  const THREE=await import('three');
  const {processHostLanMessage,makePlayerState}=await import('../src/lan/Glue.js');
  await withRelay(async url=>{
    const host=new RelayTransport({url}), guest=new RelayTransport({url});
    try {
      await host.startHost(); await guest.connect(host.roomCode);
      const mesh=new THREE.Mesh(new THREE.BoxGeometry(2,2,1));
      mesh.position.set(0,1.7,-6);
      const hits=[];
      mesh.userData.enemy={alive:true,takeDamage:n=>hits.push(n)};
      const ctx={lanMatchStarted:true,lanPeers:new Map([[guest.peerId,{joined:true,playerId:'guest'}]]),
        remotePlayerStates:new Map(),player:{maxHealth:100},enemyMgr:{getMeshes:()=>[mesh]},colliders:[],
        makePlayerState:(id,name,s)=>makePlayerState(id,name,s,{worldBounds:50,maxHealth:100,clamp:THREE.MathUtils.clamp}),
        lanTransport:host};
      await host.listen('message',({peerId,message})=>processHostLanMessage(peerId,message,ctx));
      const ack=waitFor(guest,'message');
      await guest.send({type:'player',state:{x:0,y:1.7,z:0,yaw:0,pitch:0,weapon:'rifle'}});
      await guest.send({type:'damage',enemyId:1,amount:75});
      await guest.send({type:'fire',slot:'rifle',seq:1,aim:[0,0,-1],amount:1000});
      await guest.send({type:'ping',t:1});
      await ack;
      assert.deepEqual(hits,[22]);
    }finally{await Promise.all([host.close(),guest.close()]);}
  });
});
