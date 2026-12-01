import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import * as THREE from 'three';
import {loadWithoutImages} from '../test-support/glb-helper.js';
import {RiggedLibrary} from '../src/characters/RiggedCharacters.js';
import {PlayerBody,ViewModeController} from '../src/player/ThirdPerson.js';
import {Weapon,WEAPONS,firstVisibleEnemyHit} from '../src/player/Weapon.js';
import {PlayerAim} from '../src/player/PlayerAim.js';
const load=p=>loadWithoutImages(new URL(`../public/${p}`,import.meta.url));
async function makeBody(){
 const m=(await load('third-party/ual-characters/soldier.glb')).scene;
 const clips=(await load('third-party/ual-characters/animations.glb')).animations;
 const template=(await load('third-party/cc0-guns/bot_rifle.glb')).scene;template.userData.length=.56;
 const body=new PlayerBody(new RiggedLibrary(m,m,clips),template);
 const carbine=(await load('openstrike/weapons/carbine.glb')).scene;
 body.syncWeaponVisual({model:carbine,length:.535});body.group.visible=true;body.group.position.set(3,0,4);body.group.rotation.y=.4;body.group.updateMatrixWorld(true);
 return body;
}
function installActualOverride(gun,body,mode){
 const s=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
 const a=s.indexOf('weapon.muzzleOverride = (out) => {'), b=s.indexOf('\n// Opt-in local QA evidence;',a);
 assert.ok(a>=0&&b>a);vm.runInNewContext(s.slice(a,b),{weapon:gun,viewMode:mode,playerBody:body.group,playerBodyCtl:body});
}
test('actual TPP muzzle callback follows transformed holder; FPP falls back to the camera',async()=>{
 const body=await makeBody(),camera=new THREE.PerspectiveCamera(),gun=Object.create(Weapon.prototype),mode=new ViewModeController('tpp');
 camera.position.set(8,2,3);camera.updateMatrixWorld(true);Object.assign(gun,{camera,view:new THREE.Group(),parts:null});installActualOverride(gun,body,mode);
 const expected=body.actor.flash.getWorldPosition(new THREE.Vector3());assert.ok(gun.muzzleWorld().distanceTo(expected)<1e-9);
 body.group.position.x+=2;body.group.rotation.y+=.5;body.group.updateMatrixWorld(true);
 assert.ok(gun.muzzleWorld().distanceTo(body.actor.flash.getWorldPosition(new THREE.Vector3()))<1e-9);
 body.group.visible=false;assert.ok(gun.muzzleWorld().distanceTo(camera.position)<1e-9);
 body.group.visible=true;mode.set('fpp');mode.blend=0;assert.ok(gun.muzzleWorld().distanceTo(camera.position)<1e-9);body.actor.dispose();
});
test('real shot tracer begins at TPP flash while impact remains from aim solver',async()=>{
 const body=await makeBody(),mode=new ViewModeController('tpp'),camera=new THREE.PerspectiveCamera();camera.position.set(0,1.7,0);camera.rotation.order='YXZ';camera.updateMatrixWorld(true);
 const enemy={alive:true,damage:0,takeDamage(n){this.damage+=n;}},mesh=new THREE.Mesh(new THREE.BoxGeometry(.2,.3,.2),new THREE.MeshBasicMaterial());mesh.position.set(.62,1.98,-.6);mesh.userData.enemy=enemy;
 const ray=new THREE.Raycaster(),aim=new PlayerAim({camera,viewMode:mode,colliders:[],raycastTarget:(o,d,r,n)=>firstVisibleEnemyHit(ray,[mesh],o,d,r,n)});
 const gun=Object.create(Weapon.prototype),traces=[];Object.assign(gun,{camera,view:new THREE.Group(),weapons:[{...WEAPONS[0],ammo:10,cooldown:0,spread:0,range:30}],index:0,shotCount:1,colliders:[],getEnemyMeshes:()=>[mesh],raycaster:new THREE.Raycaster(),ensureFx(){},tracers:{spawn:(a,b)=>traces.push({from:a.clone(),to:b.clone()})}});
 installActualOverride(gun,body,mode);gun.beforeAimStep=dt=>aim.prepare(dt);gun.aimResolver=(o,d,r)=>aim.resolve(o,d,r).direction;aim.beginFrame();aim.prepare(1/60);
 const muzzle=body.actor.flash.getWorldPosition(new THREE.Vector3());gun.setTrigger(true);gun.setTrigger(false);
 assert.ok(enemy.damage>0);assert.equal(traces.length,1);assert.ok(traces[0].from.distanceTo(muzzle)<1e-9);assert.ok(traces[0].to.distanceTo(aim.lastSolution.impact)<1e-6);body.actor.dispose();
});
