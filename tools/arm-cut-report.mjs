// Where are the arm's cuts, exactly? (Tester's point 1: do not assume they are all at the wrist.)
//
// Isolation keeps the triangles skinned to the arm chain, so every rim sits where the weight mask ends.
// This probe lists each real cut of the shipped arm mesh in camera space (metres, eye at the origin,
// looking down -Z) together with the bone its vertices are closest to, so the location is measured and
// not assumed.
//
//   node tools/arm-cut-report.mjs [arm|forearm]
import * as THREE from 'three';
import { load, makeWeapon, rifleTargets } from './arm-near-probe.mjs';
import { SkinViewArms } from '../src/player/SkinViewArms.js';
import { boundaryLoops, classifyLoops } from '../src/player/MeshCaps.js';

globalThis.self = globalThis; globalThis.window = globalThis;
const BODY = 'public/assets/characters/soldier/model.glb';
const isolation = process.argv[2] || 'arm';

const body = await load(BODY);
const cam = new THREE.Object3D();
const weapon = makeWeapon();
cam.add(weapon);
const arms = new SkinViewArms(body, { isolateWeights: true, capCut: false, isolation });
cam.add(arms.group);
cam.updateMatrixWorld(true);
const targets = rifleTargets({});
for (let i = 0; i < 40; i++) arms.update(weapon, targets, 1 / 60);
cam.updateMatrixWorld(true); arms.model.updateMatrixWorld(true);

// bones to name the cut by
const bones = [];
arms.model.traverse((o) => { if (o.isBone) bones.push(o); });
const named = bones.filter((b) => /(UpperArm|ForeArm|Hand|Shoulder|Spine|Clavicle)/i.test(b.name));
const bonePos = named.map((b) => ({ name: b.name, p: new THREE.Vector3().setFromMatrixPosition(b.matrixWorld) }));

let meshIndex = 0;
arms.model.traverse((o) => {
  if (!o.isSkinnedMesh || !o.visible || !o.geometry?.index) return;
  const pos = o.geometry.attributes.position, index = o.geometry.index.array;
  const loops = boundaryLoops(o.geometry.index).loops;
  const { cuts, seams } = classifyLoops(pos, loops, { index });
  console.log(`\nmesh "${o.name}" #${meshIndex++}: ${loops.length} rims = ${seams.length} seams + ${cuts.length} cuts`);
  const a = new THREE.Vector3(), c = new THREE.Vector3();
  cuts.forEach((loop, i) => {
    c.set(0, 0, 0);
    for (const v of loop) { a.fromBufferAttribute(pos, v); o.applyBoneTransform(v, a); o.localToWorld(a); cam.worldToLocal(a); c.add(a); }
    c.divideScalar(loop.length);
    let best = null;
    for (const b of bonePos) {
      const d = c.distanceTo(cam.worldToLocal(b.p.clone()));
      if (!best || d < best.d) best = { name: b.name, d };
    }
    // rim radius: how wide the opening is
    let rad = 0;
    for (const v of loop) {
      a.fromBufferAttribute(pos, v); o.applyBoneTransform(v, a); o.localToWorld(a); cam.worldToLocal(a);
      rad = Math.max(rad, a.distanceTo(c));
    }
    console.log(`  cut ${i + 1}: ${loop.length} rim verts, radius ${(rad * 100).toFixed(1)} cm, `
      + `centre (${c.x.toFixed(3)}, ${c.y.toFixed(3)}, ${c.z.toFixed(3)}) m, nearest bone ${best.name} @ ${(best.d * 100).toFixed(1)} cm`);
  });
});
