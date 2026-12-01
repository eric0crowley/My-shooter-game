// Does the cut rim ever face the eye? A pose sweep instead of a camera sweep.
//
// The viewmodel arms are parented to the camera, so rotating the camera changes NOTHING about how the
// arm looks relative to the frame (tester's point 2 - correct). What actually varies is the arm pose:
// weapon offset/yaw, hand targets (recoil push, side sway, drop), ADS, and the viewmodel FOV. This
// probe walks those states, and for every cut rim of the shipped mesh reports whether the opening
// faces the eye and sits inside the frame - the frames where an uncapped shell is see-through.
//
//   node tools/arm-angle-sweep.mjs [arm|forearm]
import * as THREE from 'three';
import { load, makeWeapon, rifleTargets } from './arm-near-probe.mjs';
import { SkinViewArms } from '../src/player/SkinViewArms.js';
import { boundaryLoops, classifyLoops } from '../src/player/MeshCaps.js';

globalThis.self = globalThis; globalThis.window = globalThis;
const BODY = 'public/assets/characters/soldier/model.glb';
const isolation = process.argv[2] || 'arm';
const ASPECT = 20 / 9;

// pose grid: weapon placement x hand targets x FOV
const WEAPONS = [
  { name: 'hip', offset: new THREE.Vector3(0.09, -0.10, -0.34), yaw: 0, ads: false },
  { name: 'ads', offset: new THREE.Vector3(0.0, -0.045, -0.26), yaw: 0, ads: true },
  { name: 'ads-yaw', offset: new THREE.Vector3(0.02, -0.05, -0.28), yaw: 0.12, ads: true },
  { name: 'sprint', offset: new THREE.Vector3(0.12, -0.16, -0.30), yaw: -0.35, ads: false },
  { name: 'low', offset: new THREE.Vector3(0.10, -0.20, -0.28), yaw: 0.25, ads: false },
];
const TARGETS = [
  { name: 'rest', opts: {} },
  { name: 'recoil', opts: { forward: 0.06, drop: 0.02 } },
  { name: 'recoil-max', opts: { forward: 0.12, drop: 0.04 } },
  { name: 'sway-l', opts: { side: -0.04, forward: 0.02 } },
  { name: 'sway-r', opts: { side: 0.04, forward: 0.02 } },
];
const FOVS = [55, 60, 65, 70];

const poses = [];
for (const w of WEAPONS) for (const t of TARGETS) for (const fov of FOVS) poses.push({ w, t, fov });

let cutCount = 0, seamCount = 0, riskPairs = 0, posesWithRisk = 0, worst = null, totalPairs = 0;
const perCut = new Map();
const eye = new THREE.Vector3(), a = new THREE.Vector3();

for (const pose of poses) {
  const body = await load(BODY);
  const cam = new THREE.Object3D();
  const weapon = makeWeapon(pose.w.offset, pose.w.yaw);
  cam.add(weapon);
  const arms = new SkinViewArms(body, { isolateWeights: true, capCut: false, isolation });
  cam.add(arms.group);
  cam.updateMatrixWorld(true);
  const targets = rifleTargets(pose.t.opts);
  for (let i = 0; i < 20; i++) arms.update(weapon, targets, 1 / 60);
  cam.updateMatrixWorld(true); arms.model.updateMatrixWorld(true);

  const tanV = Math.tan((pose.fov / 2) * Math.PI / 180), tanH = tanV * ASPECT;
  cutCount = 0; seamCount = 0;
  arms.model.traverse((o) => {
    if (!o.isSkinnedMesh || !o.visible || !o.geometry?.index) return;
    const pos = o.geometry.attributes.position, index = o.geometry.index.array;
    const loops = boundaryLoops(o.geometry.index).loops;
    const { cuts, seams } = classifyLoops(pos, loops, { index });
    cutCount += cuts.length; seamCount += seams.length;
    // triangle normals per rim: use the fan the capper would build (Newell normal of the rim), its
    // sign tells us whether the opening looks at the eye.
    for (const [ci, loop] of cuts.entries()) {
      const c = new THREE.Vector3(), n = new THREE.Vector3();
      const pts = loop.map((v) => {
        a.fromBufferAttribute(pos, v); o.applyBoneTransform(v, a); o.localToWorld(a); cam.worldToLocal(a);
        c.add(a); return a.clone();
      });
      c.divideScalar(pts.length);
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i], q = pts[(i + 1) % pts.length];
        n.x += (p.y - q.y) * (p.z + q.z);
        n.y += (p.z - q.z) * (p.x + q.x);
        n.z += (p.x - q.x) * (p.y + q.y);
      }
      if (n.lengthSq() === 0) continue;
      n.normalize();
      // facing the eye: the Newell normal of an opening built from a cap fan points out of the sleeve;
      // either sign matters for us, so take the one that points toward the origin (the eye).
      const toEye = eye.clone().sub(c);
      const facesEye = Math.abs(n.dot(toEye.normalize())) > 0.5;
      // in frame: rim points project inside the frustum (at least half of them)
      let inFrame = 0;
      for (const p of pts) {
        const z = -p.z;
        if (z <= 0.01) continue;
        if (Math.abs(p.x) <= tanH * z && Math.abs(p.y) <= tanV * z) inFrame++;
      }
      const onScreen = inFrame >= Math.ceil(pts.length / 2);
      totalPairs++;
      if (facesEye && onScreen) {
        riskPairs++;
        const key = `${o.name}#${ci}`;
        perCut.set(key, (perCut.get(key) || 0) + 1);
        if (!worst || c.z < worst.z) worst = { z: c.z, pose: `${pose.w.name}/${pose.t.name}/fov${pose.fov}`, cut: key, faces: n.toArray().map(v => +v.toFixed(2)) };
      }
    }
  });
  const anyRisk = [...perCut.values()].length > 0;
  void anyRisk;
}

const poseCount = poses.length;
console.log(`isolation "${isolation}": ${poseCount} poses x ${cutCount} cuts + ${seamCount} seams`);
console.log(`cut rims that face the eye AND sit in frame: ${riskPairs} of ${totalPairs} (pose,cut) pairs, in ${new Set([...perCut.keys()]).size} distinct cuts`);
for (const [k, v] of [...perCut.entries()].sort((x, y) => y[1] - x[1])) console.log(`  ${k}: ${v} poses of ${poseCount}`);
if (worst) console.log(`closest risk: cut ${worst.cut} in pose ${worst.pose} at z = ${worst.z.toFixed(3)} m (cap normal ${worst.faces})`);
console.log('note: with capCut on, every one of those openings is sealed by a fan, so no sight line can pass; the');
console.log('      number above is how often a cap disc (instead of a window) would be on screen.');
