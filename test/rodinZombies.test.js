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
import { Enemy, EnemyManager } from '../src/ai/EnemyManager.js';
import { zombieWavePlan } from '../src/ai/ZombieWaveController.js';
import { ZombieMysteryBoxState } from '../src/modes/ZombieMysteryBox.js';
import { loadGameData } from '../test-support/catalog-helper.js';
import { getItem } from '../src/characters/CharacterCatalog.js';
import { loadOperator, saveOperator } from '../src/characters/OperatorSkins.js';

const pub = (p) => new URL(`../public/${p}`, import.meta.url);

test('Rodin characters (walker, screamer, mutant, spitter, tank, kaveh) meet 52-bone OwnRig skinning, triangle, and file budgets', async () => {
  const expected = {
    walker: { maxTriangles: 25000, maxBytes: 1.0e6 },
    screamer: { maxTriangles: 25000, maxBytes: 1.0e6 },
    mutant: { maxTriangles: 25000, maxBytes: 1.0e6 },
    spitter: { maxTriangles: 25000, maxBytes: 1.0e6 },
    tank: { maxTriangles: 25000, maxBytes: 1.0e6 },
    kaveh: { maxTriangles: 25000, maxBytes: 1.0e6 },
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

test('all 11 OwnRig GLBs (immortal, soldier, kaveh, spitter, tank, trooper, heavy, sniper, walker, screamer, mutant) have zero UV-seam tears and conversion tools forbid simplifySloppy', async () => {
  for (const script of ['tools/convert-rodin-characters.mjs', 'tools/decimate-ownrig-glb.mjs']) {
    const src = fs.readFileSync(new URL(`../${script}`, import.meta.url), 'utf8');
    assert.equal(/\.simplifySloppy\s*\(/.test(src), false, `${script} must not call simplifySloppy`);
  }
  for (const id of ['immortal', 'soldier', 'kaveh', 'spitter', 'tank', 'trooper', 'heavy', 'sniper', 'walker', 'screamer', 'mutant']) {
    const gltf = await loadWithoutImages(pub(`assets/characters/${id}/model.glb`));
    let mesh;
    gltf.scene.traverse((o) => { if (o.isMesh) mesh = o; });
    assert.ok(mesh, `${id} has mesh`);
    const g = mesh.geometry;
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    const uv = g.attributes.uv;
    const idx = g.index;
    const tris = idx.count / 3;
    let hugeUv = 0;
    let medUv = 0;
    let flipped = 0;
    for (let i = 0; i < idx.count; i += 3) {
      const a = idx.getX(i), b = idx.getX(i + 1), c = idx.getX(i + 2);
      const maxEdge = Math.max(
        Math.hypot(uv.getX(a) - uv.getX(b), uv.getY(a) - uv.getY(b)),
        Math.hypot(uv.getX(b) - uv.getX(c), uv.getY(b) - uv.getY(c)),
        Math.hypot(uv.getX(c) - uv.getX(a), uv.getY(c) - uv.getY(a)),
      );
      if (maxEdge > 0.25) hugeUv++;
      else if (maxEdge > 0.10) medUv++;
      const ax = pos.getX(a), ay = pos.getY(a), az = pos.getZ(a);
      const bx = pos.getX(b) - ax, by = pos.getY(b) - ay, bz = pos.getZ(b) - az;
      const cx = pos.getX(c) - ax, cy = pos.getY(c) - ay, cz = pos.getZ(c) - az;
      const nx = by * cz - bz * cy, ny = bz * cx - bx * cz, nz = bx * cy - by * cx;
      const vnx = norm.getX(a) + norm.getX(b) + norm.getX(c);
      const vny = norm.getY(a) + norm.getY(b) + norm.getY(c);
      const vnz = norm.getZ(a) + norm.getZ(b) + norm.getZ(c);
      if (nx * vnx + ny * vny + nz * vnz < 0) flipped++;
    }
    assert.equal(hugeUv, 0, `${id} has ${hugeUv} huge (>0.25) cross-seam UV triangles`);
    assert.equal(medUv, 0, `${id} has ${medUv} medium (0.10-0.25) UV triangles`);
    assert.ok(flipped / tris < 0.02, `${id} flipped winding ratio ${(flipped / tris * 100).toFixed(2)}%`);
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
  assert.equal(chooseZombieRole(1, {}, () => 0.64), 'walker');
  assert.equal(chooseZombieRole(2, { spitter: 0 }, () => 0.64), 'spitter');
  assert.equal(chooseZombieRole(2, { spitter: 1 }, () => 0.64), 'walker');
  assert.equal(chooseZombieRole(2, { tank: 0 }, () => 0.18), 'walker');
  assert.equal(chooseZombieRole(3, { tank: 0 }, () => 0.18), 'tank');
  assert.equal(chooseZombieRole(3, { tank: 1 }, () => 0.18), 'walker');

  const base = zombieWavePlan(3);
  const screamer = applyRole(base, 'screamer');
  const mutant = applyRole(base, 'mutant');
  const spitter = applyRole(base, 'spitter');
  const tank = applyRole(base, 'tank');
  assert.ok(screamer.speed > base.speed && screamer.damage > base.damage);
  assert.ok(mutant.health > base.health * 2 && mutant.speed < base.speed);
  assert.ok(spitter.speed < base.speed && ZOMBIE_ROLES.spitter.spitRange > 10);
  assert.ok(tank.health > mutant.health && tank.speed < mutant.speed);
  assert.equal(ZOMBIE_OWN_MODEL_BY_ROLE.walker, 'walker');
  assert.equal(ZOMBIE_OWN_MODEL_BY_ROLE.screamer, 'screamer');
  assert.equal(ZOMBIE_OWN_MODEL_BY_ROLE.mutant, 'mutant');
  assert.equal(ZOMBIE_OWN_MODEL_BY_ROLE.spitter, 'spitter');
  assert.equal(ZOMBIE_OWN_MODEL_BY_ROLE.tank, 'tank');
  assert.equal(ZOMBIE_ROLES.screamer.windup > 0 && ZOMBIE_ROLES.mutant.reach > 1.5, true);
  assert.equal(ZOMBIE_ROLES.spitter.windup > 0 && ZOMBIE_ROLES.tank.reach > 1.8, true);
});

test('Enemy attaches 52-bone Rodin zombie OwnRig puppets per role and runs Screamer/Mutant mechanics', async () => {
  const ual = await loadWithoutImages(pub('third-party/ual-characters/zombie.glb'));
  const anims = await loadWithoutImages(pub('third-party/ual-characters/animations.glb'));
  const clips = await loadWithoutImages(pub('assets/characters/immortal/clips-core.glb'));
  const models = {
    walker: await loadWithoutImages(pub('assets/characters/walker/model.glb')),
    screamer: await loadWithoutImages(pub('assets/characters/screamer/model.glb')),
    mutant: await loadWithoutImages(pub('assets/characters/mutant/model.glb')),
    spitter: await loadWithoutImages(pub('assets/characters/spitter/model.glb')),
    tank: await loadWithoutImages(pub('assets/characters/tank/model.glb')),
    kaveh: await loadWithoutImages(pub('assets/characters/kaveh/model.glb')),
  };

  const origLoad = GLTFLoader.prototype.loadAsync;
  const origMeshopt = GLTFLoader.prototype.setMeshoptDecoder;
  GLTFLoader.prototype.setMeshoptDecoder = function (dec) { this._meshopt = dec || MeshoptDecoder; return this; };
  GLTFLoader.prototype.loadAsync = async (p) => {
    if (p.includes('clips-core.glb')) return clips;
    if (p.includes('/screamer/')) return models.screamer;
    if (p.includes('/mutant/')) return models.mutant;
    if (p.includes('/spitter/')) return models.spitter;
    if (p.includes('/tank/')) return models.tank;
    if (p.includes('/kaveh/')) return models.kaveh;
    return models.walker;
  };

  try {
    const lib = new RiggedLibrary(ual.scene, ual.scene, anims.animations);
    let telegraphs = 0;
    let alerts = 0;
    const manager = new EnemyManager(new THREE.Scene(), [new THREE.Vector3(0, 0, 10)], [], 40);
    manager.riggedLibrary = lib;
    manager.useRealZombies = true;
    manager.onZombieTelegraph = () => { telegraphs++; };
    manager.alertNearbyWanderers = () => { alerts++; };
    const scene = manager.scene;

    for (const [role, ownId] of [
      ['walker', 'zombie_walker'],
      ['screamer', 'zombie_screamer'],
      ['mutant', 'zombie_mutant'],
      ['spitter', 'zombie_spitter'],
      ['tank', 'zombie_tank'],
    ]) {
      const actor = new RiggedActor(lib, 'zombie', role);
      await actor.setZombieSkin(role);
      assert.equal(actor.puppet?.item?.id, ownId, `${role} attaches ${ownId}`);
      actor.update(0.05, true, 2.6);
      assert.equal(actor.puppet.currentKey, 'move');
      actor.dispose();
    }

    // Mutant & Tank armor mitigation: body hits reduced with armor feedback; headshots bypass armor
    const mutant = new Enemy(scene, new THREE.Vector3(0, 0, 0), manager, 'zombie', applyRole(zombieWavePlan(3), 'mutant'));
    const hp0 = mutant.health;
    mutant.takeDamage(100, { part: 'body' });
    assert.equal(hp0 - mutant.health, 62, 'mutant reduces non-headshot body damage to 62%');
    assert.equal(manager.lastPlayerArmorHit?.armor, true);
    const hp1 = mutant.health;
    mutant.takeDamage(100, { part: 'head' });
    assert.equal(hp1 - mutant.health, 100, 'mutant headshots deal full unmitigated damage');

    const tank = new Enemy(scene, new THREE.Vector3(2, 0, 0), manager, 'zombie', applyRole(zombieWavePlan(3), 'tank'));
    const tHp0 = tank.health;
    tank.takeDamage(100, { part: 'body' });
    assert.equal(tHp0 - tank.health, 50, 'tank reduces non-headshot body damage to 50%');
    assert.equal(manager.lastPlayerArmorHit?.armor, true);
    const tHp1 = tank.health;
    tank.takeDamage(100, { part: 'head' });
    assert.equal(tHp1 - tank.health, 100, 'tank headshots deal full unmitigated damage');

    // Screamer dash + shriek alert when player is within 11.5m LOS
    const screamer = new Enemy(scene, new THREE.Vector3(0, 0, 8), manager, 'zombie', applyRole(zombieWavePlan(2), 'screamer'));
    const targetPlayer = { alive: true, health: 100, maxHealth: 100, camera: { position: new THREE.Vector3(0, 1.7, 0) }, damage(amt) { this.health -= amt; } };
    screamer.update(0.05, targetPlayer, [], 40);
    assert.ok(screamer.screamerDashLeft > 0, 'screamer starts shriek-dash in LOS');
    assert.equal(screamer.speedScale, 1.38, 'screamer speedScale boosts during dash');
    assert.ok(telegraphs >= 1 && alerts >= 1, 'screamer dash emits telegraph audio & wanderer alert');

    // Spitter ranged acid telegraph -> pooled projectile -> impact splash + puddle DoT (non-one-shot)
    const spitter = new Enemy(scene, new THREE.Vector3(0, 0, 10), manager, 'zombie', applyRole(zombieWavePlan(2), 'spitter'));
    spitter.attackCooldown = 0;
    const t0 = telegraphs;
    spitter.update(0.05, targetPlayer, [], 40);
    assert.ok(spitter.windup > 0 && spitter.spitTarget, 'spitter enters ranged spit windup telegraph');
    assert.equal(telegraphs, t0 + 1, 'spitter emits telegraph before launching');
    spitter.update(ZOMBIE_ROLES.spitter.windup, targetPlayer, [], 40);
    assert.equal(manager.spitterAcid.activeProjectileCount, 1, 'spitter fires pooled acid projectile');
    for (let i = 0; i < 12; i++) manager.spitterAcid.update(0.1, targetPlayer, [], manager);
    assert.equal(manager.spitterAcid.activeProjectileCount, 0, 'projectile detonated cleanly');
    assert.equal(manager.spitterAcid.activePuddleCount, 1, 'impact spawned pooled acid puddle');
    assert.ok(targetPlayer.health < 100 && targetPlayer.health > 50, 'spitter splash + DoT damages fairly (no one-shot)');
    manager.clearActors();
    assert.equal(manager.spitterAcid.activePuddleCount, 0, 'clearActors recycles pooled puddles');
    manager.spitterAcid.dispose();

    // Kaveh playable operator skin in OperatorMenu / OwnRig
    loadGameData();
    const kavehItem = getItem('kaveh');
    assert.equal(kavehItem?.status, 'ready');
    assert.equal(kavehItem?.rig, 'own');
    const storageMap = new Map();
    const st = { getItem: (k) => storageMap.get(k) ?? null, setItem: (k, v) => storageMap.set(k, String(v)) };
    saveOperator(st, { skin: 'kaveh' });
    assert.equal(loadOperator(st).skin, 'kaveh');
    const kavehActor = new RiggedActor(lib, 'bot', 'soldier');
    kavehActor.setOperatorSkin('kaveh', { botRifle: true });
    await kavehActor.puppetReady;
    assert.equal(kavehActor.puppet?.item?.id, 'kaveh');
    kavehActor.dispose();

    const box = new ZombieMysteryBoxState();
    assert.equal(box.earnKill({ role: 'screamer' }), 110);
    assert.equal(box.earnKill({ role: 'spitter' }), 120);
    assert.equal(box.earnKill({ role: 'mutant' }), 150);
    assert.equal(box.earnKill({ role: 'tank' }), 200);
    assert.ok(box.maybeSpawnDrop({ role: 'tank', random: () => 0.99 }), 'tank kill guarantees loot drop');
  } finally {
    GLTFLoader.prototype.loadAsync = origLoad;
    GLTFLoader.prototype.setMeshoptDecoder = origMeshopt;
  }
});
