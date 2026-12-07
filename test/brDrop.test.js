import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import {
  cruiseAltitude,
  planFlightPath,
  planePositionAt,
  projectProgressOnPath,
  planBotDrops,
  BrDrop,
} from '../src/modes/battleRoyale/BrDrop.js';
import { BrRuntime } from '../src/modes/battleRoyale/BrRuntime.js';
import { BrDirector } from '../src/ai/BrBots.js';
import { Player } from '../src/player/Player.js';
import { drawTacticalMap, buildTacticalMapState } from '../src/ui/BrTacticalMap.js';

function makeMockBot(id, team = 'enemy', x = 0, z = 0) {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  return {
    brId: id,
    team,
    sndName: `bot-${id}`,
    alive: true,
    health: 100,
    damage: 12,
    speed: 4.5,
    brDowned: false,
    brAirborne: false,
    brDropPhase: 'landed',
    group,
    spawnAt(x0, z0) { this.group.position.set(x0, 0, z0); },
    takeDamage(dmg) { this.health -= dmg; },
  };
}

function makeFakeCanvasCtx() {
  const calls = [];
  const noop = () => {};
  return {
    calls,
    clearRect: noop,
    fillRect: noop,
    strokeRect: noop,
    rect: noop,
    clip: noop,
    beginPath: noop,
    closePath: noop,
    arc: noop,
    moveTo(x, y) { calls.push(['moveTo', x, y]); },
    lineTo(x, y) { calls.push(['lineTo', x, y]); },
    fill: noop,
    stroke: noop,
    fillText: noop,
    save: noop,
    restore: noop,
    translate: noop,
    rotate: noop,
    setLineDash: noop,
    setTransform: noop,
  };
}

test('planFlightPath builds a full-map corridor at scaled cruise altitude', () => {
  const path = planFlightPath(140, () => 0.25);
  assert.equal(path.altitude, cruiseAltitude(140));
  assert.ok(path.altitude >= 60);
  const start = planePositionAt(path, 0);
  const mid = planePositionAt(path, 0.5);
  const end = planePositionAt(path, 1);
  assert.ok(Math.hypot(end.x - start.x, end.z - start.z) > 230);
  assert.ok(Math.hypot(mid.x, mid.z) < 40);
  assert.equal(mid.y, path.altitude);
  const p = projectProgressOnPath(path, { x: mid.x, z: mid.z });
  assert.ok(Math.abs(p - 0.5) < 0.05);
});

test('planBotDrops coordinates squad allies on one jump corridor and spreads enemies', () => {
  const path = planFlightPath(140, () => 0.4);
  const pois = [
    { name: 'بندر', x: -70, z: -60, tier: 'A' },
    { name: 'دژ', x: 75, z: 65, tier: 'S' },
    { name: 'دهکده', x: 55, z: -70, tier: 'B' },
    { name: 'انبار', x: -65, z: 70, tier: 'B' },
  ];
  const bots = [
    makeMockBot('a1', 'ally'),
    makeMockBot('a2', 'ally'),
    makeMockBot('a3', 'ally'),
    makeMockBot('e1', 'enemy'),
    makeMockBot('e2', 'enemy'),
    makeMockBot('e3', 'enemy'),
    makeMockBot('e4', 'enemy'),
  ];
  const plans = planBotDrops({ path, bots, pois, spawns: [], squad: true, random: () => 0.5 });
  const allies = [plans.get(bots[0]), plans.get(bots[1]), plans.get(bots[2])];
  assert.equal(allies[0].followPlayer, true);
  assert.equal(allies[1].followPlayer, true);
  assert.ok(Math.hypot(allies[0].target.x - allies[1].target.x, allies[0].target.z - allies[1].target.z) <= 16);

  const enemies = [plans.get(bots[3]), plans.get(bots[4]), plans.get(bots[5]), plans.get(bots[6])];
  assert.ok(Math.abs(enemies[0].jumpAt - enemies[1].jumpAt) <= 0.1);
  assert.ok(Math.hypot(enemies[0].target.x - enemies[1].target.x, enemies[0].target.z - enemies[1].target.z) <= 16);
});

test('BrDrop transitions player aboard -> freefall -> parachute -> landed cleanly onto ground', () => {
  const drop = new BrDrop();
  const camera = new THREE.PerspectiveCamera();
  const colliders = [{ minX: -12, maxX: 12, minZ: -12, maxZ: 12, minY: 0, maxY: 4 }];
  const player = new Player(camera, new THREE.Vector3(0, 0, 0), colliders);
  let landedCalls = 0;

  drop.start({
    bounds: 140,
    pois: [{ name: 'مرکز', x: 0, z: 0, tier: 'S' }],
    spawns: [{ x: 0, z: 0 }],
    squad: false,
    bots: [],
    player,
    random: () => 0.5,
  });

  assert.equal(drop.playerPhase, 'aboard');
  assert.equal(drop.isPlayerAirborne(), true);

  // Advance plane slightly without jumping
  drop.update(0.1, { player, camera, colliders, bounds: 140 });
  drop.stepPlayer(0.1, {}, { player, camera, colliders, bounds: 140 });
  assert.equal(drop.playerPhase, 'aboard');
  assert.ok(camera.position.y > 50);

  // Press jump (Space) -> freefall
  drop.stepPlayer(0.05, { jump: true }, { player, camera, colliders, bounds: 140 });
  assert.equal(drop.playerPhase, 'freefall');
  const yAfterJump = camera.position.y;

  // Release key and fall a bit
  drop.stepPlayer(0.5, { jump: false }, { player, camera, colliders, bounds: 140 });
  assert.ok(camera.position.y < yAfterJump - 6);
  assert.equal(drop.playerPhase, 'freefall');

  // Press jump again -> manual parachute deploy
  drop.stepPlayer(0.05, { jump: true }, { player, camera, colliders, bounds: 140 });
  assert.equal(drop.playerPhase, 'parachute');

  // Glide all the way to ground
  for (let i = 0; i < 400 && drop.playerPhase !== 'landed'; i++) {
    drop.stepPlayer(0.05, { forward: true }, {
      player,
      camera,
      colliders,
      bounds: 140,
      onLanded: () => { landedCalls++; },
    });
  }

  assert.equal(drop.playerPhase, 'landed');
  assert.equal(drop.isPlayerAirborne(), false);
  assert.equal(landedCalls, 1);
  assert.equal(player.onGround, true);
  const feetY = camera.position.y - player.eyeHeight;
  assert.ok(feetY >= 0 && feetY <= 4.1);
});

test('BrDrop auto-deploys parachute near ground and auto-ejects at end of flight corridor', () => {
  const drop = new BrDrop();
  const camera = new THREE.PerspectiveCamera();
  const player = new Player(camera, new THREE.Vector3(0, 0, 0), []);

  drop.start({ bounds: 140, pois: [], spawns: [], squad: false, bots: [], player, random: () => 0.3 });

  // Fast-forward flight until auto-eject (~0.94 progress)
  for (let i = 0; i < 400 && drop.playerPhase === 'aboard'; i++) {
    drop.update(0.1, { player, camera, colliders: [], bounds: 140 });
    drop.stepPlayer(0.1, {}, { player, camera, colliders: [], bounds: 140 });
  }
  assert.equal(drop.playerPhase, 'freefall');

  // Fall without pressing Space -> auto-chute opens at <= BR_DROP.autoChuteHeight
  let sawParachute = false;
  for (let i = 0; i < 400 && drop.playerPhase !== 'landed'; i++) {
    drop.stepPlayer(0.05, {}, { player, camera, colliders: [], bounds: 140 });
    if (drop.playerPhase === 'parachute') sawParachute = true;
  }
  assert.equal(sawParachute, true);
  assert.equal(drop.playerPhase, 'landed');
});

test('BrDirector pauses combat/loot/storm for airborne bots until BrDrop lands them', () => {
  const drop = new BrDrop();
  const b1 = makeMockBot('e1', 'enemy');
  const b2 = makeMockBot('e2', 'enemy');
  const dir = new BrDirector(
    { enemies: [b1, b2], colliders: [], teamScore: () => {}, playerKills: 0 },
    { phase: 'live', cancelReviveBy() {} },
    { squad: false, storm: { damageAt: () => 25 } },
  );
  dir.place(b1, { x: -20, z: -20 });
  dir.place(b2, { x: 25, z: 25 });

  drop.start({
    bounds: 120,
    pois: [{ name: 'A', x: -20, z: -20, tier: 'A' }, { name: 'B', x: 25, z: 25, tier: 'A' }],
    spawns: [{ x: -20, z: -20 }, { x: 25, z: 25 }],
    squad: false,
    bots: [b1, b2],
    player: null,
    random: () => 0.25,
  });

  assert.equal(b1.brAirborne, true);
  assert.equal(dir.handleBotLethal(b1), false);
  dir.update(0.2, null);
  assert.equal(b1.health, 100); // immune to storm while skydiving

  for (let i = 0; i < 500 && (b1.brAirborne || b2.brAirborne); i++) {
    drop.update(0.1, { colliders: [], bounds: 120 });
  }
  assert.equal(b1.brAirborne, false);
  assert.equal(b2.brAirborne, false);
  assert.equal(b1.brDropPhase, 'landed');
  assert.ok(Math.abs(b1.group.position.y) < 0.05);
});

test('BrRuntime integrates air-drop into hudStats, radarState, bigMap, and ground-shield handoff', () => {
  const br = new BrRuntime();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const player = new Player(camera, new THREE.Vector3(0, 0, 0), []);
  const bots = [makeMockBot('a1', 'ally'), makeMockBot('e1', 'enemy')];
  const weapon = { weapons: [{ id: 'rifle', ammo: 30 }], unarmed: false, setUnarmed(v) { this.unarmed = v; }, setTrigger() {} };
  const grenades = { count: 1 };
  const enemyMgr = {
    enemies: bots,
    colliders: [],
    navigation: null,
    kills: 0,
    start: () => {},
    setupBr: () => {},
    br: { syncDownedVisual() {} },
  };
  const world = {
    id: 'island',
    bounds: 140,
    colliders: [],
    playerSpawn: new THREE.Vector3(0, 0, 0),
    brPois: [{ name: 'برج', x: 30, z: -30, tier: 'S' }],
  };
  let shieldArmed = 0;

  br.start({
    scene,
    world,
    player,
    camera,
    weapon,
    grenades,
    enemyMgr,
    teamSpawns: () => ({ ally: [{ x: -20, z: -20 }], enemy: [{ x: 20, z: 20 }] }),
    pickFlagSpots: () => [{ x: 0, z: 0 }],
    combatFeed: { showBanner() {}, botKill() {} },
    soundEffects: { pickup() {}, tone() {}, matchStart() {} },
    scheduleMatchEffect: (fn) => fn(),
    armPlayerShield: () => { shieldArmed++; },
    squad: true,
    random: () => 0.4,
  });

  assert.equal(shieldArmed, 0);
  assert.equal(br.drop.isPlayerAirborne(), true);
  assert.equal(br.hudStats().drop.phase, 'aboard');
  assert.equal(br.radarState().flight.active, true);

  // Draw tactical map with active flight state
  const fakeCtx = makeFakeCanvasCtx();
  const snap = buildTacticalMapState({
    world,
    position: camera.position,
    yaw: 0,
    storm: br.storm.snapshot(),
    flight: br.radarState().flight,
  });
  drawTacticalMap(fakeCtx, 440, snap);
  assert.ok(fakeCtx.calls.length > 0);

  // Jump via player input + land via BrRuntime.update
  player.update(0.05, { jump: true }, 140);
  assert.equal(br.drop.playerPhase, 'freefall');

  for (let i = 0; i < 400 && br.drop.isPlayerAirborne(); i++) {
    player.update(0.05, { forward: true }, 140);
    br.update(0.05, {
      camera,
      player,
      weapon,
      enemyMgr,
      combatFeed: { showBanner() {} },
      soundEffects: { pickup() {}, tone() {}, matchStart() {} },
      endGame: () => {},
      updateHud: () => {},
    });
  }

  assert.equal(br.drop.playerPhase, 'landed');
  assert.equal(shieldArmed, 1);
  assert.equal(player.airborneUpdate, null);
});
