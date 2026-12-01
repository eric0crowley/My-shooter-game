import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createPickups} from '../src/world/World.js';
import {updatePickups,resetPickups} from '../src/world/Pickups.js';

test('arena creation filters health while retaining existing ammunition',()=>{
 const scene=new THREE.Scene(),defs=[{x:1,z:2,type:'health'},{x:3,z:4,type:'ammo'}];
 const p=createPickups(scene,defs);assert.equal(p.length,1);assert.equal(p[0].type,'ammo');assert.equal(scene.children.length,1);
});
test('stale health pickups cannot heal, respawn or appear after reset',()=>{
 for(const active of [true,false]){
  const p={type:'health',mesh:new THREE.Group(),active,baseY:0,phase:0,respawnRemaining:0,bobTime:0};
  const player={camera:{position:new THREE.Vector3()},health:10,maxHealth:100},weapon={weapons:[]};let healed=0,events=0;
  updatePickups([p],player,weapon,20,()=>healed++,null,()=>events++);
  assert.equal(p.active,false);assert.equal(p.mesh.visible,false);assert.equal(player.health,10);
  resetPickups([p]); assert.equal(p.active,false);assert.equal(p.mesh.visible,false);
  updatePickups([p],player,weapon,20,()=>healed++,null,()=>events++);
  assert.equal(p.active,false);assert.equal(p.mesh.visible,false);assert.equal(healed,0);assert.equal(events,0);
 }
});
test('all registered maps construct and reset with no health pickups',async()=>{
 const {MAPS,buildMap}=await import('../src/maps/index.js');
 const originalDocument=globalThis.document, originalLoad=THREE.TextureLoader.prototype.load;
 const ctx=new Proxy({}, {get:(t,k)=>k in t?t[k]:()=>{},set:(t,k,v)=>(t[k]=v,true)});
 globalThis.document={createElement:()=>({width:0,height:0,getContext:()=>ctx})};
 THREE.TextureLoader.prototype.load=()=>new THREE.Texture();
 try {
  for(const map of MAPS){const scene=new THREE.Scene(),world=buildMap(map.id,scene);await world.ready;
   assert.ok(world.pickups.every(p=>p.type!=='health'),`${map.id} spawned health`);
   resetPickups(world.pickups);assert.ok(world.pickups.every(p=>p.type!=='health'));
  }
 } finally {globalThis.document=originalDocument;THREE.TextureLoader.prototype.load=originalLoad;}
});
