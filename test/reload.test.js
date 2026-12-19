import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Weapon } from '../src/player/Weapon.js';

function makeWeapon() {
  const weapon = Object.create(Weapon.prototype);
  Object.assign(weapon, { weapons: [
    {id:'rifle', color:0x333333, ammo:5, mag:30, reload:1.4, cooldown:0.4, reloading:false, reloadRemaining:0},
    {id:'pistol', color:0x333333, ammo:4, mag:12, reload:1.1, cooldown:0, reloading:false, reloadRemaining:0}
  ], index:0, triggerDown:false, firedThisPress:false, onReload:null, view:new THREE.Group(),
  flashTime:0, flash:{intensity:0}, recoveredModels:new Map(), openStrikeModels:new Map(), dustlineModels:new Map() });
  return weapon;
}
test('reload only progresses on game updates and completes after switching', () => {
  const gun=makeWeapon(); gun.startReload(); assert.equal(gun.ammo,5);
  gun.update(.5); assert.equal(gun.current.reloading,true); assert.equal(gun.ammo,5);
  gun.switchTo(1); gun.update(1); assert.equal(gun.weapons[0].ammo,30);
  assert.equal(gun.weapons[0].reloading,false); assert.equal(gun.weapons[0].cooldown,0);
});
test('reset clears incomplete reloads and restores ammo', () => {
  const gun=makeWeapon(); gun.startReload(); gun.update(.2); gun.reset();
  assert.equal(gun.ammo,30); assert.equal(gun.reloading,false); assert.equal(gun.current.reloadRemaining,0);
});

test('a quick trigger tap fires even when there is no frame between press and release', () => {
  const gun=makeWeapon(); let shots=0;
  gun.current.cooldown=0;
  gun.fire=() => { shots++; gun.current.ammo--; gun.current.cooldown=0.1; };
  gun.setTrigger(true); gun.setTrigger(false);
  assert.equal(shots,1); assert.equal(gun.ammo,4);
  gun.setTrigger(true); gun.setTrigger(false); assert.equal(shots,1);
  gun.update(0.1); gun.setTrigger(true); gun.setTrigger(false); assert.equal(shots,2);
});

for (const hz of [30,60,90,120]) test(`draw buffers repeated taps without early reload cues at ${hz}Hz`,()=>{
  const gun=makeWeapon(); let cues=0;
  gun.drawRemaining=.317; gun.onReload=()=>cues++;
  gun.startReload(); gun.startReload();
  const frames=Math.ceil(.317*hz);
  for(let i=1;i<frames;i++)gun.update(1/hz);
  assert.equal(cues,0); assert.equal(gun.current.reloading,false);
  gun.update(1/hz);
  assert.equal(cues,1);
  assert.ok(Math.abs(gun.current.reloadRemaining-(1.4+.317-frames/hz))<1e-8);
});

test('disarm and rearm between frames cancels a buffered reload',()=>{
  const gun=makeWeapon(); gun.drawRemaining=.1;
  gun.startReload(); gun.setUnarmed(true); gun.setUnarmed(false);
  gun.update(.2);
  assert.equal(gun.reloading,false);
});
