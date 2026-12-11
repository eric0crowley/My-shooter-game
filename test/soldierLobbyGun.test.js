import test from 'node:test';import assert from 'node:assert/strict';import * as THREE from 'three';import {loadWithoutImages} from '../test-support/glb-helper.js';
const pub=p=>new URL('../public/'+p,import.meta.url);
test('lobby soldier gun follows its own puppet and is stowed during emotes, then restores on switch',async()=>{
 const {syncSoldierLobbyGun,updateSoldierLobbyGun}=await import('../src/ui/SoldierLobbyGun.js');
 const scene=new THREE.Scene(),group=new THREE.Group();scene.add(group);const model=(await loadWithoutImages(pub('assets/characters/soldier/model-hi.glb'))).scene;group.add(model);const hand=new THREE.Bone();group.add(hand);const gun=new THREE.Group();const inner=new THREE.Group();inner.userData.length=.54;gun.add(inner);hand.add(gun);gun.rotation.set(1.3852,-.03,.042);gun.position.set(0,.085,.02);
 const item={id:'soldier',operatorId:'soldier',rig:'own',clips:{core:'clips-core.glb'}},p={item,model,locked:false};const actor={group,hand,gun,operatorSkin:{item,placeholder:false},puppet:p};const stage={actor,foldedArms:false};
 syncSoldierLobbyGun(stage);assert.ok(stage.soldierLobbyRifle);assert.equal(gun.parent,group);assert.equal(stage.soldierLobbyRifle.model,model);assert.equal(stage.soldierLobbyRifle.length,.54);
 for(let i=0;i<60;i++)updateSoldierLobbyGun(stage,1/60);assert.ok(gun.visible);let handPos=new THREE.Vector3(),gunPos=new THREE.Vector3();stage.soldierLobbyRifle.arms.r.hand.getWorldPosition(handPos);gun.getWorldPosition(gunPos);assert.ok(handPos.distanceTo(gunPos)<.17,`grip ${handPos.distanceTo(gunPos)}`);
 p.locked=true;for(let i=0;i<60;i++)updateSoldierLobbyGun(stage,1/60);assert.equal(gun.visible,false);p.locked=false;for(let i=0;i<60;i++)updateSoldierLobbyGun(stage,1/60);assert.equal(gun.visible,true);
 actor.operatorSkin={item:{id:'immortal',operatorId:'immortal',rig:'own'},placeholder:false};syncSoldierLobbyGun(stage);assert.equal(stage.soldierLobbyRifle,null);assert.equal(gun.parent,hand);assert.ok(Math.abs(gun.rotation.x-1.3852)<1e-5);
});

test('changing lobby gun rebuilds the grip; non-soldier and pending operators stay untouched',async()=>{
 const {syncSoldierLobbyGun,updateSoldierLobbyGun}=await import('../src/ui/SoldierLobbyGun.js');const scene=new THREE.Scene(),group=new THREE.Group();scene.add(group);
 const model=(await loadWithoutImages(pub('assets/characters/soldier/model-hi.glb'))).scene;group.add(model);const hand=new THREE.Bone();group.add(hand);const makeGun=length=>{const g=new THREE.Group(),inner=new THREE.Group();inner.userData.length=length;g.add(inner);hand.add(g);return g};
 const item={id:'soldier',operatorId:'soldier',rig:'own',clips:{core:'clips-core.glb'}},p={item,model,locked:false};const actor={group,hand,gun:makeGun(.6),operatorSkin:{item,placeholder:true},puppet:p},stage={actor,foldedArms:false};
 syncSoldierLobbyGun(stage);assert.equal(stage.soldierLobbyRifle,undefined);assert.equal(actor.gun.parent,hand);
 actor.operatorSkin.placeholder=false;syncSoldierLobbyGun(stage);let old=actor.gun;assert.equal(old.parent,group);old.removeFromParent();actor.gun=makeGun(.3);syncSoldierLobbyGun(stage);assert.equal(stage.soldierLobbyRifle.gun,actor.gun);assert.equal(stage.soldierLobbyRifle.length,.3);assert.equal(old.parent,null);
 for(const yaw of [-2,-.4,0,.7,2]){group.rotation.y=yaw;for(let i=0;i<15;i++)updateSoldierLobbyGun(stage,1/60);const gp=new THREE.Vector3(),hp=new THREE.Vector3();actor.gun.getWorldPosition(gp);stage.soldierLobbyRifle.arms.r.hand.getWorldPosition(hp);assert.ok(gp.distanceTo(hp)<.17,`yaw ${yaw}: ${gp.distanceTo(hp)}`)}
 stage.foldedArms=true;for(let i=0;i<60;i++)updateSoldierLobbyGun(stage,1/60);assert.equal(actor.gun.visible,false);
});
