import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {loadWithoutImages} from '../test-support/glb-helper.js';
import {SkinViewArms} from '../src/player/SkinViewArms.js';
import {VIEW_PROFILES,bindViewProfile,resolveViewCalibration,handTargetsForRig} from '../src/player/ViewCalibration.js';
import {extendViewArms,eyeInModelSpace} from '../src/player/ViewArms.js';
const load=p=>loadWithoutImages(new URL('../public/'+p,import.meta.url));
for(const [rig,file] of [['mixamo','assets/characters/immortal/model.glb'],['ual','third-party/ual-characters/soldier.glb']])for(const id of Object.keys(VIEW_PROFILES))test(`${rig}/${id}: actual rig hip/ADS/pitch/yaw/recoil sweep preserves wrist, orientation, elbow and scale`,async()=>{
 const p=VIEW_PROFILES[id],camera=new THREE.PerspectiveCamera(),scene=new THREE.Scene();scene.add(camera);const source=(await load(file)).scene,m=(await load(p.asset)).scene;m.position.set(...p.hip.position);m.scale.setScalar(p.hip.scale);extendViewArms(m,eyeInModelSpace(m));bindViewProfile(m,id);const c=resolveViewCalibration(m),arms=new SkinViewArms(source);assert.ok(arms.ok);camera.add(m,arms.group);const initial=m.userData,scale=arms.rig.arms.r.hand.scale.clone(),previous={};
 for(const ads of [0,.5,1])for(const pitch of [-1.3,0,1.3])for(const yaw of [-2.4,0,2.4]){
 camera.position.set(3,1.7,5);camera.rotation.order='YXZ';camera.rotation.set(pitch,yaw,0);m.position.set(...p.hip.position).add(new THREE.Vector3(c.aim.x*ads,c.aim.y*ads,.015*ads));m.rotation.set(.025,0,.015);
 for(let n=0;n<40;n++)arms.update(m,c.targets,1/60);
 const e=arms.reachError(m,c.targets),t=handTargetsForRig(c.targets,rig),q=m.getWorldQuaternion(new THREE.Quaternion());assert.ok(Math.max(e.r,e.l)<.01,JSON.stringify(e));
 for(const s of ['r','l']){const a=arms.rig.arms[s],hq=a.hand.getWorldQuaternion(new THREE.Quaternion()),f=a.localFinger.clone().applyQuaternion(hq).normalize();assert.ok(f.dot(t[s].finger.clone().applyQuaternion(q).normalize())>.99999);const expectedPalm=t[s].palm.clone().applyQuaternion(q),orthPalm=expectedPalm.addScaledVector(f,-expectedPalm.dot(f)).normalize();assert.ok(a.localPalm.clone().applyQuaternion(hq).normalize().dot(orthPalm)>.99999);const A=a.arm.getWorldPosition(new THREE.Vector3()),B=a.fore.getWorldPosition(new THREE.Vector3()),C=a.hand.getWorldPosition(new THREE.Vector3()),elbow=THREE.MathUtils.radToDeg(A.sub(B).angleTo(C.sub(B)));assert.ok(elbow>55&&elbow<160,`elbow ${elbow}`);assert.ok(a.hand.quaternion.toArray().every(Number.isFinite));const inv=camera.getWorldQuaternion(new THREE.Quaternion()).invert(),fore=a.fore.getWorldPosition(new THREE.Vector3()).sub(a.arm.getWorldPosition(new THREE.Vector3())).normalize().applyQuaternion(inv);if(previous[s])assert.ok(fore.dot(previous[s])>.75,`no elbow flip ${s}`);previous[s]=fore;}
 assert.ok(arms.rig.arms.r.hand.scale.equals(scale));assert.equal(m.userData,initial);
 }
 arms.dispose();
});
