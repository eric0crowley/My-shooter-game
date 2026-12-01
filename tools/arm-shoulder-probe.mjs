// Diagnostic: how far does the shoulder cut sit in FRONT of the eye, and what does moving it back cost?
//
// The first-person arm is the operator's own arm, so it carries the shoulder cut. A tester noticed the
// cut is inside the frame (unlike a dedicated view model, which shows hand + forearm only). This probe
// reports, per shoulder-depth floor: how many frame samples still land on our cap fans, and how far the
// wrists end up from the weapon's hand targets (IK error - a detached hand is not acceptable).
//
//   node tools/arm-shoulder-probe.mjs
import * as THREE from 'three';
import { load, makeWeapon, rifleTargets } from './arm-near-probe.mjs';
import { SkinViewArms } from '../src/player/SkinViewArms.js';
import { VIEWMODEL_FOV } from '../src/player/ViewArms.js';

globalThis.self = globalThis; globalThis.window = globalThis;
const ASPECT = 20 / 9, FOV = VIEWMODEL_FOV;
const tanV = Math.tan((FOV / 2) * Math.PI / 180), tanH = tanV * ASPECT;
const BODY = 'public/assets/characters/soldier/model.glb';

function bake(o, cam) {
  const pos = o.geometry.attributes.position, out = new Float32Array(pos.count * 3), v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i); o.applyBoneTransform(i, v); o.localToWorld(v); cam.worldToLocal(v);
    out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
  }
  return { positions: out, index: o.geometry.index.array, count: pos.count };
}

const rows = [];
for (const depth of [-0.5, -0.2, -0.05, 0, 0.05, 0.1]) {
  const body = await load(BODY);
  const cam = new THREE.Object3D();
  const weapon = makeWeapon();
  cam.add(weapon);
  const arms = new SkinViewArms(body, { isolateWeights: true, capCut: true, shoulderDepth: depth });
  cam.add(arms.group);
  cam.updateMatrixWorld(true);
  const targets = rifleTargets({});
  for (let i = 0; i < 40; i++) arms.update(weapon, targets, 1 / 60);
  cam.updateMatrixWorld(true); arms.model.updateMatrixWorld(true);

  // IK error: wrist bone world position vs the weapon-space hand target
  weapon.updateMatrixWorld(true);
  const T = { r: targets.r.wrist.clone().applyMatrix4(weapon.matrixWorld), l: targets.l.wrist.clone().applyMatrix4(weapon.matrixWorld) };
  const err = {};
  for (const s of ['r', 'l']) {
    const hand = arms.rig.arms[s].hand;
    const p = new THREE.Vector3().setFromMatrixPosition(hand.matrixWorld);
    err[s] = +p.distanceTo(T[s]).toFixed(3);
  }

  // frame samples: which hits are our cap fans?
  const meshes = [];
  arms.model.traverse(o => { if (o.isSkinnedMesh && o.visible && o.geometry?.index) meshes.push(o); });
  const originCount = meshes.map(o => o.geometry.attributes.position.count - (arms.capTris ? 0 : 0));
  const tris = meshes.map((o, mi) => {
    const b = bake(o, cam);
    const base = originCount[mi]; // fan centres are the appended vertices
    return { ...b, capTri: (t) => b.index[t * 3] >= base || b.index[t * 3 + 1] >= base || b.index[t * 3 + 2] >= base };
  });
  let capHits = 0, hits = 0, minDepth = 9;
  const dir = new THREE.Vector3(), o0 = new THREE.Vector3();
  const COLS = 40, ROWS = 22;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const nx = -1 + 2 * (c + 0.5) / COLS, ny = 1 - 2 * (r + 0.5) / ROWS;
    dir.set(nx * tanH, ny * tanV, -1).normalize();
    let best = null;
    for (const t of tris) {
      const p = t.positions, idx = t.index;
      for (let k = 0; k < idx.length; k += 3) {
        const a = idx[k] * 3, b2 = idx[k + 1] * 3, c2 = idx[k + 2] * 3;
        const e1x = p[b2] - p[a], e1y = p[b2 + 1] - p[a + 1], e1z = p[b2 + 2] - p[a + 2];
        const e2x = p[c2] - p[a], e2y = p[c2 + 1] - p[a + 1], e2z = p[c2 + 2] - p[a + 2];
        const px = dir.y * e2z - dir.z * e2y, py = dir.z * e2x - dir.x * e2z, pz = dir.x * e2y - dir.y * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-9) continue;
        const inv = 1 / det, tx = -p[a], ty = -p[a + 1], tz = -p[a + 2];
        const u = (tx * px + ty * py + tz * pz) * inv; if (u < 0 || u > 1) continue;
        const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
        const v = (dir.x * qx + dir.y * qy + dir.z * qz) * inv; if (v < 0 || u + v > 1) continue;
        const dist = (e2x * qx + e2y * qy + e2z * qz) * inv; if (dist <= 0) continue;
        if (!best || dist < best.dist) best = { dist, cap: t.capTri(k / 3) };
      }
    }
    if (!best) continue;
    hits++; minDepth = Math.min(minDepth, best.dist);
    if (best.cap) capHits++;
  }
  rows.push({ shoulderDepth: depth, stance: arms.stance && { phi: +arms.stance.phi.toFixed(3), z: +arms.stance.z.toFixed(3) }, ikErrorM: err, frameSamples: hits, capSamples: capHits, nearestHitM: +minDepth.toFixed(3) });
}
process.stdout.write(JSON.stringify({ body: BODY, fov: FOV, aspect: ASPECT, samplesPerPose: 40 * 22, rows }, null, 1) + '\n');
