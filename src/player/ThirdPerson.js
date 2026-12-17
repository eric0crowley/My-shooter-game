// v0.9 — first/third-person camera (CODM style).
//
// * TPP camera sits over the right shoulder, pulls in when a wall is between
//   the player's head and the camera, never drops under the floor.
// * Aiming (ADS) in TPP smoothly drops into first person (scope/ironsights),
//   exactly like CODM's default "TPP hip-fire, FPP ADS".
// * Bullets still leave from the player's eye; their direction is bent so they
//   land on what the TPP crosshair covers (aimDirectionFromCamera).
// * The camera offset is render-only (applied around renderer.render, like the
//   shake offset), so movement, collision, bots and networking are unchanged.
import * as THREE from 'three';
import { resolveAimSolution } from './AimSolution.js';
import { constrainCamera } from './CameraSafety.js';
import { RiggedActor } from '../characters/RiggedCharacters.js';
import { RifleRig } from '../characters/RifleRig.js';
import { findArmRoots } from './ViewArms.js';

export const TPP = {
  back: 2.35,      // metres behind the head
  right: .62,      // over the right shoulder
  up: .28,         // a little above the eye
  minFloor: .25,   // camera never lower than this above the ground
  ownerReturnClearance: 1.05, // hysteresis avoids repeated body/FPP flashes
  ownerClearance: .9, // minimum horizontal separation before showing the owner body
  handoffBlend: .38, // handoff threshold aligned with ownerClearance (~0.90m / 2.35m)
  opticReadyBlend: .15, // camera is close enough to eye before opening scope/optic overlay
  radius: .22,     // conservative camera volume, including near-plane clearance
  wallPad: .22,    // legacy tuning alias (radius is authoritative)
  blendSpeed: 9,   // FPP→TPP transition (1/s)
  returnSpeed: 14, // TPP→FPP/ADS return transition (1/s)
  outSpeed: 5,     // how fast the boom extends again after a wall
};

const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3(), _end = new THREE.Vector3(), _safeEnd = new THREE.Vector3();

/** Unit forward/right/up of a YXZ camera with the given yaw/pitch. */
export function cameraBasis(yaw, pitch, f = _f, r = _r, u = _u) {
  const cp = Math.cos(pitch);
  f.set(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp);
  r.set(Math.cos(yaw), 0, -Math.sin(yaw));
  u.crossVectors(r, f).normalize();
  return { f, r, u };
}

/**
 * Desired TPP camera offset from the eye (world space), already pulled in for
 * walls/floor. Returns { offset, distance (0..1 of the full boom) }.
 */
export function tppCameraOffset(eye, yaw, pitch, colliders = [], opts = {}, out = new THREE.Vector3()) {
  const o = { ...TPP, ...opts, radius: opts.radius ?? opts.wallPad ?? TPP.radius };
  const { f, r, u } = cameraBasis(yaw, pitch);
  _end.copy(eye).addScaledVector(r, o.right).addScaledVector(u, o.up).addScaledVector(f, -o.back);
  const { fraction, fallback } = constrainCamera(eye, _end, colliders, o.radius, o.minFloor, out);
  out.sub(eye);
  return { offset: out, distance: fraction, fallback };
}

/**
 * Bullet direction from the eye so it hits what the TPP crosshair shows.
 * camOrigin/dir: TPP camera ray. Returns a new normalised direction.
 */
export function aimDirectionFromCamera(eye, camOrigin, dir, { colliders = [], range = 200, hitDistance = null } = {}) {
  return resolveAimSolution(eye, camOrigin, dir, { colliders, range, hitDistance }).direction;
}

/** Compatibility facade: every aim consumer now shares the same solution. */
export function tppAimPoint(eye, camOrigin, dir, colliders = [], range = 200) {
  const solution = resolveAimSolution(eye, camOrigin, dir, { colliders, range });
  return { ...solution, point: solution.target, dir: solution.direction };
}

/** Cover before the camera's desired target, not simply a wall at that target. */
export function tppAimBlocked(eye, camOrigin, dir, colliders = [], range = 200, margin = .03) {
  return resolveAimSolution(eye, camOrigin, dir, { colliders, range, blockMargin: margin }).blocked;
}

/** Mutually-exclusive FPP / TPP / scope visibility contract for a single frame (D3). */
export function resolveViewPresentation({
  running = false,
  thirdPerson = false,
  fppOpticReady = true,
  weaponScoped = false,
  unarmed = false,
  playerDead = false,
  hasSkinArms = false,
  stockArmsFlag = false,
  bodyLoading = false,
} = {}) {
  const showThirdBody = !!(running && thirdPerson && !bodyLoading);
  const fppActive = !!(running && !thirdPerson);
  const scopedOverlay = !!(fppActive && fppOpticReady && weaponScoped && !playerDead);
  const showFppView = !!(fppActive && !scopedOverlay && !unarmed && !playerDead);
  const showFppSkinArms = !!(showFppView && !stockArmsFlag && hasSkinArms);
  const opticReady = !!(fppActive && fppOpticReady && !scopedOverlay && !playerDead);
  return { showThirdBody, scopedOverlay, showFppView, showFppSkinArms, opticReady };
}

/** FPP⇄TPP state + the smoothed render offset. */
export class ViewModeController {
  constructor(mode = 'fpp') { this.mode = mode === 'tpp' ? 'tpp' : 'fpp'; this.blend = this.mode === 'tpp' ? 1 : 0; this.boom = 1; this.cameraFallback = false; this.offset = new THREE.Vector3(); }
  toggle() { this.mode = this.mode === 'tpp' ? 'fpp' : 'tpp'; return this.mode; }
  set(mode) { this.mode = mode === 'tpp' ? 'tpp' : 'fpp'; }
  /** True while the third-person body should be drawn instead of the viewmodel. */
  get thirdPerson() { return this.blend > TPP.handoffBlend && !this.cameraFallback; }
  /** True when the camera has converged close enough to the eye to open ADS optics/scope without mid-air pop. */
  get fppOpticReady() { return !this.thirdPerson && (this.blend < TPP.opticReadyBlend || this.cameraFallback); }
  /**
   * aim: weapon.aimBlend (ADS drops to first person), scoped: sniper overlay.
   * Returns the render-only camera offset (world space).
   */
  update(dt, { eye, yaw, pitch, colliders, aim = 0, dead = false }) {
    // dt=0 is a paused frame; do not let NaN/negative time poison pose state.
    dt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const want = this.mode === 'tpp' && aim < .35 && !dead ? 1 : 0;
    const rate = want === 0 ? TPP.returnSpeed : TPP.blendSpeed;
    const k = 1 - Math.exp(-rate * dt);
    this.blend += (want - this.blend) * k;
    if (Math.abs(want - this.blend) < .002) this.blend = want;
    if (this.blend <= 0) { this.cameraFallback = false; this.offset.set(0, 0, 0); return this.offset; }
    const wasFallback = this.cameraFallback;
    const { offset, distance, fallback } = tppCameraOffset(eye, yaw, pitch, colliders);
    this.cameraFallback = fallback;
    // Pull in immediately, extend exponentially. The scalar refers to the
    // ENTIRE eye-to-camera boom, not a pivot that might already be across a wall.
    this.boom = distance < this.boom ? distance : this.boom + (distance - this.boom) * (1 - Math.exp(-TPP.outSpeed * dt));
    const scale = distance > 1e-6 ? Math.min(1, this.boom / distance) : 0;
    this.offset.copy(offset).multiplyScalar(scale * this.blend);
    // Recheck the actual blended endpoint. Future offsets must never bypass safety.
    _safeEnd.copy(eye).add(this.offset);
    const final = constrainCamera(eye, _safeEnd, colliders || [], TPP.radius, TPP.minFloor, _safeEnd);
    this.cameraFallback ||= final.fallback;
    this.offset.copy(_safeEnd).sub(eye);
    // At steep pitch or a short boom the volume can be clear of the world but
    // still be inside the owner's torso/head. Use actual FPP at the eye, not a
    // headless TPP mesh viewed from its interior. Keep mode/boom for auto-return.
    if (this.blend > TPP.handoffBlend && Math.hypot(this.offset.x, this.offset.z) < (wasFallback ? TPP.ownerReturnClearance : TPP.ownerClearance)) {
      this.cameraFallback = true;
      this.offset.set(0, 0, 0);
    }
    return this.offset;
  }
}

// ---------------------------------------------------------------------------
// Player body for TPP: UAL soldier rig (or an own-skeleton operator riding as a puppet), driven by
// movement. v1.8: the arms come from RifleRig (two-handed rifle IK over the leg clips), the slide
// has its own clip, own-rig clips are played at the rate that matches the ground speed, emotes.
export const PLAYER_BODY_CLIPS = {
  idle: 'Pistol_Idle_Loop', aim: 'Pistol_Aim_Neutral', shoot: 'Pistol_Shoot', reload: 'Pistol_Reload',
  walk: 'Walk_Loop', jog: 'Jog_Fwd_Loop', move: 'Jog_Fwd_Loop', sprint: 'Sprint_Loop', crouchIdle: 'Crouch_Idle_Loop', crouchMove: 'Crouch_Fwd_Loop',
  slide: 'Crouch_Idle_Loop', jump: 'Jump_Loop', death: 'Death01', hit: 'Hit_Chest',
};
// Ground-speed references (m/s) of the UAL clips, for the playback rate.
const UAL_SPEEDS = { walk: 1.6, jog: 3.6, move: 3.6, sprint: 5.5, crouchMove: 1.4 };

export function chooseBodyClip({ speed = 0, sprint = false, crouch = false, onGround = true, aiming = false, firing = false, reloading = false, sliding = false }) {
  if (sliding) return 'slide';
  if (!onGround) return 'jump';
  if (crouch) return speed > .4 ? 'crouchMove' : 'crouchIdle';
  if (speed > .4) return speed > 4.8 || (sprint && speed > 3.8) ? 'sprint' : speed < 2.2 ? 'walk' : speed < 3.4 ? 'jog' : 'move';
  if (reloading) return 'reload';
  return firing || aiming ? 'aim' : 'idle';
}

// Weight of the rifle upper-body layer per rifle mode; body clips that use the run hold, and the ground
// speed (m/s) its cycle was made for.
export const HOLD_WEIGHT = { ready: 1, aim: 1, reload: .85, slide: .35, sprint: 0 };
const HOLD_RUN = new Set(['jog', 'move', 'runBack', 'strafe']);
const HOLD_RUN_SPEED = 3.4;

/** RifleRig pose for a body state. */
export function rifleModeFor(key, { aiming = false, firing = false } = {}) {
  if (aiming || firing) return 'aim';
  if (key === 'sprint') return 'sprint';
  if (key === 'slide') return 'slide';
  return 'ready';
}

const _ax = new THREE.Vector3(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);

/** Align TPP rifle aim yaw/pitch with the world crosshair target so the barrel
 * converges on close/mid targets instead of firing parallel from the right shoulder. */
export function solveTppRifleAim({ eyePos, yaw, pitch, aimTarget, aiming, maxTurn = 0.45 } = {}) {
  if (!aiming || !aimTarget || !eyePos) return { yaw, pitch };
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);
  const px = eyePos.x + rx * 0.16;
  const py = eyePos.y - 0.28;
  const pz = eyePos.z + rz * 0.16;
  const dx = aimTarget.x - px;
  const dy = aimTarget.y - py;
  const dz = aimTarget.z - pz;
  const horiz = Math.hypot(dx, dz);
  const dist = Math.hypot(horiz, dy);
  if (!(dist > 1.25)) return { yaw, pitch };
  const targetYaw = Math.atan2(-dx, -dz);
  const targetPitch = Math.atan2(dy, Math.max(1e-4, horiz));
  const dYaw = Math.atan2(Math.sin(targetYaw - yaw), Math.cos(targetYaw - yaw));
  const dPitch = targetPitch - pitch;
  return {
    yaw: yaw + Math.max(-maxTurn, Math.min(maxTurn, dYaw)),
    pitch: pitch + Math.max(-maxTurn, Math.min(maxTurn, dPitch)),
  };
}

export class PlayerBody {
  constructor(library, gunTemplate) {
    this.actor = new RiggedActor(library, 'bot', 'soldier', gunTemplate);
    this.group = this.actor.group;
    this.group.name = 'player-body';
    // The capsule hit boxes are for bots only.
    for (const c of [...this.group.children]) if (c.userData?.part) this.group.remove(c);
    for (const [key, name] of Object.entries(PLAYER_BODY_CLIPS)) {
      if (this.actor.actions.has(key)) continue;
      const clip = library.clips.get(name);
      if (clip) this.actor.actions.set(key, this.actor.mixer.clipAction(clip));
    }
    this.fireHold = 0; this.yaw = 0; this.clip = null; this.wasReloading = false; this._snapNext = false;
    this.emoteId = null; this.emoteLeft = 0;
    this.rifle = null;
    this.defaultGunVisual = this.actor.gun?.children[0] || null;
    this.defaultGunLength = this.actor.gun?.userData.length || .6;
    this.actor.gunVisual = this.defaultGunVisual;
    this.weaponVisualTemplate = null;
    this.weaponVisualLength = this.defaultGunLength;
    // Keep the flash with the holder so it survives switching visual meshes.
    if (this.actor.gun && this.actor.flash) this.actor.gun.add(this.actor.flash);
    this.actor.onPuppet = () => this.buildRifle();
    this.buildRifle();
    this.group.visible = false;
  }
  /** (Re)attach the rifle layer to whichever skeleton is visible. */
  buildRifle() {
    const gun = this.actor.gun;
    this.rifle = null;
    if (!gun) return;
    try {
      gun.position.set(0, 0, 0); gun.quaternion.identity();
      this.rifle = new RifleRig(this.actor.visualModel, gun, { host: this.group });
      gun.visible = true;
    } catch (e) { console.warn('Rifle layer unavailable.', e); }
  }
  /** Switch a calibrated gun-only view-model into the TPP holder. Never mutate
   * the shared viewmodel: its authored arms remain available to first person. */
  syncWeaponVisual(spec) {
    const holder = this.actor.gun;
    if (!holder || !this.defaultGunVisual) return false;
    const template = spec?.model?.isObject3D && Number.isFinite(spec.length) && spec.length > 0 ? spec.model : null;
    const wantedLength = template ? spec.length : this.defaultGunLength;
    if (template === this.weaponVisualTemplate && wantedLength === this.weaponVisualLength) return false;
    let visual = this.defaultGunVisual;
    let length = this.defaultGunLength;
    if (template) {
      visual = template.clone(true);
      for (const arm of findArmRoots(visual)) arm.parent?.remove(arm);
      // The template is offset/rotated for FPP; the holder is grip-local in TPP.
      visual.position.set(0, 0, 0); visual.quaternion.identity(); visual.scale.setScalar(1);
      visual.traverse(o => { if (o.isMesh) { o.raycast = () => {}; o.castShadow = false; } });
      length = spec.length;
    }
    this.actor.gunVisual?.parent?.remove(this.actor.gunVisual);
    holder.add(visual);
    this.actor.gunVisual = visual;
    this.weaponVisualTemplate = template;
    this.weaponVisualLength = length;
    holder.userData.length = length;
    if (this.rifle) this.rifle.length = length;
    if (this.actor.flash) this.actor.flash.position.set(0, .02, -length);
    return true;
  }
  get spineBones() { return this.rifle?.spine || []; }
  shot() {
    this.fireHold = .9; this.cancelEmote();
    // recoil comes from the rifle layer; only the muzzle flash from the actor (its one-shot clip would freeze the legs)
    if (this.rifle) { this.rifle.shot(); const a = this.actor; if (a.flash) { a.flash.visible = true; a.flashRemaining = .06; } }
    else this.actor.shot?.();
  }
  throwGrenade() { this.cancelEmote(); return this.actor.throwGrenade?.() ?? false; }
  melee() { this.cancelEmote(); return this.actor.melee?.() ?? false; }
  land() { if (!this.emoteId) return this.actor.land?.() ?? false; return false; }
  /** Emote / dance (own-rig operators): plays a clip id with the arms free and the rifle stowed. */
  emote(clipId, { loop = false, duration = 8 } = {}) {
    const p = this.actor.puppet;
    if (!p || !p.has(clipId)) return false;
    const len = p.emote(clipId, { loop, fade: .25 });
    this.emoteId = clipId;
    this.emoteLeft = loop ? duration : len;
    return true;
  }
  cancelEmote() {
    if (!this.emoteId) return;
    this.emoteId = null; this.emoteLeft = 0; this.clip = null;
    this.actor.puppet?.release(.2);
  }
  get emoting() { return !!this.emoteId; }
  /** Align body orientation and reload latch immediately before appearing from FPP so the mesh never spins 180° on entry. */
  snapPose(yaw, { reloading = false } = {}) {
    if (Number.isFinite(yaw)) this.yaw = yaw;
    this.clip = null;
    this.wasReloading = !!reloading;
    this._snapNext = true;
  }
  update(dt, { position, feetY, yaw, pitch, velocity, sprint, crouch, onGround, aiming, reloading, sliding = false, reloadTime = 1.4, hideGun = false, terrainHeightAt = null, aimTarget = null }) {
    this.fireHold = Math.max(0, this.fireHold - dt);
    const snap = this._snapNext;
    this._snapNext = false;
    const vx = velocity?.x || 0, vz = velocity?.z || 0;
    const speed = Math.hypot(vx, vz);
    const puppet = this.actor.puppet;
    // Face the camera yaw; lean the legs toward strafing (±50°), walk backwards reversed.
    let bodyYaw = yaw, back = false, strafeSign = 0;
    if (speed > .4) {
      const moveYaw = Math.atan2(-vx, -vz);
      let d = Math.atan2(Math.sin(moveYaw - yaw), Math.cos(moveYaw - yaw));
      if (Math.abs(d) > Math.PI * .6) { back = true; d = Math.atan2(Math.sin(d + Math.PI), Math.cos(d + Math.PI)); }
      else if (Math.abs(d) > 0.72) { strafeSign = d >= 0 ? 1 : -1; }
      bodyYaw = yaw + THREE.MathUtils.clamp(d, -.9, .9);
    }
    const dy = Math.atan2(Math.sin(bodyYaw - this.yaw), Math.cos(bodyYaw - this.yaw));
    this.yaw = snap ? bodyYaw : this.yaw + dy * (1 - Math.exp(-12 * dt));
    this.group.position.set(position.x, feetY, position.z);
    this.group.rotation.set(0, this.yaw + Math.PI, 0);
    // emotes end on movement, a jump, a slide or when the clip finishes
    if (this.emoteId) {
      this.emoteLeft -= dt;
      if (this.emoteLeft <= 0 || speed > .6 || !onGround || sliding || aiming || !puppet?.locked) this.cancelEmote();
    }
    const firing = this.fireHold > 0;
    let key = this.emoteId ? null : chooseBodyClip({ speed, sprint, crouch, onGround, aiming, firing, reloading, sliding });
    if (key === 'jump' && speed > 4.2 && puppet?.has('runJump')) key = 'runJump';
    if (key && back && puppet?.has('runBack') && ((key === 'walk' && speed > 1.2) || key === 'jog' || key === 'move' || key === 'sprint')) key = 'runBack';
    else if (key === 'sprint' && back && !puppet?.has('runBack')) key = 'jog';
    else if (key && !back && strafeSign && !sprint && !crouch && onGround && speed > 0.6 && puppet?.has('strafe') && (key === 'walk' || key === 'jog' || key === 'move')) key = 'strafe';
    else if (key === 'move' && puppet && !crouch && !back && speed > 4.0) key = 'sprint';
    if (key && key !== this.clip) {
      const fade = snap ? 0 : (key === 'slide' || key === 'jump' ? .12 : .18);
      if (!this.actor.play(key, true, fade)) this.actor.play('idle', true, fade);
      this.clip = key;
    }
    if (key) {
      const rev = key === 'strafe'
        ? (strafeSign < 0 ? -1 : 1)
        : (key !== 'jump' && back && ['walk', 'jog', 'move', 'sprint', 'crouchMove'].includes(key) && key !== 'runBack' ? -1 : 1);
      const a = this.actor.actions.get(key);
      if (a) a.timeScale = key === 'jump' || key === 'slide' ? 1 : (rev * (UAL_SPEEDS[key] ? THREE.MathUtils.clamp(speed / UAL_SPEEDS[key], .35, 2.2) : 1) || 1);
      if (puppet) puppet.setRate(key, key === 'slide' || key === 'jump' ? null : speed, rev);
    }
    if (reloading && !this.wasReloading) this.rifle?.reload(reloadTime);
    this.wasReloading = reloading;
    const rifleMode = rifleModeFor(key, { aiming, firing });
    if (puppet) {
      // rifle upper body while the gun is up (idle hold, or the run hold when jogging); off for the
      // sprint carry, the slide and emotes
      puppet.holdTarget = this.emoteId || !this.rifle ? 0 : (HOLD_WEIGHT[rifleMode] ?? 1);
      puppet.holdKey = HOLD_RUN.has(key) ? 'run' : 'idle';
      puppet.holdRate = THREE.MathUtils.clamp(speed / HOLD_RUN_SPEED, .5, 1.6);
    }
    this.actor.setFootIkContext?.({
      x: position.x,
      z: position.z,
      terrainHeightAt,
      enabled: !!onGround && !sliding && !this.emoteId,
    });
    this.actor.tick(dt);
    const rawTwist = Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw));
    const twist = Math.max(-0.85, Math.min(0.85, rawTwist));
    const clampedPitch = Math.max(-0.85, Math.min(0.85, pitch));
    // Slide guard: tuck torso twist and pitch during slides so TPP arms do not clip through the chest/clavicle.
    const slideTuck = sliding && !aiming && !firing;
    const spineTwist = slideTuck ? Math.max(-0.48, Math.min(0.48, twist)) : twist;
    const spinePitch = slideTuck ? clampedPitch * 0.45 : clampedPitch;
    const spine = this.spineBones;
    if (spine.length && !this.emoteId) {
      this.group.updateMatrixWorld(true);
      _ax.set(Math.cos(yaw), 0, -Math.sin(yaw)); // camera right
      const share = [.25, .35, .4];
      spine.forEach((b, i) => {
        const k = share[i] ?? .3;
        b.getWorldQuaternion(_qa);
        _qa.premultiply(_qb.setFromAxisAngle(_up, spineTwist * k)).premultiply(_qb.setFromAxisAngle(_ax, spinePitch * .8 * k));
        b.parent.getWorldQuaternion(_qb); b.quaternion.copy(_qb.invert().multiply(_qa)); b.updateMatrixWorld(true);
      });
    }
    const rifleWeight = this.emoteId ? 0 : (slideTuck ? 0.58 : 1);
    const rifleAim = solveTppRifleAim({
      eyePos: position,
      yaw,
      pitch: spinePitch,
      aimTarget,
      aiming: (aiming || firing) && !slideTuck,
    });
    this.rifle?.update(dt, { yaw: rifleAim.yaw, pitch: rifleAim.pitch, mode: rifleMode, weight: rifleWeight });
    if (hideGun) {
      if (this.actor.gun) this.actor.gun.visible = false;
      if (this.actor.flash) this.actor.flash.visible = false;
    }
  }
}
