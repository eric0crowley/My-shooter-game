import { hearPractice, practiceGoal } from './PracticeSearch.js';
import { getBotDifficulty, botHitChance, botDamage, reactionTime, DEFAULT_BOT_DIFFICULTY } from './BotDifficulty.js';
import * as THREE from 'three';
import { clamp, spawnFloorAt, BOT_STEP_UP, STEP_UP } from '../core/collision.js';
import { advanceStep } from '../audio/BotSteps.js';
import { BOT_SLIDE, stepSlide, slideSpeedCurve } from './BotSlide.js';
import { animationDue } from './BotLod.js';
import { createMotion } from './BotLocomotion.js';
import { DIRECTOR_STATES, ZombieDirector } from './ZombieDirector.js';
import { ZOMBIE_WANDER, hearingRangeFor, stepWanderState } from './ZombieHorde.js';
import { ZombieAas } from './ZombieAas.js';
import { GAIT_SWING, gaitAmplitude, gaitPhase, zombiePhase } from '../characters/Gait.js';

import { BOT_EYE_HEIGHT, botLineOfSight, canBotShoot, loseBotContact, selectPracticeTarget } from './BotCombat.js';
// Preserve the public import used by diagnostics and existing consumers.
export { BOT_EYE_HEIGHT, botLineOfSight } from './BotCombat.js';
import { NavigationGrid } from './Navigation.js';
import { standSurfaces } from '../player/Player.js';
import { restoreKillFx } from '../combat/KillFx.js';
import { SndDirector } from './SndBots.js';
import { TeamDirector } from './TeamBots.js';
import { FfaDirector } from './FfaBots.js';
import { BrDirector } from './BrBots.js';
import { isTeamMode } from '../modes/TeamModes.js';
import {
  buildFallbackEnemyModel, applyRiggedVisual, applyOperatorVisual,
  applyRecoveredVisual, applyAnimatedZombieVisual, applyRealZombieVisual,
  loadRiggedAssets, loadOperatorAssets, loadRealZombieAssets,
  chooseZombieTemplateByPosition, loadAnimatedZombieAssets, loadRecoveredZombieAssets,
} from './EnemyVisuals.js';
import {
  moveEnemyToward, climbEnemyToward, stepEnemyClimb,
  navigateEnemyToward, separateManagerBots, shoveManagerBot,
} from './EnemyNavLocomotion.js';
import {
  zombieWavePlan, chooseFairSpawn, beginZombieWave, spawnZombieUnit,
  stepZombieAasSpawn, alertNearbyZombieWanderers, triggerZombieCallerHorde,
  stepZombieDirectorFrame,
} from './ZombieWaveController.js';
export { zombieWavePlan, chooseFairSpawn } from './ZombieWaveController.js';
import { serializeEnemyNetworkState, applyEnemyNetworkState } from './EnemyNetworkSync.js';
import { SpitterAcidPool } from './SpitterAcid.js';

// v1.9.3 — the body turns at this rate (rad/s) instead of snapping: half a turn in ~0.35 s, which is
// still faster than a human pivots with a rifle up. Gameplay keeps using the exact `group.rotation.y`.
const BOT_TURN_RATE = 7.8;
const BOT_COMBAT_TURN_RATE = 9.0;
const TAU = Math.PI * 2;
const wrapAngle = (a) => ((a + Math.PI) % TAU + TAU) % TAU - Math.PI;

const TRAINING_BOT = {
  health: 100,
  speed: 3.2,
  detectRange: 60,
  shootRange: 22,
  hitChance: 0.34,
  attackRange: 1.6,
  fireRate: 1.05,
  damage: 12, // v1.9.2: 8 was so low that a bot could not kill a standing player in under ~38 s
};

function disposeMaterial(material) {
  if (Array.isArray(material)) material.forEach((part) => part.dispose());
  else material?.dispose();
}

export class Enemy {
  constructor(scene, spawn, manager, kind = 'bot', stats = {}) {
    this.scene = scene;
    this.manager = manager;
    this.kind = kind;
    this.team = stats.team || null;
    this.netId = null;
    this.radius = kind === 'zombie' ? 0.48 : 0.5;
    this.alive = true;
    this.health = 100;
    this.maxHealth = 100;
    this.speed = 0;
    this.detectRange = 40;
    this.shootRange = 0;
    this.hitChance = 1;
    this.attackRange = 1.6;
    this.attackRate = 1;
    this.damage = 0;
    this.attackCooldown = 0;
    this.respawnAt = null;
    this.climb = null;
    this.animationTime = Math.random() * Math.PI * 2;

    this.group = new THREE.Group();
    this.group.userData.enemy = this;
    this.lookIndex = Enemy.lookCounter = (Enemy.lookCounter || 0) + 1; // v1.1 bot outfit variety
    this.role = stats.role || (kind === 'zombie' ? 'walker' : 'soldier');
    this.windup = 0;
    this.windupTime = stats.windup ?? .45;
    this.makeModel();
    // Preferred visuals: CC0 characters on the shared UAL skeleton with real clips.
    if (manager.riggedLibrary && (kind === 'zombie' ? manager.useRealZombies : manager.useDetailedBots)) this.setRigged(manager.riggedLibrary);
    if (kind === 'bot' && manager.useDetailedBots && manager.operatorTemplate && !this.animatedZombie) this.setOperator(manager.operatorTemplate);
    if (kind === 'zombie' && manager.useStylizedZombies && manager.zombieTemplates?.length) this.setAnimatedZombie(manager.chooseZombieTemplate(spawn));
    else if (kind === 'zombie' && manager.useRealZombies && manager.realZombieTemplate) this.setRealZombie(manager.realZombieTemplate);
    else if (manager.recoveredZombieTemplate) this.setRecoveredVisual(manager.recoveredZombieTemplate);
    scene.add(this.group);
    this.spawnAt(spawn, stats);
  }

  makeModel() {
    buildFallbackEnemyModel(this);
  }

  // A RiggedActor drives both zombies and soldiers; for history reasons the
  // field is called animatedZombie (death/reset/update paths are shared).
  setRigged(library, force = false) {
    applyRiggedVisual(this, library, force);
  }

  setOperator(template) {
    applyOperatorVisual(this, template);
  }

  setRecoveredVisual(template) {
    applyRecoveredVisual(this, template);
  }

  setAnimatedZombie(template) {
    applyAnimatedZombieVisual(this, template);
  }

  setRealZombie(template) {
    applyRealZombieVisual(this, template);
  }

  spawnAt(pos, stats = {}) {
    this.inContact = false; this.reactionLeft = 0; this.contactTime = 0; this.lostContact = 0; this.lastTargetPos = null; this.targetSpeed = 0;
    // v1.8.15: a new life means a fresh grenade and no memory of where the player was killed from
    this.grenade = null; this.grenadeTarget = null; this.lastKnownPlayer = null; this.blindFor = 0;
    this.flashedUntil = 0; this.tacticalUsed = false;
    this.searchOrigin = this.searchIndex = this.patrol = null;
    this.contactActor = this.sndTarget = this.heard = this.squadAssist = null;
    this.cover = this.coverPhase = null;
    this.coverUntil = this.coverPhaseUntil = this.suppressCooldown = 0;
    this.strafeT = this.strafeDir = 0;
    // v1.8.16: and no slide cooldown carried over from the last life
    this.slide = { t: 0, dur: BOT_SLIDE.duration, cooldown: 0, active: false };
    this.animAccum = 0;
    const defaults = this.kind === 'zombie' ? zombieWavePlan(1) : TRAINING_BOT;
    this.maxHealth = stats.health ?? defaults.health;
    this.health = this.maxHealth;
    this.speed = stats.speed ?? defaults.speed;
    this.detectRange = stats.detectRange ?? (this.kind === 'zombie' ? Math.max(240, (this.manager?.bounds || 120) * 3) : defaults.detectRange);
    this.lastTargetDistance = Infinity;
    this.shootRange = stats.shootRange ?? defaults.shootRange;
    this.hitChance = stats.hitChance ?? defaults.hitChance ?? 1;
    this.attackRange = stats.attackRange ?? (this.kind === 'zombie' ? 1.55 : defaults.attackRange);
    this.attackRate = stats.attackRate ?? (this.kind === 'zombie' ? defaults.attackRate : defaults.fireRate);
    this.damage = stats.damage ?? defaults.damage;
    this.attackCooldown = 0.35 + Math.random() * 0.55;
    this.windup = 0;
    this.windupTime = stats.windup ?? .45;
    this.callerFlee = 0;
    this.spitTarget = null;
    this.screamerDashLeft = 0;
    this.screamerDashCooldown = 0;
    this.alerted = this.kind === 'zombie' ? !stats.wanderer : true;
    this.isRearMob = this.kind === 'zombie' && !!stats.rearMob;
    this.wander = this.kind === 'zombie' && !this.alerted
      ? { moving: false, timer: 1 + Math.random() * 2, angle: Math.random() * Math.PI * 2 }
      : null;
    const role = stats.role || (this.kind === 'zombie' ? 'walker' : 'soldier');
    if (this.callerGlow) this.callerGlow.visible = role === 'caller';
    if (role !== this.role) {
      this.role = role;
      if (this.animatedZombie?.role && this.animatedZombie.role !== role && this.manager.riggedLibrary) this.setRigged(this.manager.riggedLibrary, true);
    }
    this.respawnAt = null;
    this.climb = null;
    this.armorFilter = null;
    this.animationTime = Math.random() * Math.PI * 2;
    this.path = [];
    this.pathTimer = 0;
    this.botMoving = false;
    // v1.9.3: a new life starts facing wherever the spawn left it; the smoothed turn eases from there
    this.visualYaw = this.group.rotation.y;
    const spawnRoot = this.slideRoot();
    if (spawnRoot) { spawnRoot.rotation.x = 0; spawnRoot.rotation.y = 0; spawnRoot.position.y = 0; }
    this.brHasWeapon = undefined; // BR placement sets false; arena lives start armed.
    this.brDowned = false;
    this.animatedZombie?.reset();
    this.setGunVisible(true);
    this.deathRemaining = 0;
    restoreKillFx(this); // v1.2 skin kill effects
    // v1.5 multi-level maps: stand on the platform under the spawn (never a balcony / bridge)
    this.floorY = this.manager?.colliders ? spawnFloorAt(pos.x, pos.z, this.manager.colliders) : 0;
    this.group.position.set(pos.x, this.floorY, pos.z);
    this.animationLastPos = { x: pos.x, y: this.floorY, z: pos.z }; this.actualMoveSpeed = 0;
    this.botCrouch = false;
    this.zombieGaitPhase = 0;
    this.motion = createMotion(); // v1.9.9: a fresh body starts from rest, facing the spawn
    this.group.rotation.set(0, 0, 0);
    this.group.visible = true;
    this.alive = true;
  }

  // info (optional): { part: 'head'|'body', from: Vector3 shooter position }
  takeDamage(amount, info = null) {
    if (!this.alive || amount <= 0) return;
    const mut = this.manager?.mutators;
    if (mut?.headshotOnly && !info?.explosion && !info?.storm && info?.part !== 'head') return;
    let armoredHit = false, armorBroken = false;
    if (this.armorFilter && !info?.bypassArmor) {
      const before = amount;
      amount = this.armorFilter(amount, info);
      if (amount < before) {
        armoredHit = true;
        armorBroken = !!this.lastArmorAbsorb?.broken;
        this.lastArmorAbsorb = null;
      }
    } else if (this.role === 'mutant' && info?.part !== 'head' && !info?.storm && !info?.bypassArmor) {
      amount = Math.max(1, Math.round(amount * 0.62));
      armoredHit = true;
    } else if (this.role === 'tank' && info?.part !== 'head' && !info?.storm && !info?.bypassArmor) {
      amount = Math.max(1, Math.round(amount * 0.5));
      armoredHit = true;
    } else if (this.role === 'breaker' && info?.part !== 'head' && !info?.storm) {
      armoredHit = true;
    }
    if (armoredHit && this.manager && !info?.by) {
      this.manager.lastPlayerArmorHit = { armor: true, broken: armorBroken };
    }
    if (mut?.oneShot && !info?.storm && amount > 0) amount = Math.max(amount, this.health || 999);
    if (amount <= 0) return;
    this.lastHit = info;
    if (this.kind === 'zombie' && !this.alerted) this.alert(true);
    // v1.8.16: any damage counts, whoever it came from. Bots use this to notice they are being shot
    // at (reaction, cover, slide); before this, a player's bullet never updated it.
    if (!info?.storm) this.lastDamagedAt = Number.isFinite(this.manager?.elapsed) ? this.manager.elapsed : (this.lastDamagedAt ?? -9);
    this.health -= amount;
    // Flinch: being shot delays a bot's next shot and triggers additive upper-body spring flinch.
    if (this.kind === 'bot') this.attackCooldown = Math.max(this.attackCooldown || 0, getBotDifficulty(this.manager.botDifficulty).flinch);
    if (this.health <= 0) this.die({ heavy: amount >= 65 || !!info?.explosion });
    else {
      let yawSign = 0;
      if (info?.from && this.group?.position) {
        const dx = info.from.x - this.group.position.x;
        const dz = info.from.z - this.group.position.z;
        const len = Math.hypot(dx, dz) || 1;
        const y = this.group.rotation?.y || 0;
        yawSign = (Math.cos(y) * dx - Math.sin(y) * dz) / len;
      }
      const strength = Math.min(1.45, Math.max(0.35, amount / 32)) * (armoredHit ? 0.65 : 1);
      const flinchOpts = { strength, yawSign, headshot: info?.part === 'head', heavy: amount >= 45 || !!info?.explosion };
      this.operator?.flinch?.(flinchOpts);
      if ((this.role !== 'breaker' && this.role !== 'mutant' && this.role !== 'tank') || amount >= 45) {
        this.animatedZombie?.hitReact?.(info?.part, flinchOpts);
      } else {
        this.animatedZombie?.flinch?.(flinchOpts);
      }
    }
  }

  setGunVisible(visible) {
    const show = !!visible;
    this.animatedZombie?.setGunVisible?.(show);
    this.operator?.setGunVisible?.(show);
    if (this.fallbackGun) this.fallbackGun.visible = show;
  }

  getGunWorldPose() {
    if (this.kind !== 'bot') return null;
    if (this.animatedZombie?.group?.visible) {
      const pose = this.animatedZombie.getHeldGunPose?.();
      if (pose) return pose;
    }
    if (this.operator?.group?.visible) {
      const pose = this.operator.getHeldGunPose?.();
      if (pose) return pose;
    }
    return null;
  }

  die(opts = null) {
    this.operator?.resetFlinch?.();
    if (this.manager?.br?.handleBotLethal?.(this)) return;
    if (this.slide) { this.slide.active = false; this.slide.t = 0; }
    const root = this.slideRoot();
    // v1.9.3: drop the smoothed-turn offset so the corpse is not left twisted
    if (root) { root.rotation.x = 0; root.rotation.y = 0; root.position.y = 0; }
    this.visualYaw = null;
    if (!this.alive) return;
    const dropPose = this.kind === 'bot' ? this.getGunWorldPose() : null;
    this.setGunVisible(false);
    this.alive = false;
    // v1.1 directional death: Death01 falls backwards, so face the shooter first.
    const from = this.lastHit?.from;
    if (from && this.animatedZombie) this.group.rotation.y = Math.atan2(from.x - this.group.position.x, from.z - this.group.position.z);
    if (dropPose) this.manager?.onBotDropWeapon?.(this, dropPose);
    const playingDeath = this.animatedZombie?.play('death', false, .15, opts);
    if (playingDeath) {
      const ownDeath = this.animatedZombie.puppet?.duration('death');
      this.deathRemaining = ownDeath > 0 ? Math.min(5, Math.max(.4, ownDeath)) : Math.min(2.5, Math.max(.4, this.animatedZombie.oneShotRemaining));
    } else {
      this.group.visible = false;
      this.deathRemaining = 0;
    }
    this.manager.onKill(this);
  }

  alert(cascade = true) {
    if (!this.alive || this.kind !== 'zombie' || this.alerted) return false;
    this.alerted = true;
    this.wander = null;
    if (cascade) this.manager?.alertNearbyWanderers?.(this.group.position, ZOMBIE_WANDER.rippleRadius);
    return true;
  }

  hasLineOfSight(target, colliders) {
    return botLineOfSight(this.group.position, target, colliders, this.eyeHeight || BOT_EYE_HEIGHT);
  }

  /** Speed multiplier for this frame: a sliding bot, dashing screamer, or distant chasing zombie covers more ground. */
  get speedScale() {
    if (this.slide && this.slide.active) return slideSpeedCurve(this.slide.t / this.slide.dur);
    if (this.role === 'screamer' && this.screamerDashLeft > 0) return 1.38;
    if (this.kind === 'zombie' && this.alerted) {
      const d = this.lastTargetDistance;
      if (Number.isFinite(d) && d > 26) return 1.42;
      if (Number.isFinite(d) && d > 16) return 1.22;
    }
    return 1;
  }

  moveToward(target, dt, colliders, bounds, distance, isWaypoint = false) {
    const speed = this.speed * this.speedScale;
    moveEnemyToward(this, target, dt, colliders, bounds, distance, isWaypoint, speed);
  }

  climbToward(target, feet, dt, colliders, bounds) {
    return climbEnemyToward(this, target, feet, dt, colliders, bounds);
  }

  stepClimb(dt) {
    stepEnemyClimb(this, dt);
  }

  navigateToward(target, dt, colliders, bounds, distance, canSeeTarget, targetFeet = null) {
    navigateEnemyToward(this, target, dt, colliders, bounds, distance, canSeeTarget, targetFeet);
  }

  animate(dt) {
    if (!this.alive) return;
    // v1.9: skeleton animation is throttled with distance (BotLod). Everything that decides where the
    // bot is, what it can see and what you can hit runs at full rate — only the pose is cheaper far away.
    const lod = animationDue(this.animAccum || 0, dt, this.animDistance ?? Infinity);
    this.animAccum = lod.accum;
    // v1.9.3: walk at the speed the bot really walked, not at a fixed cadence. A bot glued to a wall
    // measures 0 m/s here, so its legs stop instead of running in place; a strafing bot at 45% pumps
    // its legs at 45%; a sliding bot keeps the gait it had (the slide pose takes over the legs).
    const walkSpeed = this.botMoving ? Math.max(0, this.actualMoveSpeed ?? 0) : 0;
    const mv = this.actualMoveVec;
    const yaw = this.group.rotation.y;
    const mvLen = mv ? Math.hypot(mv.x, mv.z) : 0;
    const sinY = Math.sin(yaw), cosY = Math.cos(yaw);
    const fwdDot = mvLen > 0.01 ? (mv.x * sinY + mv.z * cosY) / mvLen : 0;
    const sideDot = mvLen > 0.01 ? (mv.x * cosY - mv.z * sinY) / mvLen : 0;
    const back = this.kind === 'bot' && mvLen > 0.01 && fwdDot < -0.35;
    const strafe = this.kind === 'bot' && !back && mvLen > 0.01 && Math.abs(sideDot) > 0.55 && Math.abs(fwdDot) < 0.65;
    const strafeDir = sideDot >= 0 ? 1 : -1;
    const slide = this.kind === 'bot' && !!this.slide?.active;
    const crouch = this.kind === 'bot' && !!this.botCrouch && !slide && walkSpeed < 2.2;
    const onGround = this.kind !== 'bot' || this.climb || Math.abs((this.group.position.y || 0) - (this.floorY || 0)) <= 0.35;
    if (lod.update) {
      this.animationTime += lod.dt;
      const animOpts = { back, onGround };
      if (strafe) { animOpts.strafe = true; animOpts.strafeDir = strafeDir; }
      if (slide) animOpts.slide = true;
      if (crouch) animOpts.crouch = true;
      if (this.kind === 'zombie' && this.maxHealth > 0 && (this.health / this.maxHealth) <= 0.28) {
        animOpts.wounded = true;
      }
      this.animatedZombie?.setFootIkContext?.({
        x: this.group.position.x,
        z: this.group.position.z,
        terrainHeightAt: this.manager?.colliders?.terrainHeightAt || null,
        enabled: onGround && !slide && !this.brDowned,
      });
      this.animatedZombie?.update(lod.dt, this.botMoving, walkSpeed, animOpts);
      this.operator?.pose(lod.dt, this.botMoving, walkSpeed);
      if (this.kind === 'bot' && this.botLegL) {
        this.gaitPhase = gaitPhase(this.gaitPhase || 0, walkSpeed, lod.dt);
        const stride = Math.sin(this.gaitPhase) * gaitAmplitude(walkSpeed) * GAIT_SWING;
        this.botLegL.rotation.x = stride;
        this.botLegR.rotation.x = -stride;
      }
    }
    if (this.kind === 'bot') this.poseSlide(dt);
    this.smoothTurn(dt);
    if (this.animatedZombie) {
      this.animatedZombie.downed = !!this.brDowned;
      if (this.animatedZombie.botRifleStage && this.group.visible && (this.animDistance ?? Infinity) < 70) {
        this.animatedZombie.syncWeaponPose(lod.update ? 0 : dt);
      }
    }
    if (this.kind === 'zombie' && this.leftArm) {
      if (lod.update) this.zombieGaitPhase = zombiePhase(this.zombieGaitPhase || 0, walkSpeed, lod.dt);
      const zAmp = gaitAmplitude(walkSpeed);
      const zp = this.zombieGaitPhase || 0;
      this.leftArm.rotation.z = -0.75 + Math.sin(zp) * 0.14 * zAmp;
      this.rightArm.rotation.z = 0.75 + Math.sin(zp + 1.2) * 0.14 * zAmp;
      this.group.position.y = (this.floorY || 0) + Math.sin(zp) * 0.025 * zAmp;
    }
  }

  /**
   * v1.9.3: the body used to snap around instantly whenever a director changed the facing, which reads as
   * a twitch rather than a step. The visual root now turns toward the gameplay yaw at BOT_TURN_RATE; the
   * parent group already carries the exact yaw, so the root only holds the difference. Shots, hitboxes
   * and navigation keep using `group.rotation.y` — nothing about aiming moved.
   */
  smoothTurn(dt) {
    const root = this.slideRoot();
    if (!root) { this.visualYaw = null; return; }
    const target = this.group.rotation.y;
    if (!Number.isFinite(this.visualYaw)) this.visualYaw = target;
    const delta = wrapAngle(target - this.visualYaw);
    const dtSafe = Number.isFinite(dt) && dt > 0 ? dt : 0;
    if (dtSafe > 0) {
      const ease = this.inContact ? 18 : 13;
      const maxRate = this.inContact ? BOT_COMBAT_TURN_RATE : BOT_TURN_RATE;
      const maxStep = maxRate * dtSafe;
      const absD = Math.abs(delta);
      const eased = absD * (1 - Math.exp(-ease * dtSafe));
      const mag = Math.min(absD, Math.min(maxStep, Math.max(eased, maxStep * 0.45)));
      this.visualYaw = wrapAngle(this.visualYaw + Math.sign(delta) * mag);
    }
    root.rotation.y = wrapAngle(this.visualYaw - target);
  }

  /**
   * v1.8.16 slide pose. Deliberately plain: the whole visual tips forward and drops while sliding.
   * It lives with the rest of the procedural bot animation so the first-person work stays untouched,
   * and it never touches the group transform (that would move the world position and the shots).
   */
  poseSlide(dt) {
    if (this.brDowned) {
      const root = this.slideRoot();
      if (root) { root.rotation.x = 0.72; root.position.y = -0.58; }
      return;
    }
    const pose = stepSlide(this.slide, dt);
    this.slide = pose.state;
    const root = this.slideRoot();
    if (!root) return;
    if (this.animatedZombie?.puppet?.has('slide')) {
      root.rotation.x = 0;
      root.position.y = 0;
      return;
    }
    root.rotation.x = pose.lean;
    root.position.y = -pose.drop;
    if (this.botLegL && pose.slide) {
      // legs tuck in behind while sliding (knees forward, feet up)
      const tuck = 0.55 * Math.sin(Math.PI * Math.min(1, pose.k * 1.1));
      this.botLegL.rotation.x = this.botLegL.rotation.x * (1 - tuck) - tuck;
      this.botLegR.rotation.x = this.botLegR.rotation.x * (1 - tuck) - tuck * 0.8;
    }
  }

  /** Whichever visual this bot is drawn with; sliding tips this node, never the group. */
  slideRoot() {
    if (this.operator?.group?.visible) return this.operator.group;
    if (this.animatedZombie?.group?.visible) return this.animatedZombie.group;
    if (this.recoveredVisual?.visible) return this.recoveredVisual;
    if (this.fallbackVisual?.visible) return this.fallbackVisual;
    return null;
  }

  update(dt, player, colliders, bounds) {
    if (!this.alive) {
      if (this.deathRemaining > 0) {
        if (this.animatedZombie?.tick) this.animatedZombie.tick(dt);
        else this.animatedZombie?.mixer.update(dt);
        this.deathRemaining = Math.max(0, this.deathRemaining - dt);
        if (this.deathRemaining === 0) this.group.visible = false;
      }
      return;
    }
    // Measure displacement, not the bot's requested top speed (strafing and collisions reduce it).
    const p = this.group.position, prev = this.animationLastPos;
    // v1.9.3: ignore the bot-bot shove, otherwise a squad huddling together twitches its legs
    const shoveX = this.shoveX || 0, shoveZ = this.shoveZ || 0;
    this.shoveX = 0; this.shoveZ = 0;
    const moveDx = prev ? p.x - prev.x - shoveX : 0;
    const moveDz = prev ? p.z - prev.z - shoveZ : 0;
    const moveDy = prev && this.climb?.up && Number.isFinite(prev.y) ? Math.max(0, p.y - prev.y) : 0;
    const measured = prev && dt > 0 ? Math.hypot(moveDx, moveDy, moveDz) / dt : 0;
    this.actualMoveSpeed = measured <= 20 ? measured : 0; // teleport/respawn is not a gait
    this.actualMoveVec = measured > 0.005 && measured <= 20 ? { x: moveDx, z: moveDz } : null;
    const camPos = (Array.isArray(player) ? player[0] : player)?.camera?.position;
    this.animDistance = camPos ? Math.hypot(camPos.x - p.x, camPos.z - p.z) : Infinity;
    this.animationLastPos = { x: p.x, y: p.y, z: p.z };
    // v1.8.13: audible footsteps, driven by real distance walked (see src/audio/BotSteps.js).
    // A bot stuck against a wall walks nothing, so it stays silent instead of tap-dancing.
    if (this.kind === 'bot' || this.kind === 'zombie') {
      const step = advanceStep(this.stepDistance || 0, this.actualMoveSpeed, dt, { zombie: this.kind === 'zombie' });
      this.stepDistance = step.distance;
      if (step.step) this.manager?.onBotStep?.(this, step.sprint);
    }
    this.animate(dt);
    this.botMoving = false;
    if (this.climb) { this.stepClimb(dt); return; }
    const director = this.manager.snd || this.manager.team || this.manager.ffa || this.manager.br; // v1.3 S&D / v1.4 team / v1.8 FFA / BR
    if (this.kind === 'bot' && director) { director.stepBot(this, dt, Array.isArray(player) ? player[0] : player, colliders, bounds); return; }

    const from = this.group.position;
    const {targetPlayer, target, distance, visible} = selectPracticeTarget(this, player, colliders);
    if (!targetPlayer) { if (this.kind === 'bot') loseBotContact(this, dt); return; }
    this.lastTargetDistance = distance;

    this.attackCooldown -= dt;
    if (this.kind === 'zombie' && !this.alerted) {
      const seesPlayer = distance <= ZOMBIE_WANDER.sightRange && this.hasLineOfSight(target, colliders);
      if (distance <= ZOMBIE_WANDER.proximityRange || seesPlayer) {
        this.alert(true);
      } else {
        const w = stepWanderState(this.wander, dt);
        if (w.moving) {
          const ambleTarget = { x: from.x + Math.sin(w.angle) * 4, z: from.z + Math.cos(w.angle) * 4 };
          const savedSpeed = this.speed;
          this.speed = savedSpeed * ZOMBIE_WANDER.wanderSpeedScale;
          this.moveToward(ambleTarget, dt, colliders, bounds, 4, true);
          this.speed = savedSpeed;
          this.group.rotation.y = w.angle;
        } else {
          this.group.rotation.y = w.angle;
          this.botMoving = false;
        }
        return;
      }
    }

    const dx = target.x - from.x;
    const dz = target.z - from.z;
    if (this.kind !== 'bot') this.group.rotation.y = Math.atan2(dx, dz);
    if (distance > this.detectRange) { if (this.kind === 'bot') loseBotContact(this, dt); return; }

    const canSeeTarget = visible ?? this.hasLineOfSight(target, colliders);
    if (this.kind === 'bot') {
      const now = Number.isFinite(this.manager.elapsed) ? this.manager.elapsed : 0;
      if ((this.flashedUntil || 0) > now) {
        const side = (this.id & 1) ? 1 : -1;
        this.group.rotation.y += side * dt * 2.2;
        const speed = this.speed;
        this.speed = speed * 0.5;
        this.moveToward({ x: from.x + Math.cos(this.group.rotation.y) * side * 2, z: from.z - Math.sin(this.group.rotation.y) * side * 2 }, dt, colliders, bounds, 2, true);
        this.speed = speed;
        return;
      }
      const hazards = this.manager.activeHazards;
      if (hazards?.length) {
        for (let i = 0; i < hazards.length; i++) {
          const h = hazards[i];
          if (!h?.pos || h.fuse <= 0.05) continue;
          const hx = from.x - h.pos.x;
          const hz = from.z - h.pos.z;
          const hd = Math.hypot(hx, hz);
          if (hd < 7.5) {
            const speed = this.speed;
            this.speed = speed * 1.3;
            this.moveToward({ x: from.x + (hx / Math.max(0.1, hd)) * 6, z: from.z + (hz / Math.max(0.1, hd)) * 6 }, dt, colliders, bounds, 6, true);
            this.speed = speed;
            return;
          }
        }
      }
      if (canSeeTarget) {
        this.group.rotation.y = Math.atan2(dx, dz);
        if (this.contactActor && this.contactActor !== targetPlayer) {
          this.inContact = false;
          this.lastTargetPos = null;
          this.targetSpeed = 0;
        }
        this.contactActor = targetPlayer;
      }
      // Track target speed (for accuracy) and contact time (for reaction).
      const prev = this.lastTargetPos;
      const rawSpeed = prev && dt > 0 ? Math.hypot(target.x - prev.x, target.z - prev.z) / dt : 0;
      this.targetSpeed = !canSeeTarget ? 0 : (this.targetSpeed || 0) + (Math.min(12, rawSpeed) - (this.targetSpeed || 0)) * Math.min(1, dt * 6);
      this.lastTargetPos = canSeeTarget ? { x: target.x, z: target.z } : null;
      const difficulty = this.manager.botDifficulty || DEFAULT_BOT_DIFFICULTY;
      if (canSeeTarget && distance <= this.shootRange) {
        if (!this.inContact) { this.inContact = true; this.contactTime = 0; this.reactionLeft = reactionTime(difficulty); }
        else this.contactTime += dt;
        this.lostContact = 0;
      } else loseBotContact(this, dt);
      if (this.reactionLeft > 0) this.reactionLeft = Math.max(0, this.reactionLeft - dt);
      const clue = this.manager.mode === 'training' ? practiceGoal(this, target, targetPlayer, canSeeTarget) : null;
      if (distance > this.shootRange || !canSeeTarget) {
        const beforeX = from.x, beforeZ = from.z;
        const goal = clue || target;
        const feet = clue?.feet ?? target.y - (targetPlayer.eyeNow?.() ?? 1.7);
        const climbedHigh = this.manager.climbable && !canSeeTarget && feet - (this.floorY || 0) > STEP_UP - 0.1 && this.climbToward(goal, feet, dt, colliders, bounds);
        if (!climbedHigh) this.navigateToward(goal, dt, colliders, bounds, Math.hypot(goal.x-from.x, goal.z-from.z), canSeeTarget, feet);
        // AAA-P2-2: bots mantle over climbable low cover when blocked while moving
        if (!this.climb && this.manager.climbable && (this.motion?.blocked || 0) >= 0.14) {
          const probeX = from.x + Math.sin(this.group.rotation.y) * 1.3;
          const probeZ = from.z + Math.cos(this.group.rotation.y) * 1.3;
          for (const c of (this.manager.allClimbSurfaces || this.manager.climbSurfaces || [])) {
            if (c.maxY > (this.floorY || 0) + 0.3 && c.maxY <= (this.floorY || 0) + 1.8 &&
                probeX >= c.minX - 0.5 && probeX <= c.maxX + 0.5 && probeZ >= c.minZ - 0.5 && probeZ <= c.maxZ + 0.5) {
              if (this.climbToward({ x: (c.minX + c.maxX) * 0.5, z: (c.minZ + c.maxZ) * 0.5 }, c.maxY, dt, colliders, bounds)) break;
            }
          }
        }
        if (!canSeeTarget) {
          const mx = from.x - beforeX, mz = from.z - beforeZ;
          if (Math.abs(mx) + Math.abs(mz) > 1e-4) this.group.rotation.y = Math.atan2(mx, mz);
        }
        // Movement can expose a target or bring it into range. It must still
        // pass the perception and reaction step before a shot is legal.
        return;
      }
      const shotDistance = Math.hypot(target.x - from.x, target.z - from.z);
      if (this.attackCooldown > 0 || this.reactionLeft > 0 || !canBotShoot(this, targetPlayer, target, colliders)) return;

      const tuning = getBotDifficulty(difficulty);
      this.attackCooldown = tuning.fireRate * (.9 + Math.random() * .2);
      const chance = this.manager.legacyBotAim ? this.hitChance
        : botHitChance({ difficulty, distance: shotDistance, shootRange: this.shootRange, targetSpeed: this.targetSpeed, sinceContact: this.contactTime || 0 });
      const hit = Math.random() < chance;
      this.shotSeq = (this.shotSeq || 0) + 1;
      this.lastShotTarget = [Math.round(target.x * 100) / 100, Math.round(target.y * 100) / 100, Math.round(target.z * 100) / 100, hit ? 1 : 0];
      this.manager.onBotShot?.(from, target, hit, targetPlayer);
      this.operator?.shot();
      this.animatedZombie?.shot?.();
      this.manager.spawnTracer(from, target, hit);
      if (hit) { this.manager.lastAttacker = this; targetPlayer.damage(botDamage(difficulty, this.damage), from); }
      return;
    }

    // Telegraphed melee (Caller horde-scream or Spitter ranged acid): commits in place during windup,
    // then lands melee damage, launches pooled acid, or summons a rear mob.
    if (this.windup > 0) {
      this.windup = Math.max(0, this.windup - dt);
      if (this.windup === 0) {
        if (this.role === 'spitter' && this.spitTarget) {
          this.manager?.spitterAcid?.fire(from, this.spitTarget, {
            damage: Math.min(14, Math.max(8, Math.round(this.damage * 0.9))),
          });
          this.spitTarget = null;
          return;
        }
        const reach = Math.hypot(target.x - from.x, target.z - from.z);
        const feet = target.y - (targetPlayer.eyeNow?.() ?? 1.7);
        const level = Math.abs(feet - (this.floorY || 0)) < 1.3; // not through a balcony floor
        if (this.role === 'caller') {
          if (reach <= this.attackRange + 1.1 && targetPlayer.alive !== false && this.hasLineOfSight(target, colliders)) {
            this.manager.triggerCallerHorde?.(this);
            this.callerFlee = 5.0;
          } else this.manager.onZombieDodged?.(this);
        } else if (reach <= this.attackRange + .35 && level && this.hasLineOfSight(target, colliders)) {
          targetPlayer.damage(this.damage, from);
          if (this.role === 'screamer') this.manager?.alertNearbyWanderers?.(from, 8);
          this.manager.zombieDirector?.recordDamage(this.damage, targetPlayer.health, targetPlayer.maxHealth);
        } else this.manager.onZombieDodged?.(this);
      }
      return;
    }
    if (this.role === 'spitter' && this.alerted && canSeeTarget && this.attackCooldown <= 0 && distance >= 3.2 && distance <= 14.5) {
      this.spitTarget = {
        x: target.x,
        y: target.y - (targetPlayer.eyeNow?.() ?? 1.7),
        z: target.z,
      };
      this.group.rotation.y = Math.atan2(dx, dz);
      this.attackCooldown = this.attackRate + this.windupTime;
      this.windup = this.windupTime;
      this.animatedZombie?.attack(false);
      this.manager?.onZombieTelegraph?.(this);
      return;
    }
    if (this.role === 'screamer') {
      if (this.screamerDashLeft > 0) this.screamerDashLeft = Math.max(0, this.screamerDashLeft - dt);
      if (this.screamerDashCooldown > 0) this.screamerDashCooldown = Math.max(0, this.screamerDashCooldown - dt);
      if (this.alerted && canSeeTarget && this.screamerDashCooldown === 0 && this.screamerDashLeft === 0 && distance > this.attackRange && distance <= 11.5) {
        this.screamerDashLeft = 2.2;
        this.screamerDashCooldown = 5.5;
        this.manager?.alertNearbyWanderers?.(from, 10);
        this.manager?.onZombieTelegraph?.(this);
      }
    }
    if (this.role === 'caller' && this.callerFlee > 0) {
      this.callerFlee = Math.max(0, this.callerFlee - dt);
      const fleeLen = Math.max(0.01, distance);
      const fleeTarget = {
        x: clamp(from.x - (dx / fleeLen) * 10, -bounds + this.radius, bounds - this.radius),
        z: clamp(from.z - (dz / fleeLen) * 10, -bounds + this.radius, bounds - this.radius),
      };
      this.moveToward(fleeTarget, dt, colliders, bounds, 10, false);
      this.group.rotation.y = Math.atan2(-dx, -dz);
      return;
    }
    {
      const feet = target.y - (targetPlayer.eyeNow?.() ?? 1.7);
      if (!(this.manager.climbable && feet - (this.floorY || 0) > STEP_UP - 0.1 && this.climbToward(target, feet, dt, colliders, bounds)))
        this.navigateToward(target, dt, colliders, bounds, distance, canSeeTarget, feet);
      if (this.climb) return;
    }
    const updatedDistance = Math.hypot(target.x - from.x, target.z - from.z);
    if (updatedDistance > this.attackRange || this.attackCooldown > 0 || !this.hasLineOfSight(target, colliders)) return;

    this.attackCooldown = this.attackRate + this.windupTime;
    this.windup = this.windupTime;
    this.animatedZombie?.attack(this.botMoving);
    this.manager.onZombieTelegraph?.(this);
  }
}

export class EnemyManager {
  constructor(scene, spawns, colliders, bounds) {
    this.scene = scene;
    this.spawns = spawns;
    this.colliders = colliders;
    this.multiLevel = colliders.some(b => b.floor); // v1.5 Metro: platforms, stairs, balconies
    this.bounds = bounds;
    this.navigation = new NavigationGrid(colliders, bounds);
    // v1.7: climbable obstacle tops (containers, crates) become walkable floors for
    // bot movement only — same geometry, so LOS / blocking are unchanged on the ground.
    // Rebuilt whenever the collider list changes (props load late, barrels come and go).
    this.refreshClimb();
    this.enemies = [];
    this.score = 0;
    this.kills = 0;
    this.mode = 'training';
    this.wave = 0;
    this.waveQueue = 0;
    this.maxZombiesAlive = 8;
    this.waveIntermission = 0;
    this.spawnCooldown = 0;
    this.elapsed = 0;
    this.tracers = [];
    this.nextNetId = 1;
    this.networkClient = false;
    this.onKillEvent = null;
    this.onWaveCleared = null;
    this.onBotShot = null;
    this.onBotDropWeapon = null;
    this.botDifficulty = DEFAULT_BOT_DIFFICULTY;
    this.onWaveStart = null;
    this.recoveredZombieTemplate = null;
    this.recoveredZombieAssetsLoading = null;
    this.operatorTemplate = null;
    this.operatorGunTemplate = null;
    this.useDetailedBots = false;
    this.operatorAssetsLoading = null;
    this.zombieTemplates = [];
    this.useStylizedZombies = false;
    this.useRealZombies = true;
    this.realZombieTemplate = null;
    this.realZombieAssetsLoading = null;
    this.zombieAssetsLoading = null;
    this.riggedLibrary = null;
    this.riggedGunTemplate = null;
    this.riggedLoading = null;
    this.onZombieTelegraph = null;
    this.onZombieDodged = null;
    this.zombieDirector = new ZombieDirector();
    this.spitterAcid = new SpitterAcidPool(scene);
    this.zombieAas = this.bounds >= 80 ? new ZombieAas({ bounds: this.bounds }) : null;
    this.aasTransferQueue = [];
    this.aasStallTimer = 0;
    this.onDirectorStateChange = null;
    this.onZombieMob = null;
    this.stragglerIdleTimer = 0;
    this.lastZombieTargetPos = { x: 0, z: 0 };
    this.hasZombieTargetPos = false;
    this.snd = null; // v1.3 S&D director
    this.team = null; // v1.4 TDM / Domination director
    this.ffa = null; // v1.8 free-for-all director
    this.br = null; // Battle Royale director
    this.sndOpts = null;
    this.onSndEvent = null;
  }

  loadRigged() {
    return loadRiggedAssets(this);
  }

  setDetailedBots(enabled) {
    this.useDetailedBots = !!enabled;
  }

  async loadOperator() {
    return loadOperatorAssets(this);
  }

  setStylizedZombies(enabled) {
    this.useStylizedZombies = !!enabled;
    this.useRealZombies = !this.useStylizedZombies;
    if (this.useStylizedZombies && !this.zombieAssetsLoading && !this.zombieTemplates.length) {
      this.zombieAssetsLoading = this.loadAnimatedZombies().finally(() => { this.zombieAssetsLoading = null; });
    }
  }

  async loadRealZombie() {
    return loadRealZombieAssets(this);
  }

  chooseZombieTemplate(position) {
    return chooseZombieTemplateByPosition(this.zombieTemplates, position);
  }

  async loadAnimatedZombies() {
    return loadAnimatedZombieAssets(this);
  }

  async loadRecoveredZombieModel() {
    return loadRecoveredZombieAssets(this);
  }

  registerEnemy(enemy) {
    enemy.netId = this.nextNetId++;
    this.enemies.push(enemy);
    return enemy;
  }

  get aliveCount() {
    return this.enemies.reduce((count, enemy) => count + Number(enemy.alive), 0);
  }

  get remainingCount() {
    return this.mode === 'zombie' ? this.aliveCount + this.waveQueue : this.aliveCount;
  }

  getMeshes() {
    return this.enemies.filter((enemy) => enemy.alive && enemy.team !== 'ally').map((enemy) => enemy.group);
  }

  clearActors() {
    for (const enemy of this.enemies) {
      enemy.animatedZombie?.dispose();
      this.scene.remove(enemy.group);
      // SkeletonUtils clones a skeleton per skinned mesh; bone textures belong
      // to this actor even when model geometry/materials are shared.
      const skeletons = new Set();
      enemy.group.traverse((object) => {
        if (object.isSkinnedMesh && object.skeleton) skeletons.add(object.skeleton);
        if (object.userData.sharedZombieAsset || object.userData.sharedOperatorAsset) return;
        object.geometry?.dispose();
        if (object.material) disposeMaterial(object.material);
      });
      for (const skeleton of skeletons) skeleton.dispose();
    }
    this.enemies = [];
    if (this.snd) { this.snd.dispose(this.scene); this.snd = null; }
    this.team = null;
    this.ffa = null;
    this.br = null;
    for (const tracer of this.tracers) {
      this.scene.remove(tracer.line);
      tracer.line.geometry.dispose();
      tracer.line.material.dispose();
    }
    this.tracers = [];
    this.spitterAcid?.clear();
  }

  /** opts (S&D only): { state: SearchDestroyState, layout: { sites, attackerSpawns, defenderSpawns } } */
  start(mode = 'training', opts = null) {
    this.clearActors();
    this.loadRigged();
    this.mode = mode === 'zombie' || mode === 'gungame' || ((mode === 'snd' || mode === 'ffa' || mode === 'br' || isTeamMode(mode)) && opts?.state) ? mode : 'training';
    this.sndOpts = this.mode === 'snd' || this.mode === 'ffa' || this.mode === 'br' || isTeamMode(this.mode) ? opts : null;
    this.lastAttacker = null;
    if (this.mode === 'zombie' && !this.riggedLibrary && !this.riggedLoading && typeof document !== 'undefined') {
      // Rodin 52-bone zombies (RiggedLibrary) are primary; fall back to Quaternius zombies only if unavailable.
      this.loadRigged()?.catch(() => this.loadAnimatedZombies());
    }
    this.score = 0;
    this.kills = 0;
    this.elapsed = 0;
    this.wave = 0;
    this.waveQueue = 0;
    this.nextNetId = 1;
    this.networkClient = false;
    this._netSynced = false;
    this.waveIntermission = 0;
    this.spawnCooldown = 0;
    this.hasZombieTargetPos = false;
    this.stragglerIdleTimer = 0;
    this.aasTransferQueue = [];
    this.aasStallTimer = 0;
    this.zombieDirector.reset();
    this.zombieAas?.reset();

    if (this.mode === 'snd') {
      this.snd = new SndDirector(this, opts.state, opts.layout);
      this.snd.createTeams(Enemy, this.scene);
      this.snd.beginRound();
      return;
    }
    if (this.mode === 'ffa') {
      this.ffa = new FfaDirector(this, opts.state, opts.layout);
      this.ffa.createCombatants(Enemy, this.scene);
      return;
    }
    if (this.mode === 'br') {
      this.br = new BrDirector(this, opts.state, opts.layout);
      this.br.createCombatants(Enemy, this.scene);
      return;
    }
    if (isTeamMode(this.mode)) {
      this.team = new TeamDirector(this, opts.state, opts.layout);
      this.team.createTeams(Enemy, this.scene);
      this.team.beginMatch();
      return;
    }
    if (this.mode !== 'zombie') {
      for (let i = 0; i < 6; i++) {
        const spawn = this.spawns[i % this.spawns.length];
        const bot = this.registerEnemy(new Enemy(this.scene, spawn, this, 'bot'));
        bot.slot = i; // v1.2: stable id for Gun Game standings
      }
      return;
    }

    this.beginWave(1);
  }

  beginWave(wave) {
    beginZombieWave(this, wave);
  }

  spawnZombie(player, options = {}) {
    return spawnZombieUnit(this, player, options, Enemy);
  }

  /** Roadmap 0.12: recycle & spawn ambient AAS wanderers without altering waveQueue. */
  stepZombieAas(player, directorState, colliders = this.moveColliders || this.colliders, dt = 0) {
    return stepZombieAasSpawn(this, player, directorState, colliders, dt, Enemy);
  }

  onKill(enemy) {
    if (this.networkClient) return;
    if (this.mode === 'snd') {
      enemy.respawnAt = null;
      this.snd?.onBotDied(enemy);
      if (enemy.team === 'enemy' && !enemy.lastHit?.by) { this.score++; this.kills++; }
      if (this.onKillEvent) this.onKillEvent(enemy);
      return;
    }
    if (this.ffa) { // v1.8 free-for-all: the killer scores, the victim respawns elsewhere
      const killer = this.ffa.onBotDied(enemy);
      if (!enemy.lastHit?.by) { this.ffa.ffa.addKill('player', enemy.ffaId); this.score++; this.kills++; }
      if (this.onKillEvent) this.onKillEvent(enemy, killer);
      return;
    }
    if (this.br) {
      const killer = this.br.onBotDied(enemy);
      if (killer === 'player') { this.score++; this.kills++; }
      if (this.onKillEvent) this.onKillEvent(enemy, killer);
      return;
    }
    if (this.team) { // v1.4: bots respawn on their side; the killer's team scores
      const killerTeam = this.team.onBotDied(enemy);
      if (enemy.team === 'enemy' && !enemy.lastHit?.by) { this.score++; this.kills++; }
      if (this.onKillEvent) this.onKillEvent(enemy, killerTeam);
      return;
    }
    this.score++;
    this.kills++;
    if (this.onKillEvent) this.onKillEvent(enemy);
    if (this.mode !== 'zombie') {
      enemy.respawnAt = this.elapsed + Math.max(1.5 + Math.random() * 1.5, (enemy.deathRemaining || 0) + .35);
    } else {
      enemy.respawnAt = null;
      if (enemy.kind === 'zombie' && enemy.group?.position) {
        const killerPos = enemy.lastHit?.from || (this.hasZombieTargetPos ? this.lastZombieTargetPos : null);
        if (killerPos) {
          const dist = Math.hypot(enemy.group.position.x - killerPos.x, enemy.group.position.z - killerPos.z);
          this.zombieDirector.recordKill(dist);
        }
      }
    }
  }

  getNetworkState() {
    return serializeEnemyNetworkState(this);
  }

  applyNetworkState(state) {
    applyEnemyNetworkState(this, state, Enemy);
  }

  spawnTracer(from, to, hit = true, color = 0xff5533) {
    const end = new THREE.Vector3(to.x, to.y, to.z);
    if (!hit) {
      end.x += (Math.random() * 2 - 1) * 1.8;
      end.y += (Math.random() * 2 - 1) * 0.9;
      end.z += (Math.random() * 2 - 1) * 1.8;
    }
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(from.x, from.y + 1.2, from.z),
      end,
    ]);
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.85 });
    const line = new THREE.Line(geo, mat);
    this.scene.add(line);
    this.tracers.push({ line, life: 0.12 });
  }

  refreshClimb() {
    const cols = this.colliders;
    this.climbLen = cols.length;
    const all = standSurfaces(cols, this.bounds);
    this.climbSurfaces = all.filter(c => c.climb && c.maxY > BOT_STEP_UP); // kept for v1.7 API/test contract
    this.allClimbSurfaces = all.filter(c => c.climb);
    this.floorClimbSurfaces = all.filter(c => c.floor && !c.over && c.maxY > BOT_STEP_UP && c.maxY <= 3.15);
    this.climbable = this.allClimbSurfaces.length > 0 || this.floorClimbSurfaces.length > 0;
    const swap = new Map(this.allClimbSurfaces.map(c => [c.src, c]));
    this.moveColliders = this.allClimbSurfaces.length > 0 ? cols.map(b => swap.get(b) || b) : null;
  }

  climbSurfaceAt(x, z, feet, allowFloorFallback = false) {
    const list = this.allClimbSurfaces || this.climbSurfaces || [];
    for (const c of list) {
      if (Math.abs(c.maxY - feet) < .4 && x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ) return c;
    }
    if (allowFloorFallback) {
      for (const c of this.floorClimbSurfaces || []) {
        if (Math.abs(c.maxY - feet) < .4 && x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ) return c;
      }
    }
    return null;
  }

  /**
   * v1.9.3: pairwise bot-bot separation pass after movement.
   * @returns {number} how many pairs were separated this frame
   */
  separateBots(colliders) {
    return separateManagerBots(this, colliders);
  }

  /** Move one bot `amount` metres along a unit direction, solved against colliders and bounds. */
  shoveBot(bot, nx, nz, amount, colliders) {
    return shoveManagerBot(this, bot, nx, nz, amount, colliders);
  }

  /** v1.8: a sound happened at `pos`; the active bot director decides who hears it. */
  hearAt(pos, type = 'shot', opts = {}) {
    const d = this.snd || this.team || this.ffa || this.br;
    if (d) return d.hear(pos, type, opts);
    if (this.mode === 'training') return hearPractice(this, pos, type, opts);
    if (this.mode !== 'zombie' || !pos) return 0;
    const range = hearingRangeFor(type, opts);
    if (!(range > 0)) return 0;
    let woken = 0;
    for (const enemy of this.enemies) {
      if (!enemy.alive || enemy.kind !== 'zombie' || enemy.alerted) continue;
      const ep = enemy.group.position;
      if (Math.hypot(ep.x - pos.x, ep.z - pos.z) <= range && enemy.alert(false)) woken++;
    }
    return woken;
  }

  alertNearbyWanderers(origin, radius = ZOMBIE_WANDER.rippleRadius) {
    return alertNearbyZombieWanderers(this, origin, radius);
  }

  /** Roadmap 0.11: Caller scream wakes nearby wanderers and summons an immediate rear mob. */
  triggerCallerHorde(callerEnemy) {
    return triggerZombieCallerHorde(this, callerEnemy);
  }

  /** The live bot director (S&D, team modes), or null in training/zombie. */
  get director() { return this.snd || this.team || this.ffa || this.br || null; }

  stepZombieDirector(dt, player) {
    return stepZombieDirectorFrame(this, dt, player);
  }

  update(dt, player) {
    this.elapsed += dt;
    if (this.networkClient) {
      for (const enemy of this.enemies) {
        if (!enemy.alive && enemy.deathRemaining > 0) {
          if (enemy.animatedZombie?.tick) enemy.animatedZombie.tick(dt);
          else enemy.animatedZombie?.mixer?.update(dt);
          enemy.deathRemaining = Math.max(0, enemy.deathRemaining - dt);
          if (enemy.deathRemaining === 0) enemy.group.visible = false;
        } else {
          if (this.elapsed - enemy.netMotionAt > .25) {
            enemy.actualMoveSpeed = 0;
            enemy.actualMoveVec = null;
            enemy.botMoving = false;
          }
          enemy.animate(dt);
        }
      }
    } else {
      if (this.climbLen !== this.colliders.length) this.refreshClimb();
      const cols = this.moveColliders || this.colliders;
      for (const enemy of this.enemies) enemy.update(dt, player, cols, this.bounds);
      this.separateBots(cols);
      this.spitterAcid?.update(dt, player, cols, this);

      if (this.mode === 'snd') {
        this.snd?.update(dt, Array.isArray(player) ? player[0] : player);
      } else if (this.team) {
        this.team.update(dt, Array.isArray(player) ? player[0] : player);
      } else if (this.ffa) {
        this.ffa.update(dt, Array.isArray(player) ? player[0] : player);
      } else if (this.br) {
        this.br.update(dt, Array.isArray(player) ? player[0] : player);
      } else if (this.mode !== 'zombie') {
        for (const enemy of this.enemies) {
          if (!enemy.alive && enemy.respawnAt !== null && this.elapsed >= enemy.respawnAt) {
            const spawn = chooseFairSpawn(this.spawns, player);
            if (spawn) enemy.spawnAt(spawn);
          }
        }
      } else if (this.mode === 'zombie') {
        const decision = this.stepZombieDirector(dt, player);
        if (decision.state === DIRECTOR_STATES.RELAX && this.aliveCount === 0 && this.waveQueue > 0) {
          this.zombieDirector.stateTimer = Math.min(this.zombieDirector.stateTimer, 1.2);
        }
        this.stepZombieAas(player, decision.state, cols, dt);
        if (this.waveIntermission > 0) {
          this.waveIntermission = Math.max(0, this.waveIntermission - dt);
          if (this.waveIntermission === 0) this.beginWave(this.wave + 1);
        } else if (this.waveQueue === 0 && this.aliveCount === 0 && !(this.zombieAas?.pendingTransfer > 0)) {
          this.waveIntermission = 4;
          if (this.onWaveCleared) this.onWaveCleared(this.wave);
        } else {
          if (this.waveQueue === 0 && this.aliveCount > 0) {
            let anyAlerted = false;
            for (const enemy of this.enemies) {
              if (!enemy.alive || enemy.kind !== 'zombie') continue;
              if (!enemy.alerted && Number.isFinite(enemy.lastTargetDistance) && enemy.lastTargetDistance > 42) {
                enemy.alert(false);
              }
              if (enemy.alerted) anyAlerted = true;
            }
            if (!anyAlerted) {
              this.stragglerIdleTimer += dt;
              if (this.stragglerIdleTimer >= ZOMBIE_WANDER.stragglerAlertSeconds) {
                for (const enemy of this.enemies) if (enemy.alive && enemy.kind === 'zombie' && !enemy.alerted) enemy.alert(false);
                this.stragglerIdleTimer = 0;
              }
            } else {
              this.stragglerIdleTimer = 0;
            }
          } else {
            this.stragglerIdleTimer = 0;
          }
          if (this.waveQueue > 0 && this.aliveCount < this.maxZombiesAlive && decision.allowSpawn) {
            this.spawnCooldown -= dt;
            if (this.spawnCooldown <= 0) {
              const rearMob = decision.spawnKind === 'rear_mob';
              const mobStarted = rearMob && this.zombieDirector.consumeMobStarted();
              const mobCount = mobStarted ? this.zombieDirector.mobRemaining : 0;
              const allowWander = !rearMob && decision.state === DIRECTOR_STATES.BUILD_UP
                && this.zombieDirector.burstRemaining <= 0 && this.waveQueue > 2;
              const wanderer = allowWander && Math.random() < ZOMBIE_WANDER.wanderFraction;
              this.spawnZombie(player, { rearMob, wanderer });
              this.zombieDirector.notifySpawn(this.waveQueue, decision.spawnKind);
              if (mobStarted) this.onZombieMob?.(this.wave, mobCount);
              this.spawnCooldown = decision.spawnInterval;
            }
          }
        }
      }
    }

    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tracer = this.tracers[i];
      tracer.life -= dt;
      tracer.line.material.opacity = Math.max(0, tracer.life / 0.12) * 0.85;
      if (tracer.life <= 0) {
        this.scene.remove(tracer.line);
        tracer.line.geometry.dispose();
        tracer.line.material.dispose();
        this.tracers.splice(i, 1);
      }
    }
  }

  consumePlayerArmorHit() {
    const v = this.lastPlayerArmorHit || null;
    this.lastPlayerArmorHit = null;
    return v;
  }

  reset() {
    this.lastPlayerArmorHit = null;
    this.start(this.mode, this.sndOpts);
  }
}
