// v0.9 — first-person arms that never show a cut end.
//
// The view-model arm meshes (OpenStrike carbine/shotgun, Dustline pistol hands)
// stop a little behind the wrist/forearm. With a wide FOV or a wide phone
// screen the flat end of the sleeve became visible at the bottom of the screen.
// extendViewArms() finds each arm, works out which end points away from the hand
// (the end nearest the eye) and stretches the last few centimetres of that end
// far enough back that it always leaves the view frustum.
import * as THREE from 'three';

const ARM_NAME = /^(arm_[rl]|(trigger|support)_hand)\.?\d*$/i;

function principalAxis(points, centroid) {
  // Covariance + power iteration: plenty for a few thousand vertices.
  let xx = 0, xy = 0, xz = 0, yy = 0, yz = 0, zz = 0;
  for (const p of points) {
    const x = p.x - centroid.x, y = p.y - centroid.y, z = p.z - centroid.z;
    xx += x * x; xy += x * y; xz += x * z; yy += y * y; yz += y * z; zz += z * z;
  }
  const v = new THREE.Vector3(1, .7, .4).normalize();
  const t = new THREE.Vector3();
  for (let i = 0; i < 32; i++) {
    t.set(xx * v.x + xy * v.y + xz * v.z, xy * v.x + yy * v.y + yz * v.z, xz * v.x + yz * v.y + zz * v.z);
    if (t.lengthSq() < 1e-20) break;
    v.copy(t).normalize();
  }
  return v;
}

function meanOf(points, filter) {
  const m = new THREE.Vector3(); let n = 0;
  for (const p of points) if (filter(p)) { m.add(p); n++; }
  return n ? m.divideScalar(n) : null;
}

// Collect the top-most arm/hand objects (not their *_mesh children twice).
export function findArmRoots(root) {
  const out = [];
  root.traverse((o) => {
    if (!ARM_NAME.test(o.name || '')) return;
    for (let p = o.parent; p && p !== root; p = p.parent) if (ARM_NAME.test(p.name || '')) return;
    out.push(o);
  });
  return out;
}

/**
 * Stretch the eye-side end of every arm in `root` by `extend` metres.
 * `eye` is the camera position expressed in root space.
 * Returns a report per arm (used by tests / the debug console).
 */
export function extendViewArms(root, eye, { extend = .9, endLength = .07 } = {}) {
  root.updateMatrixWorld(true);
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const report = [];
  for (const arm of findArmRoots(root)) {
    const meshes = [];
    arm.traverse((o) => { if (o.isMesh && o.geometry?.attributes?.position) meshes.push(o); });
    if (!meshes.length) continue;
    // Gather vertices in root space.
    const entries = [];
    const all = [];
    for (const mesh of meshes) {
      const m = new THREE.Matrix4().multiplyMatrices(toRoot, mesh.matrixWorld);
      const pos = mesh.geometry.attributes.position;
      const pts = new Array(pos.count);
      for (let i = 0; i < pos.count; i++) { pts[i] = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m); all.push(pts[i]); }
      entries.push({ mesh, m, pts });
    }
    const c = meanOf(all, () => true);
    const axis = principalAxis(all, c);
    let tmin = Infinity, tmax = -Infinity;
    for (const p of all) { const t = _t(p, c, axis); if (t < tmin) tmin = t; if (t > tmax) tmax = t; }
    const endA = meanOf(all, p => _t(p, c, axis) > tmax - .02);
    const endB = meanOf(all, p => _t(p, c, axis) < tmin + .02);
    if (!endA || !endB) continue;
    if (endB.distanceTo(eye) < endA.distanceTo(eye)) { axis.negate(); const s = tmin; tmin = -tmax; tmax = -s; }
    const span = tmax - tmin;
    const L0 = Math.min(endLength, span * .25);
    const t0 = tmax - L0;
    // Local direction of the sleeve end (follows a bent elbow better than the PCA axis).
    const tip = meanOf(all, p => _t(p, c, axis) > t0);
    const before = meanOf(all, p => { const t = _t(p, c, axis); return t <= t0 && t > t0 - L0; });
    const dir = tip && before ? tip.clone().sub(before).normalize() : axis.clone();
    if (dir.dot(axis) < .3) dir.copy(axis);
    const k = extend / L0;
    let moved = 0;
    const ends = []; // the original cut rim (last 1.5 cm): what must leave the screen
    for (const { mesh, m, pts } of entries) {
      const rim = [];
      for (let i = 0; i < pts.length; i++) if (_t(pts[i], c, axis) > tmax - .015) rim.push(i);
      if (rim.length) ends.push({ mesh, indices: rim });
    }
    for (const { mesh, m, pts } of entries) {
      const inv = new THREE.Matrix4().copy(m).invert();
      const geo = mesh.geometry.clone();
      const pos = geo.attributes.position;
      let changed = false;
      for (let i = 0; i < pts.length; i++) {
        const t = _t(pts[i], c, axis);
        if (t <= t0) continue;
        const q = pts[i].clone().addScaledVector(dir, (t - t0) * k).applyMatrix4(inv);
        pos.setXYZ(i, q.x, q.y, q.z); changed = true; moved++;
      }
      if (changed) {
        pos.needsUpdate = true;
        geo.computeBoundingBox(); geo.computeBoundingSphere();
        mesh.geometry = geo;
        mesh.frustumCulled = false;
      }
    }
    report.push({ name: arm.name, moved, span, ends, dir: dir.toArray(), end: tip ? tip.toArray() : null });
  }
  return report;
}

function _t(p, c, a) { return (p.x - c.x) * a.x + (p.y - c.y) * a.y + (p.z - c.z) * a.z; }

/** Eye (camera origin) in the space of `model` placed directly under the camera. */
export function eyeInModelSpace(model) {
  model.updateMatrix();
  return new THREE.Vector3().applyMatrix4(new THREE.Matrix4().copy(model.matrix).invert());
}

// ---- Viewmodel camera helpers ----------------------------------------------
export const VIEW_LAYER = 1;
export const VIEWMODEL_FOV = 62;

// Horizontal-FOV-preserving vertical FOV for the world camera: 75° vertical at
// 16:9 (≈106° horizontal). Wide phones (20:9, 21:9) keep the same horizontal
// view instead of a fisheye 118°+, which also renders fewer objects.
export function worldVerticalFov(aspect, base16x9 = 75) {
  const h = 2 * Math.atan(Math.tan(base16x9 * Math.PI / 360) * (16 / 9));
  const v = 2 * Math.atan(Math.tan(h / 2) / Math.max(.5, aspect)) * 180 / Math.PI;
  return Math.max(55, Math.min(base16x9 + 10, v));
}

// Map a point given in camera-local space as rendered by the viewmodel camera
// to the camera-local point the world camera draws at the same pixel (same depth).
export function viewToWorldCameraSpace(p, viewFov, worldFov) {
  const s = Math.tan(worldFov * Math.PI / 360) / Math.tan(viewFov * Math.PI / 360);
  p.x *= s; p.y *= s;
  return p;
}
