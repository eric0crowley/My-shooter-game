import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LagCompensationHistory, PeerRateValidator, NetMetricsTracker } from '../src/net/Netcode.js';
import { MAX_PEERS } from '../server/rooms.mjs';
import { processHostLanMessage, processClientLanMessage, buildLanPlayersSnapshot } from '../src/lan/Glue.js';

test('LagCompensationHistory interpolates rewound entity position and clamps maxRewindMs', () => {
  const hist = new LagCompensationHistory({ maxFrames: 16, maxAgeMs: 1000 });
  hist.record(1000, [{ netId: 7, alive: true, group: { position: { x: 0, y: 0, z: 0 } } }]);
  hist.record(1100, [{ netId: 7, alive: true, group: { position: { x: 10, y: 0, z: 0 } } }]);
  hist.record(1200, [{ netId: 7, alive: true, group: { position: { x: 20, y: 0, z: 0 } } }]);

  const mid = hist.rewind('e:7', 1050, { nowMs: 1200, maxRewindMs: 300 });
  assert.ok(Math.abs(mid.x - 5) < 1e-6);

  const clamped = hist.rewind('e:7', 500, { nowMs: 1200, maxRewindMs: 150 });
  // Clamped to 1050ms -> x=5
  assert.ok(Math.abs(clamped.x - 5) < 1e-6);
});

test('PeerRateValidator clamps speed-hack teleports while allowing respawns, and caps DPS spam', () => {
  const v = new PeerRateValidator({ maxHorizSpeed: 16, maxDamagePerSec: 200, minDamageIntervalMs: 50 });

  const p0 = v.validateMovement('p1', { x: 0, y: 1.7, z: 0, alive: true }, 1000);
  assert.equal(p0.x, 0);

  // 100m teleport in 0.1s is clamped
  const pHack = v.validateMovement('p1', { x: 100, y: 1.7, z: 0, alive: true }, 1100);
  assert.ok(pHack.x < 5, `teleport clamped to ${pHack.x}`);

  // Dead -> alive respawn bypasses speed clamp cleanly
  v.validateMovement('p1', { x: pHack.x, y: 1.7, z: 0, alive: false }, 1200);
  const pRespawn = v.validateMovement('p1', { x: -45, y: 1.7, z: 20, alive: true }, 1300);
  assert.equal(pRespawn.x, -45);

  // Damage rate limiting
  assert.equal(v.validateDamage('p1', 75, 2000), true);
  assert.equal(v.validateDamage('p1', 75, 2010), false, 'too fast burst rejected');
  assert.equal(v.validateDamage('p1', 75, 2060), true);
  assert.equal(v.validateDamage('p1', 75, 2120), false, 'DPS cap (>200/s) rejected');
});

test('NetMetricsTracker computes RTT EWMA, packet loss percentage, quality bands, and localized text', () => {
  const m = new NetMetricsTracker();
  m.recordPong(1000, 1040);
  m.recordPong(2000, 2060);
  assert.ok(m.rttMs >= 40 && m.rttMs <= 60);

  m.recordSequence(1);
  m.recordSequence(2);
  m.recordSequence(4); // missed seq 3 -> 1/4 = 25% loss
  assert.equal(m.lossPct, 25);
  assert.equal(m.quality(), 'poor');
  assert.match(m.format('en'), /ms · 25%/);

  m.reconnecting = true;
  assert.equal(m.quality(), 'reconnecting');
  assert.equal(m.format('en'), 'Reconnecting…');
  assert.equal(m.format('fa'), 'اتصال مجدد…');
});

test('Android LAN plugin & manifest align 12-player capacity with Relay MAX_PEERS and declare NEARBY_WIFI_DEVICES', () => {
  const plugin = readFileSync(new URL('../android/app/src/main/java/com/rageoffight/game/LanMultiplayerPlugin.java', import.meta.url), 'utf8');
  const manifest = readFileSync(new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

  const match = plugin.match(/MAX_PLAYERS\s*=\s*(\d+)/);
  assert.ok(match, 'MAX_PLAYERS defined');
  assert.equal(Number(match[1]) + 1, MAX_PEERS, '1 host + MAX_PLAYERS equals Relay MAX_PEERS (12)');
  assert.match(manifest, /android\.permission\.NEARBY_WIFI_DEVICES/);
  assert.match(html, /id="net-stats"/);
});

test('processHostLanMessage enforces 12-player ceiling, answers ping/pong, and applies rate/lag validation', async () => {
  const pongs = [];
  const fulls = [];
  const hist = new LagCompensationHistory();
  hist.record(5000, [{ netId: 3, alive: true, group: { position: { x: 0, y: 0, z: 0 } } }]);
  const rateValidator = new PeerRateValidator({ maxDamagePerSec: 120, minDamageIntervalMs: 50 });

  const enemy = { netId: 3, alive: true, group: { position: { x: 20, y: 0, z: 0 } }, hits: [], takeDamage(a) { this.hits.push(a); } };
  let now = 5100;
  const ctx = {
    maxGuests: 11,
    stateSeq: 9,
    lagHistory: hist,
    rateValidator,
    nowMs: () => now,
    lanPeers: new Map(),
    remotePlayerStates: new Map(),
    lanMatchStarted: true,
    localPlayerName: 'میزبان',
    currentMapId: 'qayen',
    activeMode: 'training',
    player: { maxHealth: 100 },
    enemyMgr: { enemies: [enemy], getNetworkState: () => ({}) },
    getLanPlayersSnapshot: () => [],
    makePlayerState: (_id, _name, s) => s,
    renderLanPlayers: () => {},
    setLanStatus: () => {},
    lanTransport: {
      async sendTo(peerId, msg) {
        if (msg.type === 'pong') pongs.push({ peerId, msg });
        if (msg.type === 'roomFull') fulls.push({ peerId, msg });
      },
      async disconnectPeer() {},
    },
  };

  for (let i = 1; i <= 11; i++) {
    await processHostLanMessage(`p${i}`, { type: 'join', playerId: `p${i}`, name: `G${i}` }, ctx);
  }
  assert.equal(ctx.lanPeers.size, 11);
  await processHostLanMessage('p12', { type: 'join', playerId: 'p12', name: 'G12' }, ctx);
  assert.equal(fulls.length, 1);
  assert.equal(fulls[0].msg.maxPlayers, 12);

  await processHostLanMessage('p1', { type: 'ping', t: 4950 }, ctx);
  assert.deepEqual(pongs, [{ peerId: 'p1', msg: { type: 'pong', t: 4950, seq: 9 } }]);

  ctx.remotePlayerStates.set('p1',{alive:true,health:100});
  // Stale lag claim (enemy moved 20m since ts=5000) is rejected
  await processHostLanMessage('p1', { type: 'damage', enemyId: 3, amount: 40, ts: 5000 }, ctx);
  assert.deepEqual(enemy.hits, []);

  // Even a current timestamp cannot authorize legacy damage
  hist.record(5100, [enemy]);
  await processHostLanMessage('p1', { type: 'damage', enemyId: 3, amount: 60, ts: 5100 }, ctx);
  await processHostLanMessage('p1', { type: 'damage', enemyId: 3, amount: 60, ts: 5110 }, ctx);
  assert.deepEqual(enemy.hits, []);

  const snap = buildLanPlayersSnapshot({ id: 'host' }, new Map(Array.from({ length: 11 }, (_, i) => [`p${i}`, { id: `p${i}` }])));
  assert.equal(snap.length, 12);

  // Client records sequence & pong
  const netMetrics = new NetMetricsTracker();
  processClientLanMessage({ type: 'pong', t: 5060 }, { netMetrics, nowMs: () => 5100, clearReconnectTimer() {} });
  assert.equal(netMetrics.rttMs, 40);
});

test('rejoining a running match sends fresh state without resetting the guest game',async()=>{
  const sent=[];
  const ctx={lanPeers:new Map(),lanMatchStarted:true,renderLanPlayers(){},
    currentMapId:'yard',activeMode:'training',localPlayerName:'host',
    lanTransport:{async sendTo(id,packet){ sent.push([id,packet.type]); }},
    enemyMgr:{getNetworkState:()=>({})},getLanPlayersSnapshot:()=>[],stateSeq:43};
  await processHostLanMessage('newPeer',{type:'join',playerId:'guest-a',resuming:true},ctx);
  assert.deepEqual(sent,[['newPeer','welcome'],['newPeer','state']]);
  assert.equal(ctx.lanPeers.get('newPeer').playerId,'guest-a');
});

test('movement budget cannot be multiplied by packet rate or clock rollback',()=>{
  for(const hz of [10,60,200]){
    const v=new PeerRateValidator({maxHorizSpeed:10,maxVertSpeed:8});
    v.validateMovement('p',{x:0,y:1.7,z:0},0);
    let result;
    for(let i=1;i<=hz;i++) result=v.validateMovement('p',{x:100,y:100,z:0,feetY:98.3},1000*i/hz);
    assert.ok(Math.abs(result.x-11.5)<1e-7);
    assert.ok(Math.abs(result.feetY-9.4)<1e-7);
    for(const t of [1000,900,1000]) assert.equal(v.validateMovement('p',{x:150,y:100,z:0},t).x,result.x);
  }
});

test('transport peer cannot claim host, duplicate or swap a live identity',async()=>{
  const ctx={lanPeers:new Map(),renderLanPlayers(){},lanTransport:{async sendTo(){}}};
  const join=(id,playerId)=>processHostLanMessage(id,{type:'join',playerId},ctx);
  await join('a','host'); await join('a','   '); assert.equal(ctx.lanPeers.size,0);
  await join('a','guest'); await join('b','guest'); await join('a','another');
  assert.equal(ctx.lanPeers.size,1);
  assert.equal(ctx.lanPeers.get('a').playerId,'guest');
});

test('DPS budget rolls across the previous fixed reset boundary',()=>{
  const validator=new PeerRateValidator({maxDamagePerSec:100});
  assert.ok(validator.validateDamage('p',1,2000));
  assert.ok(validator.validateDamage('p',75,2950));
  assert.equal(validator.validateDamage('p',75,3001),false);
  assert.ok(validator.validateDamage('p',75,3950));
});

test('late or duplicate snapshots cannot rewind enemies or erase the current roster',()=>{
  const frames=[];
  const ctx={lanMatchStarted:true,netMetrics:new NetMetricsTracker(),remotePlayerStates:new Map(),
    enemyMgr:{applyNetworkState:g=>frames.push(g.tick)},makePlayerState:id=>({id}),updateHud(){}};
  const send=seq=>processClientLanMessage({type:'state',seq,game:{tick:seq,enemies:[]},players:[null,{id:String(seq)}]},ctx);
  send(4);send(3);send(4);send(-1);send(undefined);send(6);
  assert.deepEqual(frames,[4,6]);
  assert.deepEqual([...ctx.remotePlayerStates.keys()],['6']);
  assert.equal(ctx.netMetrics.lossPct,33);
  ctx.netMetrics.reset();send(0);
  assert.deepEqual(frames,[4,6,0]);
});

test('host movement rejects crossing a solid wall without poisoning the next legal movement',()=>{
  const rate=new PeerRateValidator();
  const boxes=[{minX:.5,maxX:.55,minZ:-1,maxZ:1,minY:0,maxY:3}];
  const move=(x,z)=>rate.validateMovement('p',{x,y:1.7,z},100,boxes);
  move(0,0);
  assert.equal(move(1,0),null);
  assert.equal(move(1,0),null);
  assert.equal(move(0,1.5).z,1.5);
});

test('eleven guest slots stay distinct on a constrained elevated spawn deck',async()=>{
  const {guestSpawn}=await import('../src/lan/Spawn.js');
  const world={bounds:30,playerSpawn:{clone:()=>({x:0,y:2.7,z:0})},colliders:[
    {floor:true,minX:-10,maxX:10,minZ:-10,maxZ:10,minY:0,maxY:1},
    {minX:1,maxX:2,minZ:-8,maxZ:8,minY:1,maxY:5}]};
  const slots=Array.from({length:11},(_,i)=>guestSpawn(world,i+1));
  for(const [i,p] of slots.entries()){
    assert.equal(p.y,2.7);assert.ok(p.x<.56);
    assert.ok(Math.hypot(p.x,p.z)>2);
    for(const q of slots.slice(0,i))assert.ok(Math.hypot(p.x-q.x,p.z-q.z)>=1.1);
  }
});

test('host bounds first guest pose from assigned slot across LAN arenas',async()=>{
  const {Scene}=await import('three');
  const {buildMap}=await import('../src/maps/index.js');
  const {withCanvasMock}=await import('../tools/perf-baseline.mjs');
  const {guestSpawn,seedGuestMovement}=await import('../src/lan/Spawn.js');
  for(const id of ['yard','range','harbor','shahrak','bazaar','persepolis','metro','lenj','outpost']){
    const world=withCanvasMock(()=>buildMap(id,new Scene(),{tier:'low'}));
    const peers=new Map(Array.from({length:11},(_,i)=>[String(i),{joined:true,spawnSlot:i+1}]));
    const rate=new PeerRateValidator();
    seedGuestMovement(world,peers,rate,100);
    const used=[world.playerSpawn];
    for(const [key,peer] of peers){
      const p=guestSpawn(world,peer.spawnSlot);
      assert.ok(used.every(q=>Math.hypot(p.x-q.x,p.z-q.z)>=1.1),id);
      used.push(p);
      const accepted=rate.validateMovement(key,{x:p.x+100,y:p.y,z:p.z},100,world.colliders);
      assert.ok(!accepted || accepted.x-p.x<=1.50001,id);
    }
  }
});

test('wall rejection corrects only the sender, once per batch, without reviving or healing',async()=>{
  const sent=[];
  const host={lanMatchStarted:true,lanPeers:new Map([['p',{joined:true}]]),remotePlayerStates:new Map(),
    player:{maxHealth:100},makePlayerState:(_id,_name,s)=>({...s}),nowMs:()=>100,
    rateValidator:new PeerRateValidator(),colliders:[{minX:.5,maxX:.55,minZ:-1,maxZ:1,minY:0,maxY:3}],
    lanTransport:{async sendTo(id,msg){assert.equal(id,'p');sent.push(msg);}}};
  for(const poseSeq of [1,2,3]) await processHostLanMessage('p',{type:'player',state:{poseSeq,x:poseSeq===1?0:1,y:1.7,z:0}},host);
  assert.deepEqual(sent,[{type:'poseCorrection',seq:2,x:0,y:1.7,z:0}]);
  const snaps=[];
  const client={lanMatchStarted:true,world:{bounds:30},worldMaxY:24,poseStream:{sent:3,ignoreThrough:0},
    player:{alive:true,health:12,vel:{set(){}},camera:{position:{set(...xyz){snaps.push(xyz);}}}}};
  for(const patch of [{x:Infinity},{seq:4},{},{seq:3},{seq:2}]) processClientLanMessage({...sent[0],...patch},client);
  assert.deepEqual(snaps,[[0,1.7,0]]);
  assert.equal(client.player.health,12);
});
