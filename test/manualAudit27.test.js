import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {EnemyManager} from '../src/ai/EnemyManager.js';
import {MENU_MAPS, buildMap, saveMapId, resolveMapId, mapForMode} from '../src/maps/index.js';
import {reloadUrlForMap, selectionUrlForMap} from '../src/ui/MapMenu.js';
import {detectTier} from '../src/render/Graphics.js';

function storage(){const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)}}
test('picker -> persistence -> reload -> actual map build for every selectable map',()=>{
 const s=storage(),session=storage();
 const documentBefore=globalThis.document, loadBefore=THREE.TextureLoader.prototype.load; const ctx=new Proxy({}, {get:()=>()=>{},set:()=>true}); globalThis.document={createElement:()=>({width:0,height:0,getContext:()=>ctx})}; THREE.TextureLoader.prototype.load=()=>new THREE.Texture();
 try { for (const map of MENU_MAPS){assert.equal(saveMapId(map.id,s),true);session.removeItem('rof-session-map');const url=reloadUrlForMap('https://game.example/?map=yard&debug=1');const id=resolveMapId(new URL(url).search,s,session);assert.equal(id,map.id);assert.equal(mapForMode('training',id),map.id);const scene=new THREE.Scene();const world=buildMap(id,scene,{});assert.equal(world.id,map.id);assert.ok(world.colliders?.length,`colliders ${id}`);console.log(`# ${id}: ${world.colliders.length} colliders`);} } finally {globalThis.document=documentBefore;THREE.TextureLoader.prototype.load=loadBefore}
});
test('quality auto-detection examples',()=>{
 for (const [desc,info,tier] of [['old Adreno',{touch:true,renderer:'Adreno 506',memory:4,cores:8},'low'],['A52 class',{touch:true,renderer:'Adreno 618',memory:6,cores:8},'medium'],['unknown modern',{touch:true,renderer:'',memory:8,cores:8},'medium'],['modern Adreno',{touch:true,renderer:'Adreno 740',memory:8,cores:8},'high']]){const actual=detectTier(info);console.log(`# ${desc}: ${actual}`);assert.equal(actual,tier)}
});
test('LAN client should animate remote bot at network movement speed',()=>{
 const host=new EnemyManager(new THREE.Scene(),[new THREE.Vector3(0,0,0)],[],30),client=new EnemyManager(new THREE.Scene(),[new THREE.Vector3(0,0,0)],[],30);host.loadRigged=client.loadRigged=()=>{};host.start('training');client.start('training');client.networkClient=true;
 client.applyNetworkState(host.getNetworkState());client.update(.1,{alive:true,camera:{position:new THREE.Vector3()}});let captured=null;const e=client.enemies[0];e.animatedZombie={update(dt,moving,speed){captured={moving,speed}}};
 host.enemies[0].group.position.x+=.32;client.applyNetworkState(host.getNetworkState());client.update(.1,{alive:true,camera:{position:new THREE.Vector3()}});console.log('# snapshot delta=0.32 m, simulated interval=0.1 s; reported',captured);assert.equal(captured.moving,true);assert.ok(captured.speed>0,`LAN bot animation speed must not be zero: ${JSON.stringify(captured)}`);
});
test('unavailable storage must not claim map selection was saved',()=>{assert.equal(saveMapId('lenj',null),false)});

test('map selection survives reload without storage through URL fallback',()=>{for(const m of MENU_MAPS){const u=selectionUrlForMap('https://game.example/?map=range&debug=1',m.id,false);assert.equal(resolveMapId(new URL(u).search,null,null),m.id)}});
test('LAN speed handles stop and discontinuous teleport',()=>{
 const host=new EnemyManager(new THREE.Scene(),[new THREE.Vector3()],[],30),client=new EnemyManager(new THREE.Scene(),[new THREE.Vector3()],[],30);host.loadRigged=client.loadRigged=()=>{};host.start('training');client.start('training');client.networkClient=true;client.applyNetworkState(host.getNetworkState());
 const tick=()=>client.update(.1,{alive:true,camera:{position:new THREE.Vector3()}});tick();host.enemies[0].group.position.z+=.16;client.applyNetworkState(host.getNetworkState());assert.ok(client.enemies[0].actualMoveSpeed>1.5);tick();client.applyNetworkState(host.getNetworkState());assert.equal(client.enemies[0].actualMoveSpeed,0);assert.equal(client.enemies[0].botMoving,false);tick();host.enemies[0].group.position.z+=18;client.applyNetworkState(host.getNetworkState());assert.equal(client.enemies[0].actualMoveSpeed,0);assert.equal(client.enemies[0].botMoving,false);
});
test('storage that throws does not falsely report a successful save',()=>{assert.equal(saveMapId('lenj',{setItem(){throw Error('blocked')}}),false)});
