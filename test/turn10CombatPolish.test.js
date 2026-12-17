import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { ShotEffects, projectBloodToCollider } from '../src/player/ShotEffects.js';
import { solveTppRifleAim } from '../src/player/ThirdPerson.js';
import { KillFx } from '../src/combat/KillFx.js';

test('projectBloodToCollider projects behind victim onto vertical cover while skipping ground slabs', () => {
  const floor = { minX: -20, maxX: 20, minZ: -20, maxZ: 20, minY: -0.2, maxY: 0, floor: true };
  const wall = { minX: -4, maxX: 4, minZ: -6, maxZ: -5, minY: 0, maxY: 3.0 };
  const hitPoint = { x: 0, y: 1.35, z: -3.5 };
  const shotDir = { x: 0, y: 0, z: -1 };

  const res = projectBloodToCollider(hitPoint, shotDir, [floor, wall], 3.6);
  assert.ok(res, 'Expected wall hit behind victim');
  assert.deepEqual(res.normal, { x: 0, y: 0, z: 1 });
  assert.ok(Math.abs(res.distance - 1.5) < 0.02, `Expected 1.5m distance to wall, got ${res.distance}`);
  assert.ok(res.point.z > -5.0 && res.point.z < -4.97, 'Wall blood decal must sit slightly off surface along +Z normal');

  const noWall = projectBloodToCollider(hitPoint, { x: 0, y: 0, z: 1 }, [floor, wall], 3.6);
  assert.equal(noWall, null);
});

test('ShotEffects.bloodHit stamps wall blood decals when gore=full and skips decals when gore!=full', () => {
  const scene = new THREE.Scene();
  const fx = new ShotEffects(scene);
  const stamps = [];
  fx.impactPool = {
    stampDecal(point, normal, elapsed, cell, scale) {
      stamps.push({ point: { ...point }, normal: { ...normal }, cell, scale });
    },
    update() {},
    clear() {},
    dispose() {},
  };
  const wall = { minX: -3, maxX: 3, minZ: -5, maxZ: -4.2, minY: 0, maxY: 3 };

  fx.bloodHit(
    { x: 0, y: 1.4, z: -2.8 },
    { x: 0, y: 0, z: -1 },
    { gore: 'full', headshot: true, kill: true, floorY: 0, colliders: [wall] },
  );
  // 1 wall decal + 2 floor decals (primary + trailing streak) = 3 crimson decals (cell 0).
  assert.equal(stamps.length, 3);
  assert.ok(stamps.every((s) => s.cell === 0), 'All blood decals must use crimson atlas cell 0');
  assert.deepEqual(stamps[0].normal, { x: 0, y: 0, z: 1 });

  stamps.length = 0;
  fx.bloodHit(
    { x: 0, y: 1.4, z: -2.8 },
    { x: 0, y: 0, z: -1 },
    { gore: 'reduced', headshot: true, kill: true, floorY: 0, colliders: [wall] },
  );
  assert.equal(stamps.length, 0, 'Reduced gore must not stamp blood decals');
  fx.dispose();
});

test('solveTppRifleAim converges TPP rifle barrel toward crosshair aimTarget and respects clamp & safe fallback', () => {
  // Looking straight down -Z (yaw=0, pitch=0); target dead-ahead at 4m on eye line.
  // Right-shoulder pivot sits at (+0.16, -0.28, 0), so barrel must angle slightly left (+yaw) and up (+pitch).
  const solved = solveTppRifleAim({
    eyePos: { x: 0, y: 1.7, z: 0 },
    yaw: 0,
    pitch: 0,
    aimTarget: { x: 0, y: 1.7, z: -4 },
    aiming: true,
  });
  assert.ok(solved.yaw > 0.03 && solved.yaw < 0.08, `Expected inward +yaw convergence, got ${solved.yaw}`);
  assert.ok(solved.pitch > 0.05 && solved.pitch < 0.12, `Expected upward +pitch convergence, got ${solved.pitch}`);

  // When not aiming, or target is within 1.25m, leave raw yaw/pitch untouched.
  const hip = solveTppRifleAim({ eyePos: { x: 0, y: 1.7, z: 0 }, yaw: 0.4, pitch: -0.1, aimTarget: { x: 0, y: 1.7, z: -4 }, aiming: false });
  assert.deepEqual(hip, { yaw: 0.4, pitch: -0.1 });
  const pointBlank = solveTppRifleAim({ eyePos: { x: 0, y: 1.7, z: 0 }, yaw: 0.4, pitch: -0.1, aimTarget: { x: 0, y: 1.7, z: -0.8 }, aiming: true });
  assert.deepEqual(pointBlank, { yaw: 0.4, pitch: -0.1 });

  const frameLoopSrc = fs.readFileSync(new URL('../src/match/FrameLoop.js', import.meta.url), 'utf8');
  const binderSrc = fs.readFileSync(new URL('../src/match/CombatFeedbackBinder.js', import.meta.url), 'utf8');
  assert.match(frameLoopSrc, /aimTarget:\s*playerAim\?\.lastSolution\?\.target\s*\|\|\s*null/);
  assert.match(binderSrc, /colliders:\s*world\?\.colliders/);
});

test('KillFx exposes high-visibility radial particle burst and rich emissive materials', () => {
  const scene = new THREE.Scene();
  const fx = new KillFx(scene);
  assert.ok(fx.points.material.size >= 0.35, `Expected legible KillFx particle size >= 0.35, got ${fx.points.material.size}`);
  assert.ok(fx.materials.gold.emissiveIntensity >= 0.6);

  const group = new THREE.Group();
  group.position.set(1, 0, -5);
  fx.play({ group, deathRemaining: 1.5 }, 'gold', 1.7);
  fx.update(0.016, 1.0);
  assert.equal(fx.points.visible, true);
  assert.ok(fx.parts.some((p) => p.life >= 0.8), 'Expected boosted KillFx particle lifetime >= 0.8s');
  fx.dispose();
});
