import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { applyCameraDither, applyCameraDitherToRoot, isCameraDitherEligible } from '../src/render/CameraDither.js';
import { HurtFlinch } from '../src/characters/HurtFlinch.js';
import { buildSceneMeshBvhAsync } from '../src/render/MeshBvh.js';

test('CameraDither patches lit materials idempotently and chains existing onBeforeCompile hooks', () => {
  const invisible = new THREE.MeshBasicMaterial({ colorWrite: false });
  assert.equal(isCameraDitherEligible(invisible), false);

  const std = new THREE.MeshStandardMaterial({ color: 0x888888 });
  let prevCalled = false;
  std.customProgramCacheKey = () => 'base-hook';
  std.onBeforeCompile = (shader) => {
    prevCalled = true;
    shader.uniforms.uCustom = { value: 1 };
  };

  assert.equal(isCameraDitherEligible(std), true);
  applyCameraDither(std, { near: 0.4, far: 0.95 });
  assert.equal(isCameraDitherEligible(std), false, 'idempotent once patched');
  assert.ok(std.customProgramCacheKey().startsWith('base-hook|rof_cam_dither_'));

  const shader = {
    uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.standard.uniforms),
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  std.onBeforeCompile(shader, null);
  assert.equal(prevCalled, true);
  assert.equal(shader.uniforms.uCustom.value, 1);
  assert.ok(shader.uniforms.uCamDitherNear.value >= 0.39);
  assert.ok(shader.vertexShader.includes('vCamDitherPos = -mvPosition.xyz;'));
  assert.ok(shader.fragmentShader.includes('rofCamDitherIgn(gl_FragCoord.xy)'));

  const root = new THREE.Group();
  root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
  root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), invisible));
  assert.equal(applyCameraDitherToRoot(root), 1);
  assert.equal(applyCameraDitherToRoot(root), 0);
});

test('HurtFlinch applies directional damped-spring impulses and cleanly unapplies without bone drift', () => {
  const flinch = new HurtFlinch();
  const spine = new THREE.Object3D();
  const chest = new THREE.Object3D();
  const head = new THREE.Object3D();
  const restHead = head.quaternion.clone();

  flinch.impulse({ strength: 1.0, yawSign: 0.8, headshot: true });
  assert.equal(flinch.active, true);

  let peakHeadPitch = 0;
  for (let i = 0; i < 40; i++) {
    flinch.unapply();
    // Simulate a clip that does not key the head bone: head must return to rest before apply.
    assert.ok(head.quaternion.angleTo(restHead) < 1e-5, 'unapply prevents bone rotation drift');
    flinch.update(1 / 60);
    flinch.applyToBones({ spine, chest, head });
    peakHeadPitch = Math.max(peakHeadPitch, head.quaternion.angleTo(restHead));
  }
  assert.ok(peakHeadPitch > 0.05, 'head reacts visibly on headshot flinch');

  for (let i = 0; i < 60; i++) {
    flinch.unapply();
    flinch.update(1 / 60);
    flinch.applyToBones({ spine, chest, head });
  }
  assert.equal(flinch.active, false, 'spring settles completely within ~1.6s');
  flinch.unapply();
  assert.ok(head.quaternion.angleTo(restHead) < 1e-5);
});

test('buildSceneMeshBvhAsync builds BVHs cooperatively across slices and respects abort', async () => {
  const root = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1, 4, 4, 4), new THREE.MeshBasicMaterial()));
  }
  const res = await buildSceneMeshBvhAsync(root, { budgetMs: 0.01 });
  assert.equal(res.built, 6);
  assert.ok(res.triangles > 0);
  root.traverse((o) => { if (o.isMesh) assert.ok(o.geometry.boundsTree); });

  const abortedRoot = new THREE.Group();
  abortedRoot.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1, 4, 4, 4), new THREE.MeshBasicMaterial()));
  const abRes = await buildSceneMeshBvhAsync(abortedRoot, { isAborted: () => true });
  assert.equal(abRes.aborted, true);
  assert.equal(abRes.built, 0);
});
