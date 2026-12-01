// v1.8.1 — regression guard for the "the player sees the inside of his own hand" bug.
//
// It is not a near-plane clip: measured on the real Sarbaz body the nearest arm vertex stays
// ~0.31 m from the eye (viewmodel near plane is 0.01 m). The cause is that the isolated arm mesh
// is an open shell (26 cut rims, 19 inside the 62°/20:9 frustum), so single-sided rendering shows
// the interior. The fix keeps the geometry and draws the arm double-sided; these tests keep both
// halves honest: the arms must never creep into the near plane, and the double-sided material must
// stay on the arm clones only (the third-person body must keep its own look).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

globalThis.self = globalThis; globalThis.window = globalThis;

const BODY = 'public/assets/characters/soldier/model.glb';
const NEAR = 0.01;   // viewCamera near plane (src/main.js)
const SAFE = 0.05;   // 5 cm of clearance between the eye and any arm vertex

test('first-person arms stay out of the near plane and are drawn double-sided', { timeout: 120000 }, async (t) => {
  if (!fs.existsSync(BODY)) { t.skip(`${BODY} is not in this checkout (public/ is restored separately)`); return; }
  const THREE = await import('three');
  const { load, makeWeapon, rifleTargets } = await import('../tools/arm-near-probe.mjs');
  const { SkinViewArms } = await import('../src/player/SkinViewArms.js');

  const body = await load(BODY);
  const bodies = [];
  body.traverse(o => { if (o.isMesh) bodies.push(o); });
  const bodySides = bodies.map(o => [].concat(o.material).map(m => m.side));

  const cam = new THREE.Object3D();
  const weapon = makeWeapon();
  cam.add(weapon);
  const arms = new SkinViewArms(body, { isolateWeights: true });
  assert.ok(arms.ok, 'the operator body must yield usable arms');
  cam.add(arms.group);
  cam.updateMatrixWorld(true);

  // pose the arms over a range of grip distances / heights, then measure the skinned vertices
  const v = new THREE.Vector3();
  let minDistance = Infinity, minDepth = Infinity;
  for (const forward of [0, 0.05, 0.1, 0.15, 0.2]) {
    for (const drop of [0, -0.05]) {
      const targets = rifleTargets({ forward, drop });
      for (let i = 0; i < 30; i++) arms.update(weapon, targets, 1 / 60);
      cam.updateMatrixWorld(true);
      arms.model.updateMatrixWorld(true);
      arms.model.traverse((o) => {
        if (!o.isSkinnedMesh || !o.visible || !o.geometry?.index) return;
        const pos = o.geometry.attributes.position, idx = o.geometry.index.array;
        const seen = new Set();
        for (let i = 0; i < idx.length; i++) {
          const k = idx[i];
          if (seen.has(k)) continue;
          seen.add(k);
          v.fromBufferAttribute(pos, k);
          o.applyBoneTransform(k, v);
          o.localToWorld(v);
          cam.worldToLocal(v);
          assert.ok(v.z < -NEAR, `arm vertex at z=${v.z.toFixed(3)} would be clipped by the near plane`);
          minDepth = Math.min(minDepth, -v.z);
          minDistance = Math.min(minDistance, v.length());
        }
      });
    }
  }
  assert.ok(minDistance >= SAFE, `nearest arm vertex ${minDistance.toFixed(3)} m from the eye (want >= ${SAFE})`);
  assert.ok(minDepth >= 2 * NEAR, `closest arm depth ${minDepth.toFixed(3)} m (near plane is ${NEAR})`);

  // material policy: arms double-sided, body untouched
  let armMeshes = 0, armMaterials = 0;
  arms.model.traverse((o) => {
    if (!o.isSkinnedMesh || !o.visible) return;
    armMeshes++;
    for (const m of [].concat(o.material)) {
      armMaterials++;
      assert.equal(m.side, THREE.DoubleSide, 'an open shell must be drawn from both sides');
    }
  });
  assert.ok(armMeshes > 0 && armMaterials > 0);
  const stillFront = bodies.every((o, i) => [].concat(o.material).map(m => m.side).every((s, k) => s === bodySides[i][k]));
  assert.ok(stillFront, 'third-person body materials were not modified');
});
