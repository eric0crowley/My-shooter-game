import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Weapon, WEAPONS, firstVisibleEnemyHit } from '../src/player/Weapon.js';
import { ViewModeController } from '../src/player/ThirdPerson.js';
import { PlayerAim } from '../src/player/PlayerAim.js';
function setup({cover=false}={}){
 const camera=new THREE.PerspectiveCamera();camera.rotation.order='YXZ';camera.position.set(0,1.7,0);
 const enemy={alive:true,damage:0,takeDamage(n){this.damage+=n;}};
 const mesh=new THREE.Mesh(new THREE.BoxGeometry(.2,.3,.2),new THREE.MeshBasicMaterial());mesh.position.set(.62,1.98,-.6);mesh.userData.enemy=enemy;
 const boxes=cover?[{minX:-.5,maxX:.4,minY:0,maxY:3,minZ:-.3,maxZ:-.25}]:[];
 const gun=Object.create(Weapon.prototype),events={tracers:[],impacts:[]};Object.assign(gun,{camera,view:new THREE.Group(),weapons:[{...WEAPONS[0],ammo:10,cooldown:0,spread:0,range:30}],index:0,shotCount:1,colliders:boxes,getEnemyMeshes:()=>[mesh],raycaster:new THREE.Raycaster(),ensureFx(){},muzzleWorld:()=>new THREE.Vector3(9,9,9),tracers:{spawn:(a,b)=>events.tracers.push({from:a.clone(),to:b.clone()})},onImpact:(p,n)=>events.impacts.push({point:p.clone(),normal:n})});
 const ray=new THREE.Raycaster(),aim=new PlayerAim({camera,viewMode:new ViewModeController('tpp'),colliders:boxes,raycastTarget:(o,d,r,n)=>firstVisibleEnemyHit(ray,[mesh],o,d,r,n)});
 gun.beforeAimStep=dt=>aim.prepare(dt);gun.aimResolver=(o,d,r)=>aim.resolve(o,d,r).direction;aim.beginFrame();aim.prepare(1/60);return{camera,enemy,mesh,boxes,gun,aim,events};
}
test('actual quick-tap damage and tracer end match the common near-target solution; visual muzzle is not damage origin',()=>{const {gun,aim,events,enemy}=setup();gun.setTrigger(true);gun.setTrigger(false);const s=aim.lastSolution;assert.ok(s.targetDistance<2);assert.equal(s.blocked,false);assert.equal(s.shot.kind,'target');assert.ok(enemy.damage>0);assert.equal(events.impacts.length,0);assert.ok(events.tracers[0].to.distanceTo(s.impact)<1e-6);assert.deepEqual(events.tracers[0].from.toArray(),[9,9,9]);assert.equal(gun.ammo,9);});
test('actual shot hits close cover and never damages camera-visible enemy behind it; HUD prediction agrees',()=>{const {gun,aim,events,enemy}=setup({cover:true});gun.setTrigger(true);gun.setTrigger(false);const s=aim.lastSolution;assert.equal(s.cameraKind,'target');assert.equal(s.blocked,true);assert.equal(enemy.damage,0);assert.equal(events.impacts.length,1);assert.ok(events.impacts[0].point.distanceTo(s.impact)<1e-6);assert.ok(events.tracers[0].to.distanceTo(s.impact)<1e-6);});
test('actual tap after teleport plus 90-degree turn hits current-camera target with no intervening render',()=>{const {gun,aim,camera,mesh,enemy}=setup();const old=aim.cameraOrigin.clone();camera.position.x=10;camera.rotation.y=Math.PI/2;aim.prepare(0);const current=aim.cameraOrigin.clone();const f=camera.getWorldDirection(new THREE.Vector3());mesh.position.copy(current).addScaledVector(f,6);gun.setTrigger(true);gun.setTrigger(false);assert.ok(enemy.damage>0);assert.equal(aim.lastSolution.origin.x,10);assert.ok(aim.lastSolution.cameraOrigin.distanceTo(old)>5);assert.equal(aim.stepId,1);});
