// v1.8 — two-handed rifle layer for third-person bodies (any humanoid skeleton).
//
// The legs (and the torso's life) come from whatever clip the mixer plays — walk, sprint, slide…
// After the mixer, this layer:
//   1. places the rifle in an aim frame anchored at the chest (bobs with the body, points where the
//      player aims), with poses for ready / aim / sprint-carry / reload and a recoil kick;
//   2. solves two-bone IK for both arms so the right hand holds the pistol grip and the left hand the
//      handguard, orients the hands from rest-pose palm/finger axes and curls the fingers;
//   3. turns the head toward the aim.
// It is skeleton-agnostic: bones come from an alias table (UAL and Mixamo below), hand axes are
// measured from the bind pose. Weight 0 hands the arms back to the clip (emotes, death).
import * as THREE from 'three';

export const RIG_BONES = {
  ual: {
    spine: ['spine_01', 'spine_02', 'spine_03'], neck: 'neck_01', head: 'Head',
    r: { arm: 'upperarm_r', fore: 'lowerarm_r', hand: 'hand_r', idx: 'index_01_r', mid: 'middle_01_r', pinky: 'pinky_01_r', fingers: ['index', 'middle', 'ring', 'pinky'].flatMap(f => [1, 2, 3].map(k => `${f}_0${k}_r`)), thumb: ['thumb_01_r', 'thumb_02_r', 'thumb_03_r'] },
    l: { arm: 'upperarm_l', fore: 'lowerarm_l', hand: 'hand_l', idx: 'index_01_l', mid: 'middle_01_l', pinky: 'pinky_01_l', fingers: ['index', 'middle', 'ring', 'pinky'].flatMap(f => [1, 2, 3].map(k => `${f}_0${k}_l`)), thumb: ['thumb_01_l', 'thumb_02_l', 'thumb_03_l'] },
  },
  mixamo: {
    spine: ['Spine', 'Spine1', 'Spine2'], neck: 'Neck', head: 'Head',
    r: { arm: 'RightArm', fore: 'RightForeArm', hand: 'RightHand', idx: 'RightHandIndex1', mid: 'RightHandMiddle1', pinky: 'RightHandPinky1', fingers: ['Index', 'Middle', 'Ring', 'Pinky'].flatMap(f => [1, 2, 3].map(k => `RightHand${f}${k}`)), thumb: ['RightHandThumb1', 'RightHandThumb2', 'RightHandThumb3'] },
    l: { arm: 'LeftArm', fore: 'LeftForeArm', hand: 'LeftHand', idx: 'LeftHandIndex1', mid: 'LeftHandMiddle1', pinky: 'LeftHandPinky1', fingers: ['Index', 'Middle', 'Ring', 'Pinky'].flatMap(f => [1, 2, 3].map(k => `LeftHand${f}${k}`)), thumb: ['LeftHandThumb1', 'LeftHandThumb2', 'LeftHandThumb3'] },
  },
};

/** Which alias table fits this model. */
export function detectRig(model) {
  if (model.getObjectByName('upperarm_r')) return 'ual';
  if (model.getObjectByName('RightForeArm')) return 'mixamo';
  return null;
}

// Pose table, in the aim frame (metres, scaled by body height / 1.8): grip offset from the shoulder
// pivot (r = right, u = up, f = forward), extra pitch/roll of the weapon (radians).
// `ready` is fitted to the hands of the operator's rifle idle (`rifleIdle`, a mocap rifle stand retargeted
// by tools/retarget-clip.mjs): an upright low ready, muzzle down and across the body (RMS hand error
// ≈ 7 cm against the clip). `aim` is the shouldered hold for firing.
export const RIFLE_POSES = {
  ready: { r: .05, u: -.33, f: .25, pitch: -.6, roll: .35, yaw: .6 },     // low ready (idle / walking, not shooting)
  aim: { r: .16, u: -.05, f: .33, pitch: 0, roll: 0, yaw: 0 },           // shouldered, hip fire in TPP
  sprint: { r: .10, u: -.14, f: .22, pitch: -.62, roll: .55, yaw: .75 }, // carried across the chest
  slide: { r: .12, u: -.06, f: .30, pitch: -.12, roll: .2, yaw: .1 },
  reload: { r: .10, u: -.13, f: .26, pitch: -.28, roll: .45, yaw: .25 },
};

// Arm shape of the same clip, averaged over its cycle (test/v18-riflehold.test.js re-measures it from
// clips-core.glb). Elbow angles in degrees; poles = where each elbow points off the shoulder→hand line, in
// the body frame (x right, y up, z forward). First person takes the trigger arm from it.
export const RIFLE_HOLD = {
  clip: 'rifleIdle',
  elbow: { r: 85, l: 115 },
  pole: { r: [.91, -.42, -.06], l: [-.41, -.53, -.74] },
};
// Upper-body bones the rifle clips drive in third person (the legs keep the locomotion clip; the
// hands/fingers are left to the IK grip so they don't double-curl).
export const HOLD_BONES = /^(Spine|Spine1|Spine2|Neck|LeftShoulder|RightShoulder|LeftArm|RightArm|LeftForeArm|RightForeArm|spine_0[123]|neck_01|clavicle_[lr]|upperarm_[lr]|lowerarm_[lr])$/;

/**
 * Plays the upper-body tracks of a clip as an override layer on top of whatever the mixer produced
 * (three.js mixer weights average, they don't override, so this samples the tracks directly).
 */
// Optional per-bone share of the clip ([regex, weight]); empty = the clip's upper body whole.
export const HOLD_BONE_WEIGHT = [];
export class ClipPoseLayer {
  constructor(clip, model, filter = HOLD_BONES, boneWeights = HOLD_BONE_WEIGHT) {
    this.clip = clip; this.time = 0; this.weight = 0;
    this.tracks = [];
    for (const t of clip.tracks) {
      const [node, prop] = [t.name.slice(0, t.name.lastIndexOf('.')), t.name.slice(t.name.lastIndexOf('.') + 1)];
      if (prop !== 'quaternion' || !filter.test(node)) continue;
      const bone = model.getObjectByName(node);
      const k = boneWeights.find(([re]) => re.test(node))?.[1] ?? 1;
      if (bone) this.tracks.push({ bone, k, interp: t.createInterpolant(), q: new THREE.Quaternion() });
    }
  }
  get size() { return this.tracks.length; }
  /** Advance by dt (scaled by rate) and blend the bones toward the clip pose by `weight` (0…1). */
  apply(dt, weight = this.weight, rate = 1) {
    this.weight = weight;
    const d = this.clip.duration || 1;
    this.time = ((this.time + dt * rate) % d + d) % d;
    if (weight <= .001) return;
    for (const t of this.tracks) {
      const v = t.interp.evaluate(this.time);
      t.q.set(v[0], v[1], v[2], v[3]).normalize();
      t.bone.quaternion.slerp(t.q, weight * t.k);
    }
  }
}

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4(), _e = new THREE.Euler();
const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3(), _piv = new THREE.Vector3();

function setWorldQuat(bone, qWorld) {
  bone.parent.getWorldQuaternion(_q2);
  bone.quaternion.copy(_q2.invert().multiply(qWorld));
  bone.updateMatrixWorld(true);
}
const wpos = (o, out) => out.setFromMatrixPosition(o.matrixWorld);
const lerpPose = (a, b, t, out) => { for (const k in a) out[k] = a[k] + (b[k] - a[k]) * t; return out; };

export class RifleRig {
  /**
   * model: the skinned character root (bones inside). gun: Object3D with the grip at its origin and the
   * muzzle along -Z (userData.length = muzzle distance). host: the object the gun is parented to
   * (usually the actor group).
   */
  constructor(model, gun, { rig = detectRig(model), host = model.parent, height = 1.8 } = {}) {
    const names = RIG_BONES[rig];
    if (!names) throw new Error('RifleRig: unknown skeleton');
    const get = (n) => model.getObjectByName(n);
    this.model = model; this.gun = gun; this.host = host; this.rigName = rig;
    this.spine = names.spine.map(get).filter(Boolean);
    this.neck = get(names.neck); this.head = get(names.head);
    this.scale = height / 1.8;
    model.updateMatrixWorld(true);
    this.arms = {};
    for (const side of ['r', 'l']) {
      const n = names[side];
      const arm = { side, arm: get(n.arm), fore: get(n.fore), hand: get(n.hand), fingers: n.fingers.map(get).filter(Boolean), thumb: n.thumb.map(get).filter(Boolean) };
      if (!arm.arm || !arm.fore || !arm.hand) throw new Error('RifleRig: arm bones missing');
      // hand axes in the hand's local frame, from the bind pose: finger direction and palm normal
      const hp = wpos(arm.hand, new THREE.Vector3()), mid = get(n.mid), idx = get(n.idx), pk = get(n.pinky);
      const finger = wpos(mid, new THREE.Vector3()).sub(hp).normalize();
      const across = wpos(idx, new THREE.Vector3()).sub(wpos(pk, new THREE.Vector3())).normalize();
      const palm = side === 'r' ? new THREE.Vector3().crossVectors(across, finger) : new THREE.Vector3().crossVectors(finger, across);
      palm.normalize();
      const inv = arm.hand.getWorldQuaternion(new THREE.Quaternion()).invert();
      arm.localFinger = finger.applyQuaternion(inv).normalize();
      arm.localPalm = palm.applyQuaternion(inv).normalize();
      arm.localBasis = basis(arm.localFinger, arm.localPalm, new THREE.Matrix4());
      arm.l1 = wpos(arm.arm, new THREE.Vector3()).distanceTo(wpos(arm.fore, new THREE.Vector3()));
      arm.l2 = wpos(arm.fore, new THREE.Vector3()).distanceTo(hp);
      arm.saved = [arm.arm, arm.fore, arm.hand, ...arm.fingers, ...arm.thumb].map(b => [b, new THREE.Quaternion()]);
      this.arms[side] = arm;
    }
    // head forward (the model faces +Z) in the head's local frame
    if (this.head) {
      // bind pose: boneInverse maps bind space (= model space up to scale/offset) to the bone's frame
      let sk = null; model.traverse(o => { if (!sk && o.isSkinnedMesh && o.skeleton.bones.includes(this.head)) sk = o.skeleton; });
      const inv = sk ? sk.boneInverses[sk.bones.indexOf(this.head)] : null;
      this.headFwd = new THREE.Vector3(0, 0, 1);
      if (inv) this.headFwd.applyQuaternion(new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(inv))).normalize();
    }
    this.weight = 1;          // 0 = clip arms (emotes), 1 = hands on the rifle
    this.pose = { ...RIFLE_POSES.ready };
    this.mode = 'ready';      // ready | aim | sprint | slide | reload
    this.recoil = 0;
    this.reloadT = -1; this.reloadDur = 1.6;
    this.aimYaw = 0; this.aimPitch = 0; // world aim (camera yaw/pitch convention: forward = (-sin y, ·, -cos y))
    this.length = (gun.userData.length || .6);
    if (gun.parent !== host) host.add(gun);
  }
  shot() { this.recoil = Math.min(1.4, this.recoil + 1); }
  reload(duration = 1.6) { this.reloadT = 0; this.reloadDur = Math.max(.4, duration); }
  /** Call after mixer.update(dt) and after the model's world transform is final. */
  update(dt, { yaw = this.aimYaw, pitch = this.aimPitch, mode = this.mode, weight = this.weight } = {}) {
    this.aimYaw = yaw; this.aimPitch = pitch; this.mode = mode;
    const k = 1 - Math.exp(-10 * dt);
    this.weight += (weight - this.weight) * k;
    if (this.reloadT >= 0) { this.reloadT += dt / this.reloadDur; if (this.reloadT >= 1) this.reloadT = -1; }
    const target = RIFLE_POSES[this.reloadT >= 0 ? 'reload' : mode] || RIFLE_POSES.ready;
    lerpPose(this.pose, target, 1 - Math.exp(-(mode === 'aim' ? 16 : 9) * dt), this.pose);
    this.recoil *= Math.exp(-14 * dt);
    this.gun.visible = this.weight > .05;
    if (this.weight < .01) return;
    this.model.updateMatrixWorld(true);

    // --- aim frame ---
    const cp = Math.cos(pitch);
    _f.set(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp).normalize();
    _r.set(Math.cos(yaw), 0, -Math.sin(yaw));
    _u.crossVectors(_r, _f).normalize();
    const chest = this.spine[this.spine.length - 1] || this.head;
    wpos(chest, _piv).addScaledVector(_u, .10 * this.scale);
    // head: look along the aim (on top of the clip)
    if (this.head) {
      this.head.getWorldQuaternion(_q);
      _q2.setFromUnitVectors(_v.copy(this.headFwd).applyQuaternion(_q).normalize(), _f);
      _q.premultiply(new THREE.Quaternion().slerp(_q2, .6 * this.weight));
      setWorldQuat(this.head, _q);
    }

    // --- weapon transform ---
    const p = this.pose, s = this.scale, kick = this.recoil;
    const grip = _a.copy(_piv).addScaledVector(_r, p.r * s).addScaledVector(_u, p.u * s).addScaledVector(_f, (p.f - .045 * kick) * s);
    const gq = _q.setFromRotationMatrix(_m.makeBasis(_r, _u, _v.copy(_f).negate()));
    // local tweaks: yaw (muzzle toward the body centre), pitch (down for ready, up for recoil), roll
    _e.set(p.pitch + .07 * kick, p.yaw, -p.roll, 'YXZ');
    gq.multiply(_q2.setFromEuler(_e));
    this.host.updateMatrixWorld(true);
    _m.compose(grip, gq, _w.setScalar(1)).premultiply(new THREE.Matrix4().copy(this.host.matrixWorld).invert());
    _m.decompose(this.gun.position, this.gun.quaternion, _w);
    this.gun.updateMatrixWorld(true);
    // gun-space helpers
    const gx = _b.set(1, 0, 0).applyQuaternion(gq), gy = _c.set(0, 1, 0).applyQuaternion(gq);
    const gf = new THREE.Vector3(0, 0, -1).applyQuaternion(gq);
    const gripW = grip.clone();

    // --- hand targets ---
    // right: wrist behind/above the grip; fingers forward-down around it; palm toward the gun's left
    const rWrist = gripW.clone().addScaledVector(gf, -.075 * s).addScaledVector(gy, .045 * s).addScaledVector(gx, .025 * s);
    const rFinger = gf.clone().multiplyScalar(.55).addScaledVector(gy, -.8).addScaledVector(gx, -.15).normalize();
    const rPalm = gx.clone().negate().addScaledVector(gy, -.15).normalize();
    // left: under the handguard; mid-reload it visits the magazine and the belt pouch
    const hg = gripW.clone().addScaledVector(gf, this.length * .52).addScaledVector(gy, -.035 * s);
    let lWrist = hg.clone().addScaledVector(gx, -.055 * s).addScaledVector(gy, -.045 * s).addScaledVector(gf, -.04 * s);
    let lFinger = gx.clone().multiplyScalar(.75).addScaledVector(gf, .45).addScaledVector(gy, .35).normalize();
    let lPalm = gy.clone().multiplyScalar(.8).addScaledVector(gx, .45).normalize();
    if (this.reloadT >= 0) {
      const t = this.reloadT;
      const mag = gripW.clone().addScaledVector(gf, .13 * s).addScaledVector(gy, -.11 * s).addScaledVector(gx, -.03 * s);
      const pouch = _piv.clone().addScaledVector(_u, -.42 * s).addScaledVector(_r, -.12 * s).addScaledVector(_f, .1 * s);
      const pts = [[0, lWrist], [.2, mag], [.38, mag], [.55, pouch], [.68, pouch], [.84, mag], [.92, mag], [1, lWrist]];
      let i = 0; while (i < pts.length - 2 && t > pts[i + 1][0]) i++;
      const [t0, p0] = pts[i], [t1, p1] = pts[i + 1];
      const e = THREE.MathUtils.smootherstep((t - t0) / Math.max(1e-4, t1 - t0), 0, 1);
      lWrist = p0.clone().lerp(p1, e);
      const away = Math.sin(Math.PI * t);
      lFinger.lerp(gy.clone().negate().addScaledVector(gf, .3).normalize(), away).normalize();
      lPalm.lerp(gf.clone().negate(), away * .6).normalize();
    }
    this.solveArm(this.arms.r, rWrist, rFinger, rPalm, _v.copy(_u).multiplyScalar(-1).addScaledVector(_r, .55).addScaledVector(_f, -.25));
    this.solveArm(this.arms.l, lWrist, lFinger, lPalm, _w.copy(_u).multiplyScalar(-1).addScaledVector(_r, -.75).addScaledVector(_f, -.1));
  }
  solveArm(arm, target, fingerDir, palmDir, poleDir) {
    const w = this.weight;
    for (const pair of arm.saved) pair[1].copy(pair[0].quaternion);
    const A = wpos(arm.arm, new THREE.Vector3()), B = wpos(arm.fore, new THREE.Vector3()), C = wpos(arm.hand, new THREE.Vector3());
    const l1 = A.distanceTo(B), l2 = B.distanceTo(C);
    const toT = target.clone().sub(A); let d = toT.length();
    const dir = toT.divideScalar(d || 1);
    d = THREE.MathUtils.clamp(d, Math.abs(l1 - l2) + 1e-3, (l1 + l2) * .999);
    const cosA = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
    const perp = poleDir.clone().addScaledVector(dir, -poleDir.dot(dir));
    if (perp.lengthSq() < 1e-8) perp.set(0, -1, 0); perp.normalize();
    const E = A.clone().addScaledVector(dir, l1 * cosA).addScaledVector(perp, l1 * Math.sqrt(1 - cosA * cosA));
    const T = A.clone().addScaledVector(dir, d);
    // upper arm: rotate (A→B) onto (A→E)
    arm.arm.getWorldQuaternion(_q);
    _q.premultiply(_q2.setFromUnitVectors(B.clone().sub(A).normalize(), E.clone().sub(A).normalize()));
    setWorldQuat(arm.arm, _q);
    // forearm: (B'→C') onto (E→T)
    const B2 = wpos(arm.fore, new THREE.Vector3()), C2 = wpos(arm.hand, new THREE.Vector3());
    arm.fore.getWorldQuaternion(_q);
    _q.premultiply(_q2.setFromUnitVectors(C2.clone().sub(B2).normalize(), T.clone().sub(B2).normalize()));
    setWorldQuat(arm.fore, _q);
    // hand: world basis from (finger, palm) × inverse of the local basis
    const Bt = basis(fingerDir.clone().normalize(), palmDir.clone().normalize(), new THREE.Matrix4());
    _q.setFromRotationMatrix(Bt.multiply(_m.copy(arm.localBasis).invert()));
    setWorldQuat(arm.hand, _q);
    // finger curl toward the palm (grip); thumb a little
    const handQ = arm.hand.getWorldQuaternion(new THREE.Quaternion());
    const fW = arm.localFinger.clone().applyQuaternion(handQ), pW = arm.localPalm.clone().applyQuaternion(handQ);
    const axis = new THREE.Vector3().crossVectors(fW, pW).normalize();
    arm.fingers.forEach((b, i) => {
      const ang = [.75, 1.0, .7][i % 3];
      b.getWorldQuaternion(_q); _q.premultiply(_q2.setFromAxisAngle(axis, ang)); setWorldQuat(b, _q);
    });
    arm.thumb.forEach((b, i) => { b.getWorldQuaternion(_q); _q.premultiply(_q2.setFromAxisAngle(fW, (arm.side === 'r' ? -1 : 1) * [.25, .2, .15][i])); setWorldQuat(b, _q); });
    // blend with the clip
    if (w < .999) for (const [b, q] of arm.saved) { b.quaternion.copy(q.slerp(b.quaternion, w)); b.updateMatrixWorld(true); }
  }
}

/** Rotation matrix whose columns are (finger, palm, finger × palm), orthonormalised. */
function basis(finger, palm, out) {
  const x = finger.clone().normalize();
  const y = palm.clone().addScaledVector(x, -palm.dot(x)).normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  return out.makeBasis(x, y, z);
}
