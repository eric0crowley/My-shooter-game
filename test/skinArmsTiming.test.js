import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SkinViewArms, handTargetsFrom } from '../src/player/SkinViewArms.js';
import { eyeInModelSpace, extendViewArms } from '../src/player/ViewArms.js';
import { loadWithoutImages } from '../test-support/glb-helper.js';
const pub=p=>new URL(`../public/${p}`,import.meta.url);
test('actual Immortal shoulder stance responds equally over 0.2 seconds at 30/60/120Hz',async()=>{
 const source=(await loadWithoutImages(pub('assets/characters/immortal/model.glb'))).scene;
 const gunSource=(await loadWithoutImages(pub('openstrike/weapons/carbine.glb'))).scene;
 const run=hz=>{const camera=new THREE.PerspectiveCamera(),m=gunSource.clone(true);m.scale.setScalar(1);m.position.set(.27,-.27,-.55);camera.add(m);extendViewArms(m,eyeInModelSpace(m));const targets=handTargetsFrom(m,eyeInModelSpace(m));const a=new SkinViewArms(source);camera.add(a.group);a.update(m,targets,1/60);m.position.x+=.12;m.position.z-=.08;for(let i=0;i<hz/5;i++)a.update(m,targets,1/hz);const result={...a.stance};a.dispose();return result;};
 const a=run(30),b=run(60),c=run(120);for(const k of ['phi','z']){assert.ok(Math.abs(a[k]-b[k])<1e-8,`${k} 30/60: ${a[k]}/${b[k]}`);assert.ok(Math.abs(b[k]-c[k])<1e-8,`${k} 60/120: ${b[k]}/${c[k]}`);}
});
test('invalid/paused dt does not advance an established skin-arm stance',async()=>{
 const source=(await loadWithoutImages(pub('assets/characters/immortal/model.glb'))).scene;
 const m=(await loadWithoutImages(pub('openstrike/weapons/carbine.glb'))).scene;m.position.set(.27,-.27,-.55);const cam=new THREE.PerspectiveCamera();cam.add(m);extendViewArms(m,eyeInModelSpace(m));const t=handTargetsFrom(m,eyeInModelSpace(m));const a=new SkinViewArms(source);cam.add(a.group);a.update(m,t,1/60);const before={...a.stance};m.position.x+=.1;
 for(const dt of [0,NaN,-.01,Infinity]){a.update(m,t,dt);assert.deepEqual(a.stance,before);}a.update(m,t,1/60);assert.notDeepEqual(a.stance,before);a.dispose();
});
