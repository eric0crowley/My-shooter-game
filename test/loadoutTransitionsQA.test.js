import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {Weapon, WEAPONS} from '../src/player/Weapon.js';
import {defaultLoadout} from '../src/progression/Loadout.js';
import {GUN_LADDER,tierLoadout} from '../src/modes/GunGame.js';

function makeWeapon(){
 const w=Object.create(Weapon.prototype);
 Object.assign(w,{weapons:WEAPONS.map(x=>({...x,ammo:x.mag,cooldown:0,reloading:false,reloadRemaining:0})),index:0,view:new THREE.Group(),camera:new THREE.PerspectiveCamera(),baseFov:75,builds:{carbine:{ammo:'extmag'}},cc0Models:new Map(),cc0Loading:new Map(),loadCC0Model:async()=>{},buildViewModel:()=>{}});
 return w;
}
const models=(w)=>Object.fromEntries(Object.entries(w.loadout).map(([k,v])=>[k,v.model]));

test('selected loadout models and magazines survive reset, including gunsmith stats',()=>{
 const gun=makeWeapon(),saved=defaultLoadout();saved.pistol.model='makarov';saved.shotgun.model='classic';
 gun.setLoadout(saved);const expected=models(gun), mags=gun.weapons.map(w=>w.mag);
 for(const w of gun.weapons){w.ammo=0;w.cooldown=2;w.reloading=true;w.reloadRemaining=4;}
 gun.reset();assert.deepEqual(models(gun),expected);
 assert.deepEqual(gun.weapons.map(w=>w.ammo),mags);assert.equal(gun.lockedSlot,null);
 assert.ok(gun.weapons.every(w=>!w.reloading&&w.cooldown===0&&w.reloadRemaining===0));
});

test('gun game tiers lock their slot; restoring menu loadout after reset restores saved models and stats',()=>{
 const gun=makeWeapon(),saved=defaultLoadout();saved.pistol.model='makarov';saved.shotgun.model='classic';
 gun.setLoadout(saved);const expected=models(gun),mags=gun.weapons.map(w=>w.mag),savedCopy=structuredClone(saved);
 for(const tier of GUN_LADDER){
  assert.equal(gun.setGunGameTier(tierLoadout(saved,tier),tier.slot),true);
  assert.equal(gun.current.id,tier.slot);assert.equal(gun.loadout[tier.slot].model,tier.model);
  assert.equal(gun.current.ammo,gun.current.mag);assert.equal(gun.lockedSlot,gun.index);
 }
 assert.deepEqual(saved,savedCopy,'ladder must not mutate menu choice');
 gun.reset();gun.setLoadout(saved);
 assert.deepEqual(models(gun),expected);assert.deepEqual(gun.weapons.map(w=>w.mag),mags);
 assert.ok(gun.weapons.every(w=>w.ammo===w.mag));assert.equal(gun.lockedSlot,null);
});
