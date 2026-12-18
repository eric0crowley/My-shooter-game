import test from 'node:test';
import assert from 'node:assert/strict';
import { Weapon, WEAPONS } from '../src/player/Weapon.js';
import { cycleWeapon } from '../src/player/CycleWeapon.js';
function inventory(slots) {
  return Object.assign(Object.create(Weapon.prototype), {
    weapons:WEAPONS.map(w=>({...w})), index:0, allowedSlots:slots, builds:0,
    buildViewModel(){this.builds++;},
  });
}
test('BR: each nonempty slot reachable in both directions for every inventory', () => {
  for(let mask=0;mask<2**WEAPONS.length;mask++) {
    const ids=WEAPONS.filter((_,i)=>mask & (1<<i)).map(w=>w.id);
    const gun=inventory(new Set(ids));
    gun.index=Math.max(0,WEAPONS.findIndex(w=>w.id===ids[0]));
    if(ids.length<2) {
      cycleWeapon(gun); cycleWeapon(gun,-1);
      assert.equal(gun.builds,0);
      continue;
    }
    for(const id of ids.slice(1).concat(ids[0])) { cycleWeapon(gun); assert.equal(gun.current.id,id); }
    for(const id of ids.slice().reverse()) { cycleWeapon(gun,-1); assert.equal(gun.current.id,id); }
    assert.equal(gun.builds,2*ids.length);
  }
});
test('ordinary wrap and Gun Game lock stay intact', () => {
  const gun=inventory(null);
  cycleWeapon(gun,-1); assert.equal(gun.index,WEAPONS.length-1);
  cycleWeapon(gun); assert.equal(gun.index,0);
  gun.lockedSlot=0;
  cycleWeapon(gun); cycleWeapon(gun,-1); assert.equal(gun.index,0);
});
