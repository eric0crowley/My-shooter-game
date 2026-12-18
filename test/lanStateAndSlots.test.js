import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as THREE from 'three';
import { NetworkPlayers } from '../src/net/NetworkPlayers.js';
import { chooseBodyClip } from '../src/player/ThirdPerson.js';
import { EnemyManager } from '../src/ai/EnemyManager.js';
import {
  processHostLanMessage,
  processClientLanMessage,
  makePlayerState,
  buildLocalPlayerState,
  createEnemyTargetsResolver,
} from '../src/lan/Glue.js';

const mainSrc = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
function extractSlice(startMarker, endMarker) {
  const a = mainSrc.indexOf(startMarker);
  const b = mainSrc.indexOf(endMarker, a);
  assert.ok(a >= 0 && b > a, `Missing slice: ${startMarker} -> ${endMarker}`);
  return mainSrc.slice(a, b);
}

test('LAN host assigns unique free spawn slots across disconnects, rejoins, and churn', async () => {
  const welcomeByPeer = new Map();
  const ctx = {
    lanPeers: new Map(),
    remotePlayerStates: new Map(),
    lanMatchStarted: false,
    localPlayerName: 'میزبان',
    currentMapId: 'lenj',
    activeMode: 'zombie',
    player: { maxHealth: 100 },
    enemyMgr: { enemies: [], getNetworkState: () => ({}) },
    getLanPlayersSnapshot: () => [],
    makePlayerState: () => null,
    renderLanPlayers: () => {},
    updateHud: () => {},
    setLanStatus: () => {},
    removeLanPeer(peerId) {
      ctx.lanPeers.delete(peerId);
      ctx.remotePlayerStates.delete(peerId);
    },
    lanTransport: {
      async sendTo(peerId, msg) {
        if (msg.type === 'welcome') welcomeByPeer.set(peerId, msg.spawnSlot);
      },
    },
  };

  for (const id of ['A', 'B', 'C', 'D']) {
    await processHostLanMessage(id, { type: 'join', playerId: id, name: id }, ctx);
  }
  assert.deepEqual(
    ['A', 'B', 'C', 'D'].map((id) => ctx.lanPeers.get(id).spawnSlot),
    [1, 2, 3, 4],
  );

  // B disconnects, E joins -> E must take freed slot 2 without colliding with D (slot 4)
  ctx.removeLanPeer('B');
  await processHostLanMessage('E', { type: 'join', playerId: 'E', name: 'E' }, ctx);
  assert.equal(ctx.lanPeers.get('A').spawnSlot, 1);
  assert.equal(ctx.lanPeers.get('C').spawnSlot, 3);
  assert.equal(ctx.lanPeers.get('D').spawnSlot, 4);
  assert.equal(ctx.lanPeers.get('E').spawnSlot, 2);
  assert.equal(welcomeByPeer.get('E'), 2);

  // Duplicate join from A retains A's existing slot 1
  await processHostLanMessage('A', { type: 'join', playerId: 'A', name: 'A' }, ctx);
  assert.equal(ctx.lanPeers.get('A').spawnSlot, 1);

  // Further churn: A and D leave via leave/remove, F and G join -> fill 1 and 4 uniquely
  await processHostLanMessage('A', { type: 'leave' }, ctx);
  ctx.removeLanPeer('D');
  await processHostLanMessage('F', { type: 'join', playerId: 'F', name: 'F' }, ctx);
  await processHostLanMessage('G', { type: 'join', playerId: 'G', name: 'G' }, ctx);
  const activeSlots = ['C', 'E', 'F', 'G'].map((id) => ctx.lanPeers.get(id).spawnSlot);
  assert.equal(new Set(activeSlots).size, 4);
  assert.deepEqual(activeSlots.sort((a, b) => a - b), [1, 2, 3, 4]);

  // 5th concurrent guest H is rejected cleanly with roomFull and host schedules socket close
  const fullMessages = [];
  const closedPeers = [];
  ctx.lanTransport.sendTo = async (peerId, msg) => {
    if (msg.type === 'welcome') welcomeByPeer.set(peerId, msg.spawnSlot);
    if (msg.type === 'roomFull') fullMessages.push({ peerId, msg });
  };
  ctx.lanTransport.disconnectPeer = async (peerId) => { closedPeers.push(peerId); };
  await processHostLanMessage('H', { type: 'join', playerId: 'H', name: 'H' }, ctx);
  await new Promise((r) => setTimeout(r, 95));
  assert.equal(fullMessages.length, 1);
  assert.equal(fullMessages[0].peerId, 'H');
  assert.equal(fullMessages[0].msg.maxPlayers, 5);
  assert.deepEqual(closedPeers, ['H']);
  assert.equal(ctx.lanPeers.has('H'), false);
  assert.deepEqual(['C', 'E', 'F', 'G'].map((id) => ctx.lanPeers.get(id).spawnSlot).sort((a, b) => a - b), [1, 2, 3, 4]);

  // Once C leaves, H joins cleanly into C's freed slot
  const freedSlot = ctx.lanPeers.get('C').spawnSlot;
  await processHostLanMessage('C', { type: 'leave' }, ctx);
  await processHostLanMessage('H', { type: 'join', playerId: 'H', name: 'H' }, ctx);
  assert.equal(ctx.lanPeers.get('H').spawnSlot, freedSlot);
});

test('LAN client handles roomFull by cleanly disconnecting with capacity message', () => {
  const disconnected = [];
  const ctx = {
    clamp: THREE.MathUtils.clamp,
    localSpawnSlot: 0,
    lanMatchStarted: false,
    handleLanDisconnected: (msg) => { disconnected.push(msg); },
    setLanStatus: () => {},
    lanMapMismatch: () => false,
    player: { damage() {} },
    enemyMgr: { applyNetworkState() {} },
    remotePlayerStates: new Map(),
    makePlayerState: () => null,
    updateHud: () => {},
    startLanMatch: () => {},
    endGame: () => {},
    running: false,
    gameOver: false,
  };
  processClientLanMessage({ type: 'roomFull', maxPlayers: 5 }, ctx);
  assert.equal(disconnected.length, 1);
  assert.match(disconnected[0], /پر است/);
});

test('LAN state & NetworkPlayers preserve elevated platforms (y=7.7), crouch height, and onGround jump/land transitions', () => {
  const stateCtx = {
    localLanId: 'host',
    localPlayerName: 'میزبان',
    localShotCount: 0,
    weapon: { current: { id: 'rifle' }, aimBlend: 0, triggerDown: false, reloading: false },
    input: { sprint: false },
    player: {
      maxHealth: 100,
      health: 100,
      alive: true,
      crouchBlend: 0,
      onGround: true,
      sliding: false,
      eyeHeight: 1.7,
      crouchHeight: 1.12,
      eyeNow() { return this.eyeHeight - (this.eyeHeight - this.crouchHeight) * this.crouchBlend; },
      camera: { position: new THREE.Vector3(2, 7.7, -4), rotation: { x: 0.1, y: 0.5 } },
    },
  };
  const parseState = (id, name, s) => makePlayerState(id, name, s, {
    worldBounds: 32, maxHealth: stateCtx.player.maxHealth, worldMaxY: 16, clamp: THREE.MathUtils.clamp,
  });

  // 1) Jumping on Metro concourse (feetY=6.0, eye=1.7 -> y=7.7, airborne)
  stateCtx.player.onGround = false;
  const localAir = buildLocalPlayerState(stateCtx);
  assert.equal(localAir.y, 7.7);
  assert.ok(Math.abs(localAir.feetY - 6.0) < 1e-6);
  assert.equal(localAir.onGround, false);

  const parsedAir = parseState('host', 'میزبان', localAir);
  assert.equal(parsedAir.y, 7.7, 'must not clamp elevated eye y to 5');
  assert.ok(Math.abs(parsedAir.feetY - 6.0) < 1e-6);
  assert.equal(parsedAir.onGround, false);

  // 2) Crouching on ground (feetY=0, eye=1.12) must not clamp y up to 1.7
  stateCtx.player.onGround = true;
  stateCtx.player.crouchBlend = 1;
  stateCtx.player.camera.position.set(1, 1.12, 2);
  const localCrouch = buildLocalPlayerState(stateCtx);
  const parsedCrouch = parseState('host', 'میزبان', localCrouch);
  assert.ok(Math.abs(parsedCrouch.y - 1.12) < 1e-6);
  assert.ok(Math.abs(parsedCrouch.feetY - 0) < 1e-6);
  assert.equal(parsedCrouch.crouch, true);
  assert.equal(parsedCrouch.onGround, true);

  // 3) Invalid non-finite heights are rejected
  assert.equal(parseState('host', 'میزبان', { ...localAir, y: NaN }), null);

  // 4) Real NetworkPlayers.update with late-upgrade + airborne -> grounded transition
  const scene = new THREE.Scene();
  let bodyReady = false;
  const bodyCalls = [];
  const np = new NetworkPlayers(scene, {
    maxY: 16,
    bodyFactory: () => {
      if (!bodyReady) return null;
      return {
        group: new THREE.Group(),
        actor: { mixer: { stopAllAction() {} } },
        update(_dt, opts) {
          const speed = Math.hypot(opts.velocity?.x || 0, opts.velocity?.z || 0);
          bodyCalls.push({
            onGround: opts.onGround,
            aiming: opts.aiming,
            reloading: opts.reloading,
            sliding: opts.sliding,
            sprint: opts.sprint,
            speed,
            clip: chooseBodyClip({
              speed,
              sprint: opts.sprint,
              crouch: opts.crouch,
              onGround: opts.onGround,
              aiming: opts.aiming,
              firing: false,
              reloading: opts.reloading,
              sliding: opts.sliding,
            }),
          });
        },
        shot() {},
      };
    },
  });

  // Late joiner joins while remote host is already airborne at y=7.7 (feetY=6.0)
  np.update([parsedAir], 'guest-1', 1 / 30);
  const actor = np.actors.get('host');
  assert.ok(Math.abs(actor.group.position.y - 6.0) < 1e-6, 'initial snap must preserve feetY=6.0, not clamp to 3.5');

  // Legacy packet without feetY also resolves above 3.5
  np.update([{ id: 'host', x: 2, y: 7.7, z: -4, yaw: 0.5, pitch: 0.1, onGround: false }], 'guest-1', 1 / 30);
  assert.ok(actor.group.position.y > 5.0);

  // Rigged body finishes loading while still airborne -> immediately receives onGround=false & selects jump
  bodyReady = true;
  np.update([parsedAir], 'guest-1', 1 / 30);
  assert.equal(bodyCalls.at(-1).onGround, false);
  assert.equal(bodyCalls.at(-1).clip, 'jump');

  // Remote player lands on concourse (feetY=3.5, onGround=true) -> transitions cleanly out of jump
  np.update([{ ...parsedAir, y: 5.2, feetY: 3.5, onGround: true }], 'guest-1', 1 / 30);
  assert.equal(bodyCalls.at(-1).onGround, true);
  assert.notEqual(bodyCalls.at(-1).clip, 'jump');

  // 5) Combat stances (aiming, reloading, sliding, sprint) propagate end-to-end
  stateCtx.player.onGround = true;
  stateCtx.player.crouchBlend = 0;
  stateCtx.player.camera.position.set(2, 1.7, -4);
  stateCtx.weapon.aimBlend = 0.85;
  stateCtx.weapon.reloading = true;
  const parsedStance = parseState('host', 'میزبان', buildLocalPlayerState(stateCtx));
  assert.equal(parsedStance.aiming, true);
  assert.equal(parsedStance.reloading, true);
  // Keep x,z unchanged so horizontal velocity settles at 0 for stationary reload clip
  for (let i = 0; i < 6; i++) np.update([parsedStance], 'guest-1', 1 / 30);
  assert.equal(bodyCalls.at(-1).aiming, true);
  assert.equal(bodyCalls.at(-1).reloading, true);
  assert.equal(bodyCalls.at(-1).clip, 'reload');

  // Dead -> alive respawn snaps position cleanly without smearing or velocity spike
  np.update([{ ...parsedStance, alive: false }], 'guest-1', 1 / 30);
  np.update([{ ...parsedStance, alive: true, aiming: false, reloading: false, sliding: true, x: 20, z: 20 }], 'guest-1', 1 / 30);
  assert.equal(actor.group.position.x, 20);
  assert.equal(actor.group.position.z, 20);
  assert.equal(bodyCalls.at(-1).speed, 0);
  assert.equal(bodyCalls.at(-1).sliding, true);
  assert.equal(bodyCalls.at(-1).clip, 'slide');
});

test('NetworkPlayers fires onShot with forward muzzle target only for live shot increments', () => {
  const fired = [];
  let bodyShots = 0;
  const np = new NetworkPlayers(new THREE.Scene(), {
    onShot: (actor, state, target) => fired.push({ id: actor.id, shots: state.shots, target: { ...target } }),
    bodyFactory: () => ({
      group: new THREE.Group(),
      actor: { mixer: { stopAllAction() {} } },
      update() {},
      shot() { bodyShots += 1; },
    }),
  });

  // Initial snapshot with shots=3 must not spuriously fire on join
  np.update([{ id: 'p2', x: 0, y: 1.7, z: 0, yaw: 0, pitch: 0, shots: 3, alive: true }], 'host', 1 / 30);
  assert.equal(fired.length, 0);
  assert.equal(bodyShots, 0);

  // Increment to shots=4 while alive fires body.shot() and onShot along -Z (yaw=0)
  np.update([{ id: 'p2', x: 0, y: 1.7, z: 0, yaw: 0, pitch: 0, shots: 4, alive: true }], 'host', 1 / 30);
  assert.equal(fired.length, 1);
  assert.equal(bodyShots, 1);
  assert.ok(fired[0].target.z < -20 && Math.abs(fired[0].target.x) < 1e-6);

  // Dead actor must not fire onShot even if shots changes
  np.update([{ id: 'p2', x: 0, y: 1.7, z: 0, yaw: 0, pitch: 0, shots: 5, alive: false }], 'host', 1 / 30);
  assert.equal(fired.length, 1);
});

test('LAN client EnemyManager plays death anim/audio, footsteps, and zombie wave banners', () => {
  const host = new EnemyManager(new THREE.Scene(), [new THREE.Vector3(0, 0, 0)], [], 30);
  const client = new EnemyManager(new THREE.Scene(), [new THREE.Vector3(0, 0, 0)], [], 30);
  host.loadRigged = client.loadRigged = () => {};
  host.start('zombie');
  host.spawnZombie({ camera: { position: new THREE.Vector3(0, 1.7, 20) } });
  client.start('zombie');
  client.networkClient = true;

  const kills = [];
  const cleared = [];
  const started = [];
  const steps = [];
  client.onKillEvent = (e) => kills.push(e.netId);
  client.onWaveCleared = (w) => cleared.push(w);
  client.onWaveStart = (w) => started.push(w);
  client.onBotStep = (e) => steps.push(e.netId);

  client.applyNetworkState(host.getNetworkState());
  const e = client.enemies[0];
  let mixerTicks = 0;
  let deathPlayed = false;
  e.animatedZombie = {
    update() {},
    attack() {},
    reset() {},
    play(clip) { if (clip === 'death') { deathPlayed = true; return true; } return false; },
    puppet: { duration: (clip) => (clip === 'death' ? 0.6 : 0) },
    tick() { mixerTicks += 1; },
  };

  // Remote zombie moves fast enough to emit footsteps on client.update
  client.update(0.1, { alive: true, camera: { position: new THREE.Vector3() } });
  host.enemies[0].group.position.z += 0.6;
  client.applyNetworkState(host.getNetworkState());
  for (let i = 0; i < 6; i++) client.update(0.1, { alive: true, camera: { position: new THREE.Vector3() } });
  assert.ok(steps.length >= 1, 'remote moving zombie emits spatial footsteps on LAN client');

  // Remote zombie dies on host -> client triggers death animation + onKillEvent, stays visible until deathRemaining finishes
  host.enemies[0].alive = false;
  host.waveQueue = 0;
  host.waveIntermission = 4;
  client.applyNetworkState(host.getNetworkState());
  assert.equal(deathPlayed, true);
  assert.deepEqual(kills, [1]);
  assert.deepEqual(cleared, [1]);
  assert.equal(e.group.visible, true);

  client.update(0.35, { alive: true, camera: { position: new THREE.Vector3() } });
  assert.ok(mixerTicks >= 1);
  assert.equal(e.group.visible, true);
  client.update(0.35, { alive: true, camera: { position: new THREE.Vector3() } });
  assert.equal(e.group.visible, false);

  // Wave advances -> client triggers onWaveStart(2)
  host.wave = 2;
  host.waveIntermission = 0;
  client.applyNetworkState(host.getNetworkState());
  assert.deepEqual(started, [2]);
});

test('LAN client weapon.onEnemyHit splits >75 sniper/headshot damage through sendEnemyDamage', () => {
  const sendSlice = extractSlice('function sendEnemyDamage(', 'function triggerExplosion(');
  const combatSrc = readFileSync(new URL('../src/match/CombatFeedbackBinder.js', import.meta.url), 'utf8');
  const hitStart = combatSrc.indexOf('weapon.onEnemyHit =');
  const hitEnd = combatSrc.indexOf('player.onDamage =', hitStart);
  assert.ok(hitStart > 0 && hitEnd > hitStart);
  const hitSlice = combatSrc.slice(hitStart, hitEnd);

  const sent = [];
  const ctx = {
    lanRole: 'client',
    lanTransport: { send: async (msg) => sent.push({ type: msg.type, enemyId: msg.enemyId, amount: msg.amount }) },
    weapon: { skinFx: null },
    shotEffects: { bloodHit() {} },
    preferences: { gore: false },
    killFx: { play() {} },
  };
  vm.runInNewContext(sendSlice + '\n' + hitSlice, ctx);
  ctx.weapon.onEnemyHit({ netId: 7, alive: true }, 105, null, null, 'head');
  assert.deepEqual(sent, [
    { type: 'damage', enemyId: 7, amount: 75 },
    { type: 'damage', enemyId: 7, amount: 30 },
  ]);
});

test('NetworkPlayers fires onDeath only once per live->dead transition', () => {
  const deaths = [];
  const np = new NetworkPlayers(new THREE.Scene(), {
    onDeath: (actor) => deaths.push({ id: actor.id, name: actor.name }),
  });

  // Initial dead packet does not fire onDeath
  np.update([{ id: 'p2', name: 'علی', x: 0, y: 1.7, z: 0, yaw: 0, alive: false }], 'host', 1 / 30);
  assert.equal(deaths.length, 0);

  // Live -> dead fires once, repeat dead frames do not duplicate
  np.update([{ id: 'p2', name: 'علی', x: 0, y: 1.7, z: 0, yaw: 0, alive: true }], 'host', 1 / 30);
  np.update([{ id: 'p2', name: 'علی', x: 0, y: 1.7, z: 0, yaw: 0, alive: false }], 'host', 1 / 30);
  np.update([{ id: 'p2', name: 'علی', x: 0, y: 1.7, z: 0, yaw: 0, alive: false }], 'host', 1 / 30);
  assert.deepEqual(deaths, [{ id: 'p2', name: 'علی' }]);
});

test('LAN host forwards playerDamage source and client passes it to player.damage', () => {
  const sent = [];
  const remoteState = { id: 'p2', x: 4, y: 1.7, z: -3, health: 100, alive: true };
  const getEnemyTargets = createEnemyTargetsResolver({
    player: { alive: true },
    isHostStarted: () => true,
    remotePlayerStates: new Map([['p2', remoteState]]),
    lanPeers: new Map([['p2', { joined: true }]]),
    lanTransport: { sendTo: async (peerId, msg) => sent.push({ peerId, msg }) },
    Vec3: THREE.Vector3,
  });
  const targets = getEnemyTargets();
  assert.equal(targets.length, 2);
  targets[1].damage(18, { x: 12.345, y: 1.2, z: -7.891 });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].peerId, 'p2');
  assert.equal(sent[0].msg.type, 'playerDamage');
  assert.equal(sent[0].msg.amount, 18);
  assert.equal(sent[0].msg.source.x, 12.35);
  assert.equal(sent[0].msg.source.y, 1.2);
  assert.equal(sent[0].msg.source.z, -7.89);

  const received = [];
  const clientCtx = {
    lanMatchStarted: true,
    player: { damage: (amount, source) => received.push({ amount, source: source ? { ...source } : null }) },
    updateHud() {},
  };
  processClientLanMessage(sent[0].msg, clientCtx);
  assert.equal(received.length, 1);
  assert.equal(received[0].amount, 18);
  assert.deepEqual(received[0].source, { x: 12.35, y: 1.2, z: -7.89 });
});

test('LAN client ignores already-dead initial enemies and replays live bot shots/tracers', () => {
  const host = new EnemyManager(new THREE.Scene(), [new THREE.Vector3(5, 0, 5)], [], 30);
  const client = new EnemyManager(new THREE.Scene(), [new THREE.Vector3(5, 0, 5)], [], 30);
  host.loadRigged = client.loadRigged = () => {};
  host.start('training');
  client.start('training');
  client.networkClient = true;

  // Enemy 0 already died before client received first snapshot, Enemy 1 already fired 2 prior shots
  host.enemies[0].alive = false;
  host.enemies[1].shotSeq = 2;
  host.enemies[1].lastShotTarget = [1, 1.5, 2, 1];

  const kills = [];
  const botShots = [];
  client.onKillEvent = (e) => kills.push(e.netId);
  client.onBotShot = (from, target, hit) => botShots.push({ fromX: from.x, target: { ...target }, hit });

  client.applyNetworkState(host.getNetworkState());
  assert.equal(kills.length, 0, 'initial already-dead enemy must not emit phantom kill event');
  assert.equal(client.enemies[0].alive, false);
  assert.equal(client.enemies[0].group.visible, false);
  assert.equal(botShots.length, 0, 'historical shot count on first snapshot must not replay');

  let opShots = 0;
  client.enemies[1].operator = { shot: () => { opShots += 1; }, update() {}, reset() {} };
  host.enemies[1].shotSeq = 3;
  host.enemies[1].lastShotTarget = [9.5, 1.7, -4.25, 0];
  client.applyNetworkState(host.getNetworkState());

  assert.equal(opShots, 1, 'live shot increment triggers remote bot shot animation');
  assert.equal(botShots.length, 1, 'live shot increment triggers spatial onBotShot audio');
  assert.deepEqual(botShots[0].target, { x: 9.5, y: 1.7, z: -4.25 });
  assert.equal(botShots[0].hit, false);
  assert.equal(client.tracers.length, 1, 'live shot increment spawns tracer on LAN client');

  // Hardening: string id is rejected and absurd shot jump (1e12) is clamped to +32 instead of poisoning shotSeq
  const badState = host.getNetworkState();
  badState.enemies.push({ id: '99', kind: 'bot', x: 0, y: 0, z: 0, yaw: 0, health: 100, maxHealth: 100, alive: true });
  badState.enemies[1].shots = 1e12;
  client.applyNetworkState(badState);
  assert.equal(client.enemies.some((e) => e.netId === '99' || e.netId === 99), false, 'non-numeric remote enemy id is ignored');
  assert.equal(client.enemies[1].shotSeq, 35, 'shotSeq jump is clamped to +32 instead of adopting 1e12');
});


test('LAN heavy hits reach the guest, and stale bot targets cannot damage a replacement peer',()=>{
  const peers=new Map([['p',{joined:true}]]);
  const states=new Map([['p',{x:0,y:1.7,z:0,alive:true,health:40}]]);
  const received=[];
  const resolve=createEnemyTargetsResolver({player:{},isHostStarted:()=>true,remotePlayerStates:states,
    lanPeers:peers,Vec3:THREE.Vector3,lanTransport:{async sendTo(_,msg){
      processClientLanMessage(msg,{lanMatchStarted:true,player:{damage:n=>received.push(n)},updateHud(){}});
    }}});
  const first=resolve()[1];
  first.damage(-2); first.damage(NaN); first.damage(45);
  assert.equal(first.alive,false);
  assert.deepEqual(received,[45]);
  assert.equal(resolve().length,1);
  states.set('p',{x:0,y:1.7,z:0,alive:true,health:100});
  const second=resolve()[1];
  peers.set('p',{joined:true});
  second.damage(20);
  assert.notEqual(resolve()[1],second);
  assert.equal(second.alive,false);
  assert.equal(states.get('p').health,100);
});
