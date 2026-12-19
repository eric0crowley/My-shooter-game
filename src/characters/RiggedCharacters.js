import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { zombieMaterial } from './ZombieLook.js';
import { optimizeCharacter, buildLods } from './CharacterOptimizer.js';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import { applyOperatorSkin, getOperatorSkin } from './OperatorSkins.js';
import { loadOperatorBody, attachOperatorBody, detachOperatorBody } from './OperatorModels.js';
import { assetUrl } from '../core/AssetUrl.js';
import { loadOwnRig, OwnRigPuppet } from './OwnRig.js';
import { syncSoldierLobbyGun, updateSoldierLobbyGun } from '../ui/SoldierLobbyGun.js';
import { applyCameraDitherToRoot } from '../render/CameraDither.js';
import { HurtFlinch } from './HurtFlinch.js';
import { FootIK, findFootIkBones } from './FootIK.js';

function findUpperFlinchBones(root) {
  if (!root || typeof root.getObjectByName !== 'function') return {};
  const spine = root.getObjectByName('Spine') || root.getObjectByName('spine_01') || root.getObjectByName('spine') || null;
  const chest = root.getObjectByName('Spine2') || root.getObjectByName('Spine1') || root.getObjectByName('spine_03') || root.getObjectByName('spine_02') || root.getObjectByName('chest') || null;
  const head = root.getObjectByName('Head') || root.getObjectByName('head') || null;
  return { spine, chest, head };
}

// Characters re-skinned onto Quaternius' Universal Animation Library skeleton
// (CC0). Every enemy owns its skeleton clone and mixer; geometry, materials and
// clips are shared and must never be disposed by the actor.
export const RIG_ASSETS = {
  soldier: 'third-party/ual-characters/soldier.glb',
  zombie: 'third-party/ual-characters/zombie.glb',
  animations: 'third-party/ual-characters/animations.glb',
};

// Gameplay roles (design doc 01 + Rodin zombie pack: Walker / Screamer / Mutant + Stalker / Breaker / Caller).
// Visual clip choices, scale and telegraph timing live here so tests can check them.
export const ZOMBIE_ROLES = {
  walker: {
    idle: 'Zombie_Idle_Loop', move: 'Zombie_Walk_Fwd_Loop', attack: 'Zombie_Scratch', hit: 'Hit_Chest', death: 'Death01',
    moveRate: 1.05, moveRefSpeed: 2.55, scale: 1, tint: 0xffffff,
    health: 1, speed: 1, damage: 1, attackRate: 1, windup: .5, reach: 1.55,
  },
  screamer: {
    idle: 'Zombie_Idle_Loop', move: 'Sprint_Loop', attack: 'Zombie_Scratch', hit: 'Hit_Head', death: 'Death01',
    moveRate: .95, moveRefSpeed: 5.28, scale: 1.0, tint: 0xf4e8ec,
    health: .85, speed: 1.48, dashSpeed: 1.38, dashRange: 11.5, damage: 1.85, attackRate: .95, windup: .32, reach: 1.65,
  },
  mutant: {
    idle: 'Zombie_Idle_Loop', move: 'Zombie_Walk_Fwd_Loop', attack: 'Melee_Hook', hit: 'Hit_Knockback', death: 'Death01',
    moveRate: .72, moveRefSpeed: 3.06, scale: 1.15, tint: 0xb7d9c2,
    health: 2.8, speed: .68, armorScale: .62, damage: 2.2, attackRate: 1.65, windup: .85, reach: 1.95,
  },
  stalker: {
    idle: 'Zombie_Idle_Loop', move: 'Sprint_Loop', attack: 'Punch_Cross', hit: 'Hit_Head', death: 'Death01',
    moveRate: .92, moveRefSpeed: 5.28, scale: .96, tint: 0xb8c4b0,
    health: .7, speed: 1.55, damage: .8, attackRate: .85, windup: .34, reach: 1.45,
  },
  breaker: {
    idle: 'Zombie_Idle_Loop', move: 'Zombie_Walk_Fwd_Loop', attack: 'Melee_Hook', hit: 'Hit_Knockback', death: 'Death01',
    moveRate: .72, moveRefSpeed: 3.06, scale: 1.2, tint: 0xd7b7a6,
    health: 2.6, speed: .68, damage: 2.1, attackRate: 1.6, windup: .9, reach: 1.95,
  },
  // Roadmap 0.11 (docs/ZOMBIE-AI-FA.md): Caller (هجوم‌آور) — zero melee damage; rushes
  // inside call range, telegraphs a brief scream, summons a rear mob & wakes wanderers, then flees.
  caller: {
    idle: 'Zombie_Idle_Loop', move: 'Sprint_Loop', attack: 'Zombie_Scratch', hit: 'Hit_Head', death: 'Death01',
    moveRate: .95, moveRefSpeed: 5.17, scale: .94, tint: 0x9ce07a,
    health: .65, speed: 1.32, damage: 0, attackRate: 8, windup: .4, reach: 3.5,
  },
  // Rodin Spitter (تف‌کن): ranged acid projectile + pooled toxic puddle AoE with clear telegraph.
  spitter: {
    idle: 'Zombie_Idle_Loop', move: 'Zombie_Walk_Fwd_Loop', attack: 'Zombie_Scratch', hit: 'Hit_Head', death: 'Death01',
    moveRate: .95, moveRefSpeed: 2.55, scale: .98, tint: 0xd9f5c4,
    health: .85, speed: .92, damage: .85, attackRate: 2.4, windup: .55, reach: 1.55, spitRange: 14.5, spitMinRange: 3.2,
  },
  // Rodin Tank (تانک): heavily armored juggernaut, high HP, 50% body armor mitigation, slow & heavy melee.
  tank: {
    idle: 'Zombie_Idle_Loop', move: 'Zombie_Walk_Fwd_Loop', attack: 'Melee_Hook', hit: 'Hit_Knockback', death: 'Death01',
    moveRate: .62, moveRefSpeed: 3.06, scale: 1.28, tint: 0xd0e2d6,
    health: 4.2, speed: .58, armorScale: .5, damage: 2.6, attackRate: 1.9, windup: 1.0, reach: 2.1,
  },
};

const ZOMBIE_OWN_CLIP_SPEEDS = { walk: 1.692, jog: 1.873, sprint: 6.026 };
export const ZOMBIE_OWN_SPECS = Object.freeze({
  walker: {
    id: 'zombie_walker', operatorId: 'walker', rig: 'own', shading: 'standard',
    model: 'assets/characters/walker/model.glb',
    clips: { core: 'assets/characters/immortal/clips-core.glb' },
    bodyClips: { idle: 'idle', move: 'walk', sprint: 'jog', attack: 'hitBig', hit: 'hit', hitHead: 'hitHead', death: 'death' },
    clipSpeeds: ZOMBIE_OWN_CLIP_SPEEDS,
  },
  screamer: {
    id: 'zombie_screamer', operatorId: 'screamer', rig: 'own', shading: 'standard',
    model: 'assets/characters/screamer/model.glb',
    clips: { core: 'assets/characters/immortal/clips-core.glb' },
    bodyClips: { idle: 'idle', move: 'sprint', sprint: 'sprint', attack: 'hitBig', hit: 'hit', hitHead: 'hitHead', death: 'death' },
    clipSpeeds: ZOMBIE_OWN_CLIP_SPEEDS,
  },
  mutant: {
    id: 'zombie_mutant', operatorId: 'mutant', rig: 'own', shading: 'standard',
    model: 'assets/characters/mutant/model.glb',
    clips: { core: 'assets/characters/immortal/clips-core.glb' },
    bodyClips: { idle: 'idle', move: 'walk', sprint: 'jog', attack: 'hitBig', hit: 'hit', hitHead: 'hitHead', death: 'death' },
    clipSpeeds: ZOMBIE_OWN_CLIP_SPEEDS,
  },
  spitter: {
    id: 'zombie_spitter', operatorId: 'spitter', rig: 'own', shading: 'standard',
    model: 'assets/characters/spitter/model.glb',
    clips: { core: 'assets/characters/immortal/clips-core.glb' },
    bodyClips: { idle: 'idle', move: 'walk', sprint: 'jog', attack: 'hitBig', hit: 'hit', hitHead: 'hitHead', death: 'death' },
    clipSpeeds: ZOMBIE_OWN_CLIP_SPEEDS,
  },
  tank: {
    id: 'zombie_tank', operatorId: 'tank', rig: 'own', shading: 'standard',
    model: 'assets/characters/tank/model.glb',
    clips: { core: 'assets/characters/immortal/clips-core.glb' },
    bodyClips: { idle: 'idle', move: 'walk', sprint: 'jog', attack: 'hitBig', hit: 'hit', hitHead: 'hitHead', death: 'death' },
    clipSpeeds: ZOMBIE_OWN_CLIP_SPEEDS,
  },
});

export const ZOMBIE_OWN_MODEL_BY_ROLE = Object.freeze({
  walker: 'walker',
  screamer: 'screamer',
  stalker: 'screamer',
  caller: 'screamer',
  mutant: 'mutant',
  breaker: 'mutant',
  spitter: 'spitter',
  tank: 'tank',
});

export const SOLDIER_CLIPS = {
  idle: 'Pistol_Idle_Loop', walk: 'Walk_Loop', jog: 'Jog_Fwd_Loop', move: 'Jog_Fwd_Loop', sprint: 'Sprint_Loop',
  jump: 'Jump_Loop', land: 'Jump_Land', roll: 'Roll',
  aim: 'Pistol_Aim_Neutral', shoot: 'Pistol_Shoot', reload: 'Pistol_Reload',
  melee: 'Melee_Hook', throw: 'OverhandThrow',
  hit: 'Hit_Chest', hitHead: 'Hit_Head', hitBig: 'Hit_Chest',
  death: 'Death01', death2: 'Hit_Knockback',
};

// Deterministic role mix: no Breakers/Mutants/Tanks before wave 3, no Screamers/Stalkers/Callers/Spitters before wave 2,
// and bounded concurrent elites so encounters stay readable.
export function chooseZombieRole(wave, alive = { stalker: 0, breaker: 0, caller: 0, screamer: 0, mutant: 0, spitter: 0, tank: 0 }, random = Math.random) {
  const level = Math.max(1, Math.floor(wave || 1));
  const r = random();
  if (level >= 3 && (alive.breaker || 0) < 1 && r < Math.min(.16, .05 + level * .015)) return 'breaker';
  if (level >= 3 && (alive.tank || 0) < 1 && r >= .16 && r < .20) return 'tank';
  if (level >= 2 && (alive.screamer || 0) < 2 && r >= .20 && r < .36) return 'screamer';
  if (level >= 3 && (alive.mutant || 0) < 1 && r >= .36 && r < .44) return 'mutant';
  if (level >= 2 && (alive.caller || 0) < 1 && r >= .45 && r < .45 + Math.min(.16, .06 + level * .02)) return 'caller';
  if (level >= 2 && (alive.spitter || 0) < 1 && r >= .61 && r < .68) return 'spitter';
  if (level >= 2 && (alive.stalker || 0) < 3 && r > 1 - Math.min(.32, .12 + level * .03)) return 'stalker';
  return 'walker';
}

export function applyRole(plan, role) {
  const spec = ZOMBIE_ROLES[role] || ZOMBIE_ROLES.walker;
  return {
    ...plan,
    role,
    health: Math.round(plan.health * spec.health),
    speed: plan.speed * spec.speed,
    damage: Math.round(plan.damage * spec.damage),
    attackRate: plan.attackRate * spec.attackRate,
    attackRange: spec.reach,
    windup: spec.windup,
  };
}

export class RiggedLibrary {
  constructor(soldier, zombie, clips) {
    this.soldier = soldier;
    this.zombie = zombie;
    this.clips = new Map(clips.map(clip => [clip.name, clip]));
  }
  // One shared parse per page: the enemy manager and the menu stage both use it.
  static load(loader, url) {
    if (!RiggedLibrary.shared) {
      RiggedLibrary.shared = RiggedLibrary.loadFresh(loader, url);
      RiggedLibrary.shared.catch(() => { RiggedLibrary.shared = null; });
    }
    return RiggedLibrary.shared;
  }
  static async loadFresh(loader, url) {
    const [soldier, zombie, anims] = await Promise.all([
      loader.loadAsync(url(RIG_ASSETS.soldier)),
      loader.loadAsync(url(RIG_ASSETS.zombie)),
      loader.loadAsync(url(RIG_ASSETS.animations)),
    ]);
    for (const gltf of [soldier, zombie]) gltf.scene.traverse(o => {
      if (!o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (!m) continue;
        m.roughness = Math.max(m.roughness ?? .8, .55);
        m.envMapIntensity = .6;
      }
    });
    // v0.9: 14 soldier parts → 3 draw calls + LODs; zombies (3 named parts
    // the zombie shader needs) only get LOD index buffers.
    await optimizeCharacter(soldier.scene).catch(e => console.warn('Soldier optimisation skipped.', e));
    try {
      await MeshoptSimplifier.ready;
      zombie.scene.traverse(o => { if (o.isSkinnedMesh && o.geometry.index) buildLods(o.geometry); });
    } catch (e) { console.warn('Zombie LODs skipped.', e); }
    return new RiggedLibrary(soldier.scene, zombie.scene, anims.animations);
  }
}

const hitMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, colorWrite: false, depthWrite: false, visible: false });
export class RiggedActor {
  constructor(library, kind = 'zombie', role = 'walker', gunTemplate = null) {
    this.kind = kind;
    this.role = kind === 'zombie' ? (ZOMBIE_ROLES[role] ? role : 'walker') : 'soldier';
    this.spec = kind === 'zombie' ? ZOMBIE_ROLES[this.role] : null;
    this.clipNames = kind === 'zombie' ? this.spec : SOLDIER_CLIPS;
    this.group = new THREE.Group();
    this.model = cloneSkeleton(kind === 'zombie' ? library.zombie : library.soldier);
    const scale = this.spec?.scale ?? 1;
    this.model.scale.setScalar(scale);
    this.model.traverse(o => {
      if (!o.isMesh) return;
      o.userData.sharedZombieAsset = true;
      o.userData.sharedOperatorAsset = true;
      o.raycast = () => {};
      o.castShadow = true;
      o.frustumCulled = false;
      if (this.spec) {
        const look = (m) => zombieMaterial(m, this.role);
        o.material = Array.isArray(o.material) ? o.material.map(look) : look(o.material);
      }
    });
    this.group.add(this.model);
    applyCameraDitherToRoot(this.model);
    this.hurtFlinch = new HurtFlinch();
    this._ualFlinchBones = null;
    this._puppetFlinchBones = null;
    this.footIk = new FootIK();
    this._ualFootIkBones = null;
    this._puppetFootIkBones = null;
    this._footIkCtx = { x: 0, z: 0, terrainHeightAt: null, enabled: false };
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(.34 * scale, .75 * scale, 4, 8), hitMaterial);
    body.position.y = .88 * scale; body.userData.part = 'body';
    const head = new THREE.Mesh(new THREE.SphereGeometry(.22 * scale, 10, 8), hitMaterial);
    head.position.set(0, 1.62 * scale, .02); head.userData.part = 'head';
    this.group.add(body, head);
    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = new Map();
    for (const [key, name] of Object.entries(this.clipNames)) {
      if (typeof name !== 'string') continue;
      const clip = library.clips.get(name);
      if (clip) this.actions.set(key, this.mixer.clipAction(clip));
    }
    if (!this.actions.has('idle') || !this.actions.has('move')) throw new Error('Rigged actor clips missing');
    this.current = null;
    this.oneShotRemaining = 0;
    this.dead = false;
    this.aimHold = 0;
    this._airTime = 0;
    this._wasAirborne = false;
    this.hand = this.model.getObjectByName('hand_r');
    this.flash = null;
    this.flashRemaining = 0;
    // attachGun creates the flash; do not overwrite its reference afterwards.
    if (kind === 'bot' && gunTemplate && this.hand) this.attachGun(gunTemplate);
    this.play('idle', true);
    this.mixer.update(Math.random() * 2);
  }
  attachGun(template) {
    const gun = template.clone(true);
    gun.traverse(o => { if (o.isMesh) { o.userData.sharedOperatorAsset = true; o.raycast = () => {}; o.castShadow = false; } });
    // Weapon templates are normalised so the grip is at the origin and the
    // muzzle points down -Z; the UAL hand bone's +Y runs along the fingers.
    const holder = new THREE.Group();
    holder.add(gun);
    // RifleRig receives the holder, not the cloned template. Preserve its
    // calibrated muzzle length so the support-hand target uses this rifle's
    // proportions rather than the generic .6 m fallback.
    if (Number.isFinite(template.userData.length) && template.userData.length > 0) holder.userData.length = template.userData.length;
    // Solved from Pistol_Aim_Neutral so the muzzle follows the character's forward axis.
    holder.rotation.set(1.3852, -.03, .042);
    holder.position.set(0, .085, .02);
    this.hand.add(holder);
    this.gun = holder; this.gunTemplateUsed = true;
    this.flash = new THREE.Mesh(new THREE.SphereGeometry(.05, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffc369 }));
    this.flash.visible = false; this.flash.raycast = () => {};
    this.flash.position.set(0, .02, -(template.userData.length || .7));
    gun.add(this.flash);
  }
  play(key, loop = true, fade = .15, opts = null) {
    if (this.puppet) { this.puppet.restKey = loop ? key : this.puppet.restKey; if (!this.puppet.locked) this.puppet.play(key, loop, fade); }
    this.currentKey = key;
    let action = this.actions.get(key);
    if (key === 'death' && !this.puppet && this.actions.has('death2') && (opts?.heavy || Math.random() < 0.3)) {
      action = this.actions.get('death2');
    }
    if (!action) return !!this.puppet?.has(key);
    if (key === 'death') { this.dead = true; this.hurtFlinch?.reset(); this.footIk?.reset(); }
    if (action === this.current && loop) return true;
    if (this.current && this.current !== action) this.current.fadeOut(fade);
    action.reset();
    action.enabled = true;
    action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    action.clampWhenFinished = !loop;
    action.fadeIn(fade).play();
    this.current = action;
    if (!loop) this.oneShotRemaining = action.getClip().duration / Math.max(.01, action.getEffectiveTimeScale() || 1);
    return true;
  }
  setMoveRate(rate, calibrated = false) {
    const a = this.actions.get('move');
    if (a) a.timeScale = calibrated ? rate : rate * (this.spec?.moveRate ?? 1);
  }
  setFootIkContext({ x = 0, z = 0, terrainHeightAt = null, enabled = true } = {}) {
    this._footIkCtx.x = x;
    this._footIkCtx.z = z;
    this._footIkCtx.terrainHeightAt = terrainHeightAt || null;
    this._footIkCtx.enabled = !this.dead && !this.downed && !!enabled;
  }
  update(dt, moving, speed = null, opts = null) {
    if (speed !== null) {
      if (this.kind === 'zombie') {
        const zombieRef = this.spec?.moveRefSpeed || 2.6;
        const rate = speed > 0.05 ? THREE.MathUtils.clamp(speed / zombieRef, 0.35, 2.2) : 0;
        this.setMoveRate(rate, !!this.spec?.moveRefSpeed);
      } else {
        this.setMoveRate(speed / 3.4);
      }
    }
    this.aimHold = Math.max(0, this.aimHold - dt);
    if (this.oneShotRemaining > 0) this.oneShotRemaining = Math.max(0, this.oneShotRemaining - dt);
    const airborneState = opts?.onGround === false && this.kind === 'bot' && (this.actions.has('jump') || this.puppet?.has('jump'));
    if (airborneState) {
      this._wasAirborne = true;
      this._airTime += Math.max(0, dt);
    }
    if (this.oneShotRemaining === 0 && !this.dead) {
      const actual = Number.isFinite(speed) ? Math.max(0, speed) : null;
      const back = !!opts?.back;
      const airborne = airborneState;
      const activeMove = moving && (actual === null || actual >= 0.18);
      const slide = this.kind === 'bot' && !!opts?.slide && (this.puppet?.has('slide') || this.actions.has('slide'));
      const landedHard = !airborne && this._wasAirborne && this._airTime >= 0.3 && !slide && !this.downed && (!activeMove || (actual ?? 0) < 2.2) && (this.actions.has('land') || this.puppet?.has('land'));
      if (!airborne) {
        this._wasAirborne = false;
        this._airTime = 0;
      }
      const crouch = this.kind === 'bot' && !airborne && !slide && !!opts?.crouch && (this.puppet?.has('crouchMove') || this.puppet?.has('crouchIdle'));
      const strafe = this.kind === 'bot' && !airborne && !slide && !crouch && !back && !!opts?.strafe && activeMove && actual !== null && actual >= 0.45 && this.puppet?.has('strafe');
      const jogRef = this.puppet?.speeds?.jog;
      const sprintRef = this.puppet?.speeds?.sprint;
      const sprintAt = jogRef && sprintRef ? (jogRef + sprintRef) * 0.5 : 4.8;
      let key;
      let rev = 1;
      if (airborne) {
        key = (actual !== null && actual > 4.2 && this.puppet?.has('runJump')) ? 'runJump' : 'jump';
      } else if (landedHard) {
        this.play('land', false, 0.08);
        key = null;
      } else if (slide) {
        key = 'slide';
      } else if (crouch) {
        key = activeMove ? 'crouchMove' : 'crouchIdle';
        if (back && activeMove) rev = -1;
      } else if (this.kind === 'bot' && activeMove && actual !== null) {
        if (back && this.puppet?.has('runBack') && actual >= 1.2) {
          key = 'runBack';
        } else if (strafe) {
          key = 'strafe';
          rev = opts?.strafeDir && opts.strafeDir < 0 ? -1 : 1;
        } else {
          key = actual < 1.8 && (this.actions.has('walk') || this.puppet?.has('walk')) ? 'walk'
            : !back && actual > sprintAt && (this.actions.has('sprint') || this.puppet?.has('sprint')) ? 'sprint'
              : (this.actions.has('jog') || this.puppet?.has('jog')) ? 'jog' : 'move';
          if (back) rev = -1;
        }
      } else {
        key = activeMove ? (this.kind === 'zombie' && actual !== null && actual >= 3.4 && (this.actions.has('sprint') || this.puppet?.has('sprint')) ? 'sprint' : 'move')
          : (this.aimHold > 0 && this.actions.has('aim') ? 'aim' : 'idle');
      }
      if (key) {
        this.play(key, true);
        if (key === 'jump' || key === 'runJump' || key === 'slide') {
          const action = this.actions.get(key);
          if (action) action.timeScale = 1;
          this.puppet?.setRate(key, null, 1);
        } else if (key === 'crouchIdle') {
          this.puppet?.setRate('crouchIdle', 0, 1);
        } else if (this.kind === 'bot' && activeMove && actual !== null) {
          const refs = { walk: 1.6, jog: 3.4, move: 3.4, sprint: 5.5, runBack: 3.0, crouchMove: 1.35, strafe: 3.23 };
          const action = this.actions.get(key);
          if (action) action.timeScale = THREE.MathUtils.clamp(actual / (refs[key] || 3.4), .35, 2.2) * rev;
          this.puppet?.setRate(key, actual, rev);
        } else if (this.kind === 'zombie' && activeMove && actual !== null) {
          this.puppet?.setRate(key, actual, 1);
        }
      }
    }
    if (opts && (opts.terrainHeightAt !== undefined || opts.x !== undefined)) {
      this._footIkCtx.x = opts.x ?? this.group.position.x;
      this._footIkCtx.z = opts.z ?? this.group.position.z;
      this._footIkCtx.terrainHeightAt = opts.terrainHeightAt || null;
      this._footIkCtx.enabled = !this.dead && !this.downed && opts.onGround !== false && !opts.slide;
    }
    this.tick(dt);
  }
  /** Advance the skeleton(s): the UAL mixer and, for own-rig operators, the puppet. */
  tick(dt) {
    if (this.flashRemaining > 0) {
      this.flashRemaining = Math.max(0, this.flashRemaining - dt);
      if (this.flash) this.flash.visible = this.flashRemaining > 0;
    }
    this.hurtFlinch?.unapply();
    this.footIk?.unapply();
    this.mixer.update(dt); this.puppet?.update(dt);
    this.syncWeaponPose(dt);
    if (this.hurtFlinch && !this.dead && (this.hurtFlinch.update(dt) || this.hurtFlinch.active)) {
      const bones = this.puppet
        ? (this._puppetFlinchBones ||= findUpperFlinchBones(this.puppet.model))
        : (this._ualFlinchBones ||= findUpperFlinchBones(this.model));
      this.hurtFlinch.applyToBones(bones);
    }
    if (this.footIk && !this.dead && !this.downed) {
      if (this.footIk.update(dt, this._footIkCtx)) {
        const bones = this.puppet
          ? (this._puppetFootIkBones ||= findFootIkBones(this.puppet.model))
          : (this._ualFootIkBones ||= findFootIkBones(this.model));
        this.footIk.applyToBones(bones, this.visualModel);
      }
    }
  }
  syncWeaponPose(dt = 0) {
    if (!this.botRifleStage) return;
    this.botRifleStage.foldedArms = this.dead || !!this.downed || !!this.gunHidden;
    this.botRifleStage.mode = this.currentKey === 'sprint' ? 'sprint' : (this.aimHold > 0 ? 'aim' : 'ready');
    updateSoldierLobbyGun(this.botRifleStage, dt);
    // IK fades over several frames; ownership must take effect immediately.
    if (this.gunHidden && this.gun) this.gun.visible = false;
  }
  /** The skeleton the player actually sees (the puppet's for own-rig operators). */
  get visualModel() { return this.puppet?.model || this.model; }
  attack() {
    if (this.dead) return false;
    return this.play('attack', false, .1);
  }
  shot() {
    this.aimHold = 1.2;
    if (this.flash) { this.flash.visible = true; this.flashRemaining = .06; }
    this.botRifleStage?.soldierLobbyRifle?.shot();
    if (!this.botRifleStage && this.oneShotRemaining === 0 && this.actions.has('shoot')) this.play('shoot', false, .06);
  }
  flinch(opts = {}) {
    if (this.dead) return false;
    this.hurtFlinch?.impulse(opts);
    return true;
  }
  throwGrenade() {
    if (this.dead) return false;
    return this.play('throw', false, .08);
  }
  melee() {
    if (this.dead) return false;
    return this.play('melee', false, .07);
  }
  land() {
    if (this.dead || this.downed) return false;
    return this.play('land', false, .08);
  }
  hitReact(part = 'body', opts = null) {
    if (this.dead) return false;
    this.hurtFlinch?.impulse({
      strength: opts?.strength ?? (part === 'head' ? 1.15 : 0.85),
      yawSign: opts?.yawSign ?? 0,
      headshot: part === 'head',
    });
    if (this.oneShotRemaining > 0) return false;
    if (opts?.heavy && (this.puppet?.has('hitBig') || this.actions.has('hitBig'))) return this.play('hitBig', false, .06);
    return this.play(part === 'head' && (this.actions.has('hitHead') || this.puppet?.has('hitHead')) ? 'hitHead' : 'hit', false, .06);
  }
  /** Attach the 52-bone Rodin OwnRig zombie puppet for the active zombie role. */
  setZombieSkin(role = this.role, opts = {}) {
    if (this.kind !== 'zombie') return null;
    const ownId = ZOMBIE_OWN_MODEL_BY_ROLE[role] || 'walker';
    const spec = ZOMBIE_OWN_SPECS[ownId];
    if (!spec) return null;
    return this.attachOwnRig(spec, { ...opts, detail: 'game', keepGun: false, botRifle: false });
  }
  /** v1.1 operator skin (soldiers only). opts: { team, quality, gear }. */
  setOperatorSkin(skinId, opts = {}) {
    if (this.kind === 'zombie') return null;
    const wantsBody = !!getOperatorSkin(skinId).body && opts.body !== false;
    const res = applyOperatorSkin(this.model, skinId, wantsBody ? { ...opts, gear: false } : opts);
    applyCameraDitherToRoot(this.model);
    if (res.gear) res.gear.castShadow = false;
    this.operatorSkin = res.skin;
    // v1.6.1: Sketchfab body (async; the procedural soldier shows until it arrives)
    // v1.8: catalogue models (team GLBs) and texture skins (bodyMap) go through the same path
    // v1.8: own-skeleton operators (rig "own") ride as a puppet instead of binding to the UAL skeleton
    const own = wantsBody && res.skin.item?.rig === 'own' && res.skin.item.clips?.core && !res.skin.placeholder ? res.skin.item : null;
    if (own) { if (this.model.userData.operatorBody) detachOperatorBody(this.model); this.attachOwnRig(own, opts); return res; }
    this.detachOwnRig();
    const body = wantsBody ? res.skin.body : null;
    const bodyKey = body ? `${body}|${res.skin.bodyMap || ''}` : null;
    if (!body) { if (this.model.userData.operatorBody) detachOperatorBody(this.model); }
    else if (this.model.userData.operatorBody !== bodyKey) {
      this.bodyPending = bodyKey;
      loadOperatorBody(body, assetUrl, { map: res.skin.bodyMap, shading: res.skin.bodyShading }).then((parts) => {
        if (this.bodyPending !== bodyKey || this.operatorSkin?.body !== body || !parts) return;
        attachOperatorBody(this.model, parts, bodyKey);
      }).catch(e => console.warn('Operator body skipped.', e));
    }
    return res;
  }
  attachOwnRig(item, opts = {}) {
    const detail = opts.detail === 'hi' ? 'hi' : 'game';
    const key = `${item.id}|${detail}`;
    if (this.puppetKey === key) return this.puppetReady;
    this.puppetKey = key;
    this.puppetReady = loadOwnRig(item, assetUrl, { detail }).then((asset) => {
      if (this.puppetKey !== key) return null;
      this.dropPuppet();
      const p = new OwnRigPuppet(asset);
      p.model.scale.multiplyScalar(this.spec?.scale ?? 1);
      this.group.add(p.model);
      // hide the soldier's skinned parts (not the gun under the hand)
      this.model.traverse((o) => { if (o.isSkinnedMesh && o.visible) { o.visible = false; o.userData.hiddenByOwnRig = true; } });
      const ownRifleEligible = !!opts.botRifle && item.rig === 'own' && !!item.clips?.core && !!this.gun;
      if (this.gunTemplateUsed && this.gun && !opts.keepGun && !ownRifleEligible) this.gun.visible = !!opts.showGun;
      this.puppet = p;
      if (ownRifleEligible) {
        this.botRifleStage = { actor: this, foldedArms: this.dead || !!this.downed, mode: 'ready' };
        syncSoldierLobbyGun(this.botRifleStage);
      }
      p.play(this.currentKey || 'idle', true, 0);
      p.update(0);
      if (this.botRifleStage) this.syncWeaponPose(0);
      this.onPuppet?.(p);
      return p;
    }).catch((e) => { console.warn('Own-rig operator skipped.', e); if (this.puppetKey === key) this.puppetKey = null; return null; });
    return this.puppetReady;
  }
  dropPuppet() {
    if (!this.puppet) return;
    this.hurtFlinch?.reset();
    this._puppetFlinchBones = null;
    this.footIk?.reset();
    this._puppetFootIkBones = null;
    this.puppet.dispose(); this.puppet = null;
    if (this.botRifleStage) { syncSoldierLobbyGun(this.botRifleStage); this.botRifleStage = null; }
    this.model.traverse((o) => { if (o.userData.hiddenByOwnRig) { o.visible = true; delete o.userData.hiddenByOwnRig; } });
    if (this.gun) this.gun.visible = true;
    this.onPuppet?.(null);
  }
  detachOwnRig() { this.puppetKey = null; this.puppetReady = null; this.dropPuppet(); }
  /** Swap the idle loop (lobby poses for legendary operators). */
  setIdleClip(library, name) {
    const clip = library?.clips?.get(name || SOLDIER_CLIPS.idle);
    if (!clip) return false;
    const old = this.actions.get('idle'), next = this.mixer.clipAction(clip);
    if (old === next) return true;
    this.actions.set('idle', next);
    if (this.current === old) { old?.fadeOut(.35); this.current = null; this.play('idle', true, .35); }
    return true;
  }
  setGunVisible(visible) {
    const show = !!visible;
    this.gunHidden = !show;
    if (this.gun) this.gun.visible = show;
    if (this.flash && !show) { this.flash.visible = false; this.flashRemaining = 0; }
    if (this.botRifleStage) this.botRifleStage.foldedArms = !show;
  }
  getHeldGunPose() {
    if (!this.gun || !this.gun.visible) return null;
    this.group.updateWorldMatrix(true, false);
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    this.gun.getWorldPosition(position);
    this.gun.getWorldQuaternion(quaternion);
    return {
      object: this.gun,
      position,
      quaternion,
      length: this.gun.userData?.length || 0.56,
    };
  }
  reset() {
    this.hurtFlinch?.reset();
    this.footIk?.reset();
    this.dead = false;
    this.downed = false;
    this.oneShotRemaining = 0;
    this.aimHold = 0;
    this._airTime = 0;
    this._wasAirborne = false;
    this.setGunVisible(true);
    this.mixer.stopAllAction();
    this.puppet?.mixer.stopAllAction(); if (this.puppet) { this.puppet.current = null; this.puppet.currentKey = null; if (this.puppet.zombieProfile) { this.puppet.zombieAttackTimer = 0; this.puppet.zombiePoseWeight = 1; } }
    this.current = null;
    this.play('idle', true, 0);
    this.puppet?.update(0);
    if (this.botRifleStage?.soldierLobbyRifle) this.botRifleStage.soldierLobbyRifle.weight = 1;
    this.syncWeaponPose(0);
  }
  dispose() { this.detachOwnRig(); this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.model); }
}
