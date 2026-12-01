// v1.8 — first-person arms that ARE the player's operator.
//
// Standard FPS practice (Unreal's shooter template, CoD, …): the owner sees a separate "arms" mesh,
// everyone else sees the full body. Here the arms mesh is generated from the operator itself:
//   1. clone the third-person body (whatever skin is equipped: catalogue body, texture skin, own-rig
//      operator such as the Immortal), with its own skeleton;
//   2. keep only the triangles skinned to the arm chain (upper arm → fingers): no head, torso or legs
//      can ever enter the view, and gloves / sleeves / armour plates on the arms come along;
//   3. every frame, two-bone IK puts the wrists where the view-model's own (stock) arms hold the gun
//      (handTargetsFrom), so recoil, sway, ADS and every weapon model keep working unchanged.
import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { RifleRig, RIFLE_HOLD, detectRig } from '../characters/RifleRig.js';
import { handTargetsForRig } from './ViewCalibration.js';
import { findArmRoots } from './ViewArms.js';
import { capOpenBoundaries, armShellMaterial } from './MeshCaps.js';
import { armDebugMaterials } from './ArmDebug.js';

/** Keep stock view-model arms while a selected own-rig model is loading or failed.
 * An old puppet can remain visible during an asynchronous skin switch, so its
 * identity must also match the newly selected item before we extract its arms. */
export function waitForOwnRigArms(skin, puppet) {
  const item = skin?.item;
  return !!(item?.rig === 'own' && item.clips?.core && !skin.placeholder && puppet?.item?.id !== item.id);
}

const ARM_BONE = {
  ual: /^(upperarm|lowerarm|hand_|thumb_|index_|middle_|ring_|pinky_)/i,
  mixamo: /(Left|Right)(Arm|ForeArm|Hand)/,
  forearm: /^(lowerarm|hand_|thumb_|index_|middle_|ring_|pinky_)/i,
  forearmMixamo: /(Left|Right)(ForeArm|Hand)/,
};
// No clavicle/shoulder: capes, pauldrons and straps skinned to it would stream toward the camera.

/** Index of the triangles whose three vertices are mostly skinned to arm bones. */
export function armTriangles(geometry, armBones, threshold = .5, groupsOut = null) {
  const si = geometry.attributes.skinIndex, sw = geometry.attributes.skinWeight;
  if (!si || !sw) return null;
  const n = si.count, armW = new Float32Array(n);
  for (let v = 0; v < n; v++) {
    let w = 0;
    const ws = [sw.getX(v), sw.getY(v), sw.getZ(v), sw.getW(v)], is = [si.getX(v), si.getY(v), si.getZ(v), si.getW(v)];
    for (let k = 0; k < 4; k++) if (ws[k] > 0 && armBones.has(is[k])) w += ws[k];
    armW[v] = w;
  }
  const src = geometry.index ? geometry.index.array : null;
  const count = src ? src.length : n, out = [];
  // Array materials are drawn only through geometry groups in Three.js. Filter
  // each original group independently so its material still covers its arms.
  const groups = groupsOut && geometry.groups.length ? geometry.groups : [{ start: 0, count, materialIndex: 0 }];
  for (const group of groups) {
    const start = out.length;
    const end = Math.min(count, group.start + group.count);
    for (let i = group.start; i + 2 < end; i += 3) {
      const a = src ? src[i] : i, b = src ? src[i + 1] : i + 1, c = src ? src[i + 2] : i + 2;
      if (armW[a] >= threshold && armW[b] >= threshold && armW[c] >= threshold) out.push(a, b, c);
    }
    if (groupsOut && out.length > start) groupsOut.push({ start, count: out.length - start, materialIndex: group.materialIndex });
  }
  return out;
}

/** Make the isolated arm mesh independent from torso and shoulder weights.
 * Only copied weights change: third-person source geometry must remain untouched.
 * Triangles selected by armTriangles already have >= .5 arm influence per vertex.
 */
export function isolatedArmWeights(geometry, armBones) {
  const si = geometry.attributes.skinIndex, sw = geometry.attributes.skinWeight;
  if (!si || !sw) return null;
  const weights = new Float32Array(sw.count * 4);
  for (let v = 0; v < sw.count; v++) {
    const ids = [si.getX(v), si.getY(v), si.getZ(v), si.getW(v)];
    const original = [sw.getX(v), sw.getY(v), sw.getZ(v), sw.getW(v)];
    let sum = 0;
    for (let k = 0; k < 4; k++) { weights[v * 4 + k] = armBones.has(ids[k]) ? original[k] : 0; sum += weights[v * 4 + k]; }
    // Unused body vertices can have no arm influence; preserve their valid original weights.
    if (sum > 1e-8) for (let k = 0; k < 4; k++) weights[v * 4 + k] /= sum;
    else for (let k = 0; k < 4; k++) weights[v * 4 + k] = original[k];
  }
  return new THREE.Float32BufferAttribute(weights, 4);
}

/**
 * Wrist targets of a view-model's stock arms, in the view-model's own space (computed once per model).
 * The far end of each arm (from the eye) is the hand; the wrist sits a hand-length back from it.
 */
export function handTargetsFrom(model, eye, { hand = .085 } = {}) {
  model.updateMatrixWorld(true);
  const toModel = new THREE.Matrix4().copy(model.matrixWorld).invert();
  const out = {};
  for (const arm of findArmRoots(model)) {
    const side = /(_l|support)/i.test(arm.name) ? 'l' : 'r';
    if (out[side]) continue;
    const pts = [];
    arm.traverse((o) => {
      if (!o.isMesh || !o.geometry?.attributes?.position) return;
      const m = new THREE.Matrix4().multiplyMatrices(toModel, o.matrixWorld), p = o.geometry.attributes.position;
      const step = Math.max(1, Math.floor(p.count / 1500));
      for (let i = 0; i < p.count; i += step) pts.push(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(m));
    });
    if (pts.length < 8) continue;
    // hand end = the 6 % most forward points (view models look down -Z; the shoulder end was stretched
    // back toward/behind the eye by extendViewArms, so "farthest from the eye" would pick the sleeve)
    const z = pts.map(p => p.z).sort((a, b) => a - b);
    const cut = z[Math.floor(z.length * .06)];
    const tip = new THREE.Vector3(); let k = 0;
    for (const p of pts) if (p.z <= cut) { tip.add(p); k++; }
    tip.divideScalar(k);
    // the forearm direction: from the points a little behind the hand toward the tip
    const back = new THREE.Vector3(); let n = 0; const z2 = z[Math.floor(z.length * .3)];
    for (const p of pts) if (p.z > cut && p.z <= z2) { back.add(p); n++; }
    const axis = n ? tip.clone().sub(back.divideScalar(n)).normalize() : tip.clone().sub(eye).normalize();
    out[side] = { wrist: tip.clone().addScaledVector(axis, -hand), tip, axis };
  }
  return out.r && out.l ? out : null;
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion();

export class SkinViewArms {
  /**
   * source: the third-person visual model (RiggedActor.visualModel) with the skin applied.
   * Returns an object whose .ok is false when the skin has no usable arms (keep the stock arms then).
   */
  constructor(source, { layer = null, height = 1.8, isolateWeights = false, capCut = false, debugMaterial = null, shoulderDepth = -0.5, isolation = 'arm' } = {}) {
    this.ok = false;
    this.group = new THREE.Group(); this.group.name = 'skin-view-arms';
    const rig = detectRig(source);
    if (!rig) return;
    const model = cloneSkeleton(source);
    model.position.set(0, 0, 0); model.quaternion.identity();
    model.rotation.y = Math.PI; // the body faces +Z, the camera looks down -Z
    // v1.8.8: 'forearm' keeps the hand and forearm only, like a dedicated view model - the elbow
    // cut then sits much closer to (usually outside) the frame edge instead of the shoulder cut.
    const re = isolation === 'forearm' ? (rig === 'mixamo' ? ARM_BONE.forearmMixamo : ARM_BONE.forearm) : ARM_BONE[rig];
    let tris = 0;
    const drop = [];
    model.traverse((o) => {
      if (!o.isMesh) return;
      if (!o.isSkinnedMesh || !o.visible || o.userData?.part) { drop.push(o); return; }
      const bones = new Set(); o.skeleton.bones.forEach((b, i) => { if (re.test(b.name)) bones.add(i); });
      const groups = Array.isArray(o.material) ? [] : null;
      const idx = bones.size ? armTriangles(o.geometry, bones, .5, groups) : null;
      if (!idx?.length) { drop.push(o); return; }
      let g = new THREE.BufferGeometry();
      for (const [k, v] of Object.entries(o.geometry.attributes)) g.setAttribute(k, v);
      if (isolateWeights) g.setAttribute('skinWeight', isolatedArmWeights(o.geometry, bones));
      g.setIndex(idx);
      if (groups) for (const group of groups) g.addGroup(group.start, group.count, group.materialIndex);
      // v1.8.1: the kept triangles form an OPEN shell — measured on the Sarbaz body: 26 cut rims,
      // 19 of them inside the 62°/20:9 viewmodel frustum, while the nearest arm vertex is 0.31 m from
      // the eye. So the "view shows the inside of my hand" bug is the open rim, not near-plane clipping.
      // Default fix: draw both sides (see below). capCut plugs the rims with triangle fans instead —
      // kept behind ?armcaps for an A/B test on a real phone, it changes the silhouette at the cut.
      const capped = capCut ? capOpenBoundaries(g) : null;
      if (capped?.caps) {
        g = capped.geometry;
        this.caps = (this.caps || 0) + capped.caps;                       // rims capped
        this.capTris = (this.capTris || 0) + capped.addedTriangles;       // triangles added
        this.openEdgesAfterCap = capped.openEdgesAfter;
      }
      o.geometry = g; tris += idx.length / 3;
      // v1.8.1: an open shell drawn single-sided is a window into the arm. Materials are shared with
      // the third-person body, so each arm mesh gets its own cloned, double-sided material.
      if (debugMaterial) { // ?armdebug=… : diagnostic look instead of the real cloth
        const dm = this.debugMaterials || (this.debugMaterials = armDebugMaterials(debugMaterial) || [debugMaterial]);
        const cappedTris = capped?.addedTriangles ? capped.addedTriangles * 3 : 0;
        if (dm.length > 1 && cappedTris > 0 && cappedTris < g.index.count) {
          // grey arm, green cap fans: the tester's "which pixels are our patch?" test
          g.clearGroups();
          g.addGroup(0, g.index.count - cappedTris, 0);
          g.addGroup(g.index.count - cappedTris, cappedTris, 1);
          o.material = dm.slice();
        } else {
          o.material = Array.isArray(o.material) ? o.material.map(() => dm[0]) : dm[0];
        }
      } else if (o.material) {
        const own = [].concat(o.material).map(armShellMaterial);
        o.material = Array.isArray(o.material) ? own : own[0];
      }
      o.frustumCulled = false; o.castShadow = false; o.receiveShadow = false;
      o.raycast = () => {};
    });
    for (const o of drop) o.visible = false;
    if (!tris) return;
    // bind pose as the rest pose: IK rewrites the arms every frame from here (no accumulation)
    let skel = null; model.traverse(o => { if (!skel && o.isSkinnedMesh && o.visible) skel = o.skeleton; });
    skel?.pose();
    this.bones = []; model.traverse(o => { if (o.isBone) this.bones.push([o, o.quaternion.clone(), o.position.clone()]); });
    this.group.add(model);
    this.model = model;
    this.rig = new RifleRig(model, new THREE.Object3D(), { rig, host: this.group, height });
    this.rig.weight = 1;
    this.tris = tris;
    this.height = height;
    // shoulder anchor in camera space (metres); tuned against the OpenStrike/Dustline view models
    this.anchor = new THREE.Vector3(.05, -.3, 0); // shoulders' mid point in camera space (z is solved per frame)
    // View-model arms are traditionally longer than the body's (they are drawn with their own FOV):
    // every skin is normalised to the same reach, so all operators hold every gun the same way.
    const A = this.rig.arms.r;
    this.reach0 = A.l1 + A.l2; // metres at group scale 1 (measured before the group is parented)
    this.scale = THREE.MathUtils.clamp(.52 / Math.max(.2, this.reach0), 1, 1.3); // short-armed skins only; the bladed stance does the rest
    for (const s of ['r', 'l']) this.rig.arms[s].hand.scale.setScalar(1 / this.scale); // life-size hands
    this.stance = null; // { phi, z }: torso yaw + shoulder depth, solved per frame
    this.shoulderDepth = shoulderDepth; // floor for the solved shoulder depth (see update())
    // Elbow angles the stance solver aims for. The trigger arm copies the rifle idle (RIFLE_HOLD); the
    // support arm reaches the handguard of a gun held up at the eye, which the low-ready clip never does,
    // so it keeps a firing-grip angle. Pistols: two-handed bent-arm grip.
    this.elbows = { rifle: { r: RIFLE_HOLD.elbow.r, l: 140 }, pistol: { r: 85, l: 140 } };
    this.elbow = this.elbows.rifle;
    this.l1 = A.l1; this.l2 = A.l2;
    // shoulders in group space at identity (bind pose): their mid point and the right shoulder's offset
    this.group.updateMatrixWorld(true);
    const sr = new THREE.Vector3().setFromMatrixPosition(this.rig.arms.r.arm.matrixWorld), sl = new THREE.Vector3().setFromMatrixPosition(this.rig.arms.l.arm.matrixWorld);
    this.midLocal = sr.clone().add(sl).multiplyScalar(.5);
    this.shoulderOff = sr.clone().sub(this.midLocal);
    if (layer != null) this.group.traverse(o => o.layers?.set(layer));
    this.ok = true;
  }

  /** Pose the arms so the wrists land on `targets` (handTargetsFrom) of the view-model `inst`. */
  update(inst, targets, dt = 1 / 60) {
    if (!this.ok) return;
    this.group.visible = !!(inst && targets);
    if (!this.group.visible) return;
    targets = handTargetsForRig(targets, this.rig.rigName);
    this.group.parent?.updateWorldMatrix(true, false); // camera first: no one-frame lag behind the gun
    for (const [b, q, p] of this.bones) { b.quaternion.copy(q); b.position.copy(p); }
    // Bladed stance: the torso turns (yaw φ) so the support shoulder comes forward; φ and the shoulder
    // depth are solved so the elbows land at natural angles (trigger ~85°, support ~140°).
    inst.updateWorldMatrix(true, false);
    const m = inst.matrixWorld; inst.getWorldQuaternion(_q);
    const P = this.group.parent;
    const TR = targets.r.wrist.clone().applyMatrix4(m), TL = targets.l.wrist.clone().applyMatrix4(m);
    if (P) { P.worldToLocal(TR); P.worldToLocal(TL); }
    const k = this.scale, L1 = this.l1 * k, L2 = this.l2 * k;
    const dist = (deg) => Math.sqrt(L1 * L1 + L2 * L2 - 2 * L1 * L2 * Math.cos(THREE.MathUtils.degToRad(deg)));
    this.elbow = targets.elbows || (targets.pistol ? this.elbows.pistol : this.elbows.rifle);
    const dR = dist(this.elbow.r), dL = dist(this.elbow.l);
    const ax = this.anchor.x, ay = this.anchor.y, o = this.shoulderOff; // right shoulder offset from the mid point (scaled below)
    let best = null;
    for (let deg = -60; deg <= 10; deg += 2.5) { // φ < 0 brings the left (support) shoulder forward
      const phi = THREE.MathUtils.degToRad(deg), c = Math.cos(phi), sn = Math.sin(phi);
      // group rotation about Y by phi applied to the (scaled) offset
      const rx = (o.x * c + o.z * sn) * k, rz = (-o.x * sn + o.z * c) * k, ry = o.y * k;
      const solve = (T, sx, sy, sz, d) => { const lat = d * d - (T.x - ax - sx) ** 2 - (T.y - ay - sy) ** 2; return lat < 0 ? null : T.z - sz + Math.sqrt(lat); };
      const zr = solve(TR, rx, ry, rz, dR), zl = solve(TL, -rx, -ry, -rz, dL);
      if (zr == null || zl == null) continue;
      const err = Math.abs(zr - zl);
      if (!best || err < best.err) best = { err, phi, z: (zr + zl) / 2 };
    }
    if (best) {
      // v1.8.8: the shoulder end of the arm is only hidden when it sits behind the eye. The solver
      // is free to pull it forward (down to -0.5); `shoulderDepth` is the floor, so a positive value
      // keeps the cut at/behind the camera plane where the near plane discards it.
      best.z = THREE.MathUtils.clamp(best.z, this.shoulderDepth, .08);
      if (!this.stance) this.stance = { phi: best.phi, z: best.z };
      else {
        // Same response as the old .2/frame at 60Hz, independent of render rate.
        const k = Number.isFinite(dt) && dt > 0 ? -Math.expm1(60 * Math.log(.8) * dt) : 0;
        this.stance.phi += (best.phi - this.stance.phi) * k;
        this.stance.z += (best.z - this.stance.z) * k;
      }
    } else if (!this.stance) this.stance = { phi: .5, z: -.2 };
    const phi = this.stance.phi;
    this.group.rotation.set(0, phi, 0);
    this.group.scale.setScalar(k);
    // place the shoulders' mid point at (ax, ay, z): position = anchor − R(φ)·(k·mid)
    const mx = this.midLocal.x * k, mz = this.midLocal.z * k, c = Math.cos(phi), sn = Math.sin(phi);
    this.group.position.set(ax - (mx * c + mz * sn), ay - this.midLocal.y * k, this.stance.z - (-mx * sn + mz * c));
    this.group.updateMatrixWorld(true);
    const gx = new THREE.Vector3(1, 0, 0).applyQuaternion(_q), gy = new THREE.Vector3(0, 1, 0).applyQuaternion(_q), gf = new THREE.Vector3(0, 0, -1).applyQuaternion(_q);
    const camQ = this.group.parent ? this.group.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
    const cu = new THREE.Vector3(0, 1, 0).applyQuaternion(camQ), cr = new THREE.Vector3(1, 0, 0).applyQuaternion(camQ);
    const rW = targets.r.wrist.clone().applyMatrix4(m), lW = targets.l.wrist.clone().applyMatrix4(m);
    // trigger hand: fingers forward-down round the grip, palm toward the gun's left
    const rFinger = gf.clone().multiplyScalar(.55).addScaledVector(gy, -.8).addScaledVector(gx, -.15).normalize();
    const rPalm = gx.clone().negate().addScaledVector(gy, -.15).normalize();
    // support hand: under the handguard (rifles) or wrapped round the trigger hand (pistols)
    const pistol = !!targets.pistol;
    const lFinger = pistol ? gy.clone().multiplyScalar(-.7).addScaledVector(gf, .5).addScaledVector(gx, .3).normalize()
      : gx.clone().multiplyScalar(.75).addScaledVector(gf, .45).addScaledVector(gy, .35).normalize();
    const lPalm = pistol ? gx.clone().addScaledVector(gf, -.2).normalize() : gy.clone().multiplyScalar(.8).addScaledVector(gx, .45).normalize();
    // elbow directions: trigger elbow as in the rifle idle (body frame x right, y up, z forward → camera
    // −z forward); support elbow down and out under the handguard
    const cb = new THREE.Vector3(0, 0, 1).applyQuaternion(camQ);
    const [px, py, pz] = RIFLE_HOLD.pole.r;
    const rPole = pistol ? cu.clone().negate().addScaledVector(cr, .8) : cr.clone().multiplyScalar(px).addScaledVector(cu, py).addScaledVector(cb, -pz);
    const lPole = cu.clone().negate().addScaledVector(cr, -.9);
    // Authored directions are weapon-local, exactly like the wrist points.
    // Preserve the legacy basis for unprofiled/third-party geometry.
    const direction = (v, fallback) => v?.isVector3 && v.lengthSq() > 1e-10 && v.toArray().every(Number.isFinite)
      ? v.clone().applyQuaternion(_q).normalize() : fallback;
    this.rig.solveArm(this.rig.arms.r, rW, direction(targets.r.finger, rFinger), direction(targets.r.palm, rPalm), direction(targets.poles?.r, rPole));
    this.rig.solveArm(this.rig.arms.l, lW, direction(targets.l.finger, lFinger), direction(targets.l.palm, lPalm), direction(targets.poles?.l, lPole));
  }

  /** How far each wrist ended from its target (metres): > 0 means the arm was too short. */
  reachError(inst, targets) {
    if (!this.ok || !inst || !targets) return null;
    targets = handTargetsForRig(targets, this.rig.rigName);
    const m = inst.matrixWorld;
    const e = (side) => _a.setFromMatrixPosition(this.rig.arms[side].hand.matrixWorld).distanceTo(_b.copy(targets[side].wrist).applyMatrix4(m));
    return { r: +e('r').toFixed(3), l: +e('l').toFixed(3) };
  }

  dispose() {
    this.group.parent?.remove(this.group);
    // No geometry.dispose(): the arm geometries share their vertex buffers with the third-person body
    // (disposing would delete those GL buffers too). Only the small index buffers are left to the GC.
    this.model = null;
    this.ok = false;
  }
}
