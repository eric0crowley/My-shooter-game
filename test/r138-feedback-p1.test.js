import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';

import { buildIsland } from '../src/maps/Island.js';
import { buildQayen } from '../src/maps/Qayen.js';
import { buildAlcatraz } from '../src/maps/Alcatraz.js';
import { BrDrop, BR_DROP } from '../src/modes/battleRoyale/BrDrop.js';
import { Player } from '../src/player/Player.js';
import { WeaponMotionLayer } from '../src/player/WeaponMotionLayer.js';
import { withCanvasMock } from '../tools/perf-baseline.mjs';

function collectReferencedPublicAssets(sourcePath) {
  const src = fs.readFileSync(sourcePath, 'utf8');
  const matches = new Set();
  for (const m of src.matchAll(/['"]((?:assets\/alcatraz|third-party)\/[^'"`]+)['"]/g)) {
    matches.add(m[1]);
  }
  return [...matches];
}

test('2.2 & 3: Island, Qayen, and Alcatraz only reference existing public assets and expose ready/stats', async () => {
  for (const file of ['src/maps/Island.js', 'src/maps/Qayen.js', 'src/maps/Alcatraz.js']) {
    const refs = collectReferencedPublicAssets(file);
    assert.ok(refs.length >= 6, `${file} should reference real assets`);
    for (const rel of refs) {
      assert.equal(fs.existsSync(path.join('public', rel)), true, `Missing referenced asset in ${file}: ${rel}`);
    }
  }

  const { island, qayen, alcatraz, s3 } = withCanvasMock(() => {
    const s1 = new THREE.Scene();
    const island = buildIsland(s1);
    const s2 = new THREE.Scene();
    const qayen = buildQayen(s2);
    const s3 = new THREE.Scene();
    const alcatraz = buildAlcatraz(s3);
    return { island, qayen, alcatraz, s3 };
  });

  assert.ok(island.ready instanceof Promise);
  assert.ok(island.stats?.assets);
  assert.ok(qayen.ready instanceof Promise);
  assert.ok(qayen.stats?.assets);
  await Promise.all([island.ready, qayen.ready, alcatraz.ready]);
  const beacon = s3.getObjectByProperty('type', 'Group');
  assert.ok(beacon);
  alcatraz.update(0.5, new THREE.Vector3(0, 10, 0));
});

test('2.3 & 2.4: BrDrop wingsuit aero-dive, twin jetpack boost, glider rig visuals, and cargo ramp work cleanly', () => {
  const drop = new BrDrop();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  camera.rotation.order = 'YXZ';
  const player = new Player(camera, [], new THREE.Vector3(0, 0, 0));

  drop.ensureVisuals(scene);
  assert.ok(drop.planeMesh, 'planeMesh exists');
  assert.ok(drop.playerGlider, 'playerGlider exists');
  assert.ok(drop.playerGlider.userData.flames?.length === 2, 'twin thruster flames built');

  drop.start({
    bounds: 140,
    pois: [{ name: 'مرکز', x: 0, z: 0, tier: 'S' }],
    spawns: [{ x: 0, z: 0 }],
    squad: false,
    bots: [],
    player,
    random: () => 0.5,
  });

  // Jump from cargo ramp -> freefall with glider
  drop.stepPlayer(0.05, { jump: true }, { player, camera, colliders: [], bounds: 140 });
  assert.equal(drop.playerPhase, 'freefall');

  // Pitch down and dive forward -> glideSpeed builds above 0
  camera.rotation.x = -0.55;
  for (let i = 0; i < 10; i++) {
    drop.stepPlayer(0.05, { forward: true }, { player, camera, colliders: [], bounds: 140 });
  }
  assert.ok(drop.glideSpeed > 2.0, `Expected wingsuit dive glideSpeed > 2, got ${drop.glideSpeed}`);
  assert.equal(drop.playerGlider.visible, true);

  // Engage twin jetpack boost -> fuel decreases, jetpackActive=true, sink drops, flames visible
  const fuelBefore = drop.jetpackFuel;
  const yBeforeBoost = camera.position.y;
  drop.stepPlayer(0.1, { forward: true, jetpack: true }, { player, camera, colliders: [], bounds: 140 });
  assert.equal(drop.jetpackActive, true);
  assert.ok(drop.jetpackFuel < fuelBefore, 'jetpack burns fuel');
  assert.ok(drop.currentSpeed > BR_DROP.freefallHoriz + BR_DROP.jetpackHorizBonus * 0.8, 'jetpack adds horizontal burst');
  assert.ok(yBeforeBoost - camera.position.y < BR_DROP.freefallSink * 0.1, 'jetpack reduces vertical sink');
  assert.equal(drop.playerGlider.userData.flames[0].visible, true);

  const snap = drop.snapshot(camera, []);
  assert.equal(snap.jetpackActive, true);
  assert.ok(snap.jetpackFuel < 100 && snap.jetpackFuel >= 0);
  assert.ok(snap.glideKmh > 60);

  // Open parachute -> wings fold, pack+canopy active, and landing hides glider
  drop.stepPlayer(0.05, { jump: true }, { player, camera, colliders: [], bounds: 140 });
  assert.equal(drop.playerPhase, 'parachute');
  assert.equal(drop.playerChute.visible, true);
  assert.ok(drop.playerGlider.userData.wings.scale.x < 0.5);

  for (let i = 0; i < 400 && drop.playerPhase !== 'landed'; i++) {
    drop.stepPlayer(0.05, { forward: true }, { player, camera, colliders: [], bounds: 140 });
  }
  assert.equal(drop.playerPhase, 'landed');
  assert.equal(drop.playerGlider.visible, false);
  assert.equal(drop.playerChute.visible, false);
  assert.equal(drop.jetpackActive, false);
});

test('2.4 & 2.5: WeaponMotionLayer tightens ADS sight-lock during movement and reverts cleanly', () => {
  const motion = new WeaponMotionLayer();
  const view = new THREE.Group();
  view.position.set(0.1, -0.2, -0.3);
  view.rotation.set(0.02, -0.01, 0.03);

  motion.update(0.016, {
    weapon: { aimBlend: 0.85, triggerDown: false, current: { reloading: false }, inspectT: 0 },
    yaw: 0.2,
    pitch: 0.05,
    sprinting: false,
    onGround: true,
    strafe: 0.5,
    moveSpeed: 5.2,
    velY: 0,
    crouchBlend: 0,
  });
  motion.applyToView(view, { aimBlend: 0.85, reduceMotion: false, weaponId: 'rifle' });
  // By aimBlend >= 0.78, hip rest pose offset is 0 so sight stays locked on center reticle
  assert.ok(Math.abs(view.position.x - 0.1) < 0.015, `ADS sight lock drifted: ${view.position.x}`);
  motion.revertView(view);
  assert.ok(Math.abs(view.position.x - 0.1) < 1e-6);
  assert.ok(Math.abs(view.rotation.z - 0.03) < 1e-6);
});
