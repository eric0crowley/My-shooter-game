// v1.8.1 — regression guard for the "the player sees the inside of his own hand" bug.
//
// Measured cause: the isolated first-person arm mesh of the Sarbaz body is an OPEN shell (26 cut
// rims, 19 of them inside the 62°/20:9 frustum), so single-sided rendering shows the interior. The
// near plane is not the cause: the nearest arm vertex stays ~0.27 m from the eye and no on-screen
// vertex gets anywhere near the 1 cm viewmodel near plane. The fix keeps the geometry and draws the
// arms double-sided via cloned materials.
//
// The two tests below guard both halves of that statement:
//   1. gating — the shell really is open, so double-sided is *required*, not a preference. Flip the
//      arms back to FrontSide and this fails with the reason; cap the geometry and it goes quiet.
//   2. depth sanity — over a wide grip sweep no arm geometry that lands on screen comes within 2 cm
//      of the eye, so the fix cannot later be "explained away" by a near-plane story.
//
// Metric note (the old 0.022 m vs 0.31 m "mismatch"): distance-to-eye and depth are different
// numbers. `nearest` is |v| (0.27-0.37 m here); `depth` is -v.z, and the shoulder rim passes the eye
// *laterally* while staying 0.3 m away — legitimate, it is behind the camera or outside the
// frustum, and the near plane clips it exactly. A raw `v.z < -near` assertion on every vertex is
// therefore wrong: it fails on real poses that swing an elbow behind the eye.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

globalThis.self = globalThis; globalThis.window = globalThis;

const BODY = 'public/assets/characters/soldier/model.glb';
const NEAR_SAFE = 0.02; // 2 cm: anything *visible* closer than this would be a clipping risk
const SAFE_DIST = 0.05; // 5 cm: no part of the arm may sit nearer the eye than this
const FOV = 62;         // VIEWMODEL_FOV (src/player/ViewArms.js), vertical, degrees
const ASPECT = 20 / 9;  // the phone the bug was reported on
const TAN_V = Math.tan((FOV / 2) * Math.PI / 180);
const TAN_H = TAN_V * ASPECT;

const missing = () => !fs.existsSync(BODY);

/** true when the point projects outside the viewport (or sits behind the eye). */
function offScreen(v) {
  const d = -v.z;
  if (d <= 0) return true;                       // behind the eye: never rasterised
  return Math.abs(v.x) / d > TAN_H || Math.abs(v.y) / d > TAN_V;
}

/** Pose the arms through a grip sweep (extended, pulled in, high, low, either side). */
async function sweep(t, onlyMaterials = false) {
  const THREE = await import('three');
  const { load, makeWeapon, rifleTargets, armVertices } = await import('../tools/arm-near-probe.mjs');
  const { SkinViewArms } = await import('../src/player/SkinViewArms.js');
  const body = await load(BODY);
  const bodies = [];
  body.traverse(o => { if (o.isMesh) bodies.push(o); });
  const bodySides = bodies.map(o => [].concat(o.material).map(m => m.side));
  const bodyMats = bodies.flatMap(o => [].concat(o.material));

  const cam = new THREE.Object3D(); // the camera: src/main.js parents the weapon and the arms to it
  const weapon = makeWeapon();
  cam.add(weapon);
  const arms = new SkinViewArms(body, { isolateWeights: true });
  assert.ok(arms.ok, 'the operator body must yield usable arms');
  cam.add(arms.group);
  cam.updateMatrixWorld(true);

  const poses = [];
  for (const forward of [0, 0.1, 0.2, 0.3, 0.4, 0.5])
    for (const drop of [0.05, 0, -0.1, -0.2])
      for (const side of [-0.1, 0, 0.1]) poses.push({ forward, drop, side });

  let nearest = Infinity, visibleInsideNear = 0, behindEye = 0, worst = null;
  if (!onlyMaterials) for (const pose of poses) {
    const targets = rifleTargets(pose);
    for (let i = 0; i < 40; i++) arms.update(weapon, targets, 1 / 60); // settle the stance smoothing
    cam.updateMatrixWorld(true);
    for (const p of armVertices(arms, cam)) {
      const d = -p.z;
      nearest = Math.min(nearest, p.length());
      if (d <= 0) { behindEye++; continue; }
      if (d < NEAR_SAFE && !offScreen(p)) {
        visibleInsideNear++;
        if (!worst) worst = { pose, at: p.toArray().map(n => +n.toFixed(3)), depth: +d.toFixed(4) };
      }
    }
  }
  return { THREE, arms, bodies, bodySides, bodyMats, nearest, visibleInsideNear, behindEye, worst };
}

test('the shipped default caps every real cut of the arm shell (and leaves seams alone)', async (t) => {
  if (missing()) { t.skip(`${BODY} is not in this checkout (public/ is restored separately)`); return; }
  const THREE = await import('three');
  const { load } = await import('../tools/arm-near-probe.mjs');
  const { SkinViewArms } = await import('../src/player/SkinViewArms.js');
  const { boundaryLoops, classifyLoops } = await import('../src/player/MeshCaps.js');
  const body = await load(BODY);
  // src/main.js builds the arms with capCut unless ?armshell is set, so this is the shipped path.
  // It used to THROW inside the constructor (three r160 has no InterleavedBufferAttribute
  // .getComponent), main.js caught it and silently showed the stock arms instead.
  const arms = new SkinViewArms(body, { isolateWeights: true, capCut: true });
  assert.ok(arms.ok, 'the capped arm build must not throw');
  // The mesh has 25 index rims, but only 5 are real cuts: 20 are seams (every rim vertex duplicated at
  // the same position by the cloth's other wall). Capping a seam would add zero-area fans, so the
  // shipped build patches the 5 cuts and leaves the seams alone.
  let cuts = 0, seams = 0, tris = 0;
  arms.model.traverse((o) => {
    if (!o.isSkinnedMesh || !o.visible) return;
    tris += o.geometry.index.count / 3;
    const split = classifyLoops(o.geometry.attributes.position, boundaryLoops(o.geometry.index).loops, { index: o.geometry.index.array });
    cuts += split.cuts.length;
    seams += split.seams.length;
  });
  assert.equal(cuts, 0, 'no real cut may survive capping (an open cut is a window into the arm)');
  assert.ok(seams > 0, 'the arm cloth really does carry seams - the reason index holes overcount cuts');
  assert.ok(arms.caps >= 3 && arms.caps <= 8, `expected the few real cuts to be capped, got ${arms.caps}`);
  assert.ok(arms.capTris > 0 && arms.capTris < 400, `cap fans must stay small now, got ${arms.capTris}`);
  assert.ok(tris > 2192, 'the capped geometry keeps the original triangles and adds fans');
  void THREE;
});

test('an open first-person arm shell must be drawn double-sided', async (t) => {
  if (missing()) { t.skip(`${BODY} is not in this checkout (public/ is restored separately)`); return; }
  const { THREE, arms, bodies, bodySides, bodyMats } = await sweep(t, true);
  const { boundaryLoops, classifyLoops } = await import('../src/player/MeshCaps.js');

  let openLoops = 0, armMeshes = 0, armMaterials = 0, cloned = 0;
  arms.model.traverse((o) => {
    if (!o.isSkinnedMesh || !o.visible) return;
    armMeshes++;
    if (o.geometry?.index) openLoops += boundaryLoops(o.geometry.index).loops.length; // accepts the attribute or its array
    for (const m of [].concat(o.material)) {
      armMaterials++;
      if (bodyMats.includes(m)) continue; // must be a clone; the body keeps its own material
      cloned++;
      assert.equal(m.side, THREE.DoubleSide, 'an open shell must be drawn from both sides');
    }
  });
  assert.ok(armMeshes > 0 && armMaterials > 0, 'the operator body must yield arm meshes');
  assert.ok(openLoops > 0, 'the arm mesh is not open any more — if you capped it, this guard can relax');
  assert.equal(cloned, armMaterials, 'every arm material must be a clone, not the body material');
  const stillFront = bodies.every((o, i) => [].concat(o.material).map(m => m.side).every((s, k) => s === bodySides[i][k]));
  assert.ok(stillFront, 'third-person body materials were not modified');
});

test('no on-screen arm geometry ever reaches the near plane', async (t) => {
  if (missing()) { t.skip(`${BODY} is not in this checkout (public/ is restored separately)`); return; }
  const { nearest, visibleInsideNear, behindEye, worst } = await sweep(t);
  assert.equal(visibleInsideNear, 0,
    `arm geometry visible inside ${NEAR_SAFE} m of the eye: ${JSON.stringify(worst)}`);
  assert.ok(nearest >= SAFE_DIST, `nearest arm vertex ${nearest.toFixed(3)} m from the eye (want >= ${SAFE_DIST})`);
  assert.ok(behindEye > 0, 'sanity: the sweep must reach poses with the shoulder rim behind the eye');
});
