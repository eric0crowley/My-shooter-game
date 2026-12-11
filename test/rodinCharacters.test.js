import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { loadWithoutImages } from '../test-support/glb-helper.js';
import { loadGameData, loadLegacyGameData } from '../test-support/catalog-helper.js';
import { getItem, isUnlocked, lookOf } from '../src/characters/CharacterCatalog.js';

const pub = (p) => new URL(`../public/${p}`, import.meta.url);

 test('the three Rodin characters are test-unlocked, compressed, four-weight skinned OwnRig operators', async () => {
  loadGameData();
  const expected = {
    trooper: { rarity: 'common', maxTriangles: 160000, maxBytes: 3.3e6 },
    heavy: { rarity: 'rare', maxTriangles: 80000, maxBytes: 2.2e6 },
    sniper: { rarity: 'rare', maxTriangles: 80000, maxBytes: 2.2e6 },
  };
  for (const [id, spec] of Object.entries(expected)) {
    const item = getItem(id);
    assert.ok(item, `${id} catalogue item`);
    assert.equal(item.status, 'ready');
    assert.equal(item.unlock, 'tbd');
    assert.equal(item.testOnly, true);
    assert.equal(item.rarity, spec.rarity);
    assert.equal(item.rig, 'own');
    assert.equal(item.clips.core, 'assets/characters/soldier/clips-core.glb');
    assert.equal(isUnlocked(item), true, `${id} usable in visual-test mode`);
    assert.equal(lookOf(id).body, `assets/characters/${id}/model.glb`);
    const file = pub(`assets/characters/${id}/model.glb`);
    assert.ok(fs.statSync(file).size < spec.maxBytes, `${id} compressed file budget`);
    const gltf = await loadWithoutImages(file);
    let skinned = 0, triangles = 0, bones = 0;
    const bounds = new THREE.Box3();
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((object) => {
      if (object.isSkinnedMesh) {
        skinned++;
        const { skinIndex, skinWeight } = object.geometry.attributes;
        assert.ok(skinIndex && skinWeight, `${id} skin attributes`);
        assert.equal(skinIndex.itemSize, 4);
        assert.equal(skinWeight.itemSize, 4);
        for (let i = 0; i < skinWeight.count; i += 131) {
          const sum = skinWeight.getX(i) + skinWeight.getY(i) + skinWeight.getZ(i) + skinWeight.getW(i);
          assert.ok(Math.abs(sum - 1) < 0.01, `${id} normalized weights sum ${sum}`);
        }
        triangles += object.geometry.index.count / 3;
        object.geometry.computeBoundingBox();
        bounds.union(object.geometry.boundingBox.clone().applyMatrix4(object.matrixWorld));
        bones = object.skeleton.bones.length;
      }
    });
    assert.equal(skinned, 1, `${id} single skinned mesh`);
    assert.equal(bones, 52, `${id} source rig bone count`);
    assert.ok(triangles < spec.maxTriangles, `${id} triangle budget ${triangles}`);
    const height = bounds.max.y - bounds.min.y;
    assert.ok(height > 1.6 && height < 2.1, `${id} height ${height}`);
    assert.ok(Math.abs(bounds.min.y) < 0.04, `${id} feet align to floor: ${bounds.min.y}`);
    gltf.scene.traverse((o) => { o.geometry?.dispose?.(); if (Array.isArray(o.material)) o.material.forEach(m => m.dispose()); else o.material?.dispose?.(); });
  }
  loadLegacyGameData();
  for (const id of Object.keys(expected)) assert.equal(isUnlocked(getItem(id)), false, `${id} stays test-only outside visual-test mode`);
  loadGameData();
});

test('Enemy keeps AI allies on soldier and spawns enemies with 80% trooper / 10% heavy / 10% sniper holding rifles from frame 0', async () => {
  loadGameData();
  const { Enemy } = await import('../src/ai/EnemyManager.js');
  const { RiggedLibrary } = await import('../src/characters/RiggedCharacters.js');
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const { MeshoptDecoder } = await import('three/examples/jsm/libs/meshopt_decoder.module.js');

  const ual = await loadWithoutImages(pub('third-party/ual-characters/soldier.glb'));
  const anims = await loadWithoutImages(pub('third-party/ual-characters/animations.glb'));
  const clips = await loadWithoutImages(pub('assets/characters/soldier/clips-core.glb'));
  const models = {
    soldier: await loadWithoutImages(pub('assets/characters/soldier/model.glb')),
    trooper: await loadWithoutImages(pub('assets/characters/trooper/model.glb')),
    heavy: await loadWithoutImages(pub('assets/characters/heavy/model.glb')),
    sniper: await loadWithoutImages(pub('assets/characters/sniper/model.glb')),
  };
  const origLoad = GLTFLoader.prototype.loadAsync;
  const origMeshopt = GLTFLoader.prototype.setMeshoptDecoder;
  GLTFLoader.prototype.setMeshoptDecoder = function (dec) { this._meshopt = dec || MeshoptDecoder; return this; };
  GLTFLoader.prototype.loadAsync = async (p) => {
    if (p.includes('clips-core.glb')) return clips;
    if (p.includes('/trooper/')) return models.trooper;
    if (p.includes('/heavy/')) return models.heavy;
    if (p.includes('/sniper/')) return models.sniper;
    return models.soldier;
  };
  try {
    const lib = new RiggedLibrary(ual.scene, ual.scene, anims.animations);
    const gunTemplate = new THREE.Group();
    gunTemplate.userData.length = 0.56;
    const manager = { riggedLibrary: lib, riggedGunTemplate: gunTemplate, graphicsTier: 'medium', botDifficulty: 'normal' };
    const scene = new THREE.Scene();

    const ally = new Enemy(scene, new THREE.Vector3(0, 0, 0), manager, 'bot', { team: 'ally' });
    ally.setRigged(lib, true);
    await ally.animatedZombie.puppetReady;
    assert.equal(ally.animatedZombie.puppet.item.id, 'soldier', 'friendly AI teammate stays soldier');
    assert.equal(ally.animatedZombie.gun.visible, true);

    const picked = { trooper: 0, heavy: 0, sniper: 0 };
    for (let i = 0; i < 10; i++) {
      const enemy = new Enemy(scene, new THREE.Vector3(i * 2, 0, 0), manager, 'bot', { team: 'enemy' });
      enemy.lookIndex = i;
      enemy.setRigged(lib, true);
      await enemy.animatedZombie.puppetReady;
      const skinId = enemy.animatedZombie.puppet.item.id;
      assert.ok(skinId in picked, `enemy ${i} uses ${skinId}`);
      picked[skinId]++;
      assert.equal(enemy.animatedZombie.gun.visible, true, `${skinId} holds rifle from frame 0`);
      enemy.animatedZombie.dispose();
    }
    assert.deepEqual(picked, { trooper: 8, heavy: 1, sniper: 1 }, 'enemy squad distribution is 80/10/10');
    ally.animatedZombie.dispose();
  } finally {
    GLTFLoader.prototype.loadAsync = origLoad;
    GLTFLoader.prototype.setMeshoptDecoder = origMeshopt;
  }
});
