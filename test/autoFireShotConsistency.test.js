import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Enemy } from '../src/ai/EnemyManager.js';
import { Weapon, WEAPONS } from '../src/player/Weapon.js';
import { AutoFire, pickAssistTarget } from '../src/player/AimAssist.js';
import { segmentBoxEntry } from '../src/core/collision.js';

function scenario(colliders = []) {
  const camera = new THREE.PerspectiveCamera(); camera.position.set(0, 1.7, 0); camera.rotation.order = 'YXZ';
  const scene = new THREE.Scene(); const manager = { useDetailedBots: false, useRealZombies: false, useStylizedZombies: false };
  const enemy = new Enemy(scene, new THREE.Vector3(0, 0, -10), manager, 'bot');
  let damage = 0, impacts = 0; enemy.takeDamage = n => { damage += n; };
  const w = Object.create(Weapon.prototype);
  Object.assign(w, { camera, view: new THREE.Group(), weapons: [{ ...WEAPONS[0], ammo: 10, cooldown: 0, spread: 0, range: 30 }], index: 0,
    colliders, getEnemyMeshes: () => [enemy.group], raycaster: new THREE.Raycaster(), ensureFx() {}, onImpact() { impacts++; } });
  const eye = camera.position; const p = enemy.group.position;
  const pick = pickAssistTarget({ eye, yaw: 0, pitch: 0, targets: [{ x: p.x, y: p.y, z: p.z, chest: 1.25 }],
    los: (from, to) => colliders.every(b => segmentBoxEntry(from, to, b) === null) });
  const machine = new AutoFire();
  const want = machine.update(.11, !!pick?.onTarget);
  if (want) w.setTrigger(true);
  return { pick, want, damage, impacts };
}

test('baseline: auto-fire body approximation can fire into cover despite clear chest LOS', () => {
  // Chest ray slopes below this obstacle, but level crosshair/actual bullet hits it.
  const box = { minX: -1, maxX: 1, minY: 1.6, maxY: 1.9, minZ: -8.1, maxZ: -7.9 };
  const r = scenario([box]);
  assert.equal(r.pick?.onTarget, true); assert.equal(r.want, true);
  assert.equal(r.damage, 0); assert.equal(r.impacts, 1);
});

test('baseline: with no cover the same real enemy receives the nominal shot', () => {
  const r = scenario();
  assert.equal(r.pick?.onTarget, true); assert.equal(r.want, true);
  assert.ok(r.damage > 0); assert.equal(r.impacts, 0);
});
