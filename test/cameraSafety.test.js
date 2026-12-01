import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { tppCameraOffset, ViewModeController, TPP } from '../src/player/ThirdPerson.js';
import { segmentBoxEntry } from '../src/core/collision.js';
const eye = new THREE.Vector3(0, 1.7, 0);
const side = { minX: .2, maxX: .25, minY: 0, maxY: 4, minZ: -1, maxZ: 4 };
const lens = { minX: .7, maxX: .8, minY: 0, maxY: 4, minZ: 1.5, maxZ: 3 };
const expanded = (b, r) => ({ minX: b.minX-r,maxX:b.maxX+r,minY:(b.minY??-Infinity)-r,maxY:(b.maxY??Infinity)+r,minZ:b.minZ-r,maxZ:b.maxZ+r });
const inside = (p,b) => p.x>b.minX+1e-7&&p.x<b.maxX-1e-7&&p.y>b.minY+1e-7&&p.y<b.maxY-1e-7&&p.z>b.minZ+1e-7&&p.z<b.maxZ-1e-7;
test('side wall between eye and shoulder never teleports the camera across it; too-tight eye falls back',()=>{
 const a=tppCameraOffset(eye,0,0,[side]); const end=eye.clone().add(a.offset);
 assert.equal(segmentBoxEntry(eye,end,side),null); assert.equal(a.fallback,true);assert.ok(a.offset.length()<1e-8);
 const v=new ViewModeController('tpp');v.update(1/60,{eye,yaw:0,pitch:0,colliders:[side]});assert.equal(v.thirdPerson,false,'owner body hidden at eye');
});
test('lens volume is clear even when the centre ray misses a parallel wall',()=>{
 const a=tppCameraOffset(eye,0,0,[lens]);const end=eye.clone().add(a.offset);assert.equal(inside(end,expanded(lens,TPP.radius)),false);assert.ok(a.distance<1);
});
test('all blended camera endpoints and their eye paths remain safe after damping',()=>{
 const walls=[lens,{minX:-2,maxX:2,minY:0,maxY:4,minZ:1,maxZ:1.4}];
 const v=new ViewModeController('fpp');v.set('tpp');
 for(let i=0;i<160;i++) {const boxes=i<25?[]:i<100?walls:[lens];const off=v.update(1/60,{eye,yaw:Math.sin(i*.05)*.5,pitch:Math.sin(i*.03)*.5,colliders:boxes,aim:i>115?.7:0});const end=eye.clone().add(off);for(const b of boxes)assert.equal(inside(end,expanded(b,TPP.radius)),false,`unsafe frame ${i}`);}
});
test('upper-floor slabs and low ceilings constrain the camera without a global floor-height guess',()=>{
 const e=new THREE.Vector3(0,5.7,0),deck={minX:-20,maxX:20,minY:3.7,maxY:4,minZ:-20,maxZ:20};
 const a=tppCameraOffset(e,0,1.3,[deck]);assert.ok(e.y+a.offset.y>=4+TPP.radius-1e-6);
 const ceiling={minX:-20,maxX:20,minY:2.1,maxY:2.4,minZ:-20,maxZ:20};const b=tppCameraOffset(eye,0,-1.1,[ceiling]);assert.ok(eye.y+b.offset.y<=2.1-TPP.radius+1e-6);
});
test('missing collider heights keep infinite-wall convention; options and output vector still work',()=>{
 const out=new THREE.Vector3();const a=tppCameraOffset(eye,0,0,[{minX:-3,maxX:3,minZ:1,maxZ:2}],{radius:.3},out);assert.equal(a.offset,out);assert.ok(eye.z+a.offset.z<.701);
});
test('non-finite/negative dt cannot corrupt controller state; paused frames freeze blends',()=>{
 const v=new ViewModeController('fpp');v.set('tpp');for(const dt of [NaN,Infinity,-1,0]){const off=v.update(dt,{eye,yaw:0,pitch:0,colliders:[]});assert.ok(off.toArray().every(Number.isFinite));assert.equal(v.blend,0);}v.update(1/60,{eye,yaw:0,pitch:0,colliders:[]});assert.ok(v.blend>0);
});
test('rate-independent blend and boom recovery converge at equal elapsed times',()=>{
 const run=(hz)=>{const v=new ViewModeController('tpp'),w={minX:-5,maxX:5,minY:0,maxY:4,minZ:1,maxZ:2};v.update(1/hz,{eye,yaw:0,pitch:0,colliders:[w]});for(let i=0;i<hz;i++)v.update(1/hz,{eye,yaw:0,pitch:0,colliders:[]});return v.offset.clone();};assert.ok(run(30).distanceTo(run(120))<1e-6);
});
test('camera safety sweep across yaw/pitch/ADS/teleport: finite and no expanded-box endpoint penetration',()=>{
 const walls=[{minX:1,maxX:1.4,minY:0,maxY:8,minZ:-5,maxZ:5},{minX:-4,maxX:4,minY:0,maxY:8,minZ:1.2,maxZ:1.6},{minX:-4,maxX:4,minY:3,maxY:3.3,minZ:-5,maxZ:5}];
 const v=new ViewModeController('tpp');for(let i=0;i<720;i++){const e=eye.clone();if(i>=360)e.y=2.6;const off=v.update(i%7===0?.033:1/60,{eye:e,yaw:i*.039,pitch:Math.sin(i*.031)*1.4,colliders:walls,aim:i%120<35?.8:0});assert.ok(off.toArray().every(Number.isFinite));for(const b of walls)assert.equal(inside(e.clone().add(off),expanded(b,TPP.radius)),false,`frame ${i}`);}
});
test('cosmetic shake and landing dip are constrained at the final render endpoint without mutating eye',async()=>{
 const {constrainCamera}=await import('../src/player/CameraSafety.js');const before=eye.clone();
 const a=tppCameraOffset(eye,0,0,[lens]);const desired=eye.clone().add(a.offset).add(new THREE.Vector3(.25,-.1,.15));const out=new THREE.Vector3();constrainCamera(eye,desired,[lens],TPP.radius,TPP.minFloor,out);assert.equal(inside(out,expanded(lens,TPP.radius)),false);assert.deepEqual(eye,before);
});
test('shortened/steep camera booms fall back to owner FPP instead of drawing the head or torso inside the lens',()=>{
 for(const s of [{eye,pitch:-1.1,boxes:[{minX:-20,maxX:20,minY:2.1,maxY:2.4,minZ:-20,maxZ:20}]},{eye:new THREE.Vector3(0,5.7,0),pitch:1.3,boxes:[{minX:-20,maxX:20,minY:3.7,maxY:4,minZ:-20,maxZ:20}]},{eye,pitch:0,boxes:[{minX:-5,maxX:5,minY:0,maxY:4,minZ:1,maxZ:2}]}]){
  const v=new ViewModeController('tpp');v.update(1/60,{eye:s.eye,yaw:0,pitch:s.pitch,colliders:s.boxes});assert.equal(v.thirdPerson,false);assert.equal(v.cameraFallback,true);assert.ok(v.offset.length()<1e-8);
 }
});
test('owner-body fallback has hysteresis and auto-recovers without changing the selected mode',()=>{
 const v=new ViewModeController('tpp'),wall=z=>({minX:-5,maxX:5,minY:0,maxY:4,minZ:z,maxZ:z+.5});const step=z=>v.update(1/60,{eye,yaw:0,pitch:0,colliders:[wall(z)]});step(1);assert.equal(v.cameraFallback,true);
 for(let i=0;i<120;i++)step(1.2);assert.equal(v.cameraFallback,true,'small clearance change must not flash the owner body back on');
 for(let i=0;i<120;i++)step(2);assert.equal(v.cameraFallback,false);assert.equal(v.thirdPerson,true);assert.equal(v.mode,'tpp');
});
