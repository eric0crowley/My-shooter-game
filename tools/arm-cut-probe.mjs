// Diagnostic probe: what is actually on screen in the bottom-left corner of the view model?
//
// The owner's screenshot points at a dark wedge near the shoulder end of the first-person sleeve.
// This probe answers the only question that matters: at those pixels, is the visible surface the
// OUTSIDE of the sleeve (front face), a cap fan we added (front face, flat), or the INSIDE of the
// sleeve seen through an opening (back face, which reads as a dark hole)?
//
// It bakes the skinned arm of the real Sarbaz body into camera space for the rest pose, casts a grid
// of rays through the viewmodel frustum, and reports the nearest hit per ray.
//
//   node tools/arm-cut-probe.mjs            # capped (the shipped default)
//   node tools/arm-cut-probe.mjs --shell    # ?armshell (open shell, double sided)
import * as THREE from 'three';
import { load, makeWeapon, rifleTargets } from './arm-near-probe.mjs';
import { SkinViewArms } from '../src/player/SkinViewArms.js';
import { VIEWMODEL_FOV } from '../src/player/ViewArms.js';

globalThis.self = globalThis; globalThis.window = globalThis;

const BODY = process.argv.find(a => a.endsWith('.glb')) || 'public/assets/characters/soldier/model.glb';
const SHELL = process.argv.includes('--shell');
const ASPECT = 20 / 9;
const FOV = VIEWMODEL_FOV;

/** Skinned positions of one mesh, baked into camera space. */
function bake(mesh, cam) {
  const pos = mesh.geometry.attributes.position, idx = mesh.geometry.index.array;
  const out = new Float32Array(pos.count * 3), v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    if (mesh.applyBoneTransform) mesh.applyBoneTransform(i, v); else mesh.boneTransform?.(i, v);
    mesh.localToWorld(v);
    cam.worldToLocal(v);
    out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
  }
  return { positions: out, index: idx, count: pos.count };
}

/** Nearest triangle hit along a ray (Möller-Trumbore), or null. Triangles are tagged as caps. */
function cast(origin, dir, tris) {
  let best = null;
  for (const t of tris) {
    for (let k = 0; k < t.tri.length; k += 3) {
      const a = t.tri[k] * 3, b = t.tri[k + 1] * 3, c = t.tri[k + 2] * 3;
      const p = t.positions;
      const ax = p[a], ay = p[a + 1], az = p[a + 2];
      const e1x = p[b] - ax, e1y = p[b + 1] - ay, e1z = p[b + 2] - az;
      const e2x = p[c] - ax, e2y = p[c + 1] - ay, e2z = p[c + 2] - az;
      const px = dir.y * e2z - dir.z * e2y, py = dir.z * e2x - dir.x * e2z, pz = dir.x * e2y - dir.y * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-9) continue;
      const inv = 1 / det;
      const tx = origin.x - ax, ty = origin.y - ay, tz = origin.z - az;
      const u = (tx * px + ty * py + tz * pz) * inv;
      if (u < 0 || u > 1) continue;
      const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
      const vv = (dir.x * qx + dir.y * qy + dir.z * qz) * inv;
      if (vv < 0 || u + vv > 1) continue;
      const dist = (e2x * qx + e2y * qy + e2z * qz) * inv;
      if (dist <= 0) continue;
      if (!best || dist < best.dist) {
        // geometric normal, oriented along e1 x e2
        const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
        const len = Math.hypot(nx, ny, nz) || 1;
        const facing = (nx * dir.x + ny * dir.y + nz * dir.z) / len; // >0: we look at the back side
        best = { dist, facing, cap: t.capTri(k / 3), mesh: t.name };
      }
    }
  }
  return best;
}

const body = await load(BODY);
const cam = new THREE.Object3D();
const weapon = makeWeapon();
cam.add(weapon);
const arms = new SkinViewArms(body, { isolateWeights: true, capCut: !SHELL });
cam.add(arms.group);
cam.updateMatrixWorld(true);
const targets = rifleTargets({});
for (let i = 0; i < 40; i++) arms.update(weapon, targets, 1 / 60);
cam.updateMatrixWorld(true);
arms.model.updateMatrixWorld(true);

// original (uncapped) vertex counts, to tell our fan centres from the body's own vertices
const origCount = new Map();
{
  const plain = new SkinViewArms(await load(BODY), { isolateWeights: true, capCut: false });
  plain.model.traverse(o => { if (o.isSkinnedMesh) origCount.set(o.name, o.geometry.attributes.position.count); });
}

const tris = [];
arms.model.traverse((o) => {
  if (!o.isSkinnedMesh || !o.visible || !o.geometry?.index) return;
  const baked = bake(o, cam);
  const orig = origCount.get(o.name) ?? baked.count;
  const cap = (t) => {
    const start = t * 3;
    return baked.index[start] >= orig || baked.index[start + 1] >= orig || baked.index[start + 2] >= orig;
  };
  tris.push({ name: o.name, positions: baked.positions, tri: baked.index, capTri: cap });
});

// grid of rays over the bottom-left corner of the screen (the region the owner pointed at)
const tanV = Math.tan((FOV / 2) * Math.PI / 180), tanH = tanV * ASPECT;
const cols = 30, rows = 18;
const x0 = -1.0, x1 = -0.3, y0 = -0.92, y1 = -0.30;
const glyph = [];
const stats = { front: 0, back: 0, cap: 0, sleeve: 0, miss: 0 };
const dir = new THREE.Vector3(), origin = new THREE.Vector3(0, 0, 0);
for (let r = 0; r < rows; r++) {
  let line = '';
  for (let c = 0; c < cols; c++) {
    const nx = x0 + (x1 - x0) * (c + 0.5) / cols;
    const ny = y1 - (y1 - y0) * (r + 0.5) / rows; // top row = higher y
    dir.set(nx * tanH, ny * tanV, -1).normalize();
    const hit = cast(origin, dir, tris);
    if (!hit) { stats.miss++; line += ' '; continue; }
    const back = hit.facing > 0;
    if (back) stats.back++; else stats.front++;
    if (hit.cap) stats.cap++; else stats.sleeve++;
    line += back ? (hit.cap ? 'C' : '#') : (hit.cap ? 'c' : '.');
  }
  glyph.push(line);
}
void glyph;
console.log(JSON.stringify({
  body: BODY,
  variant: SHELL ? 'armshell (open, double sided)' : 'capped (shipped default)',
  caps: arms.caps ?? 0,
  region: { ndcX: [x0, x1], ndcY: [y0, y1], cols, rows },
  hits: stats,
  backFaceShare: +(stats.back / Math.max(1, stats.back + stats.front)).toFixed(3),
  map: glyph, // '#' back face sleeve, 'C' back face cap, '.' front sleeve, 'c' front cap
}, null, 1));
