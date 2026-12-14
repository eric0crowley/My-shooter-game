import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

import { SelectiveGlow, GLOW_LAYER, markSelectiveGlow } from '../src/render/SelectiveGlow.js';
import { BoxBatch } from '../src/maps/BoxBatch.js';
import { IMPACT_FX } from '../src/combat/Materials.js';
import { WeaponMotionLayer } from '../src/player/WeaponMotionLayer.js';
import { KillcamRingBuffer, KILLCAM_SLOTS } from '../src/combat/Killcam.js';
import { KillcamReplayController } from '../src/ui/KillcamReplay.js';
import { coverPeekPoint } from '../src/ai/BotTactics.js';
import { SoundEffects } from '../src/audio/SoundEffects.js';
import { resolveFppBodyPlacement } from '../src/player/OwnerVisibility.js';
import { rifleModeFor, HOLD_WEIGHT } from '../src/player/ThirdPerson.js';

test('Pillar 1: SelectiveGlow tags layer, resizes/disposes cleanly, and BoxBatch trim helpers stay zero-allocation', () => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  markSelectiveGlow(mesh);
  assert.equal(mesh.layers.isEnabled(GLOW_LAYER), true);

  const glow = new SelectiveGlow({ width: 640, height: 360, enabled: true });
  assert.equal(glow.target.width, 320);
  assert.equal(glow.target.height, 180);
  glow.resize(1280, 720);
  assert.equal(glow.target.width, 640);
  glow.setTier('low');
  assert.equal(glow.enabled, false);
  glow.setTier('high');
  assert.equal(glow.enabled, true);
  glow.dispose();

  const batch = new BoxBatch();
  const mat = new THREE.MeshStandardMaterial();
  batch.addPillarTrim(0, 0, 0, 0.5, 4, 0.5, mat);
  batch.addDoorFrame(2, 0, 0, 1.4, 2.4, 0.4, mat);
  batch.addConduitRun(0, 3, 0, 4, 0.08, 'x', mat);
  batch.addCorniceBand(0, 3.8, 0, 4, 0.2, 0.4, mat);
  assert.ok(batch.count > 0);

  assert.ok(IMPACT_FX.sand && IMPACT_FX.flesh);
});

test('Pillar 2: WeaponMotionLayer tactical sprint ~45deg pose, inspect interruption, and exact view revert', () => {
  const motion = new WeaponMotionLayer();
  const weapon = {
    aimBlend: 0,
    aimHeld: false,
    triggerDown: false,
    inspectT: 1.5,
    current: { reloading: false, cooldown: 0 },
  };
  // Sprint interrupts inspect immediately and raises weapon pose
  for (let i = 0; i < 15; i++) {
    motion.update(0.02, { weapon, yaw: 0.2 + i * 0.02, pitch: 0, sprinting: true, onGround: true, strafe: 0.4 });
  }
  assert.equal(weapon.inspectT, 0);
  assert.ok(motion.tacSprint > 0.7);

  const view = { position: new THREE.Vector3(0.1, -0.2, -0.35), rotation: new THREE.Euler(0.01, -0.02, 0.03) };
  assert.equal(motion.applyToView(view, { aimBlend: 0 }), true);
  assert.ok(view.rotation.x > 0.35, 'tactical sprint pitches barrel up ~45deg');
  assert.equal(motion.revertView(view), true);
  assert.ok(Math.abs(view.position.x - 0.1) < 1e-6);
  assert.ok(Math.abs(view.rotation.x - 0.01) < 1e-6);

  // Slide arm-clipping setback stays greater than crouch/stand
  const eye = { x: 0, y: 1.6, z: 0 };
  const out = { x: 0, y: 0, z: 0 };
  resolveFppBodyPlacement({ eyeNow: eye, yaw: 0, crouchBlend: 1, sliding: true, out });
  assert.ok(out.z >= 0.38 && out.y < eye.y);
  assert.equal(rifleModeFor('slide'), 'slide');
  assert.ok(HOLD_WEIGHT.slide < 0.5);
});

test('Pillar 2: KillcamRingBuffer fixed-memory 20Hz circular ring and replay interpolation', () => {
  const ring = new KillcamRingBuffer();
  assert.equal(ring.capacity, KILLCAM_SLOTS);
  for (let i = 0; i < 100; i++) {
    ring.sample(0.05, {
      time: i * 0.05,
      playerPos: { x: i, y: 1.6, z: 0 },
      killerPos: { x: 0, y: 0, z: 10 },
      weaponId: 'rifle',
    });
  }
  const snap = ring.snapshot();
  assert.equal(snap.length, KILLCAM_SLOTS);
  assert.ok(snap[snap.length - 1].px > snap[0].px);

  let finished = false;
  const kc = new KillcamReplayController();
  const cam = {
    position: new THREE.Vector3(5, 1.6, 5),
    rotation: new THREE.Euler(0, 0, 0),
  };
  assert.equal(kc.start({ frames: snap, camera: cam, onFinish: () => { finished = true; } }), true);
  assert.equal(kc.active, true);
  kc.update(0.5, cam);
  assert.ok(Math.abs(cam.position.z - 10) < 0.05);
  kc.stop(cam);
  assert.equal(kc.active, false);
  assert.equal(finished, true);
  assert.ok(Math.abs(cam.position.x - 5) < 1e-6);
});

test('Pillar 3 & 4: SoundEffects duckMix bounds and BotTactics coverPeekPoint', () => {
  const sfx = new SoundEffects();
  let ducked = null;
  sfx.onDuck = (level, dur) => { ducked = { level, dur }; };
  sfx.duckMix(0.42, 0.32);
  assert.ok(ducked && ducked.level === 0.42 && ducked.dur >= 0.2 && ducked.dur <= 0.4);

  const peekL = coverPeekPoint({ x: 0, z: 0 }, { x: 0, z: 10 }, -1, 0.95);
  const peekR = coverPeekPoint({ x: 0, z: 0 }, { x: 0, z: 10 }, 1, 0.95);
  assert.ok(Math.abs(peekL.x + peekR.x) < 1e-6 && Math.abs(peekR.x) > 0.9);
});

import { TutorialController } from '../src/ui/TutorialMission.js';

test('Phase 2: TutorialController hides WASD hint on touch devices', () => {
  const hintEl = { textContent: '' };
  const el = {
    hidden: true,
    querySelector: (sel) => (sel === '[data-tut-hint]' ? hintEl : { textContent: '', style: {} }),
  };
  const doc = {
    body: { classList: { contains: (c) => c === 'touch-device' } },
    getElementById: (id) => (id === 'tutorial-card' ? el : null),
  };
  const tut = new TutorialController({ document: doc, storage: null, getLang: () => 'fa' });
  tut.start({ mode: 'training', force: true });
  assert.equal(hintEl.textContent.includes('WASD'), false);
  assert.ok(hintEl.textContent.includes('جوی‌استیک'));
});

test('Phase 2: Metro motes are subdued dust (no bright snow) and Skyline uses InstancedMesh', async () => {
  const { buildMap } = await import('../src/maps/index.js');
  const origDoc = globalThis.document;
  const origLoad = THREE.TextureLoader.prototype.load;
  THREE.TextureLoader.prototype.load = () => new THREE.Texture();
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  try {
    const scene = new THREE.Scene();
    const metro = buildMap('metro', scene, { tier: 'high' });
    assert.ok(metro.ambientMotes.points.material.opacity <= 0.12);
    metro.ambientMotes.dispose();
  } finally {
    globalThis.document = origDoc;
    THREE.TextureLoader.prototype.load = origLoad;
  }
  const skylineSrc = readFileSync(new URL('../src/render/Skyline.js', import.meta.url), 'utf8');
  assert.ok(skylineSrc.includes('THREE.InstancedMesh'));
});

test('Phase 2.1: SelectiveGlow disables shadowMap.autoUpdate during glow pass and skips empty glow scenes', async () => {
  const { SelectiveGlow, markSelectiveGlow } = await import('../src/render/SelectiveGlow.js');
  const glow = new SelectiveGlow({ width: 640, height: 360, enabled: true });
  const shadowAutoDuringSceneRender = [];
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  let calls = 0;
  const renderer = {
    autoClear: true,
    shadowMap: { autoUpdate: true },
    getRenderTarget: () => null,
    setRenderTarget: () => {},
    getClearColor: (c) => c,
    getClearAlpha: () => 1,
    setClearColor: () => {},
    clear: () => {},
    render(s) {
      calls++;
      if (s === scene) shadowAutoDuringSceneRender.push(this.shadowMap.autoUpdate);
    },
  };
  glow.render(renderer, scene, camera);
  assert.equal(calls, 0, 'skips glow pass when no GLOW_LAYER mesh is visible');
  const glowMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  markSelectiveGlow(glowMesh);
  scene.add(glowMesh);
  glow.render(renderer, scene, camera);
  assert.deepEqual(shadowAutoDuringSceneRender, [false]);
  assert.equal(renderer.shadowMap.autoUpdate, true);
  glow.dispose();
});

test('Phase 2.2: high-tier shadow-caster budgets stay lean across core maps and multi-mesh props', async () => {
  const { buildMap } = await import('../src/maps/index.js');
  const { batchStaticMeshes } = await import('../src/render/StaticBatcher.js');
  const { withCanvasMock } = await import('../tools/perf-baseline.mjs');
  const { instanceModel } = await import('../src/maps/ModelProps.js');

  for (const [id, maxCasters] of [['yard', 3], ['harbor', 6], ['bazaar', 6], ['metro', 6], ['outpost', 2]]) {
    const scene = new THREE.Scene();
    const world = withCanvasMock(() => buildMap(id, scene, { tier: 'high' }));
    await world.ready;
    batchStaticMeshes(scene);
    let casters = 0;
    scene.traverse((o) => {
      if (o.isMesh && o.visible && o.castShadow) casters++;
    });
    assert.ok(casters <= maxCasters, `${id} static castShadow=${casters} <= ${maxCasters}`);
    for (const p of world.pickups || []) {
      p.mesh.traverse((o) => { if (o.isMesh) assert.equal(o.castShadow, false, `${id} pickup castShadow=false`); });
    }
  }

  // Multi-mesh Sketchfab prop only casts shadow from its 2 largest sub-meshes
  const parent = new THREE.Group();
  const group = new THREE.Group();
  for (const s of [1, 4, 0.3, 2, 0.2]) {
    group.add(new THREE.Mesh(new THREE.BoxGeometry(s, s, s), new THREE.MeshStandardMaterial()));
  }
  const insts = instanceModel(parent, group, [{ x: 0, z: 0 }], { castShadow: true });
  assert.equal(insts.length, 5);
  assert.equal(insts.filter((m) => m.castShadow).length, 2);
});

test('Phase 2.3: instanceAtlasModel packs multi-mesh props when 2D canvas is available', async () => {
  const { instanceAtlasModel } = await import('../src/maps/ModelProps.js');
  const origDoc = globalThis.document;
  const ctxMock = { clearRect: () => {}, fillRect: () => {}, drawImage: () => {}, fillStyle: '#fff' };
  globalThis.document = {
    createElement: (tag) => tag === 'canvas' ? { width: 0, height: 0, getContext: () => ctxMock } : {},
  };
  try {
    const parent = new THREE.Group();
    const model = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xffffff - i * 0x111111 }));
      m.position.x = i;
      model.add(m);
    }
    const insts = instanceAtlasModel(parent, model, [{ x: 0, z: 0 }, { x: 4, z: 0 }], { castShadow: true, name: 'shop-test' });
    assert.equal(insts.length, 1);
    assert.equal(insts[0].count, 2);
    assert.equal(insts[0].castShadow, true);
  } finally {
    globalThis.document = origDoc;
  }
});

test('Phase 2.4: Harbor low-tier merges hanging spreader and unifies yard/ship container instances', async () => {
  const { buildMap } = await import('../src/maps/index.js');
  const { withCanvasMock } = await import('../tools/perf-baseline.mjs');
  const scene = new THREE.Scene();
  const world = withCanvasMock(() => buildMap('harbor', scene, { tier: 'low' }));
  await world.ready;
  let meshes = 0;
  scene.getObjectByName('harbor').traverseVisible((o) => { if (o.isMesh) meshes++; });
  assert.ok(meshes <= 24, `harbor low fallback meshes=${meshes} <= 24`);
});
