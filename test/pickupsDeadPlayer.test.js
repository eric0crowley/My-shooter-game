import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { updatePickups } from '../src/world/Pickups.js';

function fixture() {
  const mesh = new THREE.Group(); mesh.position.set(0, .95, 0);
  const pickup = { type:'ammo', mesh, active:true, baseY:.95, phase:0, respawnRemaining:0, bobTime:0 };
  const player = { alive:false, camera:{position:new THREE.Vector3(0,1.7,0)} };
  const gun = { weapons:[{ammo:5,mag:30}], refill() { this.weapons[0].ammo=30; } };
  const grenades = { count:0, max:2, add(n) {this.count+=n;} };
  return { pickup, player, gun, grenades };
}

test('dead player cannot consume an ammo crate during respawn or S&D spectating', () => {
  const {pickup,player,gun,grenades}=fixture(); let events=0;
  updatePickups([pickup],player,gun,.1,()=>{},grenades,()=>events++);
  assert.equal(pickup.active,true); assert.equal(pickup.mesh.visible,true);
  assert.equal(gun.weapons[0].ammo,5); assert.equal(grenades.count,0); assert.equal(events,0);
  player.alive=true;
  updatePickups([pickup],player,gun,.1,()=>{},grenades,()=>events++);
  assert.equal(pickup.active,false); assert.equal(gun.weapons[0].ammo,30); assert.equal(grenades.count,1); assert.equal(events,1);
});

test('crate respawn timer advances while the player is dead, without auto-consuming it', () => {
  const {pickup,player,gun,grenades}=fixture(); pickup.active=false; pickup.mesh.visible=false; pickup.respawnRemaining=.2;
  updatePickups([pickup],player,gun,.1,()=>{},grenades);
  assert.ok(Math.abs(pickup.respawnRemaining-.1)<1e-9); assert.equal(pickup.active,false);
  updatePickups([pickup],player,gun,.1,()=>{},grenades);
  assert.equal(pickup.active,true); assert.equal(pickup.mesh.visible,true);
  updatePickups([pickup],player,gun,.1,()=>{},grenades);
  assert.equal(pickup.active,true); assert.equal(gun.weapons[0].ammo,5); assert.equal(grenades.count,0);
});
