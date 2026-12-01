import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AIM_ASSIST, pickAssistTarget, assistSlowdown, assistPull, assistSnap, AutoFire, gyroDelta, anglesTo, wrapAngle } from '../src/player/AimAssist.js';
import { stepGrenade, GRENADE } from '../src/combat/Explosives.js';
import { EnemyManager } from '../src/ai/EnemyManager.js';
import { normalizeSettings } from '../src/core/Settings.js';

const eye = { x: 0, y: 1.7, z: 0 };
// Looking down -Z (yaw 0) and level.
const ahead = (dist, side = 0) => ({ x: side, y: 0, z: -dist });

test('v1.7 aim assist: picks the enemy under the crosshair, ignores far-off / hidden ones', () => {
  const p = pickAssistTarget({ eye, yaw: 0, pitch: Math.atan2(1.25 - 1.7, 10), targets: [ahead(10)] });
  assert.ok(p, 'target straight ahead is picked');
  assert.equal(p.onTarget, true);
  assert.equal(pickAssistTarget({ eye, yaw: 0, pitch: 0, targets: [ahead(10, 6)] }), null, '31° off is outside the cone');
  assert.equal(pickAssistTarget({ eye, yaw: 0, pitch: 0, targets: [ahead(10)], los: () => false }), null, 'no help through walls');
  assert.equal(pickAssistTarget({ eye, yaw: 0, pitch: 0, targets: [ahead(80)] }), null, 'beyond max range');
  assert.equal(pickAssistTarget({ eye, yaw: 0, pitch: 0, targets: [ahead(30)], range: 20 }), null, 'beyond weapon range');
  // Simple fire: anywhere on the body counts (legs / head), beside it does not.
  assert.equal(pickAssistTarget({ eye, yaw: 0, pitch: Math.atan2(.5 - 1.7, 10), targets: [ahead(10)] }).onTarget, true, 'legs');
  assert.equal(pickAssistTarget({ eye, yaw: 0, pitch: Math.atan2(1.7 - 1.7, 10), targets: [ahead(10)] }).onTarget, true, 'head');
  assert.equal(pickAssistTarget({ eye, yaw: 0, pitch: -0.04, targets: [ahead(10, .6)] }).onTarget, false, 'beside the shoulder');
  // Of two candidates the one nearer the crosshair wins.
  const two = pickAssistTarget({ eye, yaw: 0, pitch: -0.04, targets: [ahead(12, .7), ahead(12, .05)] });
  assert.equal(two.target.x, .05);
  // ADS widens the cone.
  const edge = [ahead(10, 1.05)];
  assert.equal(pickAssistTarget({ eye, yaw: 0, pitch: -0.04, targets: edge, ads: 0 }), null);
  assert.ok(pickAssistTarget({ eye, yaw: 0, pitch: -0.04, targets: edge, ads: 1 }));
});

test('v1.7 aim assist: slowdown near targets, pull only while aiming, ADS snap', () => {
  const pick = pickAssistTarget({ eye, yaw: 0.05, pitch: -0.04, targets: [ahead(10)] });
  assert.ok(pick);
  assert.equal(assistSlowdown(null), 1);
  const hip = assistSlowdown(pick, 0), ads = assistSlowdown(pick, 1);
  assert.ok(hip < 1 && ads < hip, `hip ${hip} ads ${ads}`);
  assert.deepEqual(assistPull(pick, 1 / 60, { active: false }), { yaw: 0, pitch: 0 }, 'idle → no aimbot');
  const d = assistPull(pick, 1 / 60, { active: true, ads: 1 });
  assert.ok(Math.sign(d.yaw) === Math.sign(pick.yawErr) && Math.abs(d.yaw) > 0, 'turns toward the target');
  assert.ok(Math.hypot(d.yaw, d.pitch) <= AIM_ASSIST.maxPullRate / 60 + 1e-9, 'capped rate');
  const s = assistSnap(pick);
  assert.ok(Math.abs(s.yaw - pick.yawErr * AIM_ASSIST.snapFraction) < 1e-9);
  // After the snap the error is smaller.
  const after = pickAssistTarget({ eye, yaw: 0.05 + s.yaw, pitch: -0.04 + s.pitch, targets: [ahead(10)] });
  assert.ok(after.angle < pick.angle);
  assert.ok(Math.abs(wrapAngle(Math.PI * 3) - Math.PI) < 1e-9 || Math.abs(wrapAngle(Math.PI * 3) + Math.PI) < 1e-9);
  assert.ok(Math.abs(anglesTo(eye, { x: -1, y: 1.7, z: 0 }).yaw - Math.PI / 2) < 1e-9, 'yaw +90° looks to -X (three.js)');
});

test('v1.7 auto fire: delay on target, short release, blocked and scope rules', () => {
  const a = new AutoFire({ delay: .1, release: .12 });
  assert.equal(a.update(.05, true), false);
  assert.equal(a.update(.06, true), true, 'fires after the delay');
  assert.equal(a.update(.05, false), true, 'keeps firing through a brief miss');
  assert.equal(a.update(.1, false), false, 'stops after the release time');
  a.reset();
  a.update(.2, true);
  assert.equal(a.update(.01, true, { blocked: true }), false, 'reloading / sprinting stops at once');
  a.reset();
  assert.equal(a.update(.2, true, { scoped: true, scopedReady: false }), false, 'sniper waits for the scope');
  assert.equal(a.update(.2, true, { scoped: true, scopedReady: true }), true);
});

test('v1.7 gyro: landscape rotation rates map to yaw / pitch with the right signs', () => {
  // Landscape-primary (90°): turning the phone left = +beta → yaw left (+), tilting the top away = -gamma → look up (+).
  const l = gyroDelta({ beta: 90, gamma: -45 }, 1, 90, 1);
  assert.ok(Math.abs(l.yaw - Math.PI / 2) < 1e-9 && Math.abs(l.pitch - Math.PI / 4) < 1e-9);
  const r = gyroDelta({ beta: 90, gamma: -45 }, 1, 270, 1);
  assert.ok(Math.abs(r.yaw + Math.PI / 2) < 1e-9 && Math.abs(r.pitch + Math.PI / 4) < 1e-9, 'flipped landscape inverts');
  const half = gyroDelta({ beta: 90, gamma: 0 }, .5, 90, .5);
  assert.ok(Math.abs(half.yaw - Math.PI / 8) < 1e-9, 'scaled by dt and sensitivity');
  assert.deepEqual(gyroDelta(null, .016), { yaw: 0, pitch: 0 });
});

test('v1.7 grenades: settle on container roofs, pass under decks, bounce off ceilings', () => {
  const container = { minX: -1.2, maxX: 1.2, minZ: -3, maxZ: 3, minY: 0, maxY: 2.56 };
  const g = { pos: { x: 0, y: 4, z: 0 }, vel: { x: .5, y: 0, z: 0 } };
  for (let i = 0; i < 400 && !g.resting; i++) stepGrenade(g, 1 / 60, [container], 60);
  assert.equal(g.resting, true, 'comes to rest on the roof');
  assert.ok(Math.abs(g.pos.y - (2.56 + GRENADE.size)) < 1e-6, `rests on top (y ${g.pos.y})`);
  // Flying under a deck that starts 3 m up is not blocked (it used to hit an invisible wall).
  const deck = { minX: -5, maxX: 5, minZ: -1, maxZ: 1, minY: 3, maxY: 3.3 };
  const u = { pos: { x: 0, y: 1.6, z: 4 }, vel: { x: 0, y: 0, z: -12 } }; // thrown flat at chest height
  for (let i = 0; i < 90; i++) stepGrenade(u, 1 / 60, [deck], 60);
  assert.ok(u.pos.z < -1.5, `passed under the deck (z ${u.pos.z})`);
  // Thrown up into the deck from below → bounces back down.
  const c = { pos: { x: 0, y: 2.5, z: 0 }, vel: { x: 0, y: 8, z: 0 } };
  let maxY = 0;
  for (let i = 0; i < 60; i++) { stepGrenade(c, 1 / 60, [deck], 60); maxY = Math.max(maxY, c.pos.y); }
  assert.ok(maxY <= 3 - GRENADE.size + 1e-6, `never enters the deck (max ${maxY})`);
});

test('v1.7 zombies follow the player onto a container (no safe roof)', () => {
  const container = { minX: -1.2, maxX: 1.2, minZ: -3, maxZ: 3, minY: 0, maxY: 2.56 };
  const crate = { minX: 6, maxX: 7, minZ: 6, maxZ: 7, minY: 0, maxY: 1 }; // waist-high cover stays solid for bots
  const mgr = new EnemyManager(new THREE.Scene(), [new THREE.Vector3(5, 0, 0)], [container, crate], 30);
  assert.equal(mgr.climbable, true);
  assert.equal(mgr.climbSurfaces.length, 1, 'only ledges above the bot step height');
  mgr.start('zombie');
  mgr.spawnZombie({ camera: { position: new THREE.Vector3(0, 4.26, 0) } });
  const z = mgr.enemies[0];
  z.group.position.set(5, 0, 0); z.floorY = 0;
  const player = { alive: true, camera: { position: new THREE.Vector3(0, 2.56 + 1.7, 0) }, eyeNow: () => 1.7, damage() {} };
  let climbed = false;
  for (let i = 0; i < 60 * 12 && !(z.floorY > 2); i++) { mgr.update(1 / 60, player); if (z.climb?.up) climbed = true; mgr.waveQueue = 0; }
  assert.equal(climbed, true, 'used the ledge climb');
  assert.ok(Math.abs(z.floorY - 2.56) < 1e-6, `stands on the roof (floorY ${z.floorY})`);
  assert.ok(z.group.position.x > container.minX && z.group.position.x < container.maxX);
  // Player drops back down → the zombie walks off the edge with a short fall.
  player.camera.position.set(6, 1.7, -6);
  let fell = false;
  for (let i = 0; i < 60 * 12 && z.floorY > 0; i++) { mgr.update(1 / 60, player); if (z.climb && !z.climb.up) fell = true; mgr.waveQueue = 0; }
  assert.equal(fell, true);
  assert.equal(z.floorY, 0);
});

test('v1.7 settings: aim assist on, manual fire, gyro off by default; values clamp', () => {
  const d = normalizeSettings({});
  assert.equal(d.aimAssist, true); assert.equal(d.fireMode, 'manual'); assert.equal(d.gyro, 'off'); assert.equal(d.gyroSensitivity, 1);
  const s = normalizeSettings({ aimAssist: false, fireMode: 'auto', gyro: 'ads', gyroSensitivity: 9 });
  assert.equal(s.aimAssist, false); assert.equal(s.fireMode, 'auto'); assert.equal(s.gyro, 'ads'); assert.equal(s.gyroSensitivity, 3);
  assert.equal(normalizeSettings({ gyro: 'sideways', fireMode: 'x' }).gyro, 'off');
});
