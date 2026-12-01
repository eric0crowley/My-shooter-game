import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {loadWithoutImages} from '../test-support/glb-helper.js';
import {SkinViewArms,handTargetsFrom} from '../src/player/SkinViewArms.js';
import {extendViewArms,eyeInModelSpace} from '../src/player/ViewArms.js';
test('skin hand orientation follows the authored weapon-local finger/palm frame, not a hardcoded rifle direction',async()=>{
 const load=p=>loadWithoutImages(new URL('../public/'+p,import.meta.url));const source=(await load('assets/characters/immortal/model.glb')).scene,m=(await load('openstrike/weapons/carbine.glb')).scene;
 m.position.set(.27,-.27,-.55);extendViewArms(m,eyeInModelSpace(m));const targets=handTargetsFrom(m,eyeInModelSpace(m));targets.r.finger=new THREE.Vector3(0,-1,0);targets.r.palm=new THREE.Vector3(-1,0,0);
 const cam=new THREE.PerspectiveCamera();cam.rotation.order='YXZ';cam.rotation.set(.5,.7,0);cam.add(m);const arms=new SkinViewArms(source);cam.add(arms.group);for(let i=0;i<60;i++)arms.update(m,targets,1/60);
 const A=arms.rig.arms.r,q=A.hand.getWorldQuaternion(new THREE.Quaternion()),weaponQ=m.getWorldQuaternion(new THREE.Quaternion());const actual=A.localFinger.clone().applyQuaternion(q).normalize(),expected=targets.r.finger.clone().applyQuaternion(weaponQ).normalize();assert.ok(actual.dot(expected)>.99999,`finger alignment ${actual.dot(expected)}`);arms.dispose();
});
