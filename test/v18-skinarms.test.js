import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { loadWithoutImages } from '../test-support/glb-helper.js';
import { SkinViewArms, handTargetsFrom } from '../src/player/SkinViewArms.js';
import { eyeInModelSpace, extendViewArms } from '../src/player/ViewArms.js';

const pub = (p) => new URL(`../public/${p}`, import.meta.url);
const VIEWS = [
  ['rifle', 'openstrike/weapons/carbine.glb', [.27, -.27, -.55], 1],
  ['pistol', 'third-party/dustline/view_deagle.glb', [.24, -.23, -.55], .68],
];
const elbow = (A) => {
  const a = new THREE.Vector3().setFromMatrixPosition(A.arm.matrixWorld), b = new THREE.Vector3().setFromMatrixPosition(A.fore.matrixWorld), c = new THREE.Vector3().setFromMatrixPosition(A.hand.matrixWorld);
  return THREE.MathUtils.radToDeg(a.sub(b).angleTo(c.sub(b)));
};

for (const [name, file] of [['immortal', 'assets/characters/immortal/model.glb'], ['ual soldier', 'third-party/ual-characters/soldier.glb']]) {
  test(`own-skin FP arms (${name}): arm-only mesh, both hands on the gun, natural elbows`, async () => {
    const cam = new THREE.PerspectiveCamera(); new THREE.Scene().add(cam); cam.updateMatrixWorld(true);
    const src = (await loadWithoutImages(pub(file))).scene;
    const arms = new SkinViewArms(src, {});
    assert.ok(arms.ok, 'rig detected');
    assert.ok(arms.tris > 500 && arms.tris < 10000, `arm triangles ${arms.tris}`);
    cam.add(arms.group);
    for (const [id, f, pos, sc] of VIEWS) {
      const m = (await loadWithoutImages(pub(f))).scene; m.scale.setScalar(sc); m.position.set(...pos);
      extendViewArms(m, eyeInModelSpace(m));
      const t = handTargetsFrom(m, eyeInModelSpace(m)); t.pistol = id === 'pistol';
      assert.ok(t.r && t.l, `${id}: hand targets for both sides`);
      cam.add(m); m.updateMatrixWorld(true);
      arms.stance = null; for (let i = 0; i < 30; i++) arms.update(m, t);
      const e = arms.reachError(m, t);
      assert.ok(e.r < .01 && e.l < .01, `${id}: wrists on target (${e.r}/${e.l})`);
      for (const s of ['r', 'l']) { const a = elbow(arms.rig.arms[s]); assert.ok(a > 55 && a < 160, `${id} ${s} elbow ${a.toFixed(0)}°`); }
      assert.ok(arms.stance.z < .1 && arms.stance.z > -.5, `${id}: shoulder depth ${arms.stance.z}`);
      cam.remove(m);
    }
    arms.dispose();
  });
}

test('SkinViewArms falls back (ok=false) for a model without a rig', () => {
  const arms = new SkinViewArms(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()), {});
  assert.equal(arms.ok, false);
});
