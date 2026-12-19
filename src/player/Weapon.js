import { shellPush } from './ShellCycle.js';
import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RECOVERED_WEAPON_ASSETS } from '../characters/recoveredAssets.js';
import { traceAimRay } from './AimSolution.js';
import { shotDamage } from '../combat/DamageModel.js';
import { Spring } from '../thirdParty/Spring.js';
import { assetUrl } from '../core/AssetUrl.js';
import { defaultLoadout, normalizeLoadout, getModelSpec, applyModelStats, getSkin } from '../progression/Loadout.js';
import { buildStats, normalizeBuild } from '../progression/Gunsmith.js';
import { buildAttachmentView, disposeAttachmentView } from './GunsmithView.js';
import { skinFx } from '../progression/SkinFx.js';
import { applySkin } from '../progression/WeaponSkins.js';
import { tintArms, KillCounter } from './OperatorView.js';
import { mergeRigidModel } from '../render/StaticBatcher.js';
import { extendViewArms, eyeInModelSpace, viewToWorldCameraSpace } from './ViewArms.js';
import { bindViewProfile, resolveViewCalibration, VIEW_PROFILES } from './ViewCalibration.js';
import { handTargetsFrom } from './SkinViewArms.js';
import { findArmRoots } from './ViewArms.js';
// Per-weapon viewmodel FOV (CODM-like screen size: pistols smaller, rifles big).
const VIEW_FOV_BY_WEAPON = { pistol: 72, rifle: 62, shotgun: 64, sniper: 62 };
import { RECOIL_PROFILES, RecoilState, KickSprings, fbm1, makeFlashTextures, TracerPool } from './WeaponFeel.js';

const D2R = Math.PI / 180;
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _g = new THREE.Vector3(), _v = new THREE.Vector3();
// v1.9.2: fire() used to build 5 vectors plus one clone per pellet on every shot (a shotgun pulled
// ~15 objects out of the allocator for one trigger pull). The ray maths only needs scratch space;
// every consumer either reads the values immediately or clones them itself (TracerPool.spawn).
const _rayOrigin = new THREE.Vector3(), _rayDir = new THREE.Vector3(), _rayUp = new THREE.Vector3(0, 1, 0);
const _rayRight = new THREE.Vector3(), _rayRealUp = new THREE.Vector3(), _rayPellet = new THREE.Vector3();
const _rayEnd = new THREE.Vector3(), _rayMuzzle = new THREE.Vector3();

// Multi-weapon hitscan system (rifle / pistol / shotgun).
// Patterns inspired by open-source Three.js FPS projects (mr-vance/ShooterGame,
// mohsenheydari/three-fps, weiserhei/threejs-fps — all MIT) and Source-engine
// style feel: per-weapon fire rate, magazine, reload, recoil, spread, pellets,
// plus headshot multiplier and distance damage falloff (hit registration).
export const WEAPONS = [
  { id: 'rifle',   name: 'تفنگ تهاجمی', auto: true,  damage: 22, fireRate: 0.10, mag: 30, spread: 0.012, pellets: 1, range: 120, color: 0x2b2f3a, reload: 1.4, draw: .5,  falloff: [18, 70, .6] },
  { id: 'pistol',  name: 'تپانچه',       auto: false, damage: 34, fireRate: 0.22, mag: 12, spread: 0.02,  pellets: 1, range: 100, color: 0x444a55, reload: 1.1, draw: .32, falloff: [10, 45, .55] },
  // v1.9.2: 9 pellets x 11 = 99 damage at point blank, i.e. never a one-shot on a 100 HP bot.
  { id: 'shotgun', name: 'شات‌گان',      auto: false, damage: 12, fireRate: 0.75, mag: 6,  spread: 0.09,  pellets: 9, range: 40,  color: 0x5a3a22, reload: 1.8, draw: .6,  falloff: [6, 26, .3] },
  // v0.6 bolt-action: inaccurate from the hip, pin-point through the scope; the bolt cycle drops the scope briefly.
  // v1.9.5 balance: a bolt-action that needed two body shots was strictly worse than the rifle
  // (0.40 s TTK), so nobody picked it. 105 damage inside a [55, 160, .8] band one-shots the body
  // out to ~75 m, needs two shots past that, and always one-shots the head. The 'tough' perk
  // (+25 HP) survives a body shot on purpose.
  { id: 'sniper',  name: 'تک‌تیرانداز',  auto: false, damage: 105, fireRate: 1.3,  mag: 5,  spread: 0.07,  pellets: 1, range: 220, color: 0x2f3a2c, reload: 2.6, draw: .75, falloff: [55, 160, .8], headshot: 2.5, scoped: true, scopedSpread: .0006, adsFov: 20, adsTime: .3, bolt: true },
];

import { penetrationFor } from '../combat/Penetration.js';
import { SprintOut } from './SprintOut.js';

export function findEnemyFromObject(object) {
  let current = object;
  while (current) {
    if (current.userData?.enemy) return current.userData.enemy;
    current = current.parent;
  }
  return null;
}

export function isRaycastVisible(object) {
  for (let current = object; current; current = current.parent) if (!current.visible) return false;
  return true;
}

/** The same valid target filter is used for camera previews and real shots.
 * Refresh matrices: a moved parent need not have been rendered yet this frame. */
export function firstVisibleEnemyHit(raycaster, meshes, origin, direction, range, near = 0) {
  for (const mesh of meshes) mesh.updateWorldMatrix?.(true, true);
  raycaster.set(origin, direction); raycaster.near = near; raycaster.far = range;
  return raycaster.intersectObjects(meshes, true).find(hit => {
    const target = findEnemyFromObject(hit.object);
    return isRaycastVisible(hit.object) && target && target.alive !== false;
  }) || null;
}

const GS_FIELDS = ['damage', 'fireRate', 'spread', 'scopedSpread', 'mag', 'reload', 'recoil', 'adsTime', 'falloff', 'range', 'adsFov', 'mobility', 'hipMul', 'optic', 'laser', 'quiet', 'noFlash', 'muzzleDevice', 'underbarrel', 'attachments'];

export class Weapon {
  constructor(camera, scene, getEnemyMeshes, colliders = []) {
    this.camera = camera;
    this.scene = scene;
    this.getEnemyMeshes = getEnemyMeshes;
    this.colliders = colliders;

    this.weapons = WEAPONS.map((w) => ({ ...w, ammo: w.mag, cooldown: 0, reloading: false, reloadRemaining: 0 }));
    this.index = 0;
    this.triggerDown = false;
    this.firedThisPress = false;
    this.autoCadenceWeapon = null;
    this.aimHeld = false;
    this.aimTime = 0;
    this.aimBlend = 0;
    this.shotPenalty = 0;
    this.movementPenalty = 0;
    this.bobPhase = 0;
    this.bobAmount = 0;
    this.sprintBlend = 0;
    this.sprintOut = new SprintOut();
    this.swayX = 0;
    this.swayY = 0;
    this.lastYaw = null;
    this.lastPitch = null;
    this.recoilSpring = new Spring(6, .8);
    this.baseFov = camera.fov;
    this.onHit = null;
    this.onEnemyHit = null;
    this.onImpact = null;
    this.onShot = null;
    this.onReload = null;

    this.raycaster = new THREE.Raycaster();
    this.view = new THREE.Group();
    this.recoveredModels = new Map();
    this.openStrikeModels = new Map();
    this.dustlineModels = new Map();
    this.cc0Models = new Map();
    this.cc0Loading = new Map();
    this.loadout = defaultLoadout();
    this.viewAim = null;
    camera.add(this.view);

    this.flash = new THREE.PointLight(0xffcc66, 0, 8);
    this.flash.position.set(0.18, -0.14, -1.05);
    camera.add(this.flash);
    this.flashTime = 0;

    this.buildViewModel();
    void this.loadOpenStrikeModels();
    void this.loadDustlineModels();
  }

  get current() { return this.weapons[this.index]; }
  get ammo() { return this.unarmed ? 0 : this.current.ammo; }
  get maxAmmo() { return this.unarmed ? 0 : this.current.mag; }
  get reserve() { return this.ammoSupply ? Math.max(0, this.ammoSupply[this.current.id] || 0) : null; }
  get reloading() { return this.current.reloading; }
  get name() { return this.unarmed ? 'بدون سلاح' : (this.current.displayName || this.current.name); }
  setUnarmed(on) {
    this.unarmed = !!on;
    if (this.unarmed) { this.pendingReload = null; this.setTrigger(false); }
    if (this.view) this.view.visible = !this.unarmed;
  }

  /** The OS-4 has a calibrated, reusable gun-only third-person replica.
   * Other slots retain the existing generic rifle until individually fitted. */
  thirdPersonVisual() {
    if (this.current?.id !== 'rifle' || this.loadout?.rifle?.model !== 'carbine') return null;
    const model = this.openStrikeModels?.get('rifle');
    return model ? { model, length: Math.abs(VIEW_PROFILES['os-carbine-v1'].muzzle[2]) } : null;
  }

  // Cosmetic loadout: model choice per slot + procedural skin (Loadout.js).
  /** v1.1: operator look in first person. tint: THREE.Color|null; counterColor: hex|null (legendary+). */
  setOperatorLook(tint, counterColor = null) {
    this.armTint = tint || null;
    if (counterColor !== null && counterColor !== undefined) { if (!this.killCounter || this.killCounterColor !== counterColor) { this.killCounter = new KillCounter(counterColor); this.killCounterColor = counterColor; } }
    else this.killCounter = null;
    if (this.current) this.buildViewModel();
  }
  setKillCount(n) { this.killCounter?.set(n); }
  /** v1.2: modelId → attachment build (GunsmithStore.builds). */
  setBuilds(builds) { this.builds = builds || {}; if (this.loadout) this.setLoadout(this.loadout); }
  setLoadout(loadout, { deferViewBuild = false } = {}) {
    this.loadout = normalizeLoadout(loadout);
    for (const w of this.weapons || []) {
      const base = WEAPONS.find(b => b.id === w.id);
      const spec = getModelSpec(w.id, this.loadout[w.id]?.model);
      if (!base || !spec) continue;
      const magBefore = w.mag;
      // v1.2 Gunsmith: attachments (per model) modify the model's stats.
      const build = this.gunGameTier ? {} : normalizeBuild(this.builds?.[spec.id], w.id);
      const st = buildStats({ ...base, ...applyModelStats(base, spec) }, build);
      // This object is reused across rounds. Reset mode-owned fields and
      // invalidate both balance and secondary snapshots after a rebuild.
      for (const k of GS_FIELDS) w[k] = st[k];
      w.auto = base.auto;
      w.pellets = base.pellets;
      w.muzzleVelMul = st.muzzleVelMul;
      w._balanceApplied = false;
      w.profileRevision = (w.profileRevision || 0) + 1;
      w.displayName = spec.name;
      if (w.mag !== magBefore || w.ammo > w.mag) w.ammo = w.mag;
    }
    for (const slot of Object.keys(this.loadout)) {
      const spec = getModelSpec(slot, this.loadout[slot].model);
      if (spec?.file) void this.loadCC0Model(spec);
    }
    // Only defer when the caller synchronously rebuilds via reset().
    if (this.view && !deferViewBuild) this.buildViewModel();
  }

  // CC0 guns (Guns & Explosives pack, normalised in Blender: grip/trigger at the
  // origin, muzzle down -Z, metres) are paired with the OpenStrike arms.
  loadCC0Model(spec) {
    if (this.cc0Models.has(spec.id)) return Promise.resolve(this.cc0Models.get(spec.id));
    if (this.cc0Loading.has(spec.id)) return this.cc0Loading.get(spec.id);
    const job = (async () => {
      try {
        const loader = new GLTFLoader();
        const pistol = spec.rig === 'pistol';
        const [gun, arms] = await Promise.all([
          loader.loadAsync(assetUrl(spec.file)),
          loader.loadAsync(assetUrl(pistol ? 'third-party/dustline/view_deagle.glb' : 'openstrike/weapons/carbine.glb')).catch(() => null),
        ]);
        const model = new THREE.Group();
        model.name = 'cc0-' + spec.id;
        const g = gun.scene;
        g.position.set(...(spec.offset || [0, -.03, -.05]));
        if (spec.gunScale) g.scale.setScalar(spec.gunScale);
        model.add(g);
        if (arms) {
          const keep = [];
          arms.scene.traverse((o) => {
            if (pistol ? /^(trigger|support)_hand\d*$/.test(o.name) : /^arm_[rl]$/.test(o.name)) keep.push(o);
          });
          for (const arm of keep) model.add(arm.clone(true));
        }
        if (pistol) { model.scale.setScalar(.68); model.position.set(...(spec.viewOrigin || [.24, -.23, -.55])); }
        else model.position.set(0.27, -0.27, -0.55);
        // v0.9: never show the cut end of a sleeve (see ViewArms.js).
        extendViewArms(model, eyeInModelSpace(model));
        model.traverse((object) => {
          if (!object.isMesh) return;
          object.castShadow = false; object.receiveShadow = false; object.frustumCulled = false;
        });
        model.updateMatrixWorld(true);
        // Camera-space box of the gun alone: put the front-sight tip on the crosshair when aiming.
        const box = new THREE.Box3().setFromObject(g);
        model.userData.aim = Number.isFinite(box.max.y)
          ? { x: -(box.min.x + box.max.x) / 2, y: -(box.max.y - .004) }
          : null;
        this.cc0Models.set(spec.id, model);
        const current = this.current && this.loadout?.[this.current.id];
        if (current && current.model === spec.id) this.buildViewModel();
        return model;
      } catch (error) {
        console.warn(`Could not load CC0 weapon ${spec.id}; keeping the default model.`, error);
        return null;
      } finally {
        this.cc0Loading.delete(spec.id);
      }
    })();
    this.cc0Loading.set(spec.id, job);
    return job;
  }

  async loadDustlineModels() {
    try {
      const model = (await new GLTFLoader().loadAsync(assetUrl('third-party/dustline/view_deagle.glb'))).scene;
      model.scale.setScalar(.68);
      model.position.set(.24, -.23, -.55);
      extendViewArms(model, eyeInModelSpace(model));
      model.traverse(object => {
        if (!object.isMesh) return;
        object.castShadow = false;
        object.receiveShadow = false;
        object.frustumCulled = false;
      });
      bindViewProfile(model, 'dustline-deagle-v1');
      this.dustlineModels.set('pistol', model);
      if (this.current.id === 'pistol') this.buildViewModel();
    } catch (error) {
      console.warn('Could not load Dustline pistol; using fallback.', error);
      await this.loadRecoveredModel('pistol');
    }
  }

  async loadOpenStrikeModels() {
    const loader = new GLTFLoader();
    const paths = { rifle: 'carbine', shotgun: 'shotgun' };
    await Promise.all(Object.entries(paths).map(async ([weaponId, name]) => {
      try {
        const model = (await loader.loadAsync(assetUrl(`openstrike/weapons/${name}.glb`))).scene;
        model.position.set(0.27, -0.27, -0.55);
        extendViewArms(model, eyeInModelSpace(model));
        model.traverse((object) => {
          if (!object.isMesh) return;
          object.castShadow = false;
          object.receiveShadow = false;
          object.frustumCulled = false;
        });
        if (weaponId === 'rifle') bindViewProfile(model, 'os-carbine-v1');
        this.openStrikeModels.set(weaponId, model);
        if (this.current.id === weaponId) this.buildViewModel();
      } catch (error) {
        // The recovered asset (or procedural model) remains available.
        console.warn(`Could not load OpenStrike ${name} model.`, error);
        await this.loadRecoveredModel(weaponId);
      }
    }));
  }

  async loadRecoveredModel(weaponId) {
    const asset = RECOVERED_WEAPON_ASSETS[weaponId];
    if (!asset || this.recoveredModels.has(weaponId)) return;
    const objectLoader = new OBJLoader();
    const textureLoader = new THREE.TextureLoader();
      try {
        const [model, texture] = await Promise.all([
          objectLoader.loadAsync(assetUrl(asset.model)),
          textureLoader.loadAsync(assetUrl(asset.texture)),
        ]);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 4;
        const material = new THREE.MeshStandardMaterial({
          map: texture,
          roughness: 0.62,
          metalness: 0.22,
        });
        model.traverse((object) => {
          if (!object.isMesh) return;
          object.material = material;
          object.castShadow = true;
          object.receiveShadow = true;
        });

        // The exported Unity weapons are authored lengthwise along local X.
        // Fit them to a first-person scale, point them down camera -Z, and
        // center each model on the same right-hand view-model anchor.
        model.rotation.set(...asset.rotation, asset.rotationOrder || 'XYZ');
        model.updateMatrixWorld(true);
        const unscaledBounds = new THREE.Box3().setFromObject(model);
        const unscaledSize = unscaledBounds.getSize(new THREE.Vector3());
        const longestSide = Math.max(unscaledSize.x, unscaledSize.y, unscaledSize.z);
        if (!Number.isFinite(longestSide) || longestSide <= 0) {
          throw new Error('Recovered weapon mesh has no usable geometry.');
        }
        model.scale.setScalar(asset.targetLength / longestSide);
        model.updateMatrixWorld(true);
        const center = new THREE.Box3().setFromObject(model).getCenter(new THREE.Vector3());
        model.position.set(
          asset.position[0] - center.x,
          asset.position[1] - center.y,
          asset.position[2] - center.z
        );
        model.updateMatrixWorld(true);
        model.userData.recoveredAssetId = asset.sourceMesh;
        this.recoveredModels.set(weaponId, model);
        if (this.current.id === weaponId) this.buildViewModel();
      } catch (error) {
        // Keep the low-poly procedural model if a texture/model is unavailable.
        console.warn(`Could not load recovered ${asset.displayName} view model.`, error);
      }
  }

  /** v1.2 skins 2.0: tracer / flash colour and kill effect of the weapon in hand. */
  applySkinFx(choice) {
    const skin = choice?.skin ? getSkin(choice.skin) : null;
    this.skinFx = skinFx(skin, this.fxLevels?.[choice?.skin] || 1);
    this.tracers?.mesh?.material?.color?.setHex(this.skinFx.tracer ?? 0xffd28a);
    this.flashSprite?.material?.color?.setHex(this.skinFx.flash ?? 0xffffff);
    this.flash?.color?.setHex(this.skinFx.flash ?? 0xffcc66);
  }
  setFxLevels(levels) { this.fxLevels = { ...(levels || {}) }; if (this.view) this.applySkinFx(this.loadout?.[this.current.id]); }

  /** v1.8: the operator's own arms replace the stock view-model arms (main.js builds them with SkinViewArms). */
  setSkinArms(on) {
    on = !!on;
    if (this.skinArms === on) return;
    this.skinArms = on;
    if (this.view && this.current) this.buildViewModel();
  }
  buildViewModel() {
    this.viewInstance = null;
    while (this.view.children.length) this.view.remove(this.view.children[0]);
    if (this.attachView) { disposeAttachmentView(this.attachView); this.attachView = null; }
    const w = this.current;
    const choice = this.loadout?.[w.id];
    this.applySkinFx(choice);
    const spec = choice ? getModelSpec(w.id, choice.model) : null;
    const custom = spec?.file ? this.cc0Models?.get(spec.id) : null;
    const model = custom || this.dustlineModels.get(w.id) || this.openStrikeModels.get(w.id) || this.recoveredModels.get(w.id);
    // Camera-space offset that puts the sight on the crosshair while aiming.
    this.viewAim = custom ? custom.userData.aim : (model?.userData?.aim || null);
    this.parts = null;
    if (model) {
      const instance = model.clone(true);
      if (choice?.skin) applySkin(instance, choice.skin, choice);
      // v1.1 operator skin: tinted sleeves/gloves; legendary+ wrist kill counter.
      if (this.armTint) tintArms(instance, this.armTint);
      // v1.8: where the stock arms hold this gun = the wrist targets of the operator's own arms (SkinViewArms)
      const calibration = resolveViewCalibration(instance, { inferTargets: () => handTargetsFrom(instance, eyeInModelSpace(instance)) });
      const targets = calibration.targets;
      instance.userData.viewCalibration = { source: calibration.source, profileId: calibration.profileId, reason: calibration.reason };
      if (calibration.aim) this.viewAim = calibration.aim;
      if (targets) targets.pistol = w.id === 'pistol' || spec?.rig === 'pistol';
      instance.userData.handTargets = targets;
      if (this.skinArms && targets) for (const arm of findArmRoots(instance)) arm.visible = false; // before the merge below
      this.viewInstance = instance;
      const wrist = this.killCounter && !(this.skinArms && targets) ? KillCounter.anchorIn(instance) : null;
      this.view.add(instance);
      this.view.position.set(0, 0, 0);
      this.parts = findParts(instance, model, calibration);
      // v0.9 mobile: ~21 viewmodel draw calls → ~6 (rigid parts merged per material).
      for (const g of this.mergedViewGeos || []) g.dispose();
      this.mergedViewGeos = [];
      if (this.mergeViewModel !== false) mergeRigidModel(instance, [this.parts.magNode, this.parts.boltNode, this.parts.pumpNode], this.mergedViewGeos);
      if (wrist) this.killCounter.attach(instance, wrist);
      disposeAttachmentView(this.attachView);
      this.attachView = buildAttachmentView(this.view, model, this.parts.muzzle, w);
      if (this.attachView.muzzleShift) this.parts.muzzle.z -= this.attachView.muzzleShift;
      if (this.flashSprite) this.view.add(this.flashSprite);
      this.applyViewLayer();
      return;
    }

    const mat = new THREE.MeshStandardMaterial({ color: w.color, roughness: 0.6, metalness: 0.3 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.5), mat);
    body.position.set(0.18, -0.18, -0.5);
    const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.45), mat);
    barrel.position.set(0.18, -0.14, -0.82);
    this.view.add(body, barrel);
    this.view.position.set(0, 0, 0);
    this.parts = { muzzle: new THREE.Vector3(.18, -.14, -1.05) };
    if (this.flashSprite) this.view.add(this.flashSprite);
    this.applyViewLayer();
  }

  // v0.9: the viewmodel is drawn by its own camera (fixed FOV, near .01) on a
  // separate layer, after the world, with a cleared depth buffer: it no longer
  // stretches with the world FOV and never clips into walls.
  applyViewLayer() {
    if (this.viewLayer == null || !this.view?.traverse) return;
    this.view.traverse((o) => o.layers?.set(this.viewLayer));
  }

  setAim(down) { this.aimHeld = !!down; if (down) this.inspectT = 0; }

  profile() { return RECOIL_PROFILES[this.current?.profile || this.current?.id] || RECOIL_PROFILES.rifle; }

  getSpread() {
    const w = this.current, a = this.aimBlend || 0;
    // scoped rifles: the hip spread collapses only once the scope is fully up;
    // movement hurts a scoped shot more than a rifle's
    const hip = THREE.MathUtils.lerp(w.hipMul ?? 1, 1, a); // v1.2 laser: tighter hip fire
    const base = w.scopedSpread != null ? THREE.MathUtils.lerp((w.spread || 0) * hip, w.scopedSpread, a * a * a) : (w.spread || 0) * hip * (1 - .35 * a);
    const move = (this.movementPenalty || 0) * (w.scopedSpread != null ? 1.6 : 1);
    return (base + (this.shotPenalty || 0) + move) * (1 - .22 * (this.crouchBlend || 0));
  }

  /** Scope overlay is up (main.js hides the viewmodel and shows the reticle). */
  get scoped() { return !!this.current?.scoped && (this.aimBlend || 0) > .85; }

  get busy() { return (this.drawRemaining || 0) > 0; }

  setTrigger(down) {
    // The game may prohibit attacks between render frames (death, pause, S&D).
    // Reject the edge itself: firing here is immediate, not deferred to update().
    if (down && (this.unarmed || (this.canFire && !this.canFire()))) down = false;
    const pressed = down && !this.triggerDown;
    this.triggerDown = down;
    if (!down) {
      this.firedThisPress = false;
      this.autoCadenceWeapon = null;
      return;
    }
    // A quick tap can begin and end between animation frames. Fire on the
    // rising edge so low FPS and quick mobile taps do not swallow the shot.
    const w = this.current;
    if (pressed && !w.reloading && w.cooldown <= 0 && (this.sprintBlend || 0) < .5 && !this.sprintOut?.locked && !this.busy) {
      if (w.ammo > 0) {
        this.fire(); this.firedThisPress = true;
        // A tap may be released before update sees the empty magazine.
        if (this.current === w && w.ammo <= 0 && !w.reloading) this.startReload();
        this.autoCadenceWeapon = w.auto && w.ammo > 0 && this.current === w ? w : null;
      }
      else { this.onDryFire?.(w.id); this.startReload(); }
    }
  }

  switchTo(i) {
    if (i < 0 || i >= this.weapons.length || i === this.index) return;
    if (this.lockedSlot !== null && this.lockedSlot !== undefined && i !== this.lockedSlot) return; // v1.2 Gun Game
    if (this.allowedSlots && !this.allowedSlots.has(this.weapons[i].id)) return; // Battle Royale: only picked-up weapons

    this.pendingReload = null;
    this.index = i;
    this.autoCadenceWeapon = null;
    this.inspectT = 0;
    this.drawRemaining = this.current.draw || 0;
    this.sprintOut?.reset();
    this.recoil?.reset();
    this.buildViewModel();
    if (this.onSwitch) this.onSwitch(this.current.id);
  }
  switchNext() { this.switchTo((this.index + 1) % this.weapons.length); }
  switchPrev() { this.switchTo((this.index - 1 + this.weapons.length) % this.weapons.length); }

  /** Weapon inspect (V): a cosmetic turn of the gun to show off the skin. */
  inspect() {
    const w = this.current;
    if (w.reloading || this.busy || (this.aimBlend || 0) > .05 || this.triggerDown) return false;
    this.inspectT = 2.6; this.inspectDur = 2.6;
    return true;
  }

  /** Landing impulse from Player.onLand (speed in m/s). */
  land(speed) {
    const mag = Math.min(1, Math.max(0, (speed - 5) / 10));
    this.landVel = (this.landVel || 0) - 3.2 * mag;
  }

  startReload() {
    if (this.unarmed) return;
    const w = this.current;
    if (w.reloading || w.ammo >= w.mag) return;
    if (this.ammoSupply && (this.ammoSupply[w.id] || 0) <= 0) return;
    // Buffer a tap, not a second animation or an early audio cue.
    if (this.busy) { this.pendingReload = w; return; }
    w.reloading = true;
    this.autoCadenceWeapon = null;
    w.reloadRemaining = w.reload;
    w.reloadBeat = { shells: Math.min(w.mag - w.ammo, this.ammoSupply ? this.ammoSupply[w.id] : w.mag) };
    this.inspectT = 0;
    if (this.onReload) this.onReload(w.id);
  }

  refill() {
    this.pendingReload = null;
    for (const w of this.weapons) {
      w.ammo = w.mag;
      w.reloading = false;
      w.reloadRemaining = 0;
    }
  }

  reset() {
    this.pendingReload = null;
    for (const w of this.weapons) {
      w.ammo = w.mag;
      w.cooldown = 0;
      w.reloading = false;
      w.reloadRemaining = 0;
    }
    this.triggerDown = false;
    this.firedThisPress = false;
    this.autoCadenceWeapon = null;
    this.aimHeld = false; this.aimTime = 0; this.aimBlend = 0; this.shotPenalty = 0; this.movementPenalty = 0;
    this.bobPhase = 0; this.bobAmount = 0; this.view.rotation.set(0, 0, 0);
    this.sprintBlend = 0; this.sprintOut?.reset(); this.swayX = 0; this.swayY = 0; this.lastYaw = null; this.lastPitch = null;
    this.recoilSpring?.set(0);
    this.kick?.reset(); this.recoil?.reset(); this.tracers?.clear();
    this.inspectT = 0; this.landY = 0; this.landVel = 0; this.airBlend = 0; this.crouchBlend = 0;
    if (this.camera && this.baseFov) { this.camera.fov = this.baseFov; this.camera.updateProjectionMatrix(); }
    this.index = 0;
    this.lockedSlot = null;
    this.allowedSlots = null;
    this.ammoSupply = null;
    this.unarmed = false;
    if (this.view) this.view.visible = true;
    this.drawRemaining = this.current.draw || 0;
    this.buildViewModel();
  }

  /** v1.2 Gun Game: hand over one ladder weapon (fresh mag, drawn) and lock switching to it. */
  setGunGameTier(loadout, slot) {
    this.pendingReload = null;
    this.lockedSlot = null;
    this.gunGameTier = true; // ladder guns are stock (no Gunsmith attachments)
    this.setLoadout(loadout);
    this.gunGameTier = false;
    const i = this.weapons.findIndex(w => w.id === slot);
    if (i < 0) return false;
    const w = this.weapons[i];
    w.ammo = w.mag; w.reloading = false; w.reloadRemaining = 0; w.cooldown = 0;
    this.aimHeld = false; this.triggerDown = false;
    if (i !== this.index) this.switchTo(i);
    else { this.drawRemaining = w.draw || 0; this.inspectT = 0; }
    this.lockedSlot = i;
    return true;
  }

  /**
   * Flinch when hit (idea: GUNRPG): the aim is knocked up/sideways in proportion
   * to the damage, more while scoped; it recovers like recoil. Returns the
   * severity 0..1 so the caller can add matching camera shake.
   */
  flinch(damage, opts = {}) {
    const sev = THREE.MathUtils.clamp((damage || 0) / 100 * (opts.resist ?? 1.6), 0, 1);
    if (!sev || opts.reduceMotion) return 0;
    this.recoil ||= new RecoilState(7);
    const scope = this.scoped ? 1.8 : 1;
    const side = Math.random() < .5 ? -1 : 1;
    this.recoil.y += sev * 2.4 * scope;
    this.recoil.x += side * sev * (.8 + Math.random() * .8) * scope;
    this.kick?.kick({ ...this.profile().kick, back: .01 * sev, up: 3 * sev, roll: 2.5 * sev * side, yaw: 1.2 * sev * side });
    return sev;
  }

  /**
   * Scope breathing: a slow figure-8 drift (degrees) that moves the view AND the
   * bullet. Holding breath (Shift while scoped) stills it for 3 s; running out
   * makes it worse until the lungs refill. Crouching steadies it.
   */
  updateScopeSway(dt, motion = {}) {
    this.breath ??= 1; this.swayT = (this.swayT || 0) + dt;
    const scopedW = !!this.current?.scoped, a = scopedW ? Math.pow(this.aimBlend || 0, 2) : 0;
    const holding = !!motion.holdBreath && a > .5 && !this.breathOut && this.breath > 0;
    if (holding) { this.breath = Math.max(0, this.breath - dt / 3); if (!this.breath) this.breathOut = true; }
    else { this.breath = Math.min(1, this.breath + dt / (this.breathOut ? 4 : 2.5)); if (this.breath >= 1) this.breathOut = false; }
    this.holdingBreath = holding;
    const amp = a * (holding ? .06 : this.breathOut ? .78 : .55) * (motion.crouching ? .6 : 1) * (motion.reduceMotion ? .5 : 1);
    this.swayAmp = (this.swayAmp || 0) + (amp - (this.swayAmp || 0)) * (1 - Math.exp(-4 * dt));
    const t = this.swayT, A = this.swayAmp;
    const tx = (Math.sin(t * .83) + fbm1(t * .6, 31) * .5) * A;
    const ty = (Math.sin(t * 1.66 + .7) * .55 + fbm1(t * .6, 37) * .4) * A;
    this.scopeSway ||= { x: 0, y: 0 };
    this.scopeSway.x = tx; this.scopeSway.y = ty;
  }

  /** Render-only camera offset (radians): the share of the aim punch the view follows, plus scope sway. */
  get viewPunch() {
    const r = this.recoil, vt = this.profile().viewTrack, s = this.scopeSway;
    const sx = s?.x || 0, sy = s?.y || 0;
    if (!r) return { pitch: sy * D2R, yaw: -sx * D2R };
    return { pitch: (r.y * vt + sy) * D2R, yaw: -(r.x * vt + sx) * D2R };
  }

  ensureFx() {
    if (this.fxReady || !this.camera || !this.scene) return;
    this.fxReady = true;
    this.flashTextures = makeFlashTextures(4);
    if (this.flashTextures.length) {
      this.flashSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.flashTextures[0], blending: THREE.AdditiveBlending,
        transparent: true, depthWrite: false, toneMapped: false }));
      this.flashSprite.visible = false; this.flashSprite.renderOrder = 4; this.flashSprite.raycast = () => {};
      this.view.add(this.flashSprite);
      if (this.viewLayer != null) this.flashSprite.layers.set(this.viewLayer);
    }
    this.tracers = new TracerPool(this.scene, 28);
    if (this.skinFx) this.applySkinFx(this.loadout?.[this.current.id]);
  }

  update(dt, motion = {}) {
    // The main simulation already bounds substeps to 50ms. Ignore invalid
    // time here; bound firing catch-up separately without truncating reloads.
    if (!Number.isFinite(dt) || dt <= 0) return;
    // A held trigger must not outlive a transition into a blocked game state.
    if (this.triggerDown && (this.unarmed || (this.canFire && !this.canFire()))) this.setTrigger(false);
    const fireDt = Math.min(dt, .25);
    const w = this.current;
    // Carry overshoot only across uninterrupted automatic fire. Idle, reload,
    // sprint, draw and weapon switches must never bank a burst for later.
    const carryCadence = this.autoCadenceWeapon === w && w.auto && this.triggerDown
      && !w.reloading && w.ammo > 0 && (this.sprintBlend || 0) < .5 && !this.sprintOut?.locked && !this.busy;
    const drawLeft = this.drawRemaining || 0;
    this.drawRemaining = Math.max(0, drawLeft - dt);
    const queued = this.pendingReload;
    const beginQueued = queued === w && !this.busy && !w.reloading;
    if (queued && (!this.busy || queued !== w || this.unarmed)) {
      this.pendingReload = null;
      if (beginQueued) this.startReload();
    }
    // Use simulation time, not wall-clock timers: reloads freeze while paused.
    // All equipped weapons advance, so switching away does not freeze a reload.
    for (const item of this.weapons) {
      const remaining = item.cooldown - fireDt;
      item.cooldown = item === w && carryCadence ? remaining : Math.max(0, remaining);
      if (item.reloading) {
        item.reloadRemaining = Math.max(0, item.reloadRemaining - (beginQueued && item === w ? dt - drawLeft : dt) * (this.reloadSpeed || 1));
        if (item.reloadRemaining === 0) {
          if (this.ammoSupply) {
            const avail = Math.max(0, this.ammoSupply[item.id] || 0);
            const take = Math.max(0, Math.min(item.mag - item.ammo, avail));
            item.ammo += take;
            this.ammoSupply[item.id] = avail - take;
          } else {
            item.ammo = item.mag;
          }
          item.reloading = false;
        }
      }
    }


    // Advance the semantic camera after movement/clocks and before any due
    // shots. Immediate edge shots also refresh through aimResolver (dt=0).
    this.beforeAimStep?.(dt);
    if (this.triggerDown) {
      // One step may contain several scheduled shots. Preserve fractional time
      // instead of resetting it at each render rate (C01). Cap work at four
      // shots per step and discard excess debt, never replay a long pause.
      let shots = 0;
      while ((w.auto || !this.firedThisPress) && w.cooldown <= 1e-9
        && !w.reloading && w.ammo > 0 && (this.sprintBlend || 0) < .5 && !this.sprintOut?.locked && !this.busy) {
        const overshoot = carryCadence ? Math.min(0, w.cooldown) : 0;
        this.fire();
        // onShot / onHit may synchronously advance a Gun Game tier.
        if (this.current !== w || !this.triggerDown) break;
        this.firedThisPress = true;
        w.cooldown += overshoot;
        if (++shots >= 4) { w.cooldown = Math.max(0, w.cooldown); break; }
      }
      if (this.current === w && w.ammo <= 0 && !w.reloading) this.startReload();
    }
    this.autoCadenceWeapon = this.current === w && w.auto && this.triggerDown
      && !w.reloading && w.ammo > 0 && (this.sprintBlend || 0) < .5 && !this.sprintOut?.locked && !this.busy ? w : null;

    // Smooth aim transition adapted from counter-strike-in-browser's ADS blend.
    // bolt-action: the scope drops for the first part of the bolt cycle
    const cycling = w.bolt && w.cooldown > w.fireRate * .3;
    this.aimTime = THREE.MathUtils.clamp((this.aimTime || 0) + (this.aimHeld && !w.reloading && !this.busy && !cycling ? dt : -dt) / (w.adsTime || .20), 0, 1);
    this.aimBlend = this.aimTime * this.aimTime * (3 - 2 * this.aimTime);
    if (this.attachView?.optic) this.attachView.optic.visible = this.aimBlend < .55; // the HUD reticle takes over
    this.shotPenalty = (this.shotPenalty || 0) * Math.exp(-5 * dt);
    if (this.camera && this.baseFov) {
      // v1.1.1: small FOV kick while sprinting so running reads clearly on a phone.
      const fov = THREE.MathUtils.lerp(this.baseFov, (w.adsFov || 56) * this.baseFov / 75, this.aimBlend) * (1 + (motion.reduceMotion ? .02 : .07) * (this.sprintBlend || 0) * (1 - this.aimBlend));
      if (this.viewCamera) { const vb = VIEW_FOV_BY_WEAPON[w.profile || w.id] || this.viewFov || 62; const vf = THREE.MathUtils.lerp(vb, vb - 8, this.aimBlend); if (Math.abs(this.viewCamera.fov - vf) > .001) { this.viewCamera.fov = vf; this.viewCamera.updateProjectionMatrix(); } }
      if (Math.abs(this.camera.fov - fov) > .001) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    }
    const prof = this.profile();
    this.recoil?.update(dt, prof);
    this.updateScopeSway(dt, motion);
    const kick = this.kick;
    kick?.step(dt, prof.kick.omega, prof.kick.zeta);
    this.tracers?.update(dt);
    const recoil = this.recoilSpring ? this.recoilSpring.step(dt, 0) : 0;
    const aimX = this.viewAim ? this.viewAim.x : w.id === 'pistol' ? (this.dustlineModels?.has('pistol') ? -.24 : -.22) : -.272;
    const aimY = this.viewAim ? this.viewAim.y : w.id === 'pistol' ? (this.dustlineModels?.has('pistol') ? .14 : .08) : .165;
    const rm = !!motion.reduceMotion, ads = this.aimBlend;
    // Cosmetic movement is derived from actual displacement, not requested input;
    // pushing against cover therefore doesn't make the gun bob at full speed.
    const speed = Math.max(0, Math.min(13, motion.speed || 0));
    const bobTarget = motion.grounded ? Math.min(1, speed / 6.5) : 0;
    const penaltyTarget = motion.grounded === false ? .012 : Math.min(9, speed) / 9 * .007;
    this.movementPenalty = (this.movementPenalty || 0) + (penaltyTarget - (this.movementPenalty || 0)) * (1 - Math.exp(-8 * dt));
    this.bobAmount = (this.bobAmount || 0) + (bobTarget - (this.bobAmount || 0)) * (1 - Math.exp(-10 * dt));
    this.bobPhase = (this.bobPhase || 0) + dt * (3.1 + speed * .72);
    const bob = this.bobAmount * (1 - .8 * ads) * (rm ? 0 : 1) * (1 + .6 * (this.sprintBlend || 0));
    this.crouchBlend = (this.crouchBlend || 0) + ((motion.crouching ? 1 : 0) - (this.crouchBlend || 0)) * (1 - Math.exp(-10 * dt));
    // Sprint lowers and cants the weapon (design cue: CamAndWeapAnims).
    const sprintTarget = motion.sprinting ? 1 : 0;
    this.sprintBlend = (this.sprintBlend || 0) + (sprintTarget - (this.sprintBlend || 0)) * (1 - Math.exp(-12 * dt));
    // v1.9.41: sprint-out window + visible raise curve while weapon recovers.
    this.sprintOut?.update(dt, motion.sprinting === true, this.current);
    if (this.sprintBlend > .5) this.inspectT = 0;
    const sprintPose = Math.max(this.sprintBlend, (this.sprintOut?.progress ?? 0) * 0.75) * (rm ? .5 : 1);
    // Look sway: the weapon trails fast camera turns, clamped and smoothed.
    this.swayX = this.swayX || 0; this.swayY = this.swayY || 0;
    if (this.lastYaw === undefined) this.lastYaw = null;
    if (this.camera && Number.isFinite(this.camera.rotation?.y)) {
      const yaw = this.camera.rotation.y, pitch = this.camera.rotation.x;
      if (this.lastYaw !== null && dt > 0) {
        let dYaw = yaw - this.lastYaw; if (dYaw > Math.PI) dYaw -= Math.PI * 2; if (dYaw < -Math.PI) dYaw += Math.PI * 2;
        const dPitch = pitch - this.lastPitch;
        const k = (rm ? .25 : 1) * (1 - .7 * ads);
        this.swayX = THREE.MathUtils.clamp(this.swayX + dYaw * .9 * k, -.05, .05);
        this.swayY = THREE.MathUtils.clamp(this.swayY + dPitch * .9 * k, -.04, .04);
      }
      this.lastYaw = yaw; this.lastPitch = pitch;
    }
    const swayDecay = Math.exp(-9 * dt);
    this.swayX *= swayDecay; this.swayY *= swayDecay;
    // Idle: fbm drift + two-sine breathing (Claude-of-Duty viewmodel), mostly gone in ADS.
    this.idleT = (this.idleT || 0) + dt;
    const t = this.idleT, idle = rm ? 0 : (1 - .8 * ads);
    const breath = Math.sin(t * 1.38) * .5 + Math.sin(t * .61 + 1.1) * .25;
    const idleX = fbm1(t * .5, 3) * .0045 * idle, idleY = (fbm1(t * .5, 7) * .003 + breath * .0022) * idle;
    const idleRX = (fbm1(t * .45, 11) * .009 + breath * .006) * idle, idleRY = fbm1(t * .4, 13) * .012 * idle, idleRZ = fbm1(t * .35, 19) * .008 * idle;
    // Landing dip on a spring, airborne float.
    const lw = 2 * Math.PI * 4.2, lz = .42;
    this.landY = this.landY || 0; this.landVel = this.landVel || 0;
    this.landVel = (this.landVel + lw * lw * dt * (0 - this.landY)) / (1 + 2 * lz * lw * dt + lw * lw * dt * dt);
    this.landY += this.landVel * dt;
    this.airBlend = (this.airBlend || 0) + ((motion.grounded === false ? 1 : 0) - (this.airBlend || 0)) * (1 - Math.exp(-8 * dt));
    const land = rm ? 0 : this.landY, air = rm ? 0 : this.airBlend;
    // Figure-eight bob: one lateral swing per stride pair, a dip per footstep.
    const bobX = Math.sin(this.bobPhase) * .014 * bob;
    const bobY = -Math.abs(Math.cos(this.bobPhase)) * .016 * bob;
    // Timed animations: draw, reload, inspect.
    const reloadT = w.reloading && w.reload > 0 ? THREE.MathUtils.clamp(1 - w.reloadRemaining / w.reload, 0, 1) : 0;
    const anim = { px: 0, py: 0, pz: 0, rx: 0, ry: 0, rz: 0 };
    if (w.reloading) this.reloadPose(reloadT, anim, w.id);
    else if (w.bolt && w.cooldown > 0 && w.fireRate > 0) this.boltPose(1 - w.cooldown / w.fireRate, anim);
    else this.resetParts();
    const drawDur = w.draw || 0;
    if (this.drawRemaining > 0 && drawDur > 0) {
      const e = 1 - Math.pow(this.drawRemaining / drawDur, 3);
      anim.py -= .28 * (1 - e); anim.rx -= .75 * (1 - e); anim.rz += .3 * (1 - e); anim.pz += .05 * (1 - e);
    }
    if ((this.inspectT || 0) > 0) {
      this.inspectT = Math.max(0, this.inspectT - dt);
      const it = 1 - this.inspectT / (this.inspectDur || 2.6);
      const a = ss(0, .16, it) * (1 - ss(.42, .56, it)), b = ss(.48, .62, it) * (1 - ss(.84, 1, it));
      // v0.9: softer swing so the stretched sleeves stay off screen (test/v09-arms).
      anim.ry += .6 * a - .2 * b; anim.rz += .4 * a - .5 * b; anim.rx += .08 * a + .45 * b;
      anim.px -= .1 * a + .05 * b; anim.py += .04 * a + .05 * b; anim.pz += .06 * a + .02 * b;
    }
    const reloadScale = rm ? .35 : 1;
    const visibleRecoil = (recoil + (kick ? kick.x.z * (1 - .4 * ads) : 0)) * (rm ? .4 : 1);
    const kr = rm ? .4 : (1 - .45 * ads);
    this.view.position.set(
      aimX * ads + bobX + this.swayX + .05 * sprintPose + idleX + anim.px * reloadScale,
      aimY * ads + bobY - .07 * sprintPose - this.swayY * .6 + idleY + land * .5 + air * .012 + anim.py * reloadScale,
      visibleRecoil + anim.pz * reloadScale);
    this.view.rotation.set(
      -recoil * .8 * (rm ? .4 : 1) + (kick ? kick.x.rx * kr : 0) - .38 * sprintPose + this.swayY + idleRX + land * .9 + air * .025 + anim.rx * reloadScale,
      this.swayX * 2.2 + .55 * sprintPose + (kick ? kick.x.ry * kr : 0) + idleRY + anim.ry * reloadScale,
      Math.sin(this.bobPhase) * .008 * bob + .18 * sprintPose + (kick ? kick.x.rz * kr : 0) + idleRZ + anim.rz * reloadScale);
    // The gun's share of the aim punch that the camera does not show: rotate
    // the viewmodel about the eye so the barrel points where bullets go.
    if (this.recoil && (this.recoil.x || this.recoil.y)) {
      const share = (1 - prof.viewTrack) * D2R;
      _e.set(this.recoil.y * share, -this.recoil.x * share, 0); _q.setFromEuler(_e);
      this.view.position.applyQuaternion(_q); this.view.quaternion.premultiply(_q);
    }
    if (this.flashTime > 0) {
      this.flashTime -= dt;
      this.flash.intensity = 4 * Math.max(0, Math.min(1, this.flashTime / .03));
    } else {
      this.flash.intensity = 0;
    }
    if (this.flashSprite) {
      const on = this.flashTime > 0 && !this.current?.noFlash;
      this.flashSprite.visible = on;
      if (on) this.flashSprite.material.opacity = this.flashDur ? 1 : .35 + .65 * Math.min(1, this.flashTime / .03);
    }
  }

  // Procedural reload: tilt in, mag out (the mag node really drops if the
  // model has one), new mag seated with a bump, bolt / charging handle pulled.
  reloadPose(t, a, id) {
    const tilt = ss(0, .15, t) * (1 - ss(.85, 1, t));
    a.rz -= .38 * tilt; a.rx += .14 * tilt; a.py -= .13 * tilt; a.px -= .02 * tilt;
    const parts = this.parts || {};
    // A reload can be interrupted before t=1; resetParts must restore the
    // actual moving meshes on the very next idle frame (including the pistol).
    if (this.parts) parts.dirty = true;
    if (id === 'shotgun') {
      const push = shellPush(t, this.current?.reloadBeat?.shells);
      // Present the loading port above the touch ammo strip during insertion.
      a.py += .184 * tilt; a.px -= .046 * tilt; a.rx -= .095 * tilt;
      a.py += .012 * push * tilt; a.rx += .05 * push * tilt;
      const pump = ss(.84, .9, t) * (1 - ss(.9, .97, t));
      a.pz += .035 * pump; a.rx += .05 * pump;
      if (parts.pumpNode && parts.pumpHome) parts.pumpNode.position.z = parts.pumpHome.z + .06 * pump;
      return;
    }
    const out = ss(.18, .34, t), back = ss(.5, .66, t), magDrop = out * (1 - back);
    a.py -= .018 * ss(.18, .24, t) * (1 - ss(.24, .34, t));
    const seat = ss(.62, .67, t) * (1 - ss(.67, .74, t));
    a.py += .022 * seat; a.rx += .07 * seat;
    if (parts.magNode && parts.magHome) {
      parts.magNode.position.copy(parts.magHome);
      parts.magNode.position.y -= .24 * magDrop; parts.magNode.position.z += .03 * magDrop;
      parts.magNode.rotation.x = -.45 * magDrop;
      parts.magNode.visible = !(t > .35 && t < .48);
    }
    const charge = ss(.76, .84, t) * (1 - ss(.86, .95, t));
    a.rz -= .12 * charge; a.pz += .025 * charge; a.rx -= .04 * charge;
    if (parts.boltNode && parts.boltHome) parts.boltNode.position.z = parts.boltHome.z + .05 * charge;
  }

  // Bolt cycle: roll the rifle in, lift and pull the bolt, push it home.
  boltPose(t, a) {
    const tilt = ss(.08, .25, t) * (1 - ss(.7, .92, t));
    a.rz -= .3 * tilt; a.rx += .06 * tilt; a.py -= .03 * tilt; a.px -= .015 * tilt;
    const pull = ss(.28, .42, t) * (1 - ss(.52, .66, t));
    a.pz += .012 * pull;
    const p = this.parts;
    if (p?.boltNode && p.boltHome) {
      p.boltNode.position.copy(p.boltHome); p.boltNode.position.z += .085 * pull;
      p.boltNode.rotation.z = -1.1 * ss(.2, .3, t) * (1 - ss(.66, .76, t));
      p.dirty = true;
    }
  }

  resetParts() {
    const p = this.parts; if (!p || !p.dirty) return;
    if (p.magNode && p.magHome) { p.magNode.position.copy(p.magHome); p.magNode.rotation.x = 0; p.magNode.visible = true; }
    if (p.boltNode && p.boltHome) { p.boltNode.position.copy(p.boltHome); p.boltNode.rotation.z = 0; }
    if (p.pumpNode && p.pumpHome) p.pumpNode.position.copy(p.pumpHome);
    p.dirty = false;
  }

  muzzleWorld(out = new THREE.Vector3()) {
    // v0.9 TPP: tracers start at the third-person body's barrel.
    if (this.muzzleOverride && this.muzzleOverride(out)) return out;
    const m = this.parts?.muzzle;
    if (!m || !this.view.localToWorld) return this.camera.getWorldPosition(out);
    this.view.updateMatrixWorld(true);
    if (this.viewCamera && this.camera.localToWorld) {
      // The muzzle is drawn by the viewmodel camera: find the world point the
      // world camera shows at the same pixel so tracers start at the barrel.
      out.copy(m).applyMatrix4(this.view.matrix);
      viewToWorldCameraSpace(out, this.viewCamera.fov, this.camera.fov);
      return this.camera.localToWorld(out);
    }
    return this.view.localToWorld(out.copy(m));
  }

  fire() {
    const w = this.current;
    w.ammo--;
    w.cooldown = w.fireRate;
    this.flashTime = this.flashDur || 0.05;
    this.inspectT = 0;
    this.ensureFx?.();
    const spread = this.getSpread();
    this.shotPenalty = Math.min(.025, (this.shotPenalty || 0) + ({ rifle:.0025, pistol:.004, shotgun:.006, sniper:.02 }[w.profile || w.id] || 0));
    this.recoilSpring?.kick(w.id === 'shotgun' ? 6 : 3.5);
    // Spray pattern: this shot's aim punch (shot 1 flies true).
    const prof = RECOIL_PROFILES[w.profile || w.id] || RECOIL_PROFILES.rifle;
    this.recoil ||= new RecoilState(7);
    const punch = { ...this.recoil.shot(prof, { scale: (w.recoil || 1) * (1 - .15 * (this.crouchBlend || 0)), ads: this.aimBlend || 0 }) };
    // the bullet goes where the swaying scope points
    if (this.scopeSway) { punch.x += this.scopeSway.x; punch.y += this.scopeSway.y; }
    if (this.view?.isObject3D) {
      this.kick ||= new KickSprings();
      const s = (w.recoil || 1) * (this.recoil.index === 1 ? 1.15 : .86 + Math.random() * .3);
      this.kick.kick({ ...prof.kick, back: prof.kick.back * s, up: prof.kick.up * s });
    }
    if (this.parts?.boltNode && this.parts.boltHome && w.id !== 'shotgun' && !w.bolt) {
      this.parts.boltNode.position.z = this.parts.boltHome.z + .03; this.parts.dirty = true; this.boltTime = .05;
    }
    if (this.flashSprite && this.parts?.muzzle) {
      this.flashSprite.material.map = this.flashTextures[(Math.random() * this.flashTextures.length) | 0];
      this.flashSprite.material.rotation = Math.random() * Math.PI * 2;
      this.flashSprite.position.copy(this.parts.muzzle).add(_v.set(0, 0, -.03));
      const big = w.id === 'shotgun' ? 1.5 : w.id === 'pistol' ? .8 : 1;
      this.flashSprite.scale.setScalar((this.aimBlend > .5 ? .14 : .21) * big * (.85 + Math.random() * .4));
      if (this.flashSprite.parent !== this.view) this.view.add(this.flashSprite);
    }
    if (this.onShot) this.onShot(w.id);

    this.camera.updateMatrixWorld();
    const origin = _rayOrigin, dir = _rayDir;
    this.camera.getWorldPosition(origin);
    this.camera.getWorldDirection(dir);
    // v0.9 third person: bend the eye ray onto the shoulder camera's crosshair.
    if (this.aimResolver) dir.copy(this.aimResolver(origin, dir, w.range));

    const up = _rayUp;
    const right = _rayRight.crossVectors(dir, up).normalize();
    const realUp = _rayRealUp.crossVectors(right, dir).normalize();
    if (punch.x || punch.y) {
      dir.addScaledVector(right, Math.tan(punch.x * D2R)).addScaledVector(realUp, Math.tan(punch.y * D2R)).normalize();
      right.crossVectors(dir, up).normalize(); realUp.crossVectors(right, dir).normalize();
    }

    const enemies = this.getEnemyMeshes().filter((m) => m.visible);
    let hitSomething = false;
    let headshot = false;
    let killed = false;
    const tracerFrom = this.tracers ? this.muzzleWorld(_rayMuzzle) : null;
    this.shotCount = (this.shotCount || 0) + 1;
    const tracerPellets = prof.tracerPellets || 1;
    const wantTracer = this.tracers && (this.shotCount % (prof.tracerEvery || 1) === 0);

    for (let p = 0; p < w.pellets; p++) {
      const d = _rayPellet.copy(dir);
      if (spread > 0) {
        // uniform in a disk (not a square): centre-biased like Source
        const ang = Math.random() * Math.PI * 2, rad = Math.sqrt(Math.random()) * spread;
        d.addScaledVector(right, Math.cos(ang) * rad);
        d.addScaledVector(realUp, Math.sin(ang) * rad);
        d.normalize();
      }
      if (p === 0) this.onFireIntent?.(w.id, w.pellets > 1 ? dir : d);
      const targetHit = firstVisibleEnemyHit(this.raycaster, enemies, origin, d, w.range);
      const impact = traceAimRay(origin, d, w.range, { colliders: this.colliders, targetHit, penetration: penetrationFor(w) });
      const hit = impact.hit;
      const travel = impact.distance;
      if (hit) {
        // v1.9.5: one shared, testable damage model (src/combat/DamageModel.js).
        const dmg = shotDamage(w, hit.distance, { part: hit.object.userData?.part === 'head' ? 'head' : 'body', mul: (this.damageMul || 1) * (impact.damageMul ?? 1) });
        const enemy = findEnemyFromObject(hit.object);
        if (enemy) {
          enemy.takeDamage(dmg, { part: hit.object.userData?.part || 'body', from: origin });
          if (this.onEnemyHit) this.onEnemyHit(enemy, dmg, hit.point, d, hit.object.userData?.part || 'body');
          hitSomething = true;
          headshot ||= hit.object.userData?.part === 'head';
          killed ||= enemy.alive === false;
        }
      } else if (impact.normal && this.onImpact && !impact.pierced) {
        this.onImpact(impact.point, impact.normal, impact.box);
      }
      if (wantTracer && p < tracerPellets) this.tracers.spawn(tracerFrom, _rayEnd.copy(origin).addScaledVector(d, travel));
    }
    if (hitSomething && this.onHit) this.onHit({ headshot, killed });
  }
}

// Named sub-parts used by the procedural reload / fire animation, plus the
// muzzle position (view space) for the flash sprite and tracers.
function findParts(instance, template, calibration) {
  const parts = { dirty: true };
  for (const key of ['mag', 'bolt']) {
    const name = calibration?.parts?.[key];
    if (name) parts[key + 'Node'] = instance.getObjectByName(name);
  }
  instance.traverse((o) => {
    const n = (o.name || '').toLowerCase();
    if (!parts.magNode && /^(mag|magazine)(\.\d+)?$/.test(n)) parts.magNode = o;
    if (!parts.boltNode && /^(bolt|charging_handle|slide)(\.\d+)?$/.test(n)) parts.boltNode = o;
    if (!parts.pumpNode && /^(pump|fore_stock|forend)(\.\d+)?$/.test(n)) parts.pumpNode = o;
  });
  for (const k of ['mag', 'bolt', 'pump']) if (parts[k + 'Node']) parts[k + 'Home'] = parts[k + 'Node'].position.clone();
  if (calibration?.muzzle) parts.muzzle = calibration.muzzle.clone();
  else {
    if (!template.userData.muzzle) template.userData.muzzle = computeMuzzle(template);
    parts.muzzle = template.userData.muzzle.clone();
  }
  return parts;
}

function computeMuzzle(root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4();
  if (root.parent) inv.copy(root.parent.matrixWorld).invert();
  let named = null;
  root.traverse((o) => { if (!named && /muzzle/i.test(o.name || '')) named = o; });
  if (named) {
    const box = new THREE.Box3().setFromObject(named);
    const c = box.isEmpty() ? named.getWorldPosition(new THREE.Vector3()) : box.getCenter(new THREE.Vector3());
    if (!box.isEmpty()) c.z = box.min.z;
    return c.applyMatrix4(inv);
  }
  // Otherwise: the front-most 3 cm of the gun meshes (arms excluded).
  let minZ = Infinity; const pts = [];
  const v = new THREE.Vector3();
  root.traverse((o) => {
    if (!o.isMesh || /arm|hand|glove|sleeve/i.test(o.name || '')) return;
    const pos = o.geometry.attributes.position; const step = Math.max(1, Math.floor(pos.count / 6000));
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).applyMatrix4(inv);
      pts.push(v.x, v.y, v.z); if (v.z < minZ) minZ = v.z;
    }
  });
  if (!Number.isFinite(minZ)) return new THREE.Vector3(.18, -.14, -1.05);
  let sx = 0, sy = 0, n = 0;
  for (let i = 0; i < pts.length; i += 3) if (pts[i + 2] < minZ + .03) { sx += pts[i]; sy += pts[i + 1]; n++; }
  return new THREE.Vector3(sx / n, sy / n, minZ);
}
