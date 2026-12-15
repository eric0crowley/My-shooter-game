import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createPatinaTexture, applyTriplanarPatina, createPatinaBank } from '../src/render/PatinaShader.js';
import { createDecalAndSparkPool } from '../src/render/ImpactDecalPool.js';
import { createPupilTexture, createPupilFlashlight } from '../src/render/PupilFlashlight.js';
import { createProceduralSynth } from '../src/audio/ProceduralSynth.js';
import { ShotEffects } from '../src/player/ShotEffects.js';
import { attachWorldDisposer } from '../src/world/WorldDispose.js';

test('PatinaShader: procedural 256x256 DataTexture, chained compile hook, and disposal', () => {
  const tex = createPatinaTexture(256);
  assert.equal(tex.image.width, 256);
  assert.equal(tex.image.height, 256);
  assert.equal(tex.image.data.length, 256 * 256 * 4);
  tex.dispose();

  const bank = createPatinaBank();
  let priorHookCalled = false;
  const mat = new THREE.MeshStandardMaterial({ color: 0x998877, roughness: 0.9 });
  mat.customProgramCacheKey = () => 'custom_base';
  mat.onBeforeCompile = () => { priorHookCalled = true; };

  bank.apply(mat, { mode: 'stone', wetFloor: true, strength: 0.5 });
  assert.ok(mat.customProgramCacheKey().startsWith('custom_base|rof_patina_stone_w'));

  const shader = {
    uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.standard.uniforms),
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  mat.onBeforeCompile(shader, null);
  assert.equal(priorHookCalled, true);
  assert.ok(shader.uniforms.uPatina?.value === bank.texture);
  assert.ok(shader.vertexShader.includes('vPatinaPos'));
  assert.ok(shader.fragmentShader.includes('triW'));

  bank.update(0.25);
  assert.equal(bank.sharedTime.value, 0.25);
  assert.equal(bank.setStrength(0), 0);
  assert.equal(bank.setStrength(2.4), 2.4);
  assert.equal(shader.uniforms.uPatinaStrength?.value, 2.4);

  const world = attachWorldDisposer({ patina: bank }, new THREE.Scene(), []);
  world.dispose();
  assert.equal(world.disposed, true);
  mat.dispose();
});

test('ImpactDecalPool: 48-slot decal ring buffer, 64-slot spark physics, ShotEffects wiring, and dispose', () => {
  const scene = new THREE.Scene();
  const pool = createDecalAndSparkPool(scene);
  assert.equal(pool.MAX_DECALS, 48);
  assert.equal(pool.MAX_SPARKS, 64);

  for (let i = 0; i < 60; i++) {
    pool.stampDecal({ x: i * 0.2, y: 1, z: 0 }, { x: 0, y: 1, z: 0 }, i * 0.1, i % 2);
  }
  assert.equal(pool.decalMesh.count, 48);

  pool.spawnSparks({ x: 0, y: 0.4, z: 0 }, { x: 0, y: 1, z: 0 }, 12);
  pool.update(0.016, 6.0);
  assert.equal(pool.sparkMesh.count, 12);

  pool.update(1.0, 7.0);
  assert.equal(pool.sparkMesh.count, 0);

  pool.clear();
  assert.equal(pool.decalMesh.count, 0);
  pool.dispose();
  assert.equal(scene.children.length, 0);

  const se = new ShotEffects(scene);
  se.impact({ x: 1, y: 1, z: 1 }, { x: 0, y: 1, z: 0 }, 'metal');
  se.bloodHit({ x: 2, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }, { gore: 'full', kill: true, floorY: 0 });
  se.update(0.016);
  assert.ok(se.impactPool.decalMesh.count >= 2);
  se.dispose();
  assert.equal(scene.children.length, 0);
});

test('PupilFlashlight: 256x256 collimator texture, toggle, shadow quality, update, and dispose', () => {
  const tex = createPupilTexture(256);
  assert.equal(tex.image.width, 256);
  assert.equal(tex.image.data.length, 256 * 256 * 4);
  tex.dispose();

  const scene = new THREE.Scene();
  const fl = createPupilFlashlight(scene, { enabled: false, shadowsOn: false, mapRes: 512 });
  assert.equal(fl.enabled, false);
  assert.equal(fl.spot.visible, false);
  assert.equal(fl.cone.visible, false);

  assert.equal(fl.toggle(), true);
  assert.equal(fl.spot.visible, true);
  assert.equal(fl.cone.visible, true);

  fl.setShadowQuality(true, 1024);
  assert.equal(fl.spot.castShadow, true);
  assert.equal(fl.spot.shadow.mapSize.x, 1024);

  const cam = new THREE.PerspectiveCamera(75, 1.6, 0.1, 100);
  cam.position.set(10, 2, -5);
  cam.updateMatrixWorld();
  fl.update(cam, 0.9);
  assert.ok(fl.spot.position.distanceTo(cam.position) < 0.5);

  fl.dispose();
  assert.equal(scene.children.length, 0);
});

test('ProceduralSynth: safe headless lifecycle, mute toggle, occlusion update, and dispose', () => {
  const synth = createProceduralSynth();
  assert.equal(synth.isMuted, false);
  assert.equal(synth.toggleMute(), true);
  assert.equal(synth.toggleMute(false), false);
  assert.doesNotThrow(() => {
    synth.playStep(true);
    synth.playArcZap();
    synth.playDoor(true);
    synth.playClick();
    synth.playDistantShot(0.6);
    synth.playReloadClick('bolt');
    synth.playZombieFoley('walker', 0.5);
    synth.update(1.5, 0.5, 0.8, 0.5);
    synth.dispose();
  });
});

test('PatinaShader: ignores non-standard materials safely', () => {
  const basic = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const tex = createPatinaTexture(64);
  assert.equal(applyTriplanarPatina(basic, tex), basic);
  basic.dispose();
  tex.dispose();
});
