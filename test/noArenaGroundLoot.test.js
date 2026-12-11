import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import {createPickups} from '../src/world/World.js';
import {updatePickups,resetPickups} from '../src/world/Pickups.js';

test('arena creation filters health and keeps ammo pickups hidden/inactive by default (4.5 BR-only)',()=>{
 const scene=new THREE.Scene(),defs=[{x:1,z:2,type:'health'},{x:3,z:4,type:'ammo'}];
 const p=createPickups(scene,defs);assert.equal(p.length,1);assert.equal(p[0].type,'ammo');assert.equal(scene.children.length,1);
 assert.equal(p[0].active,false);assert.equal(p[0].mesh.visible,false);
});
test('non-BR arena mode disables and hides all ground pickups (health and ammo)',()=>{
 const mesh=new THREE.Group(); mesh.position.set(0,.95,0);
 const ammo={type:'ammo',mesh,active:true,baseY:.95,phase:0,respawnRemaining:0,bobTime:0};
 const player={camera:{position:new THREE.Vector3()},health:100,maxHealth:100};
 const weapon={weapons:[{ammo:2,mag:30,reloading:false,reloadRemaining:0}]};
 let events=0;
 resetPickups([ammo],{enabled:false});
 assert.equal(ammo.active,false);assert.equal(ammo.mesh.visible,false);
 updatePickups([ammo],player,weapon,20,()=>{},null,()=>events++,{enabled:false});
 assert.equal(ammo.active,false);assert.equal(ammo.mesh.visible,false);assert.equal(weapon.weapons[0].ammo,2);assert.equal(events,0);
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
test('all registered maps construct and reset with no active or visible ground pickups in non-BR modes',async()=>{
 const {MAPS,buildMap}=await import('../src/maps/index.js');
 const originalDocument=globalThis.document, originalLoad=THREE.TextureLoader.prototype.load;
 const ctx=new Proxy({}, {get:(t,k)=>k in t?t[k]:()=>{},set:(t,k,v)=>(t[k]=v,true)});
 globalThis.document={createElement:()=>({width:0,height:0,getContext:()=>ctx})};
 THREE.TextureLoader.prototype.load=()=>new THREE.Texture();
 try {
  for(const map of MAPS){const scene=new THREE.Scene(),world=buildMap(map.id,scene);await world.ready;
   assert.ok(world.pickups.every(p=>p.type!=='health' && !p.active && !p.mesh.visible),`${map.id} kept ground pickups disabled`);
   resetPickups(world.pickups,{enabled:false});assert.ok(world.pickups.every(p=>!p.active && !p.mesh.visible));
  }
 } finally {globalThis.document=originalDocument;THREE.TextureLoader.prototype.load=originalLoad;}
 const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
 const frameLoop=readFileSync(new URL('../src/match/FrameLoop.js',import.meta.url),'utf8');
 assert.match(main,/resetPickups\(world\.pickups,\s*\{\s*enabled:\s*false\s*\}\)/);
 assert.match(frameLoop,/updatePickups\(world\.pickups,[^)]*\{\s*enabled:\s*false\s*\}\)/);
 assert.doesNotMatch(main,/if \(activeMode !== 'br'\) for \(const p of world\.pickups\)/);
 assert.doesNotMatch(frameLoop,/if \(activeMode !== 'br'\) for \(const p of world\.pickups\)/);
});
