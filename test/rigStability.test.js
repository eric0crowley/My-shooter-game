import test from 'node:test';
import assert from 'node:assert/strict';
import { OwnRigPuppet } from '../src/characters/OwnRig.js';
import { loadWithoutImages } from '../test-support/glb-helper.js';
const root = 'public/assets/characters/';
const packs = new Map();
for (const id of ['soldier','immortal','heavy','sniper','trooper','kaveh','mutant','screamer','spitter','tank','walker']) {
  test(`${id}: frozen mixer cannot accumulate procedural pose`, async () => {
    const pack = ['soldier','heavy','sniper','trooper','kaveh'].includes(id) ? 'soldier' : 'immortal';
    if (!packs.has(pack)) {
      const {animations} = await loadWithoutImages(`${root}${pack}/clips-core.glb`);
      packs.set(pack, new Map(animations.map(c => [c.name,c])));
    }
    const {scene} = await loadWithoutImages(`${root}${id}/model.glb`);
    const rig = new OwnRigPuppet({item:{id}, scene, clips:packs.get(pack)});
    rig.play('idle');
    rig.update(.3);
    const hips = rig.hipsBone.position.clone();
    const spine = rig.model.getObjectByName('Spine');
    const rotation = spine.quaternion.clone();
    for (let i=0;i<60;i++) rig.update(0);
    assert.ok(hips.distanceTo(rig.hipsBone.position)<1e-6);
    assert.deepEqual(spine.quaternion.toArray(), rotation.toArray());
  });
}
