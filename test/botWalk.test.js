import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Enemy, EnemyManager } from '../src/ai/EnemyManager.js';
import { Operator } from '../src/characters/Operator.js';
import {
  GAIT_MIN_SPEED, GAIT_RATE, GAIT_SOFT_SPEED, GAIT_SWING, ZOMBIE_NOMINAL_SPEED,
  gaitAmplitude, gaitOmega, gaitPhase, gaitWave, zombieOmega, zombiePhase,
} from '../src/characters/Gait.js';
import { loadWithoutImages } from '../test-support/glb-helper.js';

const TAU = Math.PI * 2;
const wrap = (angle) => ((angle % TAU) + TAU) % TAU;

function stubPlayer(x, z) {
  return {
    camera: { position: new THREE.Vector3(x, 1.7, z) },
    health: 100,
    alive: true,
    eyeNow: () => 1.7,
    damage() {},
  };
}

function makeManager(colliders = [], bounds = 20) {
  const manager = new EnemyManager(new THREE.Scene(), [new THREE.Vector3(0, 0, 0)], colliders, bounds);
  manager.useDetailedBots = false; // keep the procedural legs, which is what a low-end phone gets
  return manager;
}

function addBot(manager, x, z) {
  const bot = new Enemy(new THREE.Scene(), new THREE.Vector3(x, 0, z), manager, 'bot');
  manager.registerEnemy(bot);
  return bot;
}

// ── the gait maths (v1.9.3) ───────────────────────────────────────────────────────────────────────

test('v1.9.3 walking: the stride follows the ground speed, and a normal walk is unchanged', () => {
  // the old fixed cadence was Math.sin(time * 8); at the bots' nominal 3.2 m/s that must stay 8 rad/s
  assert.equal(gaitOmega(3.2), 8);
  assert.equal(gaitOmega(1.44), 1.44 * GAIT_RATE, 'strafing at 45% must pump at 45%');
  assert.ok(Math.abs(gaitOmega(1.44) / gaitOmega(3.2) - 0.45) < 1e-9);
  // phase is phase-per-metre: one metre walked is GAIT_RATE radians, whatever the speed
  assert.ok(Math.abs(gaitPhase(0, 1, 1) - GAIT_RATE) < 1e-9);
  assert.ok(Math.abs(gaitPhase(0, 4, 0.5) - 2 * GAIT_RATE) < 1e-9, 'four metres at any speed is the same phase');
  // 60 frames of 1/60 s at 2 m/s is exactly two metres
  let phase = 0;
  for (let i = 0; i < 60; i++) phase = gaitPhase(phase, 2, 1 / 60);
  assert.ok(Math.abs(phase - 2 * GAIT_RATE) < 1e-6, `phase ${phase} after 2 m`);
  // and the total phase never grows without bound (long sessions must not lose precision)
  for (let i = 0; i < 5000; i++) phase = gaitPhase(phase, 3.2, 1 / 60);
  assert.ok(phase >= 0 && phase < TAU, 'the phase wraps instead of drifting');
});

test('v1.9.3 walking: standing still, being nudged or fed rubbish does not start a walk cycle', () => {
  for (const speed of [0, 0.1, 0.149, -3, NaN, undefined, null]) {
    assert.equal(gaitPhase(1.2, speed, 1 / 60), 1.2, `speed ${speed} must not advance the phase`);
    assert.equal(gaitAmplitude(speed), 0, `speed ${speed} must not swing the legs`);
    assert.equal(gaitWave(1.2, speed), 0);
  }
  assert.equal(gaitPhase(1.2, 3.2, 0), 1.2, 'a zero-length frame does not move the legs');
  assert.equal(gaitPhase(1.2, 3.2, NaN), 1.2);
  // a rubbish phase restarts from zero (and then advances normally) instead of poisoning the rig with NaN
  assert.ok(Math.abs(gaitPhase(NaN, 3.2, 1 / 60) - 3.2 * GAIT_RATE / 60) < 1e-9);
});

test('v1.9.3 walking: the leg swing eases in over the first metre per second', () => {
  assert.equal(gaitAmplitude(GAIT_MIN_SPEED), GAIT_MIN_SPEED / GAIT_SOFT_SPEED);
  assert.equal(gaitAmplitude(GAIT_SOFT_SPEED / 2), 0.5);
  assert.equal(gaitAmplitude(GAIT_SOFT_SPEED), 1);
  assert.equal(gaitAmplitude(30), 1, 'a sliding bot (2.4x) clamps to a normal swing, not a windmill');
  // and the wave is the sine of the phase scaled by that amplitude
  assert.ok(Math.abs(gaitWave(Math.PI / 2, 3.2, GAIT_SWING) - GAIT_SWING) < 1e-12);
  assert.ok(Math.abs(gaitWave(Math.PI / 2, 0.4, GAIT_SWING) - GAIT_SWING * 0.5) < 1e-12);
});

test('v1.9.3 walking: zombies shamble at their own stride, and late waves step faster', () => {
  // the procedural zombie used to swing at a flat 5.6 rad/s; at the wave-1 speed that must not change
  assert.ok(Math.abs(zombieOmega(ZOMBIE_NOMINAL_SPEED) - 5.6) < 1e-12);
  assert.ok(zombieOmega(3.8) > 6.4, 'a wave-10 zombie at 3.8 m/s must step faster, not slide');
  assert.ok(zombieOmega(1.3) < 3, 'and a slowed zombie must shuffle');
  assert.equal(zombiePhase(2, 0, 1 / 60), 2, 'a standing zombie does not shamble');
  let phase = 0;
  for (let i = 0; i < 60; i++) phase = zombiePhase(phase, ZOMBIE_NOMINAL_SPEED, 1 / 60);
  assert.ok(Math.abs(phase - 5.6) < 1e-6, `one second at the wave-1 speed is one 5.6 rad cycle (${phase})`);
});

// ── the real rig ─────────────────────────────────────────────────────────────────────────────────

test('v1.9.3 walking: the operator rig strides at the speed it is given, and stands still at zero', async () => {
  const gltf = await loadWithoutImages('public/openstrike/characters/operator.glb');
  const walking = new Operator(gltf);
  const idle = new Operator(gltf);
  // half a second of walking at 1.6 m/s === 0.8 m === 2 rad of phase (the old code ignored speed)
  for (let i = 0; i < 30; i++) walking.pose(1 / 60, true, 1.6);
  assert.ok(Math.abs(walking.phase - 1.6 * 0.5 * GAIT_RATE) < 1e-9, `phase ${walking.phase}`);
  assert.ok(Math.abs(walking.joints.thigh_r.rotation.x - Math.sin(walking.phase) * 0.45) < 1e-9,
    'the thigh angle is the gait wave');
  assert.ok(Math.abs(walking.joints.thigh_l.rotation.x + Math.sin(walking.phase) * 0.45) < 1e-9,
    'the legs stay in opposition');

  for (let i = 0; i < 30; i++) idle.pose(1 / 60, false);
  assert.equal(idle.phase, 0);
  assert.equal(idle.joints.thigh_r.rotation.x, 0, 'an idle bot does not tread air');
  assert.equal(idle.joints.shin_r.rotation.x, 0);

  // the knee offset still tracks the thigh, and nothing turned into NaN
  assert.ok(walking.joints.shin_r.position.toArray().every(Number.isFinite));
  assert.ok(walking.joints.pelvis.position.y !== idle.joints.pelvis.position.y, 'the walk bobs the pelvis');
  // the same amount of time at a strafe walking speed swings the legs less often, not less far
  const strafing = new Operator(gltf);
  for (let i = 0; i < 30; i++) strafing.pose(1 / 60, true, 1.44);
  assert.ok(strafing.phase < walking.phase, 'strafing keeps a slower cadence than a full walk');
});

test('v1.9.3 walking: posing the rig reuses its scratch vectors instead of allocating', async () => {
  const gltf = await loadWithoutImages('public/openstrike/characters/operator.glb');
  const actor = new Operator(gltf);
  const shin = actor.joints.shin_r;
  const offsets = [];
  for (let i = 0; i < 12; i++) {
    actor.pose(1 / 60, true, 3.2);
    offsets.push(shin.position.clone().sub(actor.joints.thigh_r.position).length());
  }
  // the same vector out of the thigh is used every frame, so the offset length is constant
  for (const offset of offsets) assert.ok(Math.abs(offset - offsets[0]) < 1e-9, `offset drifted to ${offset}`);
});

// ── the bots in the world ────────────────────────────────────────────────────────────────────────

test('v1.9.3 walking: bots no longer stand inside each other', () => {
  const manager = makeManager([], 20);
  const a = addBot(manager, 0, 0);
  const b = addBot(manager, 0.1, 0);
  const gap = () => Math.hypot(b.group.position.x - a.group.position.x, b.group.position.z - a.group.position.z);
  assert.ok(gap() < 0.5, 'they start stacked, which is the bug');
  for (let i = 0; i < 40; i++) manager.update(1 / 60, null); // no player: nobody walks, only separation runs
  const target = (a.radius + b.radius) * 0.9;
  assert.ok(gap() > target - 0.02, `bots stayed ${gap().toFixed(2)} m apart, wanted ${target.toFixed(2)}`);
  assert.ok(gap() < target + 0.35, 'and they are not flung across the map');
});

test('v1.9.3 walking: exactly stacked bots split apart instead of staying fused', () => {
  const manager = makeManager([], 20);
  const bots = [addBot(manager, 3, 3), addBot(manager, 3, 3), addBot(manager, 3, 3)];
  for (let i = 0; i < 60; i++) manager.update(1 / 60, null);
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      const p = bots[i].group.position, q = bots[j].group.position;
      assert.ok(Math.hypot(p.x - q.x, p.z - q.z) > 0.7, `bots ${i} and ${j} are still on top of each other`);
    }
  }
});

test('v1.9.3 walking: separation never shoves a bot into a wall or out of the map', () => {
  const wall = { minX: 0.6, maxX: 2, minZ: -6, maxZ: 6, minY: 0, maxY: 3 };
  const manager = makeManager([wall], 6); // bounds 6: the map edge is close by
  const a = addBot(manager, 0.2, 0);
  const b = addBot(manager, 0.35, 0.1);
  for (let i = 0; i < 90; i++) manager.update(1 / 60, null);
  for (const bot of [a, b]) {
    const { x, z } = bot.group.position;
    assert.ok(Math.abs(x) <= 6 - bot.radius + 1e-6, `x ${x} escaped the map`);
    assert.ok(Math.abs(z) <= 6 - bot.radius + 1e-6, `z ${z} escaped the map`);
    const inside = x > wall.minX && x < wall.maxX && z > wall.minZ && z < wall.maxZ;
    assert.equal(inside, false, `bot ended up inside the wall at ${x.toFixed(2)},${z.toFixed(2)}`);
  }
});

test('v1.9.3 walking: being shoved apart does not make the legs walk', () => {
  const manager = makeManager([], 20);
  const a = addBot(manager, 0, 0);
  const b = addBot(manager, 0.05, 0);
  manager.update(1 / 60, null);          // separation shoves them
  manager.update(1 / 60, null);          // the frame that measures it
  assert.ok(a.actualMoveSpeed < 0.2, `a shove read as ${a.actualMoveSpeed.toFixed(2)} m/s of walking`);
  assert.ok(b.actualMoveSpeed < 0.2);
  assert.ok(Math.abs(a.gaitPhase || 0) < 1e-6, 'the legs stayed still');
  assert.equal(a.botLegL.rotation.x, 0);
});

test('v1.9.3 walking: the legs pump at the distance the bot really walked', () => {
  const manager = makeManager([], 40);
  const bot = addBot(manager, 0, 0);
  // beyond the training bot's 22 m shooting range, so it has to walk instead of standing and firing
  const player = stubPlayer(0, 30);
  const start = bot.group.position.clone();
  for (let i = 0; i < 60; i++) manager.update(1 / 60, player);
  const walked = Math.hypot(bot.group.position.x - start.x, bot.group.position.z - start.z);
  assert.ok(walked > 2, `the bot barely moved (${walked.toFixed(2)} m)`);
  const expected = wrap(walked * GAIT_RATE);
  const error = Math.min(Math.abs(bot.gaitPhase - expected), TAU - Math.abs(bot.gaitPhase - expected));
  assert.ok(error < 0.15, `leg phase ${bot.gaitPhase.toFixed(2)} does not match ${walked.toFixed(2)} m walked`);
  assert.ok(Math.abs(bot.botLegL.rotation.x) <= GAIT_SWING + 1e-9, 'the swing stays inside the old range');
  assert.ok(Math.abs(bot.botLegL.rotation.x + bot.botLegR.rotation.x) < 1e-12, 'the legs stay in opposition');
});

test('v1.9.3 walking: a bot that cannot move does not run in place', () => {
  // v1.9.9: a single wall no longer leaves the bot grinding into it — momentum plus the held
  // avoidance side walks it around the obstacle (that is the point of this version, and the next
  // test owns it). This one keeps the original invariant with a bot that truly has nowhere to go:
  // four walls in a 1.4 m cell.
  const cell = [
    { minX: -1.6, maxX: 1.6, minZ: 0.8, maxZ: 1.2, minY: 0, maxY: 3 },
    { minX: -1.6, maxX: 1.6, minZ: -1.2, maxZ: -0.8, minY: 0, maxY: 3 },
    { minX: 0.8, maxX: 1.2, minZ: -1.6, maxZ: 1.6, minY: 0, maxY: 3 },
    { minX: -1.2, maxX: -0.8, minZ: -1.6, maxZ: 1.6, minY: 0, maxY: 3 },
  ];
  const manager = makeManager(cell, 30);
  const bot = addBot(manager, 0, 0);
  const player = stubPlayer(0, 8);
  for (let i = 0; i < 120; i++) manager.update(1 / 60, player); // walk into the box and settle
  const phase = bot.gaitPhase || 0;
  const leg = bot.botLegL.rotation.x;
  for (let i = 0; i < 30; i++) manager.update(1 / 60, player);
  assert.ok(Math.abs(bot.group.position.x) < 0.8 && Math.abs(bot.group.position.z) < 0.8, 'the bot is inside its cell');
  assert.ok(bot.actualMoveSpeed < 0.3, `a blocked bot measured ${bot.actualMoveSpeed.toFixed(2)} m/s`);
  assert.ok(Math.abs((bot.gaitPhase || 0) - phase) < 1e-6, 'the legs froze with the body');
  assert.equal(leg.toFixed(6), bot.botLegL.rotation.x.toFixed(6));
});

test('v1.9.9 walking: a wall in the way is walked around instead of ground into', () => {
  // the v1.9.3 behaviour: probe the seven directions, take the best, and if the best is "into the
  // wall" the bot stood there pressed against it. With momentum the body commits to a side, and the
  // held side is what carries it past the edge.
  const wall = { minX: -3, maxX: 3, minZ: 1.2, maxZ: 1.8, minY: 0, maxY: 3 };
  const manager = makeManager([wall], 30);
  const bot = addBot(manager, 0, 0);
  const player = stubPlayer(0, 8);
  let inside = 0;
  for (let i = 0; i < 300; i++) {
    manager.update(1 / 60, player);
    const { x, z } = bot.group.position;
    if (x > wall.minX && x < wall.maxX && z > wall.minZ && z < wall.maxZ) inside++;
  }
  const distance = Math.hypot(bot.group.position.x, bot.group.position.z - 8);
  assert.equal(inside, 0, 'the bot never stood inside the wall');
  assert.ok(Math.abs(bot.group.position.x) > 3.1 || bot.group.position.z > 1.8,
    `the bot is still stuck in front of the wall at ${bot.group.position.x.toFixed(2)},${bot.group.position.z.toFixed(2)}`);
  assert.ok(distance < 12, `the bot did not reach a firing position (${distance.toFixed(1)} m away)`);
});

test('v1.9.3 walking: the body turns instead of snapping, and gameplay aiming does not wait', () => {
  const manager = makeManager([], 20);
  const bot = addBot(manager, 0, 0);
  const root = bot.fallbackVisual;
  const effective = () => {
    const yaw = bot.group.rotation.y + root.rotation.y;
    return Math.atan2(Math.sin(yaw), Math.cos(yaw));
  };
  const distanceTo = (yaw) => Math.abs(Math.atan2(Math.sin(bot.group.rotation.y - yaw), Math.cos(bot.group.rotation.y - yaw)));
  bot.group.rotation.y = Math.PI;               // the director turned the bot around in one go
  manager.update(1 / 60, null);
  assert.equal(bot.group.rotation.y, Math.PI, 'aiming/facing must be exact on the same frame');
  assert.ok(Math.abs(effective()) > 0.1, 'the visual started turning toward the new facing');
  assert.ok(Math.abs(effective()) < 0.5, 'but it did not snap there in a single frame');
  // the turn is rate limited: 9 rad/s means half a turn needs ~0.35 s
  const perFrame = [];
  for (let i = 0; i < 30; i++) {
    const before = effective();
    manager.update(1 / 60, null);
    const after = effective();
    perFrame.push(Math.abs(Math.atan2(Math.sin(after - before), Math.cos(after - before))));
    if (distanceTo(after) < 1e-9) break;
  }
  assert.ok(perFrame.every(step => step <= 9 / 60 + 1e-6), 'the turn never exceeds 9 rad/s');
  assert.ok(distanceTo(effective()) < 1e-6, 'and it does arrive');
});

test('v1.9.3 walking: a dead or respawned body is not left twisted', () => {
  const manager = makeManager([], 20);
  const bot = addBot(manager, 0, 0);
  bot.group.rotation.y = Math.PI * 0.9;
  manager.update(1 / 60, null);
  assert.ok(Math.abs(bot.fallbackVisual.rotation.y) > 0);
  bot.health = 1;
  bot.takeDamage(10, null);
  assert.equal(bot.fallbackVisual.rotation.y, 0, 'the corpse faces the death direction, not a leftover twist');
  assert.equal(bot.visualYaw, null);
  bot.spawnAt(new THREE.Vector3(2, 0, 2));
  assert.equal(bot.fallbackVisual.rotation.y, 0);
});

test('v1.9.3 walking: the shipped update path runs separation every frame', () => {
  const manager = makeManager([], 20);
  const a = addBot(manager, 0, 0);
  const b = addBot(manager, 0.2, 0);
  let pairs = 0;
  const original = manager.separateBots.bind(manager);
  manager.separateBots = (colliders) => { const n = original(colliders); pairs += n; return n; };
  manager.update(1 / 60, null);
  assert.ok(pairs > 0, 'EnemyManager.update did not ask for separation');
  assert.ok(Math.hypot(b.group.position.x - a.group.position.x, b.group.position.z - a.group.position.z) > 0.2);
});
