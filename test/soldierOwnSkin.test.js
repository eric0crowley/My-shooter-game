import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as Own from '../src/characters/OwnRig.js';
import { normalizeCatalog, setCatalog } from '../src/characters/CharacterCatalog.js';
import { botOperatorSkin } from '../src/characters/OperatorSkins.js';
import { CATALOG_JSON, loadGameData } from '../test-support/catalog-helper.js';

test('own-rig texture skin inherits both model variants, packs and rig; pending skins stay placeholders', () => {
 const raw=CATALOG_JSON(); const op=raw.operators.find(o=>o.id==='soldier');
 const skin=op.skins[0]; skin.status='ready';
 const c=normalizeCatalog(raw), base=c.byId.get('soldier'), s=c.byId.get(skin.id);
 assert.equal(s.rig,'own'); assert.equal(s.model,base.model); assert.equal(s.modelHi,base.modelHi); assert.deepEqual(s.clips,base.clips);
 assert.match(s.textures.map,/skins\/soldier_desert\/basecolor.jpg$/);
 assert.equal(c.byId.get('soldier_night').status,'pending');
});

test('baked own-rig texture overrides affect both map and emissive without mutating shared base', () => {
 const baseMap=new THREE.Texture(), skinMap=new THREE.Texture(), normal=new THREE.Texture();
 const base=new THREE.MeshStandardMaterial({map:baseMap,emissiveMap:baseMap});
 assert.equal(typeof Own.applyOwnRigTextureMaps,'function');
 const m=Own.applyOwnRigTextureMaps(base,{map:skinMap,normalMap:normal},'baked');
 assert.notEqual(m,base); assert.equal(base.map,baseMap); assert.equal(base.emissiveMap,baseMap);
 assert.equal(m.map,skinMap); assert.equal(m.emissiveMap,skinMap); assert.equal(m.normalMap,normal);
 const explicit=new THREE.Texture(); assert.equal(Own.applyOwnRigTextureMaps(base,{map:skinMap,emissiveMap:explicit},'baked').emissiveMap,explicit);
});

test('catalogue bot selection cycles through a seven-item eligible pool instead of selecting one',()=>{
 const raw=CATALOG_JSON(); raw.test_visuals_only=false; setCatalog(raw); const looks=Array.from({length:7},(_,i)=>botOperatorSkin(i,'normal'));
 assert.ok(new Set(looks).size>=4,JSON.stringify(looks));
 assert.deepEqual(looks,Array.from({length:7},(_,i)=>botOperatorSkin(i,'normal')));
 loadGameData();
});

test('texture requests use GLTF orientation and correct color spaces; a failed map rejects', async () => {
 let paths=[];let loader={loadAsync: async p=>{paths.push(p);return new THREE.Texture()}};
 let maps=await Own.loadOwnRigTextures({map:'base.jpg',normalMap:'normal.png',roughnessMap:'rough.jpg',emissiveMap:'glow.jpg',ignored:'nope'},p=>'root/'+p,loader);
 assert.deepEqual(paths,['root/base.jpg','root/normal.png','root/rough.jpg','root/glow.jpg']);
 for(const t of Object.values(maps))assert.equal(t.flipY,false);
 assert.equal(maps.map.colorSpace,THREE.SRGBColorSpace);assert.equal(maps.emissiveMap.colorSpace,THREE.SRGBColorSpace);assert.equal(maps.normalMap.colorSpace,THREE.NoColorSpace);assert.equal(maps.roughnessMap.colorSpace,THREE.NoColorSpace);
 await assert.rejects(Own.loadOwnRigTextures({map:'missing'},p=>p,{loadAsync:async()=>{throw Error('missing')}}),/missing/);
});

test('bot pool traversal is a full deterministic cycle at many pool sizes',async()=>{
 const {botPoolIndex}=await import('../src/characters/OperatorSkins.js');
 assert.equal(botPoolIndex(0,0),-1);
 for(let n=1;n<=100;n++){let indices=Array.from({length:n},(_,i)=>botPoolIndex(i,n));assert.equal(new Set(indices).size,n,`pool ${n}`);assert.ok(indices.every(x=>x>=0&&x<n));assert.ok(botPoolIndex(-1,n)>=0)}
});

test('own-rig loader keeps two texture skins isolated and reuses each cached result',async()=>{
 const {GLTFLoader}=await import('three/examples/jsm/loaders/GLTFLoader.js');
 const oldG=GLTFLoader.prototype.loadAsync,oldT=THREE.TextureLoader.prototype.loadAsync;
 let calls=[],textures=[];try{
 GLTFLoader.prototype.loadAsync=async function(path){calls.push(path);if(path.endsWith('core.glb'))return {animations:[new THREE.AnimationClip('idle',1,[])]};const scene=new THREE.Group();scene.add(new THREE.Mesh(new THREE.BufferGeometry(),new THREE.MeshStandardMaterial({map:new THREE.Texture()})));return {scene}};
 THREE.TextureLoader.prototype.loadAsync=async function(path){let t=new THREE.Texture();t.name=path;textures.push(t);return t};
 const base={operatorId:'soldier',model:'synthetic/body.glb',clips:{core:'synthetic/core.glb'},shading:'baked',type:'texture'};
 const a={...base,id:'synthetic-skin-a',textures:{map:'synthetic/a.jpg'}},b={...base,id:'synthetic-skin-b',textures:{map:'synthetic/b.jpg'}};
 const aa=await Own.loadOwnRig(a), bb=await Own.loadOwnRig(b), again=await Own.loadOwnRig(a);
 assert.equal(again,aa);assert.notEqual(aa,bb);assert.equal(textures.length,2);
 assert.equal(aa.scene.children[0].material.map.name,'synthetic/a.jpg');assert.equal(bb.scene.children[0].material.map.name,'synthetic/b.jpg');
 assert.equal(aa.scene.children[0].material.emissiveMap,aa.scene.children[0].material.map);assert.equal(aa.clips.has('idle'),true);
 assert.equal(calls.filter(p=>p.endsWith('body.glb')).length,1, 'same base GLB parsed once');
 assert.equal(aa.scene.children[0].geometry,bb.scene.children[0].geometry, 'skins share geometry');
 assert.notEqual(aa.scene.children[0].material,bb.scene.children[0].material, 'skin materials remain separate');
 }finally{GLTFLoader.prototype.loadAsync=oldG;THREE.TextureLoader.prototype.loadAsync=oldT}
});

test('ready texture skin selects the soldier body and the same own-rig clips through game descriptor',async()=>{
 const {getOperatorSkin}=await import('../src/characters/OperatorSkins.js');const raw=CATALOG_JSON();const op=raw.operators.find(o=>o.id==='soldier');const skin=op.skins.find(s=>s.id==='soldier_desert');skin.status='ready';
 try{setCatalog(raw);const d=getOperatorSkin(skin.id);assert.equal(d.placeholder,false);assert.equal(d.body,op.model);assert.equal(d.item.rig,'own');assert.equal(d.item.model,d.body);assert.equal(d.item.clips.core,op.clips.core);assert.match(d.bodyMap,/skins\/soldier_desert\/basecolor.jpg$/)}finally{loadGameData()}
});

test('two actual soldier skin puppets share geometry but not bones or appearance',async()=>{
 const {loadWithoutImages}=await import('../test-support/glb-helper.js');const {GLTFLoader}=await import('three/examples/jsm/loaders/GLTFLoader.js');const baseScene=(await loadWithoutImages(new URL('../public/assets/characters/soldier/model.glb',import.meta.url))).scene;
 const oldG=GLTFLoader.prototype.loadAsync,oldT=THREE.TextureLoader.prototype.loadAsync;let models=0;try{
 GLTFLoader.prototype.loadAsync=async function(path){if(path.endsWith('/core.glb'))return {animations:[]};models++;return {scene:baseScene}};
 THREE.TextureLoader.prototype.loadAsync=async function(path){let t=new THREE.Texture();t.name=path;return t};
 const base={operatorId:'soldier',model:'synthetic2/body.glb',clips:{core:'synthetic2/core.glb'},shading:'baked',type:'texture'};
 const [a,b]=await Promise.all([Own.loadOwnRig({...base,id:'synthetic2-a',textures:{map:'a.jpg'}}),Own.loadOwnRig({...base,id:'synthetic2-b',textures:{map:'b.jpg'}})]);
 const pa=new Own.OwnRigPuppet(a),pb=new Own.OwnRigPuppet(b);let ma,mb;pa.model.traverse(o=>{if(o.isSkinnedMesh)ma=o});pb.model.traverse(o=>{if(o.isSkinnedMesh)mb=o});
 assert.equal(models,1);assert.equal(ma.geometry,mb.geometry);assert.notEqual(ma.material,mb.material);assert.equal(ma.material.map.name,'a.jpg');assert.equal(mb.material.map.name,'b.jpg');
 const boneA=pa.model.getObjectByName('LeftForeArm'),boneB=pb.model.getObjectByName('LeftForeArm');assert.notEqual(boneA,boneB);const before=boneB.quaternion.clone();boneA.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),.4));assert.ok(boneB.quaternion.equals(before));
 pa.dispose();pb.dispose();
 }finally{GLTFLoader.prototype.loadAsync=oldG;THREE.TextureLoader.prototype.loadAsync=oldT}
});
