import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { aimDirectionFromCamera, tppAimPoint } from '../src/player/ThirdPerson.js';
const eye=new THREE.Vector3(0,1.7,0),camera=new THREE.Vector3(.62,1.98,2.35),forward=new THREE.Vector3(0,0,-1);
test('near target under two metres is not pushed back by an artificial minimum aim distance',()=>{
 const cover={minX:.4,maxX:.8,minY:1,maxY:3,minZ:-.6,maxZ:-.4};
 const {point}=tppAimPoint(eye,camera,forward,[cover],120);assert.ok(Math.abs(point.z+.4)<1e-8,`target z ${point.z}`);
 const d=aimDirectionFromCamera(eye,camera,forward,{colliders:[cover],range:120});const p=eye.clone().addScaledVector(d,(-.4-eye.z)/d.z);assert.ok(p.distanceTo(new THREE.Vector3(.62,1.98,-.4))<1e-7);
});
test('enemy hit under two metres uses the same exact near camera target',()=>{
 const distance=camera.z+.7;const d=aimDirectionFromCamera(eye,camera,forward,{range:120,hitDistance:distance});const p=eye.clone().addScaledVector(d,-.7/d.z);assert.ok(p.distanceTo(camera.clone().addScaledVector(forward,distance))<1e-7);
});
