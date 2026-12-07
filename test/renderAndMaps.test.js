import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { BlobShadows } from '../src/render/BlobShadows.js';
import {
  simplifyMaterial,
  normaliseMatrix,
  instanceModel,
  loadModelProps,
} from '../src/maps/ModelProps.js';
import { DomFlags, FLAG_COLORS } from '../src/modes/DomFlags.js';
import { ZOMBIE_LOOKS, zombieMaterial } from '../src/characters/ZombieLook.js';

test('BlobShadows grounds characters as one instanced mesh and clamps to capacity', () => {
  const scene = new THREE.Scene();
  const shadows = new BlobShadows(scene, 2);

  assert.equal(shadows.mesh.name, 'blob-shadows');
  assert.equal(shadows.mesh.count, 0);
  assert.equal(shadows.mesh.raycast(), undefined);
  assert.equal(scene.children.includes(shadows.mesh), true);

  const count = shadows.update([
    { x: 3, y: 1.2, z: -4, r: 0.6 },
    { x: -2, y: 0, z: 5 },
    { x: 9, y: 0, z: 9, r: 1.0 },
  ]);
  assert.equal(count, 2);
  assert.equal(shadows.mesh.count, 2);

  const m = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  shadows.mesh.getMatrixAt(0, m);
  m.decompose(pos, quat, scale);
  assert.ok(Math.abs(pos.x - 3) < 1e-5);
  assert.ok(Math.abs(pos.y - 1.225) < 1e-5);
  assert.ok(Math.abs(pos.z + 4) < 1e-5);
  assert.ok(Math.abs(scale.x - 1.2) < 1e-5);
  assert.ok(Math.abs(scale.z - 1.2) < 1e-5);

  shadows.mesh.getMatrixAt(1, m);
  m.decompose(pos, quat, scale);
  assert.ok(Math.abs(scale.x - 0.9) < 1e-5);
  assert.equal(shadows.update([]), 0);
});

test('ModelProps simplifyMaterial, normaliseMatrix, instanceModel, and loadModelProps work end-to-end', async () => {
  const srcMat = new THREE.MeshPhysicalMaterial({
    name: 'leaf',
    color: new THREE.Color(0x88cc44),
    roughness: 0.5,
    metalness: 0.9,
    transparent: true,
    opacity: 0.8,
  });
  const simple = simplifyMaterial(srcMat);
  assert.equal(simple.isMeshStandardMaterial, true);
  assert.equal(simple.metalness, 0.4);
  assert.equal(simple.transparent, false);
  assert.equal(simple.alphaTest, 0.5);

  const box = new THREE.Box3(new THREE.Vector3(2, 1, 4), new THREE.Vector3(6, 5, 12));
  const m = normaliseMatrix(box, ['y', 2]);
  const bottomCenter = new THREE.Vector3(4, 1, 8).applyMatrix4(m);
  const topCorner = new THREE.Vector3(6, 5, 12).applyMatrix4(m);
  assert.ok(bottomCenter.length() < 1e-5);
  assert.ok(Math.abs(topCorner.y - 2) < 1e-5);

  const model = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 4, 2), srcMat);
  mesh.position.set(1, 2, 0);
  model.add(mesh);
  const parent = new THREE.Group();
  assert.deepEqual(instanceModel(parent, model, []), []);
  const insts = instanceModel(parent, model, [
    { x: 10, y: 0, z: -5, rotY: 0.5, scale: 1 },
    { x: -3, y: 2, z: 4, rotY: 0, scale: 1.5 },
  ], { fit: ['y', 2], name: 'palm', tint: 0xff8888 });
  assert.equal(insts.length, 1);
  assert.equal(insts[0].count, 2);
  assert.equal(insts[0].name, 'palm');
  assert.equal(parent.children.length, 1);

  let fbCalled = 0;
  const loaded = await loadModelProps(parent, null, {
    palm: { file: 'palm.glb', fit: 1, placements: [{ x: 0, z: 0 }], fallback: () => { fbCalled++; } },
    empty: { file: 'empty.glb', fit: 1, placements: [], fallback: () => { fbCalled++; } },
  });
  assert.equal(loaded.palm, 'fallback');
  assert.equal(loaded.empty, undefined);
  assert.equal(fbCalled, 1);
});

test('DomFlags builds non-hittable flags, updates progress/contested state, and clears cleanly', () => {
  const scene = new THREE.Scene();
  const flags = new DomFlags(scene);
  flags.build([
    { name: 'A', x: 10, y: 1.5, z: -8, r: 4 },
    { name: 'B', x: -12, y: 0, z: 6, r: 3.5, hill: true },
  ]);

  assert.equal(flags.items.length, 2);
  assert.equal(scene.children.length, 2);
  const flagA = flags.items[0];
  assert.equal(flagA.group.position.y, 1.5);
  assert.equal(flagA.group.children.length, 4);
  for (const ch of flagA.group.children) {
    assert.equal(ch.userData.ignoreHit, true);
    assert.equal(ch.raycast(), undefined);
  }

  flags.update(0.1, [
    { name: 'A', owner: null, capturing: 'ally', contested: false, progress: 0.5 },
    { name: 'B', owner: 'enemy', capturing: null, contested: true, progress: -1 },
  ]);
  assert.equal(flagA.fill.visible, true);
  assert.equal(flagA.fill.material.color.getHex(), FLAG_COLORS.ally);
  assert.equal(flags.items[1].clothMat.color.getHex(), FLAG_COLORS.enemy);
  assert.equal(flags.items[1].ring.material.color.getHex(), 0xffc04a);

  const prevKey = flagA.key;
  flags.update(0.05, [
    { name: 'A', owner: null, capturing: 'ally', contested: false, progress: 0.5 },
    { name: 'B', owner: 'enemy', capturing: null, contested: true, progress: -1 },
  ]);
  assert.equal(flagA.key, prevKey);

  flags.clear();
  assert.equal(flags.items.length, 0);
  assert.equal(scene.children.length, 0);
});

test('ZombieLook transforms eye/skin/outfit materials with caching and leaves unrelated materials intact', () => {
  const other = new THREE.MeshStandardMaterial({ name: 'belt' });
  assert.equal(zombieMaterial(other, 'walker'), other);
  assert.equal(zombieMaterial(null, 'walker'), null);

  const eyes = new THREE.MeshStandardMaterial({ name: 'zombie_Eyes' });
  const stalkerEyes = zombieMaterial(eyes, 'stalker');
  assert.notEqual(stalkerEyes, eyes);
  assert.equal(stalkerEyes.color.getHex(), ZOMBIE_LOOKS.stalker.eyes);
  assert.equal(stalkerEyes.emissiveIntensity, 2.2);
  assert.equal(zombieMaterial(eyes, 'stalker'), stalkerEyes);

  const skin = new THREE.MeshStandardMaterial({ name: 'body_Skin' });
  const breakerSkin = zombieMaterial(skin, 'breaker');
  assert.equal(breakerSkin.roughness, 0.68);
  assert.equal(breakerSkin.customProgramCacheKey(), 'zombie-skin-breaker');

  const shader = {
    uniforms: {},
    vertexShader: '#include <common>\n#include <begin_vertex>',
    fragmentShader: '#include <common>\n#include <map_fragment>',
  };
  breakerSkin.onBeforeCompile(shader);
  assert.equal(shader.uniforms.zBlood.value, ZOMBIE_LOOKS.breaker.blood);
  assert.match(shader.vertexShader, /varying vec3 vZPos/);
  assert.match(shader.fragmentShader, /zSkinA/);

  const outfit = new THREE.MeshStandardMaterial({ name: 'zombie_Outfit' });
  const walkerOutfit = zombieMaterial(outfit, 'walker');
  assert.equal(walkerOutfit.roughness, 0.92);
  assert.equal(walkerOutfit.customProgramCacheKey(), 'zombie-outfit-walker');
});
