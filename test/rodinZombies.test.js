import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { loadWithoutImages } from '../test-support/glb-helper.js';
import {
  RiggedActor,
  RiggedLibrary,
  ZOMBIE_ROLES,
  ZOMBIE_OWN_MODEL_BY_ROLE,
  chooseZombieRole,
  applyRole,
} from '../src/characters/RiggedCharacters.js';
import { Enemy } from '../src/ai/EnemyManager.js';
import { zombieWavePlan } from '../src/ai/ZombieWaveController.js';
import { ZombieMysteryBoxState } from '../src/modes/ZombieMysteryBox.js';

const pub = (p) => new URL(`../public/${p}`, import.meta.url);

test('Rodin zombies (walker, screamer, mutant) meet 52-bone OwnRig skinning, triangle, and file budgets', async () => {
  const expected = {
    walker: { maxTriangles: 80000, maxBytes: 2.5e6 },
    screamer: { maxTriangles: 80000, maxBytes: 2.5e6 },
    mutant: { maxTriangles: 80000, maxBytes: 2.5e6 },
  };
  for (const [id, spec] of Object.entries(expected)) {
    const file = pub(`assets/characters/${id}/model.glb`);
    assert.ok(fs.existsSync(file), `${id}/model.glb exists`);
    assert.ok(fs.statSync(file).size < spec.maxBytes, `${id} compressed file budget`);
    const raw = fs.readFileSync(file);
    const json = JSON.parse(raw.subarray(20, 20 + raw.readUInt32LE(12)).toString('utf8'));
    assert.equal(json.images?.[0]?.mimeType, 'image/jpeg', `${id} embeds diffuse JPEG texture`);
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
    assert.equal(bones, 52, `${id} 52-bone OwnRig skeleton`);
    assert.ok(triangles > 10000 && triangles < spec.maxTriangles, `${id} triangle budget ${triangles}`);
    const height = bounds.max.y - bounds.min.y;
    assert.ok(height > 1.6 && height < 2.1, `${id} height ${height}`);
    assert.ok(Math.abs(bounds.min.y) < 0.04, `${id} feet align to floor: ${bounds.min.y}`);
    gltf.scene.traverse((o) => {
      o.geometry?.dispose?.();
      if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
      else o.material?.dispose?.();
    });
  }
});

test('chooseZombieRole spawns walker, screamer (wave 2+), and mutant (wave 3+) cleanly', () => {
  assert.equal(chooseZombieRole(1, {}, () => 0.25), 'walker');
  assert.equal(chooseZombieRole(1, {}, () => 0.40), 'walker');
  assert.equal(chooseZombieRole(2, { screamer: 0 }, () => 0.25), 'screamer');
  assert.equal(chooseZombieRole(2, { screamer: 2 }, () => 0.25), 'walker');
  assert.equal(chooseZombieRole(2, { mutant: 0 }, () => 0.40), 'walker');
  assert.equal(chooseZombieRole(3, { mutant: 0 }, () => 0.40), 'mutant');
  assert.equal(chooseZombieRole(3, { mutant: 1 }, () => 0.40), 'walker');

  const base = zombieWavePlan(3);
  const screamer = applyRole(base, 'screamer');
  const mutant = applyRole(base, 'mutant');
  assert.ok(screamer.speed > base.speed && screamer.damage > base.damage);
  assert.ok(mutant.health > base.health * 2 && mutant.speed < base.speed);
  assert.equal(ZOMBIE_OWN_MODEL_BY_ROLE.walker, 'walker');
  assert.equal(ZOMBIE_OWN_MODEL_BY_ROLE.screamer, 'screamer');
  assert.equal(ZOMBIE_OWN_MODEL_BY_ROLE.mutant, 'mutant');
  assert.equal(ZOMBIE_ROLES.screamer.windup > 0 && ZOMBIE_ROLES.mutant.reach > 1.5, true);
});

test('Enemy attaches 52-bone Rodin zombie OwnRig puppets per role and runs Screamer/Mutant mechanics', async () => {
  const ual = await loadWithoutImages(pub('third-party/ual-characters/zombie.glb'));
  const anims = await loadWithoutImages(pub('third-party/ual-characters/animations.glb'));
  const clips = await loadWithoutImages(pub('assets/characters/immortal/clips-core.glb'));
  const models = {
    walker: await loadWithoutImages(pub('assets/characters/walker/model.glb')),
    screamer: await loadWithoutImages(pub('assets/characters/screamer/model.glb')),
    mutant: await loadWithoutImages(pub('assets/characters/mutant/model.glb')),
  };

  const origLoad = GLTFLoader.prototype.loadAsync;
  const origMeshopt = GLTFLoader.prototype.setMeshoptDecoder;
  GLTFLoader.prototype.setMeshoptDecoder = function (dec) { this._meshopt = dec || MeshoptDecoder; return this; };
  GLTFLoader.prototype.loadAsync = async (p) => {
    if (p.includes('clips-core.glb')) return clips;
    if (p.includes('/screamer/')) return models.screamer;
    if (p.includes('/mutant/')) return models.mutant;
    return models.walker;
  };

  try {
    const lib = new RiggedLibrary(ual.scene, ual.scene, anims.animations);
    let telegraphs = 0;
    let alerts = 0;
    const manager = {
      riggedLibrary: lib,
      useRealZombies: true,
      colliders: [],
      onZombieTelegraph() { telegraphs++; },
      alertNearbyWanderers() { alerts++; },
      onKill() {},
    };
    const scene = new THREE.Scene();

    for (const [role, ownId] of [['walker', 'zombie_walker'], ['screamer', 'zombie_screamer'], ['mutant', 'zombie_mutant']]) {
      const actor = new RiggedActor(lib, 'zombie', role);
      await actor.setZombieSkin(role);
      assert.equal(actor.puppet?.item?.id, ownId, `${role} attaches ${ownId}`);
      actor.update(0.05, true, 2.6);
      assert.equal(actor.puppet.currentKey, 'move');
      actor.dispose();
    }

    // Mutant armor mitigation: body hits reduced to 62% with armor feedback; headshots bypass armor
    const mutant = new Enemy(scene, new THREE.Vector3(0, 0, 0), manager, 'zombie', applyRole(zombieWavePlan(3), 'mutant'));
    const hp0 = mutant.health;
    mutant.takeDamage(100, { part: 'body' });
    assert.equal(hp0 - mutant.health, 62, 'mutant reduces non-headshot body damage to 62%');
    assert.equal(manager.lastPlayerArmorHit?.armor, true);
    const hp1 = mutant.health;
    mutant.takeDamage(100, { part: 'head' });
    assert.equal(hp1 - mutant.health, 100, 'mutant headshots deal full unmitigated damage');

    // Screamer dash + shriek alert when player is within 11.5m LOS
    const screamer = new Enemy(scene, new THREE.Vector3(0, 0, 8), manager, 'zombie', applyRole(zombieWavePlan(2), 'screamer'));
    const targetPlayer = { alive: true, camera: { position: new THREE.Vector3(0, 1.7, 0) }, damage() {} };
    screamer.update(0.05, targetPlayer, [], 40);
    assert.ok(screamer.screamerDashLeft > 0, 'screamer starts shriek-dash in LOS');
    assert.equal(screamer.speedScale, 1.38, 'screamer speedScale boosts during dash');
    assert.ok(telegraphs >= 1 && alerts >= 1, 'screamer dash emits telegraph audio & wanderer alert');

    const box = new ZombieMysteryBoxState();
    assert.equal(box.earnKill({ role: 'screamer' }), 110);
    assert.equal(box.earnKill({ role: 'mutant' }), 150);
  } finally {
    GLTFLoader.prototype.loadAsync = origLoad;
    GLTFLoader.prototype.setMeshoptDecoder = origMeshopt;
  }
});
