import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  explosionDamage, collectExplosionHits, blastReaches, stepGrenade, grenadeLaunch,
  GrenadeSystem, BarrelSystem, GRENADE, BARREL,
} from '../src/combat/Explosives.js';
import { createStamina, updateStamina, resetStamina, STAMINA } from '../src/player/Stamina.js';
import { worldToRadar, relativeBearing, toLocal } from '../src/ui/Radar.js';
import { stepCasing, ShellCasings, SHELL_STYLE } from '../src/player/ShellCasings.js';
import { updatePickups } from '../src/world/Pickups.js';
import { Player } from '../src/player/Player.js';
import { findEnemyFromObject } from '../src/player/Weapon.js';

test('explosion damage: full core, monotonic falloff, zero at and beyond radius', () => {
  assert.equal(explosionDamage(0, 6, 100), 100);
  assert.equal(explosionDamage(1.5, 6, 100), 100);
  let previous = 100;
  for (let d = 1.6; d < 6; d += .4) {
    const v = explosionDamage(d, 6, 100);
    assert.ok(v < previous && v > 0, `d=${d}`);
    previous = v;
  }
  assert.equal(explosionDamage(6, 6, 100), 0);
  assert.equal(explosionDamage(9, 6, 100), 0);
  assert.equal(explosionDamage(-1, 6, 100), 0);
  assert.equal(explosionDamage(1, 0, 100), 0);
});

test('cover blocks the blast; ignoreBlast colliders and dead targets are skipped', () => {
  const wall = { minX: 1, maxX: 2, minZ: -3, maxZ: 3, minY: 0, maxY: 3 };
  const center = { x: 0, y: .2, z: 0 };
  assert.equal(blastReaches(center, { x: 4, y: 1, z: 0 }, [wall]), false);
  assert.equal(blastReaches(center, { x: -4, y: 1, z: 0 }, [wall]), true);
  assert.equal(blastReaches(center, { x: 4, y: 1, z: 0 }, [{ ...wall, ignoreBlast: true }]), true);
  const hits = collectExplosionHits(center, 6, 100, [
    { id: 'behind-wall', position: { x: 4, y: 1, z: 0 } },
    { id: 'open', position: { x: -2, y: 1, z: 0 } },
    { id: 'dead', alive: false, position: { x: 0, y: 1, z: 1 } },
    { id: 'far', position: { x: 0, y: 1, z: -20 } },
  ], [wall]);
  assert.deepEqual(hits.map(h => h.candidate.id), ['open']);
  assert.ok(hits[0].amount > 70 && hits[0].amount < 100, 'outside the full-damage core');
  assert.ok(Math.abs(hits[0].distance - Math.hypot(2, .4)) < 1e-9);
});

test('grenade lob arcs, bounces on the floor with energy loss and comes to rest', () => {
  const g = grenadeLaunch({ x: 0, y: 1.7, z: 0 }, { x: 0, y: 0, z: -1 });
  assert.ok(g.vel.y > 0 && g.vel.z < -10, 'throws forward with lift');
  let bounces = 0, peak = 0;
  for (let i = 0; i < 600 && !g.resting; i++) {
    const { bounced } = stepGrenade(g, 1 / 120, [], 60);
    if (bounced) bounces++;
    peak = Math.max(peak, g.pos.y);
    assert.ok(g.pos.y >= GRENADE.size - 1e-9);
  }
  assert.ok(peak > 1.7, 'rises above throw height');
  assert.ok(bounces >= 1, 'bounced at least once');
  assert.equal(g.resting, true);
  assert.ok(g.pos.z < -8 && g.pos.z > -30, `landed at ${g.pos.z}`);
});

test('grenade reflects off a wall instead of passing through it', () => {
  const wall = { minX: -5, maxX: 5, minZ: -4, maxZ: -3, minY: 0, maxY: 3 };
  const g = { pos: { x: 0, y: 1, z: 0 }, vel: { x: 0, y: 0, z: -12 }, resting: false };
  for (let i = 0; i < 60; i++) stepGrenade(g, 1 / 60, [wall], 60);
  assert.ok(g.pos.z > -3, `stays in front of wall (z=${g.pos.z})`);
  assert.ok(g.vel.z >= 0, 'velocity reversed');
});

test('grenade system: limited count, cooldown, fuse explosion callback and refill cap', () => {
  const scene = new THREE.Scene();
  const events = [];
  const system = new GrenadeSystem(scene, [], 30, (p, o) => events.push({ p, o }));
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 1.7, 0); camera.updateMatrixWorld();
  assert.equal(system.count, GRENADE.startCount);
  assert.equal(system.throwFrom(camera, { x: 0, z: 0 }), true);
  assert.equal(system.throwFrom(camera, { x: 0, z: 0 }), false, 'cooldown blocks spam');
  system.update(GRENADE.cooldown + .01);
  assert.equal(events.length, 0);
  system.update(GRENADE.fuse);
  assert.equal(events.length, 1);
  assert.equal(events[0].o.source, 'grenade');
  assert.equal(system.live.length, 0);
  const before = system.count;
  assert.equal(system.add(10), GRENADE.maxCount - before);
  assert.equal(system.count, GRENADE.maxCount);
  system.reset();
  assert.equal(system.count, GRENADE.startCount);
});

test('barrels: shootable through enemy lookup, fuse, collider removal, chain delay and safe respawn', () => {
  const scene = new THREE.Scene();
  const colliders = [];
  const blasts = [];
  const system = new BarrelSystem(scene, [{ x: 0, z: 0 }, { x: 3, z: 0 }], colliders, (p, o) => blasts.push(o));
  assert.equal(colliders.length, 2);
  const first = system.barrels[0];
  const mesh = system.getMeshes()[0];
  assert.equal(findEnemyFromObject(mesh.children[0]), first, 'hitscan finds barrel via userData.enemy');
  first.takeDamage(BARREL.health - 1);
  assert.equal(first.fuse, -1);
  first.takeDamage(5);
  assert.equal(first.fuse, 0);
  assert.equal(system.getMeshes().length, 1, 'armed barrel stops absorbing bullets');
  system.update(.01);
  assert.equal(blasts.length, 1);
  assert.equal(first.alive, false);
  assert.equal(colliders.includes(first.collider), false);
  const second = system.barrels[1];
  system.blastDamage(second, 999);
  system.update(BARREL.chainDelay / 2);
  assert.equal(blasts.length, 1, 'chain waits for its short delay');
  system.update(BARREL.chainDelay);
  assert.equal(blasts.length, 2);
  system.update(BARREL.respawn + 1, () => true);
  assert.equal(first.alive, false, 'does not respawn on top of an actor');
  system.update(.01, () => false);
  assert.equal(first.alive, true);
  assert.ok(colliders.includes(first.collider));
  system.reset();
  assert.ok(system.barrels.every(b => b.alive && b.health === BARREL.health));
});

test('stamina drains while sprinting, locks when empty and unlocks after recovery', () => {
  const s = createStamina();
  assert.equal(updateStamina(s, .1, { wantsSprint: true, moving: false }), false, 'standing still does not sprint');
  assert.equal(updateStamina(s, .1, { wantsSprint: true, moving: true, blocked: true }), false, 'aiming blocks sprint');
  let t = 0;
  while (updateStamina(s, .1, { wantsSprint: true, moving: true }) && t < 20) t += .1;
  assert.ok(Math.abs(t - 1 / STAMINA.drainPerSecond) < .3, `sprinted ${t}s`);
  assert.equal(s.locked, true);
  assert.equal(updateStamina(s, .1, { wantsSprint: true, moving: true }), false);
  for (let i = 0; i < 30; i++) updateStamina(s, .1, {});
  assert.equal(s.locked, false);
  assert.ok(s.value >= STAMINA.unlockAt);
  resetStamina(s);
  assert.equal(s.value, 1);
});

test('player sprint is faster only when moving forward', () => {
  const run = (input) => {
    const camera = new THREE.PerspectiveCamera(); camera.rotation.order = 'YXZ';
    const p = new Player(camera, [], new THREE.Vector3());
    for (let i = 0; i < 120; i++) p.update(1 / 60, input, 100);
    return Math.hypot(p.vel.x, p.vel.z);
  };
  const walk = run({ forward: true });
  const sprint = run({ forward: true, sprint: true });
  const backSprint = run({ back: true, sprint: true });
  assert.ok(sprint > walk * 1.35, `${sprint} vs ${walk}`);
  assert.ok(Math.abs(backSprint - walk) < .01);
});

test('player damage forwards the attacker position for the hit-direction indicator', () => {
  const p = new Player(new THREE.PerspectiveCamera(), [], new THREE.Vector3());
  let seen = null;
  p.onDamage = (amount, source) => { seen = { amount, source }; };
  p.damage(10, { x: 1, y: 0, z: 2 });
  assert.deepEqual(seen, { amount: 10, source: { x: 1, y: 0, z: 2 } });
});

test('radar and hit direction use the camera-relative frame (forward = up)', () => {
  // yaw 0 looks down -Z
  let q = worldToRadar(0, -10, 0, 20, 60);
  assert.ok(Math.abs(q.x) < 1e-9 && Math.abs(q.y + 30) < 1e-9 && q.inside);
  q = worldToRadar(10, 0, 0, 20, 60);
  assert.ok(Math.abs(q.x - 30) < 1e-9 && Math.abs(q.y) < 1e-9);
  // turned left 90° (yaw +π/2) the player looks down -X: an enemy at -X is ahead
  q = worldToRadar(-10, 0, Math.PI / 2, 20, 60);
  assert.ok(Math.abs(q.x) < 1e-9 && q.y < 0);
  // out-of-range points are pinned inside the rim
  q = worldToRadar(0, -100, 0, 20, 60);
  assert.equal(q.inside, false);
  assert.ok(Math.hypot(q.x, q.y) <= 60);
  const l = toLocal(3, -4, 0);
  assert.deepEqual([l.right, l.forward], [3, 4]);
  const origin = { x: 0, z: 0 };
  assert.ok(Math.abs(relativeBearing(origin, 0, { x: 0, z: -5 })) < 1e-9);
  assert.ok(Math.abs(relativeBearing(origin, 0, { x: 5, z: 0 }) - Math.PI / 2) < 1e-9);
  assert.ok(Math.abs(Math.abs(relativeBearing(origin, 0, { x: 0, z: 5 })) - Math.PI) < 1e-9);
});

test('shell casings fall, bounce a limited number of times and expire', () => {
  const c = { life: 2.4, resting: false, bounces: 0, x: 0, y: 1.5, z: 0, vx: 1, vy: 2, vz: 0, rx: 0, rz: 0, spin: 20 };
  let bounces = 0;
  for (let i = 0; i < 400 && c.life > 0; i++) { c.bounced = false; stepCasing(c, 1 / 120); if (c.bounced) bounces++; }
  assert.ok(bounces >= 1 && bounces <= 2);
  assert.equal(c.resting, true);
  assert.ok(c.y >= 0);
  while (c.life > 0) stepCasing(c, .5);
  assert.equal(stepCasing(c, .1), false);
});

test('ammo crate also tops up grenades, and is consumed when only grenades are low', () => {
  const mesh = new THREE.Group(); mesh.position.set(0, .95, 0);
  const pickup = { type: 'ammo', mesh, active: true, baseY: .95, phase: 0, respawnRemaining: 0, bobTime: 0 };
  const player = { camera: { position: new THREE.Vector3() }, health: 100, maxHealth: 100 };
  const weapon = { weapons: [{ ammo: 30, mag: 30 }], refill() { this.refilled = true; } };
  const grenades = { count: 4, max: 4, add(n) { this.count = Math.min(this.max, this.count + n); } };
  updatePickups([pickup], player, weapon, .1, () => {}, grenades);
  assert.equal(pickup.active, true, 'nothing needed: crate stays');
  grenades.count = 1;
  updatePickups([pickup], player, weapon, .1, () => {}, grenades);
  assert.equal(grenades.count, 2);
  assert.equal(weapon.refilled, undefined, 'full magazines are not touched');
  assert.equal(pickup.active, false);
});

test('ShellCasings uses realistic rifle proportions and disposes mesh resources cleanly', () => {
  assert.ok(SHELL_STYLE.rifle.radius <= 0.0045 && SHELL_STYLE.rifle.length <= 0.04);
  const scene = new THREE.Scene();
  const casings = new ShellCasings(scene, 4);
  assert.equal(casings.mesh.parent, scene);
  const cam = new THREE.PerspectiveCamera();
  cam.position.set(0, 1.6, 0);
  cam.updateMatrixWorld(true);
  casings.eject(cam, 'rifle', { x: 0, z: 0 });
  casings.update(0.016);
  assert.ok(casings.items[0].life > 0);
  casings.dispose();
  assert.equal(casings.mesh.parent, null);
});
