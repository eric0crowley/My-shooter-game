import test from 'node:test';
import assert from 'node:assert/strict';
import { DamageFlinchController } from '../src/player/GunplayJuice.js';
import { WeaponMotionLayer } from '../src/player/WeaponMotionLayer.js';
for (const fps of [20, 24, 30, 60, 120]) {
  test(`view returns to rest after impact and turn at ${fps} fps`, () => {
    const f = new DamageFlinchController(), m = new WeaponMotionLayer();
    f.trigger(45, .8);
    m.onLand(12);
    for (let i=0; i<fps*2; i++) {
      m.update(1/fps, { weapon:{aimBlend:1}, yaw:i ? .5 : 0, pitch:i ? .25 : 0 });
      f.update(1/fps);
      assert.ok(Math.hypot(m.swayX, m.swayY, m.dip)<.05);
    }
    assert.ok(Math.hypot(...Object.values(f.out), m.swayX, m.swayY, m.dip)<.00001);
  });
}

test('uniform turn and landing produce the same pose at 100ms across render rates', () => {
  const poses = [20,30,60,90,120].map(fps => {
    const layer = new WeaponMotionLayer();
    const weapon = {aimBlend:.25};
    layer.update(1/fps,{weapon});
    layer.onLand(12);
    for(let i=1;i<=fps/10;i++) layer.update(1/fps,{weapon,yaw:i/fps,pitch:-.4*i/fps});
    return [layer.swayX,layer.swayY,layer.dip,layer.dipV];
  });
  for(const pose of poses) pose.forEach((v,i)=>assert.ok(Math.abs(v-poses[0][i])<1e-10));
});

test('footstep offset fades after stopping, jumping or switching to reduced motion',()=>{
  for(const stop of [{moveSpeed:0},{onGround:false},{reduceMotion:true}]){
    const layer = new WeaponMotionLayer();
    const motion = {weapon:{},moveSpeed:5};
    for(let i=0;i<30;i++) layer.update(1/60,motion);
    assert.ok(layer.walkWeight>.99);
    for(let i=0;i<60;i++) layer.update(1/60,{...motion,...stop});
    assert.ok(layer.walkWeight<1e-6);
    layer.reset();
    assert.equal(layer.walkWeight,0);
  }
});
