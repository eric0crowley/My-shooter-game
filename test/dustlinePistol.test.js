import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { loadWithoutImages } from '../test-support/glb-helper.js';
import { Weapon } from '../src/player/Weapon.js';

test('Dustline pistol contains the body, muzzle and both hands in a usable GLB', async () => {
  const gltf = await loadWithoutImages('public/third-party/dustline/view_deagle.glb');
  const names = []; let meshes = 0;
  gltf.scene.traverse(node => { names.push(node.name); if (node.isMesh) meshes++; });
  assert.ok(meshes >= 5);
  for (const part of ['muzzle', 'support_hand', 'trigger_hand', 'weapon_body'])
    assert.ok(names.some(name => name.includes(part)), `missing ${part}`);
  const box = new THREE.Box3().setFromObject(gltf.scene);
  assert.ok(Number.isFinite(box.min.x) && box.max.z > box.min.z);
});

test('pistol prioritizes Dustline model, then recovered asset if unavailable', () => {
  const w = Object.create(Weapon.prototype);
  Object.assign(w, {view: new THREE.Group(), weapons:[{id:'pistol'}], index:0,
    dustlineModels:new Map(), openStrikeModels:new Map(), recoveredModels:new Map()});
  const recovered = new THREE.Group(); recovered.name='recovered';
  const deagle = new THREE.Group(); deagle.name='dustline';
  w.recoveredModels.set('pistol',recovered);w.buildViewModel();
  assert.equal(w.view.children[0].name,'recovered');
  w.dustlineModels.set('pistol',deagle);w.buildViewModel();
  assert.equal(w.view.children[0].name,'dustline');
});

test('primary viewmodels avoid loading recovered assets unless the primary fails', async () => {
  const {GLTFLoader} = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const oldLoad=GLTFLoader.prototype.loadAsync;
  const w=Object.create(Weapon.prototype),calls=[];
  Object.assign(w,{view:new THREE.Group(),weapons:[{id:'pistol'}],index:0,
    dustlineModels:new Map(),openStrikeModels:new Map(),recoveredModels:new Map(),
    loadRecoveredModel:async id => {calls.push(id);}});
  try {
    GLTFLoader.prototype.loadAsync=async()=>({scene:new THREE.Group()});
    await w.loadDustlineModels(); await w.loadOpenStrikeModels();
    assert.deepEqual(calls,[]);assert.equal(w.dustlineModels.has('pistol'),true);
    GLTFLoader.prototype.loadAsync=async()=>{throw new Error('not available')};
    const warn=console.warn;console.warn=()=>{};
    try { await w.loadDustlineModels(); await w.loadOpenStrikeModels(); } finally { console.warn=warn; }
    assert.deepEqual(calls.sort(),['pistol','rifle','shotgun']);
  } finally { GLTFLoader.prototype.loadAsync=oldLoad; }
});
