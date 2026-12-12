import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { createGltfLoader } from '../core/GltfLoader.js';
import { assetUrl } from '../core/AssetUrl.js';
import { buildLods, LOD_TABLE } from '../characters/CharacterOptimizer.js';
import { RealZombie } from '../characters/RealZombie.js';
import { AnimatedZombie } from '../characters/AnimatedZombie.js';
import { Operator } from '../characters/Operator.js';
import { RECOVERED_ZOMBIE_ASSET } from '../characters/recoveredAssets.js';
import { RiggedLibrary, RiggedActor } from '../characters/RiggedCharacters.js';
import { botOperatorSkin } from '../characters/OperatorSkins.js';

export function buildFallbackEnemyModel(enemy) {
  const isZombie = enemy.kind === 'zombie';
  enemy.fallbackVisual = new THREE.Group();
  const bodyMaterial = new THREE.MeshStandardMaterial({
    color: isZombie ? 0x62734b : 0x58634d,
    roughness: 0.78,
    metalness: 0.02,
  });
  const skinMaterial = new THREE.MeshStandardMaterial({
    color: isZombie ? 0x9b9a69 : 0xd7ab8d,
    roughness: 0.9,
  });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.4, 0.9, 4, 8), bodyMaterial);
  body.position.y = 0.9;
  body.castShadow = true;
  body.userData.part = 'body';
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 12), skinMaterial);
  head.position.y = 1.7;
  head.castShadow = true;
  head.userData.part = 'head';
  enemy.fallbackVisual.add(body, head);
  enemy.head = head;

  if (!isZombie) {
    // Lightweight tactical silhouette: deliberately procedural, not the
    // OpenStrike operator rig. Shared materials belong to this actor.
    const kit = new THREE.MeshStandardMaterial({ color: 0x303a33, roughness: 0.84 });
    const cloth = new THREE.MeshStandardMaterial({ color: 0x66715a, roughness: 0.95 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x262b28, roughness: 0.66, metalness: 0.18 });
    const mesh = (geometry, material, x, y, z, part = 'body') => {
      const obj = new THREE.Mesh(geometry, material);
      obj.position.set(x, y, z); obj.userData.part = part; obj.castShadow = true;
      enemy.fallbackVisual.add(obj); return obj;
    };
    mesh(new THREE.BoxGeometry(.65,.68,.36), kit, 0, 1.04, .18);
    mesh(new THREE.BoxGeometry(.70,.18,.57), kit, 0, 1.88, 0, 'head');
    mesh(new THREE.BoxGeometry(.46,.12,.10), dark, 0, 1.73, .25, 'head');
    enemy.botLegL = mesh(new THREE.BoxGeometry(.25,.58,.28), cloth, -.19, .30, 0);
    enemy.botLegR = mesh(new THREE.BoxGeometry(.25,.58,.28), cloth, .19, .30, 0);
    enemy.botArmL = mesh(new THREE.BoxGeometry(.19,.58,.20), cloth, -.44, 1.18, .10);
    enemy.botArmR = mesh(new THREE.BoxGeometry(.19,.58,.20), cloth, .44, 1.18, .10);
    enemy.botArmL.rotation.x = -.65; enemy.botArmR.rotation.x = -.65;
    mesh(new THREE.BoxGeometry(.12,.13,.70), dark, .22, 1.23, .42);
    mesh(new THREE.BoxGeometry(.08,.08,.48), dark, .22, 1.25, .90);
  }

  if (isZombie) {
    const armGeometry = new THREE.CapsuleGeometry(0.115, 0.58, 3, 6);
    const leftArm = new THREE.Mesh(armGeometry, skinMaterial);
    leftArm.position.set(-0.43, 1.1, 0.06);
    leftArm.rotation.z = -0.75;
    leftArm.castShadow = true;
    leftArm.userData.part = 'body';
    const rightArm = new THREE.Mesh(armGeometry, skinMaterial);
    rightArm.position.set(0.43, 1.1, 0.06);
    rightArm.rotation.z = 0.75;
    rightArm.castShadow = true;
    rightArm.userData.part = 'body';
    const eyeMaterial = new THREE.MeshBasicMaterial({ color: 0xf07d43 });
    const leftEye = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 6), eyeMaterial);
    const rightEye = leftEye.clone();
    leftEye.position.set(-0.105, 1.73, 0.248);
    rightEye.position.set(0.105, 1.73, 0.248);
    const callerMat = new THREE.MeshBasicMaterial({ color: 0x8dff5a });
    const callerGlow = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), callerMat);
    callerGlow.position.set(0, 1.38, -0.18);
    callerGlow.userData.part = 'body';
    callerGlow.visible = enemy.role === 'caller';
    enemy.callerGlow = callerGlow;
    enemy.fallbackVisual.add(leftArm, rightArm, leftEye, rightEye, callerGlow);
    enemy.leftArm = leftArm;
    enemy.rightArm = rightArm;
  }
  enemy.group.add(enemy.fallbackVisual);
}

export function applyRiggedVisual(enemy, library, force = false) {
  if (!library || (enemy.animatedZombie && !force)) return;
  try {
    const actor = new RiggedActor(library, enemy.kind === 'zombie' ? 'zombie' : 'bot', enemy.role, enemy.manager.riggedGunTemplate);
    if (enemy.kind === 'bot') {
      const tier = enemy.manager.graphicsTier || 'medium';
      const friendly = enemy.team === 'ally';
      const skin = friendly ? 'soldier' : botOperatorSkin(enemy.lookIndex, enemy.manager.botDifficulty);
      actor.setOperatorSkin(skin, { team: friendly ? 'ally' : 'enemy', quality: tier, gear: tier !== 'low', botRifle: true });
    }
    if (enemy.animatedZombie) { enemy.animatedZombie.dispose(); enemy.group.remove(enemy.animatedZombie.group); }
    if (enemy.operator) { enemy.group.remove(enemy.operator.group); enemy.operator = null; }
    enemy.animatedZombie = actor;
    enemy.group.add(actor.group);
    enemy.fallbackVisual.visible = false;
    if (enemy.recoveredVisual) enemy.recoveredVisual.visible = false;
  } catch (error) {
    console.warn('Rigged character unavailable; keeping previous visual.', error);
  }
}

export function applyOperatorVisual(enemy, template) {
  if (enemy.kind !== 'bot' || enemy.operator || enemy.animatedZombie || !template) return;
  try {
    enemy.operator = new Operator(template, 'ranger', enemy.manager.operatorGunTemplate);
    enemy.group.add(enemy.operator.group);
    enemy.fallbackVisual.visible = false;
  } catch (error) {
    console.warn('OpenStrike operator unavailable; using fallback.', error);
  }
}

export function applyRecoveredVisual(enemy, template) {
  if (enemy.kind !== 'zombie' || enemy.recoveredVisual || enemy.animatedZombie || !template) return;
  const visual = template.clone(true);
  visual.traverse((object) => {
    if (!object.isMesh) return;
    if (object.geometry) object.geometry = object.geometry.clone();
    if (Array.isArray(object.material)) {
      object.material = object.material.map((material) => material.clone());
    } else if (object.material) {
      object.material = object.material.clone();
    }
    object.userData.part = object.name.toLowerCase().includes('head') ? 'head' : 'body';
    object.castShadow = true;
    object.receiveShadow = true;
  });
  enemy.recoveredVisual = visual;
  enemy.group.add(visual);
  enemy.fallbackVisual.visible = false;
}

export function applyAnimatedZombieVisual(enemy, template) {
  if (enemy.kind !== 'zombie' || enemy.animatedZombie || !template) return;
  try {
    enemy.animatedZombie = new AnimatedZombie(template);
    enemy.group.add(enemy.animatedZombie.group);
    enemy.fallbackVisual.visible = false;
    if (enemy.recoveredVisual) enemy.recoveredVisual.visible = false;
  } catch (error) {
    console.warn('Animated zombie unavailable; using fallback.', error);
  }
}

export function applyRealZombieVisual(enemy, template) {
  if (enemy.kind !== 'zombie' || enemy.animatedZombie || !template) return;
  try {
    enemy.animatedZombie = new RealZombie(template);
    enemy.group.add(enemy.animatedZombie.group);
    enemy.fallbackVisual.visible = false;
    if (enemy.recoveredVisual) enemy.recoveredVisual.visible = false;
  } catch (error) {
    console.warn('Realistic zombie unavailable; using fallback.', error);
  }
}

export function loadRiggedAssets(manager) {
  if (manager.riggedLibrary || manager.riggedLoading || typeof document === 'undefined') return manager.riggedLoading;
  if (typeof location !== 'undefined' && location.search.includes('norig')) return null;
  const loader = createGltfLoader();
  manager.riggedLoading = Promise.all([
    RiggedLibrary.load(loader, assetUrl),
    loader.loadAsync(assetUrl('third-party/cc0-guns/bot_rifle.glb')).catch(() => null),
  ]).then(([library, gun]) => {
    if (gun) {
      gun.scene.userData.length = .56; manager.riggedGunTemplate = gun.scene;
      // v0.9: the 4.8k-triangle bot rifle follows the body's LOD switch.
      try { gun.scene.traverse(o => { if (o.isMesh && o.geometry.index && !LOD_TABLE.has(o.geometry)) buildLods(o.geometry); }); }
      catch (e) { console.warn('Bot rifle LODs skipped.', e); }
    }
    manager.riggedLibrary = library;
    for (const enemy of manager.enemies) {
      if (enemy.kind === 'zombie' ? manager.useRealZombies : manager.useDetailedBots) enemy.setRigged(library, true);
    }
  }).catch(error => console.warn('Rigged characters failed to load; using previous visuals.', error))
    .finally(() => { manager.riggedLoading = null; });
  return manager.riggedLoading;
}

export async function loadOperatorAssets(manager) {
  try {
    const loader = createGltfLoader();
    const [operator, gun] = await Promise.allSettled([
      loader.loadAsync(assetUrl('openstrike/characters/operator.glb')),
      loader.loadAsync(assetUrl('openstrike/weapons/carbine.glb')),
    ]);
    if (operator.status !== 'fulfilled') throw operator.reason;
    manager.operatorTemplate = operator.value;
    manager.operatorGunTemplate = gun.status === 'fulfilled' ? gun.value : null;
    if (manager.useDetailedBots) for (const enemy of manager.enemies) enemy.setOperator(manager.operatorTemplate);
  } catch (error) {
    console.warn('OpenStrike operator failed to load; retaining procedural bot.', error);
  }
}

export async function loadRealZombieAssets(manager) {
  const base = 'third-party/city-zombie/';
  try {
    const loader = new FBXLoader();
    const textureLoader = new THREE.TextureLoader();
    const filenames = ['InfectedCityMan_City_Infected_Man_Body1', 'InfectedCityMan_City_Man_Infected_Outfit1'];
    const [model, ...textures] = await Promise.all([
      loader.loadAsync(assetUrl(base + 'model.fbx')),
      ...filenames.flatMap(n => ['_BaseColor.png', '_Normal.png'].map(suffix => textureLoader.loadAsync(assetUrl(base + n + suffix))))
    ]);
    textures[0].colorSpace = textures[2].colorSpace = THREE.SRGBColorSpace;
    model.traverse(object => {
      if (!object.isSkinnedMesh) return;
      const original = Array.isArray(object.material) ? object.material : [object.material];
      const mapped = original.map(material => {
        const body = material.name.toLowerCase().includes('body');
        return new THREE.MeshStandardMaterial({ map: textures[body ? 0 : 2], normalMap: textures[body ? 1 : 3], roughness: .95 });
      });
      object.material = mapped.length === 1 ? mapped[0] : mapped;
    });
    model.animations = []; // Only our own procedural poses are used.
    manager.realZombieTemplate = model;
    if (manager.useRealZombies && manager.mode === 'zombie') {
      for (const enemy of manager.enemies) enemy.setRealZombie(model);
    }
  } catch (error) {
    console.warn('City zombie failed to load; retaining fallback.', error);
  }
}

export function chooseZombieTemplateByPosition(zombieTemplates, position) {
  if (!zombieTemplates?.length) return null;
  const seed = Math.abs(Math.round(position.x * 7 + position.z * 11));
  return zombieTemplates[seed % zombieTemplates.length];
}

export async function loadAnimatedZombieAssets(manager) {
  const loader = createGltfLoader();
  const urls = ['zombie_a.glb', 'zombie_b.glb', 'zombie_c.glb'];
  const results = await Promise.allSettled(urls.map(file =>
    loader.loadAsync(assetUrl(`third-party/quaternius/${file}`))));
  manager.zombieTemplates = results.filter(result => result.status === 'fulfilled').map(result => result.value);
  for (const result of results) if (result.status === 'rejected') console.warn('Zombie asset failed:', result.reason);
  if (manager.useStylizedZombies) {
    for (const enemy of manager.enemies) enemy.setAnimatedZombie(manager.chooseZombieTemplate(enemy.group.position));
  }
}

export async function loadRecoveredZombieAssets(manager) {
  try {
    const objectLoader = new OBJLoader();
    const textureLoader = new THREE.TextureLoader();
    const [importedModel, texture] = await Promise.all([
      objectLoader.loadAsync(assetUrl(RECOVERED_ZOMBIE_ASSET.model)),
      textureLoader.loadAsync(assetUrl(RECOVERED_ZOMBIE_ASSET.texture)),
    ]);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    const sourceMesh = importedModel.getObjectByProperty('isMesh', true);
    if (!sourceMesh) throw new Error('Recovered ZombieC OBJ contains no mesh.');

    importedModel.updateMatrixWorld(true);
    const sourceBounds = new THREE.Box3().setFromObject(importedModel);
    const sourceSize = sourceBounds.getSize(new THREE.Vector3());
    const sourceHeight = sourceSize.y;
    if (!Number.isFinite(sourceHeight) || sourceHeight <= 0) {
      throw new Error('Recovered ZombieC mesh has no usable height.');
    }
    const material = new THREE.MeshStandardMaterial({
      map: texture,
      roughness: 0.9,
      metalness: 0,
      alphaTest: 0.45,
    });
    importedModel.traverse((object) => {
      if (!object.isMesh) return;
      object.material = material;
      object.userData.part = 'body';
      object.castShadow = true;
      object.receiveShadow = true;
    });

    // OBJ preserves the bind pose but not the rig. Keep a non-rendering head
    // hit volume so the existing headshot damage behavior still works.
    const hitboxMaterial = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      colorWrite: false,
      depthWrite: false,
      visible: false,
    });
    const headHitbox = new THREE.Mesh(
      new THREE.SphereGeometry(sourceHeight * 0.085, 10, 8),
      hitboxMaterial
    );
    headHitbox.name = 'ZombieC_HeadHitbox';
    headHitbox.userData.part = 'head';
    const sourceCenter = sourceBounds.getCenter(new THREE.Vector3());
    headHitbox.position.set(sourceCenter.x, sourceBounds.min.y + sourceHeight * 0.88, sourceCenter.z);
    importedModel.add(headHitbox);
    const model = importedModel;
    model.scale.setScalar(RECOVERED_ZOMBIE_ASSET.targetHeight / sourceHeight);
    model.updateMatrixWorld(true);
    const fittedBounds = new THREE.Box3().setFromObject(model);
    const fittedCenter = fittedBounds.getCenter(new THREE.Vector3());
    model.position.set(-fittedCenter.x, -fittedBounds.min.y, -fittedCenter.z);
    model.userData.recoveredAssetId = RECOVERED_ZOMBIE_ASSET.sourceMesh;
    model.updateMatrixWorld(true);

    manager.recoveredZombieTemplate = model;
    for (const enemy of manager.enemies) enemy.setRecoveredVisual(model);
  } catch (error) {
    // Keep the original procedural zombie if browser loading fails.
    console.warn('Could not load recovered ZombieC character model.', error);
  }
}
