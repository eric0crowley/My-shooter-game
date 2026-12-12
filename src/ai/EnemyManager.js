import { buildLods, LOD_TABLE } from '../characters/CharacterOptimizer.js';
import { getBotDifficulty, botHitChance, botDamage, reactionTime, DEFAULT_BOT_DIFFICULTY } from './BotDifficulty.js';
import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { createGltfLoader } from '../core/GltfLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { RealZombie } from '../characters/RealZombie.js';
import { AnimatedZombie } from '../characters/AnimatedZombie.js';
import { Operator } from '../characters/Operator.js';
import { clamp, resolveCircleBoxes, floorHeightAt, spawnFloorAt, landingSurfaceAt, BOT_STEP_UP, STEP_UP, HEADROOM, segmentIntersectsBox } from '../core/collision.js';
import { advanceStep } from '../audio/BotSteps.js';
import { BOT_SLIDE, stepSlide, slideSpeedCurve } from './BotSlide.js';
import { animationDue } from './BotLod.js';
import { advanceMotion, chooseOffset, createMotion, shortestAngle } from './BotLocomotion.js';
import { DIRECTOR_STATES, ZombieDirector } from './ZombieDirector.js';
import { ZOMBIE_WANDER, ZOMBIE_MOB, chooseRearSpawn, hearingRangeFor, playerForwardXZ, stepWanderState } from './ZombieHorde.js';
import { ZombieAas } from './ZombieAas.js';
import { GAIT_SWING, gaitAmplitude, gaitPhase, zombiePhase } from '../characters/Gait.js';

import { BOT_EYE_HEIGHT, botLineOfSight, canBotShoot, loseBotContact } from './BotCombat.js';
// Preserve the public import used by diagnostics and existing consumers.
export { BOT_EYE_HEIGHT, botLineOfSight } from './BotCombat.js';
import { RECOVERED_ZOMBIE_ASSET } from '../characters/recoveredAssets.js';
import { NavigationGrid } from './Navigation.js';
import { standSurfaces } from '../player/Player.js';
import { RiggedLibrary, RiggedActor, chooseZombieRole, applyRole } from '../characters/RiggedCharacters.js';
import { assetUrl } from '../core/AssetUrl.js';
import { botOperatorSkin } from '../characters/OperatorSkins.js';
import { restoreKillFx } from '../combat/KillFx.js';
import { SndDirector } from './SndBots.js';
import { TeamDirector } from './TeamBots.js';
import { FfaDirector } from './FfaBots.js';
import { BrDirector } from './BrBots.js';
import { isTeamMode } from '../modes/TeamModes.js';

// v1.9.3 — bot-bot separation. SLACK lets two bots stand a little inside the sum of their radii (a
// squad huddling on a bombsite looks normal; two 0.5 m circles touching at exactly 1 m does not), and
// STEP caps how far one frame may shove them so separation can never look like a teleport.
const SEPARATION_SLACK = 0.9;
const SEPARATION_STEP = 0.12;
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

export function zombieWavePlan(wave) {
  const level = Math.max(1, Math.floor(Number(wave) || 1));
  return {
    count: Math.min(36, 5 + level * 2),
    maxAlive: Math.min(10, 6 + Math.floor(level / 2)),
    health: 72 + (level - 1) * 11,
    speed: Math.min(3.8, 2.55 + (level - 1) * 0.11),
    damage: Math.min(28, 12 + (level - 1) * 1.5),
    attackRate: Math.max(0.62, 1.15 - (level - 1) * 0.035),
  };
}

// Prefer spawn points at least twelve units from every living player. If no
// point meets that distance, choose the point furthest from its nearest player.
export function chooseFairSpawn(spawns, targets, random = Math.random) {
  const players = (Array.isArray(targets) ? targets : [targets])
    .filter(p => p?.alive !== false && p?.camera?.position)
    .map(p => p.camera.position);
  const distance = spawn => players.length ? Math.min(...players.map(p => Math.hypot(spawn.x-p.x,spawn.z-p.z))) : Infinity;
  const scored = spawns.map(spawn => ({spawn, distance:distance(spawn)}));
  const safe = scored.filter(item => item.distance > 12);
  if (safe.length) return safe[Math.min(safe.length-1, Math.floor(random()*safe.length))].spawn;
  return scored.reduce((best, item) => !best || item.distance > best.distance ? item : best, null)?.spawn;
}

function disposeMaterial(material) {
  if (Array.isArray(material)) material.forEach((part) => part.dispose());
  else material?.dispose();
}

const _walkBox = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };

function canWalkDirect(from, target, fromFloor, targetFeet, colliders, radius = 0.35, ignore = null, ignoreSrc = null) {
  if (targetFeet !== null && Math.abs(targetFeet - fromFloor) > 0.6) return false;
  const x0 = from.x, z0 = from.z, x1 = target.x, z1 = target.z;
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (b === ignore || b === ignoreSrc) continue;
    if (b.floor && !b.climb && b.maxY <= fromFloor + BOT_STEP_UP) continue;
    if ((b.minY || 0) >= fromFloor + HEADROOM || (b.maxY ?? Infinity) <= fromFloor + STEP_UP) continue;
    _walkBox.minX = b.minX - radius; _walkBox.maxX = b.maxX + radius;
    _walkBox.minZ = b.minZ - radius; _walkBox.maxZ = b.maxZ + radius;
    if (segmentIntersectsBox(x0, z0, x1, z1, _walkBox)) return false;
  }
  return true;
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
    const isZombie = this.kind === 'zombie';
    this.fallbackVisual = new THREE.Group();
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
    this.fallbackVisual.add(body, head);
    this.head = head;

    if (!isZombie) {
      // Lightweight tactical silhouette: deliberately procedural, not the
      // OpenStrike operator rig. Shared materials belong to this actor.
      const kit = new THREE.MeshStandardMaterial({ color: 0x303a33, roughness: 0.84 });
      const cloth = new THREE.MeshStandardMaterial({ color: 0x66715a, roughness: 0.95 });
      const dark = new THREE.MeshStandardMaterial({ color: 0x262b28, roughness: 0.66, metalness: 0.18 });
      const mesh = (geometry, material, x, y, z, part = 'body') => {
        const obj = new THREE.Mesh(geometry, material);
        obj.position.set(x, y, z); obj.userData.part = part; obj.castShadow = true;
        this.fallbackVisual.add(obj); return obj;
      };
      mesh(new THREE.BoxGeometry(.65,.68,.36), kit, 0, 1.04, .18);
      mesh(new THREE.BoxGeometry(.70,.18,.57), kit, 0, 1.88, 0, 'head');
      mesh(new THREE.BoxGeometry(.46,.12,.10), dark, 0, 1.73, .25, 'head');
      this.botLegL = mesh(new THREE.BoxGeometry(.25,.58,.28), cloth, -.19, .30, 0);
      this.botLegR = mesh(new THREE.BoxGeometry(.25,.58,.28), cloth, .19, .30, 0);
      this.botArmL = mesh(new THREE.BoxGeometry(.19,.58,.20), cloth, -.44, 1.18, .10);
      this.botArmR = mesh(new THREE.BoxGeometry(.19,.58,.20), cloth, .44, 1.18, .10);
      this.botArmL.rotation.x = -.65; this.botArmR.rotation.x = -.65;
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
      callerGlow.visible = this.role === 'caller';
      this.callerGlow = callerGlow;
      this.fallbackVisual.add(leftArm, rightArm, leftEye, rightEye, callerGlow);
      this.leftArm = leftArm;
      this.rightArm = rightArm;
    }
    this.group.add(this.fallbackVisual);
  }

  // A RiggedActor drives both zombies and soldiers; for history reasons the
  // field is called animatedZombie (death/reset/update paths are shared).
  setRigged(library, force = false) {
    if (!library || (this.animatedZombie && !force)) return;
    try {
      const actor = new RiggedActor(library, this.kind === 'zombie' ? 'zombie' : 'bot', this.role, this.manager.riggedGunTemplate);
      if (this.kind === 'bot') {
        const tier = this.manager.graphicsTier || 'medium';
        const friendly = this.team === 'ally';
        const skin = friendly ? 'soldier' : botOperatorSkin(this.lookIndex, this.manager.botDifficulty);
        actor.setOperatorSkin(skin, { team: friendly ? 'ally' : 'enemy', quality: tier, gear: tier !== 'low', botRifle: true });
      }
      if (this.animatedZombie) { this.animatedZombie.dispose(); this.group.remove(this.animatedZombie.group); }
      if (this.operator) { this.group.remove(this.operator.group); this.operator = null; }
      this.animatedZombie = actor;
      this.group.add(actor.group);
      this.fallbackVisual.visible = false;
      if (this.recoveredVisual) this.recoveredVisual.visible = false;
    } catch (error) {
      console.warn('Rigged character unavailable; keeping previous visual.', error);
    }
  }

  setOperator(template) {
    if (this.kind !== 'bot' || this.operator || this.animatedZombie || !template) return;
    try {
      this.operator = new Operator(template, 'ranger', this.manager.operatorGunTemplate);
      this.group.add(this.operator.group);
      this.fallbackVisual.visible = false;
    } catch (error) {
      console.warn('OpenStrike operator unavailable; using fallback.', error);
    }
  }

  setRecoveredVisual(template) {
    if (this.kind !== 'zombie' || this.recoveredVisual || this.animatedZombie || !template) return;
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
    this.recoveredVisual = visual;
    this.group.add(visual);
    this.fallbackVisual.visible = false;
  }

  setAnimatedZombie(template) {
    if (this.kind !== 'zombie' || this.animatedZombie || !template) return;
    try {
      this.animatedZombie = new AnimatedZombie(template);
      this.group.add(this.animatedZombie.group);
      this.fallbackVisual.visible = false;
      if (this.recoveredVisual) this.recoveredVisual.visible = false;
    } catch (error) {
      console.warn('Animated zombie unavailable; using fallback.', error);
    }
  }

  setRealZombie(template) {
    if (this.kind !== 'zombie' || this.animatedZombie || !template) return;
    try {
      this.animatedZombie = new RealZombie(template);
      this.group.add(this.animatedZombie.group);
      this.fallbackVisual.visible = false;
      if (this.recoveredVisual) this.recoveredVisual.visible = false;
    } catch (error) {
      console.warn('Realistic zombie unavailable; using fallback.', error);
    }
  }

  spawnAt(pos, stats = {}) {
    this.inContact = false; this.reactionLeft = 0; this.contactTime = 0; this.lostContact = 0; this.lastTargetPos = null; this.targetSpeed = 0;
    // v1.8.15: a new life means a fresh grenade and no memory of where the player was killed from
    this.grenade = null; this.grenadeTarget = null; this.lastKnownPlayer = null; this.blindFor = 0;
    // v1.8.16: and no slide cooldown carried over from the last life
    this.slide = { t: 0, dur: BOT_SLIDE.duration, cooldown: 0, active: false };
    this.animAccum = 0;
    const defaults = this.kind === 'zombie' ? zombieWavePlan(1) : TRAINING_BOT;
    this.maxHealth = stats.health ?? defaults.health;
    this.health = this.maxHealth;
    this.speed = stats.speed ?? defaults.speed;
    this.detectRange = stats.detectRange ?? (this.kind === 'zombie' ? 44 : defaults.detectRange);
    this.shootRange = stats.shootRange ?? defaults.shootRange;
    this.hitChance = stats.hitChance ?? defaults.hitChance ?? 1;
    this.attackRange = stats.attackRange ?? (this.kind === 'zombie' ? 1.55 : defaults.attackRange);
    this.attackRate = stats.attackRate ?? (this.kind === 'zombie' ? defaults.attackRate : defaults.fireRate);
    this.damage = stats.damage ?? defaults.damage;
    this.attackCooldown = 0.35 + Math.random() * 0.55;
    this.windup = 0;
    this.windupTime = stats.windup ?? .45;
    this.callerFlee = 0;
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
    this.brDowned = false;
    this.animatedZombie?.reset();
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
    // Flinch: being shot delays a bot's next shot.
    if (this.kind === 'bot') this.attackCooldown = Math.max(this.attackCooldown || 0, getBotDifficulty(this.manager.botDifficulty).flinch);
    if (this.health <= 0) this.die();
    else if (this.role !== 'breaker' || amount >= 40) this.animatedZombie?.hitReact?.(info?.part);
  }

  die() {
    if (this.manager?.br?.handleBotLethal?.(this)) return;
    if (this.slide) { this.slide.active = false; this.slide.t = 0; }
    const root = this.slideRoot();
    // v1.9.3: drop the smoothed-turn offset so the corpse is not left twisted
    if (root) { root.rotation.x = 0; root.rotation.y = 0; root.position.y = 0; }
    this.visualYaw = null;
    if (!this.alive) return;
    this.alive = false;
    // v1.1 directional death: Death01 falls backwards, so face the shooter first.
    const from = this.lastHit?.from;
    if (from && this.animatedZombie) this.group.rotation.y = Math.atan2(from.x - this.group.position.x, from.z - this.group.position.z);
    const playingDeath = this.animatedZombie?.play('death', false);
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

  /** Speed multiplier for this frame: a sliding bot covers more ground than a walking one. */
  get speedScale() {
    return this.slide && this.slide.active ? slideSpeedCurve(this.slide.t / this.slide.dur) : 1;
  }

  moveToward(target, dt, colliders, bounds, distance, isWaypoint = false) {
    const from = this.group.position;
    // v1.9.9: the body carries momentum. `motion` holds what it is actually doing (speed and
    // heading); the seven probes below only answer "which way is free", and the answer is held for
    // a moment instead of being re-decided at 60 Hz.
    const motion = this.motion || (this.motion = createMotion());
    const canMove = Number.isFinite(dt) && dt > 0;
    const stopAt = isWaypoint ? 0.2 : this.attackRange * 0.8;
    if (!canMove || distance <= stopAt) {
      // come to a stop instead of freezing mid-stride at full speed
      const braked = advanceMotion(motion, { desiredAngle: motion.heading, targetSpeed: 0, dt });
      motion.speed = braked.speed;
      this.botMoving = false;
      return;
    }
    const baseAngle = Math.atan2(target.x - from.x, target.z - from.z);
    const offsets = [0, 0.55, -0.55, 1.05, -1.05, 1.6, -1.6];
    const speed = this.speed * this.speedScale;
    // probe with the speed the body could carry, not the speed it wants, so the chosen side is the
    // one that is free for a body that is still accelerating
    const probeStep = Math.max(motion.speed || 0, 0.35) * dt;
    let best = { offset: 0, x: from.x, z: from.z, distance };

    for (const offset of offsets) {
      if (motion.wallSide && offset !== 0 && Math.sign(offset) !== motion.wallSide) continue;
      const angle = baseAngle + offset;
      let x = from.x + Math.sin(angle) * probeStep;
      let z = from.z + Math.cos(angle) * probeStep;
      [x, z] = resolveCircleBoxes(x, z, this.radius, colliders, this.floorY || 0, BOT_STEP_UP);
      x = clamp(x, -bounds + this.radius, bounds - this.radius);
      z = clamp(z, -bounds + this.radius, bounds - this.radius);
      const nextDistance = Math.hypot(target.x - x, target.z - z);
      if (nextDistance < best.distance - 0.0001) best = { offset, x, z, distance: nextDistance };
    }

    if (motion.stallX !== undefined && Math.hypot(from.x - motion.stallX, from.z - motion.stallZ) > 1.5) {
      motion.wallStalls = 0;
    }
    const bestStep = Math.hypot(best.x - from.x, best.z - from.z);
    const clearForward = best.distance < distance - 0.0001 && bestStep >= probeStep * 0.75;
    let usedSlide = false;
    if (clearForward && best.offset === 0) {
      motion.wallSide = 0;
    } else if (clearForward && Math.abs(best.offset) >= 1.0) {
      if (!motion.wallSide) motion.wallSide = Math.sign(best.offset);
    } else if (!clearForward && ((motion.blocked || 0) >= 0.06 || motion.wallSide) && (motion.wallStalls || 0) < 2) {
      const pref = motion.wallSide || 1;
      const lat = [1.35 * pref, 1.75 * pref, -1.35 * pref, -1.75 * pref];
      let slideBest = null;
      for (const offset of lat) {
        if (slideBest && motion.wallSide && Math.sign(offset) !== motion.wallSide) break;
        const angle = baseAngle + offset;
        let x = from.x + Math.sin(angle) * probeStep;
        let z = from.z + Math.cos(angle) * probeStep;
        [x, z] = resolveCircleBoxes(x, z, this.radius, colliders, this.floorY || 0, BOT_STEP_UP);
        x = clamp(x, -bounds + this.radius, bounds - this.radius);
        z = clamp(z, -bounds + this.radius, bounds - this.radius);
        const stepGot = Math.hypot(x - from.x, z - from.z);
        if (stepGot < probeStep * 0.6) continue;
        const nextDistance = Math.hypot(target.x - x, target.z - z);
        if (!slideBest || stepGot > slideBest.stepGot + 0.0005 ||
            (Math.abs(stepGot - slideBest.stepGot) <= 0.0005 && nextDistance < slideBest.distance)) {
          slideBest = { offset, x, z, distance: nextDistance, stepGot };
        }
      }
      if (slideBest) {
        const nextSide = Math.sign(slideBest.offset);
        if (!motion.wallSide || nextSide !== motion.wallSide) {
          motion.wallStalls = (motion.wallStalls || 0) + 1;
          if (motion.wallStalls === 1) { motion.stallX = from.x; motion.stallZ = from.z; }
        }
        if ((motion.wallStalls || 0) < 2) {
          best = slideBest;
          motion.wallSide = nextSide;
          motion.hold = 0;
          usedSlide = true;
        }
      }
    }

    const wanted = chooseOffset(motion, best.offset, dt);
    motion.offset = wanted.offset;
    motion.hold = usedSlide ? 0 : wanted.hold;

    // the heading eases toward the chosen direction at the rate a body of this speed can turn
    const step = advanceMotion(motion, {
      desiredAngle: baseAngle + motion.offset,
      targetSpeed: speed,
      dt,
    });
    let x = from.x + step.dx;
    let z = from.z + step.dz;
    [x, z] = resolveCircleBoxes(x, z, this.radius, colliders, this.floorY || 0, BOT_STEP_UP);
    x = clamp(x, -bounds + this.radius, bounds - this.radius);
    z = clamp(z, -bounds + this.radius, bounds - this.radius);

    // how much of the step survived the walls: a body pressed into a crate must not keep striding
    const asked = Math.hypot(step.dx, step.dz);
    const got = Math.hypot(x - from.x, z - from.z);
    const blocked = asked > 1e-4 && got < asked * 0.5;
    motion.blocked = blocked ? Math.min(0.35, (motion.blocked || 0) + dt) : 0;
    motion.heading = step.heading;
    if (blocked) {
      // nothing moved: stand the body up and let the heading keep turning toward the free side, so
      // the next frames walk out of the corner instead of grinding into it (legs stay still, too)
      motion.speed = 0;
      this.botMoving = false;
      return;
    }
    motion.speed = step.speed;
    // when the probe and the heading disagree, the body is scraping a corner: let the next frame
    // re-probe instead of holding a side that is not working
    if (Math.abs(shortestAngle(step.heading, baseAngle + motion.offset)) > 0.5) motion.hold = 0;

    this.botMoving = got > 0.0001;
    from.x = x;
    from.z = z;
    if (this.botMoving && (this.manager?.multiLevel || this.manager?.climbable || (this.floorY || 0) > 0)) { // v1.5+: climb onto / drop off platforms, stairs, and parachute roofs
      const fy = this.floorY || 0;
      const nf = Math.max(
        floorHeightAt(from.x, from.z, fy, colliders, BOT_STEP_UP),
        landingSurfaceAt(from.x, from.z, fy, colliders),
      );
      // v1.7: stepping off a container/building roof drops with a short fall instead of a teleport
      if (nf < fy - .6) this.climb = { up: false, t: 0, dur: Math.min(.55, .22 + (fy - nf) * .09), x0: from.x, z0: from.z, y0: from.y, x1: from.x, z1: from.z, y1: nf };
      else { this.floorY = nf; from.y = nf; }
    }
  }

  climbToward(target, feet, dt, colliders, bounds) {
    const from = this.group.position, floorY = this.floorY || 0;
    let s = this.manager.climbSurfaceAt(target.x, target.z, feet, false);
    if (!s && floorY < feet - BOT_STEP_UP) {
      const fs = this.manager.climbSurfaceAt(target.x, target.z, feet, true);
      if (fs) {
        const nav = this.manager.navigation;
        const end = this.path && this.path.length ? this.path[this.path.length - 1] : null;
        const endH = nav && end ? nav.heightAt(nav.cell(end).x, nav.cell(end).z) : floorY;
        const noStairGoal = !nav || !end || Math.abs(endH - feet) > 0.6;
        if (noStairGoal) s = fs;
      }
    }
    if (!s) return false;
    const h = s.maxY - floorY;
    if (h > 3.15 || h < .3) return false;
    const ex = clamp(from.x, s.minX, s.maxX), ez = clamp(from.z, s.minZ, s.maxZ);
    const d = Math.hypot(from.x - ex, from.z - ez);
    if (d > 3.5) return false; // normal navigation brings it next to the box first
    if (!canWalkDirect(from, { x: ex, z: ez }, floorY, null, colliders, 0.25, s, s.src)) return false;
    const nx = (ex - from.x) / (d || 1), nz = (ez - from.z) / (d || 1);
    const padX = Math.min(0.25, (s.maxX - s.minX) * 0.35);
    const padZ = Math.min(0.25, (s.maxZ - s.minZ) * 0.35);
    const x1 = clamp(ex + nx * (this.radius + .3), s.minX + padX, s.maxX - padX);
    const z1 = clamp(ez + nz * (this.radius + .3), s.minZ + padZ, s.maxZ - padZ);
    for (let i = 0; i < colliders.length; i++) {
      const b = colliders[i];
      if (b === s || b === s.src) continue;
      if ((b.minY || 0) >= s.maxY + HEADROOM || (b.maxY ?? Infinity) <= s.maxY + 0.05) continue;
      if (x1 + 0.35 > b.minX && x1 - 0.35 < b.maxX && z1 + 0.35 > b.minZ && z1 - 0.35 < b.maxZ) return false;
    }
    if (d > this.radius + .35) { this.moveToward({ x: ex, z: ez }, dt, colliders, bounds, d, true); return true; }
    const dur = h <= BOT_STEP_UP ? 0.32 + h * 0.14 : (this.kind === 'zombie' ? .95 : .75) + h * .1;
    this.climb = { up: true, t: 0, dur, x0: from.x, z0: from.z, y0: from.y, x1, z1, y1: s.maxY };
    this.group.rotation.y = Math.atan2(x1 - from.x, z1 - from.z);
    return true;
  }

  stepClimb(dt) {
    const c = this.climb, p = this.group.position;
    c.t += dt;
    const k = Math.min(1, c.t / c.dur);
    if (c.up) { // hands on the ledge: up first, then over
      const ky = Math.min(1, k / .65), kx = Math.max(0, (k - .45) / .55);
      p.y = c.y0 + (c.y1 - c.y0) * (1 - (1 - ky) * (1 - ky));
      p.x = c.x0 + (c.x1 - c.x0) * kx; p.z = c.z0 + (c.z1 - c.z0) * kx;
    } else p.y = c.y0 + (c.y1 - c.y0) * k * k;
    this.botMoving = c.up;
    if (k >= 1) { this.floorY = c.y1; p.y = c.y1; this.climb = null; this.path = []; this.pathTimer = 0; }
  }

  navigateToward(target, dt, colliders, bounds, distance, canSeeTarget, targetFeet = null) {
    const from = this.group.position;
    const direct = targetFeet !== null
      ? canWalkDirect(from, target, this.floorY || 0, targetFeet, colliders)
      : canSeeTarget;
    if (direct || !this.manager.navigation) {
      this.path = [];
      this.pathTimer = 0;
      this.moveToward(target, dt, colliders, bounds, distance);
      return;
    }
    if ((this.motion?.blocked || 0) >= 0.25) this.pathTimer = 0;
    this.pathTimer -= dt;
    if (this.pathTimer <= 0) {
      const climbSurf = targetFeet !== null ? this.manager.climbSurfaceAt?.(target.x, target.z, targetFeet, false) : null;
      const navGoalY = climbSurf ? (climbSurf.minY || 0) : targetFeet;
      this.path = this.manager.navigation.findPath(from, target, navGoalY);
      this.pathTimer = 0.9 + Math.random() * 0.3;
    }
    while (this.path.length && Math.hypot(this.path[0].x - from.x, this.path[0].z - from.z) < 0.45) this.path.shift();
    // Lookahead shortcut across open cells so grid paths curve smoothly like a real player.
    let skips = 0;
    while (this.path.length > 1 && skips < 3) {
      if (!canWalkDirect(from, this.path[1], this.floorY || 0, this.floorY || 0, colliders, this.radius * 0.8)) break;
      this.path.shift();
      skips++;
    }
    if (this.path.length === 1 && (targetFeet === null || Math.abs(targetFeet - (this.floorY || 0)) <= 0.6)) {
      const w = this.path[0];
      if (Math.hypot(target.x - w.x, target.z - w.z) >= distance - 0.3) this.path.shift();
    }
    const waypoint = this.path[0] || target;
    const waypointDistance = Math.hypot(waypoint.x - from.x, waypoint.z - from.z);
    // Waypoints need closer approach than an attack target.
    this.moveToward(waypoint, dt, colliders, bounds, waypointDistance, true);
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

    const candidates = Array.isArray(player) ? player : [player];
    let targetPlayer = null;
    let target = null;
    let distance = Infinity;
    const from = this.group.position;
    for (const candidate of candidates) {
      if (!candidate?.camera?.position || candidate.alive === false) continue;
      const candidateDistance = Math.hypot(
        candidate.camera.position.x - from.x,
        candidate.camera.position.z - from.z
      );
      if (candidateDistance < distance) {
        targetPlayer = candidate;
        target = candidate.camera.position;
        distance = candidateDistance;
      }
    }
    if (!targetPlayer) { if (this.kind === 'bot') loseBotContact(this, dt); return; }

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

    const canSeeTarget = this.hasLineOfSight(target, colliders);
    if (this.kind === 'bot') {
      if (canSeeTarget) this.group.rotation.y = Math.atan2(dx, dz);
      // Track target speed (for accuracy) and contact time (for reaction).
      const prev = this.lastTargetPos;
      const rawSpeed = prev && dt > 0 ? Math.hypot(target.x - prev.x, target.z - prev.z) / dt : 0;
      this.targetSpeed = (this.targetSpeed || 0) + (Math.min(12, rawSpeed) - (this.targetSpeed || 0)) * Math.min(1, dt * 6);
      this.lastTargetPos = { x: target.x, z: target.z };
      const difficulty = this.manager.botDifficulty || DEFAULT_BOT_DIFFICULTY;
      if (canSeeTarget && distance <= this.shootRange) {
        if (!this.inContact) { this.inContact = true; this.contactTime = 0; this.reactionLeft = reactionTime(difficulty); }
        else this.contactTime += dt;
        this.lostContact = 0;
      } else loseBotContact(this, dt);
      if (this.reactionLeft > 0) this.reactionLeft = Math.max(0, this.reactionLeft - dt);
      if (distance > this.shootRange || !canSeeTarget) {
        const beforeX = from.x, beforeZ = from.z;
        const feet = target.y - (targetPlayer.eyeNow?.() ?? 1.7);
        if (!(this.manager.climbable && !canSeeTarget && feet - (this.floorY || 0) > STEP_UP - 0.1 && this.climbToward(target, feet, dt, colliders, bounds)))
          this.navigateToward(target, dt, colliders, bounds, distance, canSeeTarget, feet);
        if (!canSeeTarget) {
          const mx = from.x - beforeX, mz = from.z - beforeZ;
          if (Math.abs(mx) + Math.abs(mz) > 1e-4) this.group.rotation.y = Math.atan2(mx, mz);
        }
        if (this.climb) return;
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

    // Telegraphed melee (or Caller horde-scream): commits in place during windup,
    // then lands melee damage or — for a Caller — wakes nearby zombies, calls a rear mob, and flees.
    if (this.windup > 0) {
      this.windup = Math.max(0, this.windup - dt);
      if (this.windup === 0) {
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
          this.manager.zombieDirector?.recordDamage(this.damage, targetPlayer.health, targetPlayer.maxHealth);
        } else this.manager.onZombieDodged?.(this);
      }
      return;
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
    this.animatedZombie?.attack();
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
    if (this.riggedLibrary || this.riggedLoading || typeof document === 'undefined') return this.riggedLoading;
    if (typeof location !== 'undefined' && location.search.includes('norig')) return null;
    const loader = createGltfLoader();
    this.riggedLoading = Promise.all([
      RiggedLibrary.load(loader, assetUrl),
      loader.loadAsync(assetUrl('third-party/cc0-guns/bot_rifle.glb')).catch(() => null),
    ]).then(([library, gun]) => {
      if (gun) {
        gun.scene.userData.length = .56; this.riggedGunTemplate = gun.scene;
        // v0.9: the 4.8k-triangle bot rifle follows the body's LOD switch.
        try { gun.scene.traverse(o => { if (o.isMesh && o.geometry.index && !LOD_TABLE.has(o.geometry)) buildLods(o.geometry); }); }
        catch (e) { console.warn('Bot rifle LODs skipped.', e); }
      }
      this.riggedLibrary = library;
      for (const enemy of this.enemies) {
        if (enemy.kind === 'zombie' ? this.useRealZombies : this.useDetailedBots) enemy.setRigged(library, true);
      }
    }).catch(error => console.warn('Rigged characters failed to load; using previous visuals.', error))
      .finally(() => { this.riggedLoading = null; });
    return this.riggedLoading;
  }

  setDetailedBots(enabled) {
    this.useDetailedBots = !!enabled;
    if (this.useDetailedBots && !this.operatorTemplate && !this.operatorAssetsLoading && typeof document !== 'undefined') {
      this.operatorAssetsLoading = this.loadOperator().finally(() => { this.operatorAssetsLoading = null; });
    }
  }

  async loadOperator() {
    try {
      const loader = createGltfLoader();
      const [operator, gun] = await Promise.allSettled([
        loader.loadAsync(assetUrl('openstrike/characters/operator.glb')),
        loader.loadAsync(assetUrl('openstrike/weapons/carbine.glb')),
      ]);
      if (operator.status !== 'fulfilled') throw operator.reason;
      this.operatorTemplate = operator.value;
      this.operatorGunTemplate = gun.status === 'fulfilled' ? gun.value : null;
      if (this.useDetailedBots) for (const enemy of this.enemies) enemy.setOperator(this.operatorTemplate);
    } catch (error) {
      console.warn('OpenStrike operator failed to load; retaining procedural bot.', error);
    }
  }

  setStylizedZombies(enabled) {
    this.useStylizedZombies = !!enabled;
    this.useRealZombies = !this.useStylizedZombies;
    if (this.useStylizedZombies && !this.zombieAssetsLoading && !this.zombieTemplates.length) {
      this.zombieAssetsLoading = this.loadAnimatedZombies().finally(() => { this.zombieAssetsLoading = null; });
    }
  }

  async loadRealZombie() {
    const base = 'third-party/city-zombie/';
    try {
      const loader = new FBXLoader();
      const textureLoader = new THREE.TextureLoader();
      const filenames = ['InfectedCityMan_City_Infected_Man_Body1', 'InfectedCityMan_City_Man_Infected_Outfit1'];
      const [model, ...textures] = await Promise.all([
        loader.loadAsync(assetUrl(base + 'model.fbx')),
        ...filenames.flatMap(n => ['_BaseColor.png','_Normal.png'].map(suffix => textureLoader.loadAsync(assetUrl(base + n + suffix))))
      ]);
      textures[0].colorSpace = textures[2].colorSpace = THREE.SRGBColorSpace;
      model.traverse(object => {
        if (!object.isSkinnedMesh) return;
        const original = Array.isArray(object.material) ? object.material : [object.material];
        const mapped = original.map(material => {
          const body = material.name.toLowerCase().includes('body');
          return new THREE.MeshStandardMaterial({ map: textures[body ? 0 : 2], normalMap: textures[body ? 1 : 3], roughness:.95 });
        });
        object.material = mapped.length === 1 ? mapped[0] : mapped;
      });
      model.animations = []; // Only our own procedural poses are used.
      this.realZombieTemplate = model;
      if (this.useRealZombies && this.mode === 'zombie') {
        for (const enemy of this.enemies) enemy.setRealZombie(model);
      }
    } catch (error) {
      console.warn('City zombie failed to load; retaining fallback.', error);
    }
  }

  chooseZombieTemplate(position) {
    if (!this.zombieTemplates.length) return null;
    const seed = Math.abs(Math.round(position.x * 7 + position.z * 11));
    return this.zombieTemplates[seed % this.zombieTemplates.length];
  }

  async loadAnimatedZombies() {
    const loader = createGltfLoader();
    const urls = ['zombie_a.glb','zombie_b.glb','zombie_c.glb'];
    const results = await Promise.allSettled(urls.map(file =>
      loader.loadAsync(assetUrl(`third-party/quaternius/${file}`))));
    this.zombieTemplates = results.filter(result => result.status === 'fulfilled').map(result => result.value);
    for (const result of results) if (result.status === 'rejected') console.warn('Zombie asset failed:', result.reason);
    if (this.useStylizedZombies) {
      for (const enemy of this.enemies) enemy.setAnimatedZombie(this.chooseZombieTemplate(enemy.group.position));
    }
  }

  async loadRecoveredZombieModel() {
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

      this.recoveredZombieTemplate = model;
      for (const enemy of this.enemies) enemy.setRecoveredVisual(model);
    } catch (error) {
      // Keep the original procedural zombie if browser loading fails.
      console.warn('Could not load recovered ZombieC character model.', error);
    }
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
  }

  /** opts (S&D only): { state: SearchDestroyState, layout: { sites, attackerSpawns, defenderSpawns } } */
  start(mode = 'training', opts = null) {
    this.clearActors();
    this.loadRigged();
    this.mode = mode === 'zombie' || mode === 'gungame' || ((mode === 'snd' || mode === 'ffa' || mode === 'br' || isTeamMode(mode)) && opts?.state) ? mode : 'training';
    this.sndOpts = this.mode === 'snd' || this.mode === 'ffa' || this.mode === 'br' || isTeamMode(this.mode) ? opts : null;
    this.lastAttacker = null;
    if (this.mode === 'zombie' && this.useRealZombies && !this.realZombieTemplate && !this.realZombieAssetsLoading && typeof document !== 'undefined') {
      this.realZombieAssetsLoading = this.loadRealZombie().finally(() => { this.realZombieAssetsLoading = null; });
    }
    if (this.mode === 'zombie' && !this.recoveredZombieTemplate && !this.recoveredZombieAssetsLoading && typeof document !== 'undefined') {
      this.recoveredZombieAssetsLoading = this.loadRecoveredZombieModel().finally(() => { this.recoveredZombieAssetsLoading = null; });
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
    const plan = zombieWavePlan(wave);
    this.wave = wave;
    if (this.onWaveStart) this.onWaveStart(wave);
    this.waveQueue = plan.count;
    this.maxZombiesAlive = plan.maxAlive;
    this.spawnCooldown = 0.25;
    this.stragglerIdleTimer = 0;
    this.aasTransferQueue = [];
    this.aasStallTimer = 0;
    this.zombieAas?.reset();
    this.zombieDirector.startWave(wave, { count: plan.count, maxAlive: plan.maxAlive });
  }

  spawnZombie(player, options = {}) {
    const alive = { stalker: 0, breaker: 0, caller: 0 };
    for (const enemy of this.enemies) if (enemy.alive && enemy.kind === 'zombie' && enemy.role in alive) alive[enemy.role]++;
    const plan = applyRole(zombieWavePlan(this.wave), chooseZombieRole(this.wave, alive));
    const rearMob = !!options.rearMob;
    const spawn = rearMob ? chooseRearSpawn(this.spawns, player) : chooseFairSpawn(this.spawns, player);
    if (rearMob) {
      plan.speed *= ZOMBIE_MOB.mobSpeedBoost;
      plan.rearMob = true;
    } else if (options.wanderer && spawn) {
      const players = (Array.isArray(player) ? player : [player])
        .filter((p) => p?.alive !== false && p?.camera?.position);
      const minDist = players.length
        ? Math.min(...players.map((p) => Math.hypot(spawn.x - p.camera.position.x, spawn.z - p.camera.position.z)))
        : Infinity;
      if (minDist > ZOMBIE_WANDER.proximityRange + 1.5) plan.wanderer = true;
    }
    let zombie = this.enemies.find((enemy) => enemy.kind === 'zombie' && !enemy.alive && !enemy.group.visible);
    if (!zombie) {
      zombie = this.registerEnemy(new Enemy(this.scene, spawn, this, 'zombie', plan));
    } else {
      zombie.spawnAt(spawn, plan);
    }
    this.waveQueue--;
    return zombie;
  }

  /** Roadmap 0.12: recycle & spawn ambient AAS wanderers without altering waveQueue. */
  stepZombieAas(player, directorState, colliders = this.moveColliders || this.colliders, dt = 0) {
    if (!this.zombieAas || this.mode !== 'zombie' || this.waveIntermission > 0) return null;
    const primary = Array.isArray(player) ? player.find((p) => p?.alive !== false && p?.camera?.position) : player;
    if (!primary?.camera?.position) return null;
    const playerPos = primary.camera.position;
    const playerEye = typeof primary.eyeNow === 'function' ? primary.eyeNow() : (primary.eyeHeight || 1.7);
    const playerFeetY = Number.isFinite(primary.floorY)
      ? primary.floorY
      : Math.max(0, (playerPos.y || playerEye) - playerEye);
    const playerForward = playerForwardXZ(primary);
    const cols = Array.isArray(colliders) ? colliders : [];
    const spawnRadius = this.zombieAas.cfg.spawnRadius || 0.55;
    const checkNav = this.navigation && (cols === this.colliders || cols === this.moveColliders);
    const step = this.zombieAas.step({
      playerPos,
      playerForward,
      zombies: this.enemies,
      directorState,
      aliveCount: this.aliveCount,
      maxAlive: this.maxZombiesAlive,
      colliders: cols,
      canPlayerSee: (pt) => {
        const sy = spawnFloorAt(pt.x, pt.z, cols);
        return botLineOfSight(
          { x: playerPos.x, y: playerFeetY, z: playerPos.z },
          { x: pt.x, y: sy + 1.5, z: pt.z },
          cols,
          1.55
        );
      },
      isValidSpawn: (pt) => {
        const sy = spawnFloorAt(pt.x, pt.z, cols);
        const [rx, rz] = resolveCircleBoxes(pt.x, pt.z, spawnRadius, cols, sy, STEP_UP, HEADROOM);
        if (Math.abs(rx - pt.x) > 1e-4 || Math.abs(rz - pt.z) > 1e-4) return false;
        if (checkNav) {
          const c = this.navigation.cell(pt);
          if (!this.navigation.isOpen(c.x, c.z)) return false;
          if (this.navigation.multiLevel && Math.abs(this.navigation.heightAt(c.x, c.z) - sy) > 0.6) return false;
          const path = this.navigation.findPath({ x: pt.x, y: sy, z: pt.z }, playerPos, playerFeetY);
          if (path.length === 0) return false;
          const end = path[path.length - 1];
          const endCell = this.navigation.cell(end);
          if (this.navigation.multiLevel
            && Math.abs(this.navigation.heightAt(endCell.x, endCell.z) - playerFeetY) > this.navigation.maxClimb) {
            return false;
          }
          if (Math.hypot(end.x - playerPos.x, end.z - playerPos.z) > this.navigation.cellSize * 2) {
            return false;
          }
        }
        return true;
      },
    });
    for (const enemy of step.despawn) {
      this.aasTransferQueue.push({
        role: enemy.role,
        health: enemy.maxHealth,
        speed: enemy.speed,
        damage: enemy.damage,
        attackRange: enemy.attackRange,
        attackRate: enemy.attackRate,
        detectRange: enemy.detectRange,
        shootRange: enemy.shootRange,
        hitChance: enemy.hitChance,
        windup: enemy.windupTime,
        wanderer: true,
      });
      enemy.alive = false;
      enemy.group.visible = false;
      enemy.wander = null;
    }
    for (const spot of step.spawns) {
      const sy = spawnFloorAt(spot.x, spot.z, cols);
      const plan = this.aasTransferQueue.shift() || { ...zombieWavePlan(this.wave), role: 'walker', wanderer: true };
      const spawn = new THREE.Vector3(spot.x, sy, spot.z);
      let zombie = this.enemies.find((enemy) => enemy.kind === 'zombie' && !enemy.alive && !enemy.group.visible);
      if (!zombie) zombie = this.registerEnemy(new Enemy(this.scene, spawn, this, 'zombie', plan));
      else zombie.spawnAt(spawn, plan);
    }
    // If no valid safe spot exists at all while pendingTransfer blocks wave completion
    // outside of Relax, prevent an infinite wave deadlock after a brief retry window.
    if (step.blockedByNoSpot && this.waveQueue === 0 && this.aliveCount === 0) {
      this.aasStallTimer += Math.max(0, dt);
      if (this.aasStallTimer >= 2) {
        this.zombieAas.pendingTransfer = 0;
        this.aasTransferQueue = [];
        this.aasStallTimer = 0;
      }
    } else {
      this.aasStallTimer = 0;
    }
    return step;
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
      if (enemy.lastHit && !enemy.lastHit.by && !enemy.lastHit.storm) { this.score++; this.kills++; }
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
    return {
      mode: this.mode,
      wave: this.wave,
      waveQueue: this.waveQueue,
      waveIntermission: this.waveIntermission,
      kills: this.kills,
      enemies: this.enemies.map((enemy) => ({
        id: enemy.netId,
        kind: enemy.kind,
        x: enemy.group.position.x,
        y: enemy.group.position.y,
        z: enemy.group.position.z,
        yaw: enemy.group.rotation.y,
        health: enemy.health,
        maxHealth: enemy.maxHealth,
        alive: enemy.alive,
        animationTime: enemy.animationTime,
        speed: enemy.speed,
        role: enemy.role,
        winding: enemy.windup > 0,
        shots: enemy.shotSeq || 0,
        shotTarget: enemy.lastShotTarget || null,
      })),
    };
  }

  applyNetworkState(state) {
    if (!state || !Array.isArray(state.enemies)) return;
    const prevWave = this.wave;
    const prevIntermission = this.waveIntermission;
    this.mode = state.mode === 'zombie' ? 'zombie' : 'training';
    this.wave = Math.max(0, Math.floor(Number(state.wave) || 0));
    this.waveQueue = Math.max(0, Math.floor(Number(state.waveQueue) || 0));
    this.waveIntermission = Math.max(0, Number(state.waveIntermission) || 0);
    this.kills = Math.max(0, Math.floor(Number(state.kills) || 0));
    this.score = this.kills;
    if (this.mode === 'zombie' && prevWave > 0) {
      if (prevIntermission === 0 && this.waveIntermission > 0 && this.wave === prevWave) {
        this.onWaveCleared?.(this.wave);
      } else if (this.wave > prevWave) {
        this.onWaveStart?.(this.wave);
      }
    }

    const firstSync = !this._netSynced;
    const receivedIds = new Set();
    let highestId = 0;
    for (const remote of state.enemies) {
      const id = remote?.id;
      const x = Number(remote?.x);
      const y = Number(remote?.y);
      const z = Number(remote?.z);
      if (typeof id !== 'number' || !Number.isInteger(id) || id < 1 || ![x, y, z].every(Number.isFinite)) continue;
      const kind = remote.kind === 'zombie' ? 'zombie' : 'bot';
      const maxHealth = Math.max(1, Number(remote.maxHealth) || 100);
      const role = kind === 'zombie' && ['walker', 'stalker', 'breaker', 'caller'].includes(remote.role) ? remote.role : (kind === 'zombie' ? 'walker' : 'soldier');
      let enemy = this.enemies.find((candidate) => candidate.netId === id);
      const isNew = !enemy;
      const rawShots = remote?.shots;
      const remoteShots = typeof rawShots === 'number' && Number.isSafeInteger(rawShots) && rawShots >= 0 ? Math.min(rawShots, 1000000) : 0;
      if (isNew) {
        enemy = new Enemy(this.scene, new THREE.Vector3(x, y, z), this, kind, {
          health: maxHealth,
          speed: Math.max(0, Number(remote.speed) || 0),
          role,
        });
        enemy.netId = id;
        enemy.shotSeq = remoteShots;
        this.enemies.push(enemy);
      }

      const suppressTransitions = isNew || firstSync;
      const alive = remote.alive === true;
      const wasAlive = !suppressTransitions && enemy.alive;
      if (!suppressTransitions && alive && !wasAlive) {
        enemy.spawnAt(new THREE.Vector3(x, y, z), {
          health: maxHealth,
          speed: Math.max(0, Number(remote.speed) || enemy.speed),
          role,
        });
      }
      if (remote.winding === true && !enemy.remoteWinding) enemy.animatedZombie?.attack();
      enemy.remoteWinding = remote.winding === true;
      enemy.alive = alive;
      if (suppressTransitions && !alive) {
        enemy.deathRemaining = 0;
        enemy.group.visible = false;
      } else if (!alive && wasAlive) {
        const playingDeath = enemy.animatedZombie?.play?.('death', false);
        if (playingDeath) {
          const ownDeath = enemy.animatedZombie.puppet?.duration?.('death');
          enemy.deathRemaining = ownDeath > 0 ? Math.min(5, Math.max(.4, ownDeath)) : Math.min(2.5, Math.max(.4, enemy.animatedZombie.oneShotRemaining));
          enemy.group.visible = true;
        } else {
          enemy.deathRemaining = 0;
          enemy.group.visible = false;
        }
        this.onKillEvent?.(enemy);
      } else {
        enemy.group.visible = alive || (enemy.deathRemaining || 0) > 0;
      }
      // LAN snapshots arrive at a lower rate than animation frames. Compute speed
      // over the snapshot interval; local simulation is not run on the client.
      const distance = Math.hypot(enemy.group.position.x - x, enemy.group.position.z - z);
      const interval = this.elapsed - (enemy.netMotionAt ?? this.elapsed);
      const speed = interval > 0 ? distance / interval : 0;
      enemy.actualMoveSpeed = Number.isFinite(speed) && speed <= 20 ? speed : 0;
      enemy.botMoving = enemy.actualMoveSpeed > .05 && distance > .025;
      enemy.netMotionAt = this.elapsed;
      enemy.group.position.set(x, y, z);
      enemy.group.rotation.y = Number.isFinite(Number(remote.yaw)) ? Number(remote.yaw) : 0;
      if (!suppressTransitions && remoteShots > (enemy.shotSeq || 0)) {
        enemy.shotSeq = Math.min(remoteShots, (enemy.shotSeq || 0) + 32);
        if (alive) {
          enemy.operator?.shot();
          enemy.animatedZombie?.shot?.();
          const st = remote.shotTarget;
          if (Array.isArray(st) && st.length >= 3 && [st[0], st[1], st[2]].every(Number.isFinite)) {
            const targetPt = { x: Number(st[0]), y: Number(st[1]), z: Number(st[2]) };
            const hit = !!st[3];
            this.onBotShot?.(enemy.group.position, targetPt, hit, null);
            this.spawnTracer(enemy.group.position, targetPt, hit);
          }
        }
      } else if (remoteShots > (enemy.shotSeq || 0)) {
        enemy.shotSeq = remoteShots;
      }
      enemy.maxHealth = maxHealth;
      enemy.health = Math.max(0, Math.min(maxHealth, Number(remote.health) || 0));
      if (Number.isFinite(Number(remote.animationTime))) enemy.animationTime = Number(remote.animationTime);
      enemy.respawnAt = null;
      receivedIds.add(id);
      highestId = Math.max(highestId, id);
    }

    for (const enemy of this.enemies) {
      if (!receivedIds.has(enemy.netId)) {
        enemy.alive = false;
        enemy.deathRemaining = 0;
        enemy.group.visible = false;
      }
    }
    this.nextNetId = Math.max(this.nextNetId, highestId + 1);
    this._netSynced = true;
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
   * v1.9.3: bots used to walk straight through each other — eight fighters could stand in one square
   * metre and their meshes interpenetrate. Movement is per-bot, so the cheapest honest fix is one
   * pairwise pass after everyone has moved: overlapping pairs are pushed apart half each, through the
   * same collision solver and map bounds that movement uses, and never onto a ledge they could not
   * step onto. Cost is n(n-1)/2 cheap distance checks: 28 for eight bots, 120 for sixteen.
   *
   * @returns {number} how many pairs were separated this frame
   */
  separateBots(colliders) {
    const list = this.enemies;
    if (list.length < 2) return 0;
    const cols = colliders || this.moveColliders || this.colliders || [];
    let pairs = 0;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a.alive || a.climb) continue;
      const pa = a.group.position;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (!b.alive || b.climb) continue;
        const pb = b.group.position;
        const min = (a.radius + b.radius) * SEPARATION_SLACK;
        const dx = pb.x - pa.x, dz = pb.z - pa.z;
        const gap = Math.hypot(dx, dz);
        if (gap >= min) continue;
        // exactly stacked (same spawn point, or the same cover spot): pick a pair-specific direction so
        // the pair does not stay fused staring at a zero-length normal
        let nx, nz, overlap;
        if (gap < 1e-4) {
          const angle = i * 2.39996 + j * 1.7;
          nx = Math.cos(angle); nz = Math.sin(angle); overlap = min;
        } else {
          nx = dx / gap; nz = dz / gap; overlap = min - gap;
        }
        const push = Math.min(overlap, SEPARATION_STEP) * .5;
        this.shoveBot(a, -nx, -nz, push, cols);
        this.shoveBot(b, nx, nz, push, cols);
        pairs++;
      }
    }
    return pairs;
  }

  /** Move one bot `amount` metres along a unit direction, solved against colliders and bounds. */
  shoveBot(bot, nx, nz, amount, colliders) {
    if (!(amount > 0)) return false;
    const p = bot.group.position, r = bot.radius;
    const [rawX, rawZ] = resolveCircleBoxes(p.x + nx * amount, p.z + nz * amount, r, colliders, bot.floorY || 0, BOT_STEP_UP);
    const x = clamp(rawX, -this.bounds + r, this.bounds - r);
    const z = clamp(rawZ, -this.bounds + r, this.bounds - r);
    if (this.climbable || this.multiLevel) {
      const nextFloor = floorHeightAt(x, z, bot.floorY || 0, colliders, BOT_STEP_UP);
      if (Math.abs(nextFloor - (bot.floorY || 0)) > BOT_STEP_UP) return false; // never shove onto a ledge
      bot.floorY = nextFloor;
      p.y = nextFloor;
    }
    // the walk cycle must not read this nudge as walking: the frame subtracts it back out
    bot.shoveX = (bot.shoveX || 0) + (x - p.x);
    bot.shoveZ = (bot.shoveZ || 0) + (z - p.z);
    p.x = x;
    p.z = z;
    return true;
  }

  /** v1.8: a sound happened at `pos`; the active bot director decides who hears it. */
  hearAt(pos, type = 'shot', opts = {}) {
    const d = this.snd || this.team || this.ffa || this.br;
    if (d) return d.hear(pos, type, opts);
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
    if (!origin || !(radius > 0)) return 0;
    let woken = 0;
    for (const enemy of this.enemies) {
      if (!enemy.alive || enemy.kind !== 'zombie' || enemy.alerted) continue;
      const ep = enemy.group.position;
      if (Math.hypot(ep.x - origin.x, ep.z - origin.z) <= radius && enemy.alert(false)) woken++;
    }
    return woken;
  }

  /** Roadmap 0.11: Caller scream wakes nearby wanderers and summons an immediate rear mob. */
  triggerCallerHorde(callerEnemy) {
    if (!callerEnemy?.group?.position) return { woken: 0, mobCount: 0 };
    const woken = this.alertNearbyWanderers(callerEnemy.group.position, 18);
    const mobCount = this.zombieDirector.triggerImmediateMob(this.waveQueue, 3);
    if (mobCount > 0) this.spawnCooldown = Math.min(this.spawnCooldown, 0.05);
    this.onCallerTriggered?.(callerEnemy, mobCount, woken);
    return { woken, mobCount };
  }

  /** The live bot director (S&D, team modes), or null in training/zombie. */
  get director() { return this.snd || this.team || this.ffa || this.br || null; }

  stepZombieDirector(dt, player) {
    const candidates = Array.isArray(player) ? player : [player];
    let primary = null;
    let lowestRatio = Infinity;
    for (const candidate of candidates) {
      if (!candidate?.camera?.position || candidate.alive === false) continue;
      const maxHp = Number.isFinite(candidate.maxHealth) && candidate.maxHealth > 0 ? candidate.maxHealth : 100;
      const ratio = Number.isFinite(candidate.health) ? candidate.health / maxHp : 1;
      if (!primary || ratio < lowestRatio) { primary = candidate; lowestRatio = ratio; }
    }
    const pos = primary?.camera?.position || null;
    if (pos) { this.lastZombieTargetPos.x = pos.x; this.lastZombieTargetPos.z = pos.z; this.hasZombieTargetPos = true; }
    const contactRange = this.zombieDirector.cfg.contactRange;
    let engagedCount = 0;
    for (const enemy of this.enemies) {
      if (!enemy.alive || enemy.kind !== 'zombie' || !enemy.alerted) continue;
      if (enemy.windup > 0) { engagedCount++; continue; }
      const ep = enemy.group.position;
      for (const candidate of candidates) {
        const cp = candidate?.camera?.position;
        if (!cp || candidate.alive === false) continue;
        if (Math.hypot(ep.x - cp.x, ep.z - cp.z) <= contactRange) { engagedCount++; break; }
      }
    }
    const prevState = this.zombieDirector.state;
    const decision = this.zombieDirector.step({
      dt,
      engagedCount: this.waveIntermission > 0 ? 0 : engagedCount,
      aliveCount: this.aliveCount,
      waveQueue: this.waveQueue,
      playerHealth: Number.isFinite(primary?.health) ? primary.health : null,
      playerMaxHealth: Number.isFinite(primary?.maxHealth) ? primary.maxHealth : 100,
      playerX: pos ? pos.x : NaN,
      playerZ: pos ? pos.z : NaN,
    });
    if (prevState !== decision.state) {
      if (prevState === DIRECTOR_STATES.RELAX && decision.state === DIRECTOR_STATES.BUILD_UP) {
        this.spawnCooldown = Math.min(this.spawnCooldown, 0.15);
      }
      this.onDirectorStateChange?.(decision.state, prevState, decision.intensity);
    }
    return decision;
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
          if (enemy.alive && (enemy.kind === 'bot' || enemy.kind === 'zombie')) {
            const step = advanceStep(enemy.stepDistance || 0, enemy.actualMoveSpeed || 0, dt, { zombie: enemy.kind === 'zombie' });
            enemy.stepDistance = step.distance;
            if (step.step) this.onBotStep?.(enemy, step.sprint);
          }
          enemy.animate(dt);
        }
      }
    } else {
      if (this.climbLen !== this.colliders.length) this.refreshClimb();
      const cols = this.moveColliders || this.colliders;
      for (const enemy of this.enemies) enemy.update(dt, player, cols, this.bounds);
      this.separateBots(cols);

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
        this.stepZombieAas(player, decision.state, cols, dt);
        if (this.waveIntermission > 0) {
          this.waveIntermission = Math.max(0, this.waveIntermission - dt);
          if (this.waveIntermission === 0) this.beginWave(this.wave + 1);
        } else if (this.waveQueue === 0 && this.aliveCount === 0 && !(this.zombieAas?.pendingTransfer > 0)) {
          this.waveIntermission = 4;
          if (this.onWaveCleared) this.onWaveCleared(this.wave);
        } else {
          if (this.waveQueue === 0 && this.aliveCount > 0 && this.aliveCount <= ZOMBIE_WANDER.stragglerAlertMaxAlive) {
            let anyAlerted = false;
            for (const enemy of this.enemies) if (enemy.alive && enemy.kind === 'zombie' && enemy.alerted) { anyAlerted = true; break; }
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
