// Diagnostic probe (dev only): how close does the first-person arm geometry get to the eye?
//
// The bug report is "the player's view shows the inside of his own hand". A hollow tube with
// back-face culling looks exactly like that when the camera (near plane) is *inside* the mesh.
// This probe loads the real operator body, builds the same isolated arm mesh that the game builds
// (SkinViewArms), poses it with the real two-bone IK for a set of hand targets, and reports the
// distance from the eye to every skinned vertex in camera space.
//
// Usage:
//   node tools/arm-near-probe.mjs [body.glb]
// Camera space: the game cameras look down -Z, so a vertex is in front of the eye when z < -near.
// Anything with z >= -near is clipped by the near plane (default viewmodel near = 0.01 m).
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { SkinViewArms } from '../src/player/SkinViewArms.js';

globalThis.self = globalThis; globalThis.window = globalThis;
const warn = console.warn; console.warn = () => {}; console.error = () => {};

export function load(file) {
  const buf = fs.readFileSync(file);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return new Promise((res, rej) => new GLTFLoader().parse(ab, '', g => res(g.scene), rej));
}

const NEAR = 0.01;      // viewCamera near plane in main.js
const SAFE = 0.05;      // comfortable margin: 5 cm in front of the eye

/** Every skinned vertex of the arm model, in `space` (default: camera space). */
export function armVertices(arms, space) {
  const out = [];
  const v = new THREE.Vector3();
  arms.model.updateMatrixWorld(true);
  arms.model.traverse((o) => {
    if (!o.isSkinnedMesh || !o.geometry?.index) return;
    const pos = o.geometry.attributes.position, idx = o.geometry.index.array;
    const seen = new Set();
    for (let i = 0; i < idx.length; i++) {
      const k = idx[i];
      if (seen.has(k)) continue;
      seen.add(k);
      v.fromBufferAttribute(pos, k);
      if (o.applyBoneTransform) o.applyBoneTransform(k, v); else o.boneTransform?.(k, v);
      o.localToWorld(v);
      if (space) space.worldToLocal(v);
      out.push(v.clone());
    }
  });
  return out;
}

/** Distance statistics of the arm mesh relative to the eye (camera space). */
export function nearReport(points, near = NEAR, safe = SAFE) {
  let minAbs = Infinity, minZ = Infinity, clipped = 0;
  for (const p of points) {
    minAbs = Math.min(minAbs, p.length());
    minZ = Math.min(minZ, p.z);
    if (p.z > -near) clipped++;
  }
  return {
    vertices: points.length,
    nearest: +minAbs.toFixed(4),      // metres from the eye to the closest vertex
    minZ: +minZ.toFixed(4),           // most-forward z (must be < -near)
    insideNearPlane: clipped,         // vertices at/behind the near plane -> clipped away
    ok: clipped === 0 && minAbs >= safe,
  };
}

// ---- hand targets -----------------------------------------------------------
// Wrist positions in weapon-model space for a rifle held at the eye (metres). Mirrors what
// SkinViewArms receives from the view-model's own arms; only the distance from the eye varies here.
export function rifleTargets({ forward = 0, side = 0, drop = 0 } = {}) {
  const at = (x, y, z) => new THREE.Vector3(x, y, z);
  return {
    r: { wrist: at(0.055 + side, -0.045 + drop, -0.02 - forward), finger: at(0, -1, 0), palm: at(-1, 0, 0) },
    l: { wrist: at(-0.115 + side, -0.085 + drop, -0.12 - forward), finger: at(0, -1, 0), palm: at(1, 0, 0) },
  };
}

export function makeWeapon(offset = new THREE.Vector3(0.09, -0.10, -0.34), yaw = 0) {
  const inst = new THREE.Object3D();
  inst.position.copy(offset);
  inst.rotation.y = yaw;
  return inst;
}

// ---- run --------------------------------------------------------------------
if (import.meta.url === `file://${process.argv[1]}`) {
  const body = process.argv[2] || 'public/assets/characters/soldier/model.glb';
  const model = await load(body);
  const cam = new THREE.Object3D();            // stands in for the camera at the origin
  const weapon = makeWeapon();
  cam.add(weapon);
  const arms = new SkinViewArms(model, { isolateWeights: true });
  if (!arms.ok) { warn('no usable arms in', body); process.exit(2); }
  cam.add(arms.group);
  cam.updateMatrixWorld(true);

  const rows = [];
  for (const f of [0, 0.05, 0.1, 0.15, 0.2]) {
    for (const drop of [0, -0.05]) {
      const targets = rifleTargets({ forward: f, drop });
      arms.update(weapon, targets, 1 / 60);
      for (let i = 0; i < 30; i++) arms.update(weapon, targets, 1 / 60); // settle the stance smoothing
      cam.updateMatrixWorld(true);
      const rep = nearReport(armVertices(arms, cam));
      rows.push({ forward: f, drop, stance: arms.stance && { phi: +arms.stance.phi.toFixed(3), z: +arms.stance.z.toFixed(3) }, ...rep });
    }
  }
  process.stdout.write(JSON.stringify({ body, near: NEAR, safe: SAFE, tris: arms.tris, rows }, null, 1) + '\n');
  process.exit(rows.every(r => r.ok) ? 0 : 1);
}
