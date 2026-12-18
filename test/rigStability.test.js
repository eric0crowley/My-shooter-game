import { Vector3 } from 'three';
import test from 'node:test';
import assert from 'node:assert/strict';
import { OwnRigPuppet } from '../src/characters/OwnRig.js';
import { loadWithoutImages } from '../test-support/glb-helper.js';
const root = 'public/assets/characters/';
const packs = new Map();
for (const id of ['soldier','immortal','heavy','sniper','trooper','kaveh','mutant','screamer','spitter','tank','walker']) {
  test(`${id}: frozen mixer cannot accumulate procedural pose`, async () => {
    const rig = await makeRig();
    rig.play('idle');
    rig.update(.3);
    const hips = rig.hipsBone.position.clone();
    const spine = rig.model.getObjectByName('Spine');
    const rotation = spine.quaternion.clone();
    for (let i=0;i<60;i++) rig.update(0);
    assert.ok(hips.distanceTo(rig.hipsBone.position)<1e-6);
    assert.deepEqual(spine.quaternion.toArray(), rotation.toArray());
  });
  async function makeRig() {
    const pack = ['soldier','heavy','sniper','trooper','kaveh'].includes(id) ? 'soldier' : 'immortal';
    if (!packs.has(pack)) {
      const {animations} = await loadWithoutImages(`${root}${pack}/clips-core.glb`);
      packs.set(pack, new Map(animations.map(c => [c.name,c])));
    }
    const {scene} = await loadWithoutImages(`${root}${id}/model.glb`);
    return new OwnRigPuppet({item:{id}, scene, clips:packs.get(pack)});
  }
  test(`${id}: ground contact across idle, jog, sprint and recovery`, async () => {
    const rig = await makeRig();
    const feet = ['LeftFoot','RightFoot'].map(name=>rig.model.getObjectByName(name));
    const v = new Vector3();
    const ankle = () => Math.min(...feet.map(f=>f.getWorldPosition(v).y));
    const bind = ankle();
    for (const key of ['idle','move','sprint','idle']) {
      assert.ok(rig.play(key));
      let peak = -Infinity;
      for (let i=0;i<120;i++) {
        rig.update(1/60);
        const delta = ankle()-bind;
        assert.ok(delta >= -.02, `${id} ${key} ankle displacement ${delta}`);
        peak = Math.max(peak,delta);
      }
      if (key==='sprint') assert.ok(peak>.08, 'running retains airborne phase');
    }
  });
}
