import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { runStaticShaderSmoke, verifyShaderMaterial } from '../tools/shader-smoke.mjs';
import { applyCanopyWind } from '../src/render/CanopyWind.js';
import { addSky, setSkyColors } from '../src/render/Sky.js';
import { ExplosionEffects } from '../src/combat/ExplosionVfx.js';

test('F4: all game ShaderMaterials and onBeforeCompile hooks pass static GLSL expansion and uniform smoke', () => {
  const report = runStaticShaderSmoke();
  assert.ok(report.totalChecked >= 15, `expected >= 15 shader checks, got ${report.totalChecked}`);
  assert.equal(report.failed, 0, `shader smoke failures: ${JSON.stringify(report.failures)}`);
  assert.equal(report.passed, report.totalChecked);
});

test('F4 adversarial: verifyShaderMaterial rejects unpatched hooks, NaN uniforms, and missing GLSL outputs', () => {
  const noopMat = new THREE.MeshStandardMaterial();
  noopMat.onBeforeCompile = () => {};
  const noopRes = verifyShaderMaterial('adversarial:noop-hook', noopMat, { requireCompileHook: true });
  assert.equal(noopRes.ok, false);
  assert.match(noopRes.errors.join(' '), /did not transform/);

  const badUniformMat = new THREE.MeshStandardMaterial();
  badUniformMat.onBeforeCompile = (shader) => {
    shader.uniforms.uBroken = { value: Number.NaN };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uBroken;');
  };
  const nanRes = verifyShaderMaterial('adversarial:nan-uniform', badUniformMat, { requireCompileHook: true });
  assert.equal(nanRes.ok, false);
  assert.match(nanRes.errors.join(' '), /non-finite/);

  const brokenShaderMat = new THREE.ShaderMaterial({
    vertexShader: 'void main() {}',
    fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }',
  });
  const smRes = verifyShaderMaterial('adversarial:missing-gl_Position', brokenShaderMat);
  assert.equal(smRes.ok, false);
  assert.match(smRes.errors.join(' '), /gl_Position/);
});

test('F4: Sky, ExplosionVfx, and chained CanopyWind stay finite across updates', () => {
  const scene = new THREE.Scene();
  const sky = addSky(scene);
  setSkyColors(sky, { horizon: 0xabcdef, zenith: 0x123456, sun: [0, 1, 0] });
  assert.equal(verifyShaderMaterial('Sky', sky.material).ok, true);

  const vfx = new ExplosionEffects(scene, { tier: 'low' });
  vfx.spawn(new THREE.Vector3(1, 0, -1), 3);
  vfx.update(0.05);
  assert.equal(verifyShaderMaterial('VFX:fire', vfx.layers.fire.points.material).ok, true);
  assert.equal(verifyShaderMaterial('VFX:smoke', vfx.layers.smoke.points.material).ok, true);
  assert.equal(verifyShaderMaterial('VFX:sparks', vfx.layers.sparks.points.material).ok, true);

  const mat = new THREE.MeshStandardMaterial();
  mat.customProgramCacheKey = () => 'custom-base';
  const wind = applyCanopyWind(mat, { windStrength: 0.15 });
  wind.update(0.5);
  const res = verifyShaderMaterial('CanopyWind', mat, { requireCompileHook: true });
  assert.equal(res.ok, true);
  assert.equal(res.cacheKey, 'custom-base-canopy-wind-v1');
});
