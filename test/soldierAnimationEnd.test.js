import test from 'node:test';import assert from 'node:assert/strict';import * as THREE from 'three';import {loadWithoutImages} from '../test-support/glb-helper.js';
const root='../public/assets/characters/soldier/';
test('one-shot deaths finish in their actual final posture instead of wrapping to the first frame',async()=>{
 const g=await loadWithoutImages(new URL(root+'clips-core.glb',import.meta.url));
 for(const n of ['death','death2','death3','death4']){const c=g.animations.find(x=>x.name===n);assert.ok(c,n);const t=c.tracks.find(t=>t.name==='Hips.quaternion');assert.ok(t,n);const a=new THREE.Quaternion().fromArray(t.values,0).normalize(),b=new THREE.Quaternion().fromArray(t.values,t.values.length-4).normalize(),degrees=THREE.MathUtils.radToDeg(a.angleTo(b));assert.ok(degrees>40,`${n}: final hip returned to the beginning (${degrees.toFixed(1)}°)`);assert.ok(Math.abs(t.times.at(-1)-c.duration)<1e-5,`${n}: last sample`)}
});
test('all core and lobby animation timelines are strictly increasing and finite',async()=>{
 for(const file of ['clips-core.glb','clips-lobby.glb']){const g=await loadWithoutImages(new URL(root+file,import.meta.url));for(const c of g.animations)for(const t of c.tracks){for(const v of t.values)assert.ok(Number.isFinite(v),`${file}/${c.name}/${t.name}: nonfinite`);for(let i=1;i<t.times.length;i++)assert.ok(t.times[i]>t.times[i-1],`${file}/${c.name}/${t.name}: ${t.times[i-1]} -> ${t.times[i]}`)}}
});
test('full-body soldier clips include all 30 finger-bone channels',async()=>{
 for(const [file,clip] of [['clips-core.glb','idle'],['clips-lobby.glb','salute']]){const g=await loadWithoutImages(new URL(root+file,import.meta.url)),c=g.animations.find(x=>x.name===clip);assert.ok(c,clip);let finger=c.tracks.filter(t=>/^(Left|Right)Hand(Thumb|Index|Middle|Ring|Pinky)[123]\.quaternion$/.test(t.name));assert.equal(finger.length,30,`${clip}: got ${finger.length} of 30`)}
});
