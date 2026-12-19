import test from 'node:test';
import assert from 'node:assert/strict';
import {Weapon} from '../src/player/Weapon.js';

const neutral = {px:0,py:0,pz:0,rx:0,ry:0,rz:0};
function pose(t,shells,slot='shotgun') {
  const anim={...neutral};
  Weapon.prototype.reloadPose.call({current:{reloadBeat:{shells}}},t,anim,slot);
  return anim;
}

test('shotgun port lifts during each insertion and returns to neutral without affecting magazine reloads',()=>{
  for(const shells of [1,2,5,8]) {
    assert.deepEqual(pose(0,shells),neutral);
    assert.deepEqual(pose(1,shells),neutral);
    for(let i=0;i<shells;i++) {
      const peak=pose(.14+.66*(i+.5)/shells,shells);
      assert.ok(peak.py>.05 && peak.py<.07);
      assert.ok(peak.px<-.05 && peak.rx<.10);
    }
  }
  assert.equal(pose(.47,1,'rifle').py,-.13);
});
