import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { updatePickups, resetPickups } from '../src/world/Pickups.js';
import { Player } from '../src/player/Player.js';
import { Weapon } from '../src/player/Weapon.js';

function setup(type) {
  const mesh=new THREE.Group(); mesh.position.set(0,.95,0);
  const pickup={type,mesh,active:true,baseY:.95,phase:0,respawnRemaining:0,bobTime:0};
  const player={camera:{position:new THREE.Vector3()},health:100,maxHealth:100};
  const gun=Object.create(Weapon.prototype);
  gun.weapons=[{ammo:30,mag:30,reloading:false,reloadRemaining:0}, {ammo:12,mag:12,reloading:false,reloadRemaining:0}];
  return {pickup,player,gun};
}
test('full magazines do not waste ammo pickup, refill cancels a pending reload',()=>{
  const {pickup,player,gun}=setup('ammo');updatePickups([pickup],player,gun,.1);assert.equal(pickup.active,true);
  gun.weapons[1].ammo=2;gun.weapons[1].reloading=true;gun.weapons[1].reloadRemaining=.8;
  updatePickups([pickup],player,gun,.1);assert.equal(gun.weapons[1].ammo,12);
  assert.equal(gun.weapons[1].reloading,false);assert.equal(gun.weapons[1].reloadRemaining,0);assert.equal(pickup.active,false);
});
test('pickup respawns only as simulation updates and reset restores visibility',()=>{
  const {pickup,player,gun}=setup('ammo');gun.weapons[0].ammo=1;updatePickups([pickup],player,gun,.1);
  updatePickups([pickup],player,gun,11.9);assert.equal(pickup.active,false);
  updatePickups([pickup],player,gun,.11);assert.equal(pickup.active,true);
  pickup.active=false;pickup.mesh.visible=false;resetPickups([pickup]);
  assert.equal(pickup.active,true);assert.equal(pickup.mesh.visible,true);assert.equal(pickup.respawnRemaining,0);
});
test('disabled arena pickups ignore active flags and keep meshes hidden',()=>{
  const {pickup,player,gun}=setup('ammo');gun.weapons[0].ammo=1;
  updatePickups([pickup],player,gun,.1,()=>{},null,null,{enabled:false});
  assert.equal(pickup.active,false);assert.equal(pickup.mesh.visible,false);assert.equal(gun.weapons[0].ammo,1);
  resetPickups([pickup],{enabled:false});
  assert.equal(pickup.active,false);assert.equal(pickup.mesh.visible,false);
});
test('player reset restores grounded jump state',()=>{
  const p=new Player(new THREE.PerspectiveCamera(),[],new THREE.Vector3());p.onGround=false;p.reset(new THREE.Vector3());
  p.update(.016,{jump:true},100);assert.equal(p.onGround,false);assert.ok(p.vel.y>0);
});
