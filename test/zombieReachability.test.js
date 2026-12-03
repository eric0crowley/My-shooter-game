import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { MAPS, mapPreview } from '../src/maps/index.js';
import { standSurfaces } from '../src/player/Player.js';
import { EnemyManager, Enemy } from '../src/ai/EnemyManager.js';
import { NavigationGrid } from '../src/ai/Navigation.js';
import { BOT_STEP_UP, boxBlocks } from '../src/core/collision.js';

function pickNearbyOpenSpawn(mgr, cx, cz, targetY, half) {
  let fallback = null;
  let bestLen = Infinity;
  for (let rad = 6; rad <= 14; rad += 2) {
    for (let a = 0; a < 16; a++) {
      const ang = (a * Math.PI) / 8;
      const tx = cx + Math.cos(ang) * rad;
      const tz = cz + Math.sin(ang) * rad;
      if (Math.abs(tx) > half - 1 || Math.abs(tz) > half - 1) continue;
      const c = mgr.navigation.cell({ x: tx, z: tz });
      if (!mgr.navigation.isOpen(c.x, c.z)) continue;
      const cand = mgr.navigation.position(c.x, c.z);
      cand.y = mgr.navigation.heightAt(c.x, c.z);
      const path = mgr.navigation.findPath(cand, { x: cx, z: cz }, targetY);
      let len = 0;
      let prev = cand;
      for (const w of path) { len += Math.hypot(w.x - prev.x, w.z - prev.z); prev = w; }
      if (path.length > 0 && len <= 16) return cand;
      if (len < bestLen) { bestLen = len; fallback = cand; }
    }
  }
  return fallback;
}

for (const m of MAPS) {
  test(`zombie reachability (0.10): every standable surface on ${m.id} is reachable within 8s`, () => {
    const prev = mapPreview(m.id);
    const cols = prev.boxes;
    const half = prev.half;
    const surfs = standSurfaces(cols, half);
    assert.ok(surfs.length > 0, `${m.id} exposes standSurfaces`);
    const mgr = new EnemyManager(new THREE.Scene(), [new THREE.Vector3(0, 0, 0)], cols, half);
    const moveCols = mgr.moveColliders || cols;
    const failures = [];

    for (const s of surfs) {
      const cx = (s.minX + s.maxX) / 2;
      const cz = (s.minZ + s.maxZ) / 2;
      const navTargetY = s.climb ? (s.minY || 0) : s.maxY;
      const sp = pickNearbyOpenSpawn(mgr, cx, cz, navTargetY, half);
      assert.ok(sp, `${m.id} has an open spawn near (${cx.toFixed(1)}, ${cz.toFixed(1)})`);

      const z = new Enemy(new THREE.Scene(), new THREE.Vector3(sp.x, sp.y, sp.z), mgr, 'zombie', {
        speed: 3.0,
        health: 100,
        detectRange: 80,
      });
      const player = {
        alive: true,
        camera: { position: new THREE.Vector3(cx, s.maxY + 1.7, cz) },
        eyeNow: () => 1.7,
        damage() {},
      };

      let reached = false;
      for (let i = 0; i < 60 * 8; i++) {
        z.update(1 / 60, player, moveCols, half);
        const d = Math.hypot(z.group.position.x - cx, z.group.position.z - cz);
        const dy = Math.abs((z.floorY || 0) - s.maxY);
        if (d <= 1.8 && dy < 0.6) { reached = true; break; }
      }
      if (!reached) {
        failures.push(
          `${s.climb ? 'CLIMB' : 'FLOOR'} maxY=${s.maxY.toFixed(2)} ` +
          `[${s.minX.toFixed(1)},${s.maxX.toFixed(1)}]x[${s.minZ.toFixed(1)},${s.maxZ.toFixed(1)}] ` +
          `zAt=(${z.group.position.x.toFixed(1)},${(z.floorY || 0).toFixed(2)},${z.group.position.z.toFixed(1)})`
        );
      }
    }
    assert.deepEqual(failures, [], `${m.id} unreachable surfaces: ${failures.join('; ')}`);
  });
}

test('zombie reachability (0.10): waist-high 0.9m cover blocks ground traversal yet zombies climb it when player stands on top', () => {
  const crate = { minX: -1.5, maxX: 1.5, minZ: -1.5, maxZ: 1.5, minY: 0, maxY: 0.9 };
  const mgr = new EnemyManager(new THREE.Scene(), [new THREE.Vector3(0, 0, 8)], [crate], 20);
  const moveCols = mgr.moveColliders || [crate];
  const swappedCrate = moveCols[0];

  assert.equal(swappedCrate.climb, true);
  assert.equal(swappedCrate.floor, true);
  assert.equal(boxBlocks(swappedCrate, 0, BOT_STEP_UP), true, 'ground bots walk around waist-high cover');
  assert.equal(boxBlocks(swappedCrate, 0.9, BOT_STEP_UP), false, 'once on top, bots walk freely on the crate');

  const z = new Enemy(new THREE.Scene(), new THREE.Vector3(0, 0, 8), mgr, 'zombie', {
    speed: 3.0,
    health: 100,
    detectRange: 44,
  });
  let hits = 0;
  const player = {
    alive: true,
    camera: { position: new THREE.Vector3(0, 0.9 + 1.7, 0) },
    eyeNow: () => 1.7,
    damage() { hits++; },
  };

  for (let i = 0; i < 60 * 6; i++) z.update(1 / 60, player, moveCols, 20);
  assert.ok(Math.abs((z.floorY || 0) - 0.9) < 0.05, `zombie climbed onto 0.9m crate (floorY=${z.floorY})`);
  assert.ok(hits > 0, 'zombie reached and hit player standing on waist-high crate');
});

test('navigation thin-wall edge guard blocks 0.3m walls between open cells without sealing 2m doorways', () => {
  const thinWall = { minX: 1.7, maxX: 2.0, minZ: -10, maxZ: 10, minY: 0, maxY: 3.2 };
  const nav = new NavigationGrid([thinWall], 20, 2, 0.65);
  assert.equal(nav.findPath({ x: 1, z: 0 }, { x: 3, z: 0 }).some(w => Math.abs(w.x - 3) < 0.1 && Math.abs(w.z) < 9), true);
  // Direct edge between cell x=10 (px=1) and x=11 (px=3) at z=0 must be blocked
  const cLeft = nav.cell({ x: 1, z: 0 });
  const cRight = nav.cell({ x: 3, z: 0 });
  assert.equal(nav.canTraverse(cLeft.x, cLeft.z, cRight.x, cRight.z), false);
});
