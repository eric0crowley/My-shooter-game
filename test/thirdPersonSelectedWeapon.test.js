import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {loadWithoutImages} from '../test-support/glb-helper.js';
import {RiggedLibrary} from '../src/characters/RiggedCharacters.js';
import {PlayerBody} from '../src/player/ThirdPerson.js';
import {Weapon} from '../src/player/Weapon.js';
import {findArmRoots} from '../src/player/ViewArms.js';
const load = p => loadWithoutImages(new URL(`../public/${p}`,import.meta.url));
async function setup(){
 const model=(await load('third-party/ual-characters/soldier.glb')).scene;
 const clips=(await load('third-party/ual-characters/animations.glb')).animations;
 const bot=(await load('third-party/cc0-guns/bot_rifle.glb')).scene;bot.userData.length=.56;
 const carbine=(await load('openstrike/weapons/carbine.glb')).scene;carbine.position.set(.27,-.27,-.55);
 return {body:new PlayerBody(new RiggedLibrary(model,model,clips),bot),carbine};
}
test('OS-4 third-person replica keeps gun parts, strips viewmodel arms and matches muzzle length',async()=>{
 const {body,carbine}=await setup(),holder=body.actor.gun,original=holder.children[0];
 assert.equal(body.syncWeaponVisual({model:carbine,length:.535}),true);
 const gun=body.actor.gunVisual;assert.ok(gun&&gun!==original);assert.equal(findArmRoots(gun).length,0);
 assert.ok(gun.getObjectByName('body')&&gun.getObjectByName('mag'));
 assert.ok(findArmRoots(carbine).length===2,'source viewmodel untouched');
 assert.ok(gun.position.equals(new THREE.Vector3(0,0,0)));assert.equal(body.rifle.length,.535);
 assert.equal(body.actor.flash.position.z,-.535);assert.equal(body.actor.flash.parent,holder);
 assert.equal(body.syncWeaponVisual({model:carbine,length:.535}),false,'stable object avoids re-cloning per frame');
 assert.equal(body.syncWeaponVisual(null),true);assert.equal(body.actor.gunVisual,original);
 assert.equal(body.rifle.length,.56);assert.equal(body.actor.flash.position.z,-.56);
 body.actor.dispose();
});
test('selected carbine uses its loaded template; other slots and unloaded models fall back',()=>{
 const gun=Object.create(Weapon.prototype);gun.weapons=[{id:'rifle'},{id:'pistol'}];gun.index=0;
 gun.loadout={rifle:{model:'carbine'}};gun.openStrikeModels=new Map();
 assert.equal(gun.thirdPersonVisual(),null);
 const template=new THREE.Group();gun.openStrikeModels.set('rifle',template);
 const result=gun.thirdPersonVisual();assert.equal(result.model,template);assert.equal(result.length,.535);
 gun.loadout.rifle.model='ak47';assert.equal(gun.thirdPersonVisual(),null);
 gun.index=1;assert.equal(gun.thirdPersonVisual(),null);
});

test('bot rifle retains its muzzle flash reference and advances flash lifetime',async()=>{
 const {body}=await setup(),a=body.actor;assert.ok(a.flash,'reference to created flash survives construction');
 assert.equal(a.flash.visible,false);body.shot();assert.equal(a.flash.visible,true);assert.ok(a.flashRemaining>0);
 a.tick(.2);assert.equal(a.flash.visible,false);body.actor.dispose();
});

test('switch back and forth never reuses stale gun geometry or loses the muzzle flash',async()=>{
 const {body,carbine}=await setup(),flash=body.actor.flash;
 for(let i=0;i<3;i++){
  body.syncWeaponVisual({model:carbine,length:.535});assert.equal(flash.parent,body.actor.gun);
  body.syncWeaponVisual(null);assert.equal(flash.parent,body.actor.gun);assert.equal(body.actor.gunVisual,body.defaultGunVisual);
 }
 assert.equal(findArmRoots(carbine).length,2);body.actor.dispose();
});
