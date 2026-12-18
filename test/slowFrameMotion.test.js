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
