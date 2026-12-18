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
import { Enemy } from '../src/ai/EnemyManager.js';
import { islandColliders } from '../src/maps/IslandLayout.js';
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
  const player = new Player(camera, colliders, new THREE.Vector3(0, 0, 0));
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
  assert.equal(drop.snapshot(camera, colliders).altitude, 0);
  assert.equal(drop.isPlayerAirborne(), false);
  assert.equal(landedCalls, 1);
  assert.equal(player.onGround, true);
  const feetY = camera.position.y - player.eyeHeight;
  assert.ok(feetY >= 0 && feetY <= 4.1);
});

test('BrDrop auto-deploys parachute near ground and auto-ejects at end of flight corridor', () => {
  const drop = new BrDrop();
  const camera = new THREE.PerspectiveCamera();
  const player = new Player(camera, [], new THREE.Vector3(0, 0, 0));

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
  const player = new Player(camera, [], new THREE.Vector3(0, 0, 0));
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
  assert.equal(br.storm.timeLeft, br.storm.phases[0].wait + Math.ceil(br.drop.path.length / br.drop.path.speed));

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

test('TESTER_SEQ 16: player and bot land ON TOP of real Island hangar roof, never inside AABB, and exit cleanly', () => {
  const colliders = islandColliders();
  const drop = new BrDrop();
  const camera = new THREE.PerspectiveCamera();
  const player = new Player(camera, colliders, new THREE.Vector3(0, 0, 0));
  const bot = makeMockBot('e1', 'enemy', -14, -92);
  let landed = 0;

  drop.start({
    bounds: 140,
    pois: [{ name: 'آشیانه', x: -14, z: -92, tier: 'S' }],
    spawns: [{ x: -14, z: -92 }],
    squad: false,
    bots: [bot],
    player,
    random: () => 0.5,
  });

  // Force simulated parachute directly above Island Hangar (x=-22..-6, z=-98..-86, y=0..6.2)
  drop.playerPhase = 'parachute';
  camera.position.set(-14, 12, -92);
  camera.rotation.set(0, Math.PI, 0); // facing +Z (toward z=-86 edge)
  camera.updateMatrixWorld();
  const botPlan = drop.botDrops.get(bot);
  botPlan.phase = 'parachute';
  botPlan.pos = { x: -14, y: 12, z: -92 };
  botPlan.target = { x: -14, z: -92 };
  bot.brDropPhase = 'parachute';
  bot.group.position.set(-14, 12, -92);
  bot.group.visible = true;

  for (let i = 0; i < 60 && (drop.playerPhase !== 'landed' || bot.brAirborne); i++) {
    drop.stepPlayer(0.1, {}, { player, camera, colliders, bounds: 140, onLanded: () => { landed++; } });
    drop.stepBots(0.1, { colliders, bounds: 140 });
  }

  assert.equal(drop.playerPhase, 'landed');
  assert.equal(landed, 1);
  assert.ok(Math.abs(player.floorY - 6.2) < 0.05, `player floorY=${player.floorY}`);
  assert.ok(Math.abs((camera.position.y - player.eyeHeight) - 6.2) < 0.05);

  assert.equal(bot.brAirborne, false);
  assert.ok(Math.abs(bot.floorY - 6.2) < 0.05, `bot floorY=${bot.floorY}`);
  assert.ok(Math.abs(bot.group.position.y - 6.2) < 0.05);

  // Player walks on top of hangar roof without falling through, then walks off edge onto y=0
  for (let i = 0; i < 12; i++) player.update(0.05, { forward: true }, 140);
  assert.ok(Math.abs(player.floorY - 6.2) < 0.05, 'stays supported while on roof');
  for (let i = 0; i < 60; i++) player.update(0.05, { forward: true }, 140);
  assert.equal(player.floorY, 0, 'drops cleanly off roof edge to y=0');
  assert.ok(camera.position.z > -86, 'exited hangar footprint onto open ground');

  // Real Enemy bot standing on hangar roof exits via BrDirector + EnemyManager to y=0
  const scene = new THREE.Scene();
  const mgr = { enemies: [], colliders, multiLevel: false, climbable: false, navigation: null, teamScore: () => {}, playerKills: 0 };
  const realBot = new Enemy(scene, new THREE.Vector3(-14, 6.2, -92), mgr, 'bot');
  realBot.floorY = 6.2;
  realBot.team = 'enemy';
  realBot.brId = 'e_real';
  realBot.brAirborne = false;
  realBot.brDowned = false;
  mgr.enemies.push(realBot);
  const dir = new BrDirector(mgr, { phase: 'live', cancelReviveBy() {} }, { squad: false });
  for (let i = 0; i < 120; i++) {
    if (realBot.climb) realBot.stepClimb(0.05);
    else dir.stepBot(realBot, 0.05, player, colliders, 140);
    if (realBot.floorY === 0 && !realBot.climb && realBot.group.position.y === 0) break;
  }
  assert.equal(realBot.floorY, 0);
  assert.equal(realBot.group.position.y, 0);
  assert.ok(
    realBot.group.position.x < -22 || realBot.group.position.x > -6
    || realBot.group.position.z < -98 || realBot.group.position.z > -86,
    'real bot walked off hangar roof to open ground',
  );
});

test('BrDrop blocks horizontal glide through walls, respects over decks, and prevents large-dt roof tunneling', () => {
  const drop = new BrDrop();
  const camera = new THREE.PerspectiveCamera();
  const colliders = [
    { minX: -22, maxX: -6, minZ: -98, maxZ: -86, minY: 0, maxY: 6.2 },
    { minX: 10, maxX: 20, minZ: 10, maxZ: 20, minY: 3.4, maxY: 4.0, floor: true, over: true },
  ];
  const player = new Player(camera, colliders, new THREE.Vector3(0, 0, 0));

  // 1. Horizontal glide into hangar wall below roof height cannot enter AABB
  drop.start({ bounds: 140, pois: [], spawns: [], squad: false, bots: [], player, random: () => 0.5 });
  drop.playerPhase = 'parachute';
  camera.position.set(-23.0, 4.0, -92); // feet=2.3 < 6.2
  camera.rotation.set(0, -Math.PI / 2, 0); // facing +X toward hangar wall at x=-22
  camera.updateMatrixWorld();
  for (let i = 0; i < 8; i++) {
    drop.stepPlayer(0.05, { forward: true }, { player, camera, colliders, bounds: 140 });
  }
  assert.ok(camera.position.x <= -22.49, `pushed out of wall: x=${camera.position.x}`);

  // 2. Large dt above hangar still lands ON TOP of roof at 6.2, never tunnels to y=0
  drop.playerPhase = 'parachute';
  camera.position.set(-14, 12, -92);
  drop.stepPlayer(1.5, {}, { player, camera, colliders, bounds: 140 });
  assert.equal(drop.playerPhase, 'landed');
  assert.ok(Math.abs(player.floorY - 6.2) < 0.05);

  // 3. Over bridge deck: above lands on 4.0, below passes underneath to 0
  drop.start({ bounds: 140, pois: [], spawns: [], squad: false, bots: [], player, random: () => 0.5 });
  drop.playerPhase = 'parachute';
  camera.position.set(15, 7.0, 15); // feet=5.3 > 4.0
  for (let i = 0; i < 20 && drop.playerPhase !== 'landed'; i++) {
    drop.stepPlayer(0.1, {}, { player, camera, colliders, bounds: 140 });
  }
  assert.equal(player.floorY, 4.0);

  drop.start({ bounds: 140, pois: [], spawns: [], squad: false, bots: [], player, random: () => 0.5 });
  drop.playerPhase = 'parachute';
  camera.position.set(15, 3.0, 15); // feet=1.3 < 3.4 (underneath over-deck)
  for (let i = 0; i < 15 && drop.playerPhase !== 'landed'; i++) {
    drop.stepPlayer(0.1, {}, { player, camera, colliders, bounds: 140 });
  }
  assert.equal(player.floorY, 0);

  // 4. Coarse dt (0.6s) cannot tunnel player or bot horizontally through a thin 0.1m wall
  const thinWall = [{ minX: -0.05, maxX: 0.05, minZ: -10, maxZ: 10, minY: 0, maxY: 6 }];
  const bot = makeMockBot('e_wall', 'enemy', -4, -1);
  drop.start({ bounds: 140, pois: [], spawns: [], squad: false, bots: [bot], player, random: () => 0.5 });
  drop.playerPhase = 'parachute';
  camera.position.set(-4, 8, -1);
  camera.rotation.set(0, -Math.PI / 2, 0); // facing +X
  camera.updateMatrixWorld();
  drop.stepPlayer(0.6, { forward: true }, { player, camera, colliders: thinWall, bounds: 140 });
  assert.ok(camera.position.x <= -0.54, `coarse dt player stayed on -X side of thin wall: x=${camera.position.x}`);

  const bDrop = drop.botDrops.get(bot);
  bDrop.phase = 'parachute';
  bDrop.pos = { x: -4, y: 6.3, z: -1 };
  bDrop.target = { x: 8, z: -1 };
  bot.group.position.set(-4, 6.3, -1);
  bot.group.visible = true;
  drop.stepBots(0.6, { colliders: thinWall, bounds: 140 });
  assert.ok(bot.group.position.x <= -0.49, `coarse dt bot stayed on -X side of thin wall: x=${bot.group.position.x}`);
});

test('BR-001 & BR-002: aboard chase camera has zero aircraft submesh occlusion and FPP glider/wings stay hidden behind camera', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 1000);
  camera.rotation.order = 'YXZ';
  const player = new Player(camera, [], new THREE.Vector3(0, 0, 0));
  const drop = new BrDrop();
  drop.ensureVisuals(scene);
  drop.start({
    bounds: 120,
    pois: [{ name: 'مرکز', x: 0, z: 0, tier: 'S' }],
    spawns: [{ x: 0, z: 0 }],
    squad: false,
    bots: [],
    player,
    random: () => 0.5,
  });

  // BR-001: camera is clear of all plane submeshes while aboard and right after ramp exit
  drop.stepPlayer(0.016, {}, { player, camera, colliders: [], bounds: 120 });
  scene.updateMatrixWorld(true);
  camera.updateMatrixWorld(true);
  const camFwd = new THREE.Vector3();
  camera.getWorldDirection(camFwd);
  const submeshes = [];
  drop.planeMesh.traverse((c) => { if (c.isMesh) submeshes.push(c); });
  assert.ok(submeshes.length >= 12, 'tactical airlifter has multi-part geometry');
  for (const m of submeshes) {
    const box = new THREE.Box3().setFromObject(m);
    assert.equal(box.containsPoint(camera.position), false, `aboard camera inside submesh ${m.name}`);
  }
  const planeBox = new THREE.Box3().setFromObject(drop.planeMesh);
  assert.equal(planeBox.containsPoint(camera.position), false, 'aboard camera sits outside plane bounding box');

  // Jump exit is clear of plane bounding box
  drop.stepPlayer(0.05, { jump: true }, { player, camera, colliders: [], bounds: 120 });
  assert.equal(drop.playerPhase, 'freefall');
  assert.equal(planeBox.containsPoint(camera.position), false, 'jump exit camera clears plane bounding box');

  // BR-002: FPP (fppThirdPerson = false) hides glider, wings, pack, flames AND places them behind camera (-Z forward)
  drop.fppThirdPerson = false;
  for (let i = 0; i < 6; i++) {
    drop.stepPlayer(0.05, { forward: true, jetpack: true }, { player, camera, colliders: [], bounds: 120 });
  }
  assert.equal(drop.playerGlider.visible, false, 'FPP freefall hides playerGlider');
  drop.stepPlayer(0.05, { jump: true }, { player, camera, colliders: [], bounds: 120 });
  assert.equal(drop.playerPhase, 'parachute');
  scene.updateMatrixWorld(true);
  camera.updateMatrixWorld(true);
  camera.getWorldDirection(camFwd);
  assert.equal(drop.playerGlider.visible, false, 'FPP hides playerGlider');
  assert.equal(drop.playerGlider.userData.wings.visible, false, 'FPP hides wings');
  assert.equal(drop.playerGlider.userData.pack.visible, false, 'FPP hides pack');
  assert.equal(drop.playerGlider.userData.flames[0].visible, false, 'FPP hides flames');

  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  );
  drop.playerGlider.traverse((m) => {
    if (!m.isMesh) return;
    const box = new THREE.Box3().setFromObject(m);
    const center = box.getCenter(new THREE.Vector3());
    assert.ok(center.sub(camera.position).dot(camFwd) < 0, 'glider rig sits behind camera (+Z)');
    assert.equal(frustum.intersectsBox(box), false, 'glider rig stays outside camera frustum');
  });

  // TPP (fppThirdPerson = true) shows glider + folded wings + thruster flames cleanly
  drop.fppThirdPerson = true;
  drop.stepPlayer(0.05, { forward: true, jetpack: true }, { player, camera, colliders: [], bounds: 120 });
  assert.equal(drop.playerGlider.visible, true);
  assert.equal(drop.playerGlider.userData.wings.visible, true);
  assert.equal(drop.playerGlider.userData.pack.visible, true);
  assert.equal(drop.playerGlider.userData.flames[0].visible, true);
  assert.ok(drop.playerGlider.userData.wings.scale.x < 0.5);
});



test('tap between two frames exits plane without opening parachute a second time', () => {
  const drop = new BrDrop();
  const camera = new THREE.PerspectiveCamera();
  const player = new Player(camera, [], new THREE.Vector3());
  drop.start({bounds:140,pois:[],spawns:[],bots:[],player,random:()=>.5});
  drop.queueAirAction();
  drop.update(.05,{camera,player,actionHeld:false});
  assert.equal(drop.playerPhase,'freefall');
  drop.stepPlayer(.4,{}, {player,camera,bounds:140});
  drop.update(.05,{camera,player,actionHeld:false});
  assert.equal(drop.playerPhase,'freefall');
  drop.queueAirAction();
  drop.update(.05,{camera,player,actionHeld:false});
  assert.equal(drop.playerPhase,'parachute');
});

test('storm wall fades towards the open sky but remains readable near ground', () => {
  const br = new BrRuntime();
  br.ensureVisuals(new THREE.Scene());
  const {color,position} = br.stormMesh.geometry.attributes;
  assert.equal(color.itemSize,4);
  assert.equal(br.stormMesh.material.vertexColors,true);
  for(let i=0;i<color.count;i++) {
    if(position.getY(i)===28) assert.equal(color.getW(i),0);
    if(position.getY(i)===-28) assert.equal(color.getW(i),1);
  }
});
