import test from 'node:test';import assert from 'node:assert/strict';import * as THREE from 'three';
import {loadWithoutImages} from '../test-support/glb-helper.js';import {normalizeCatalog} from '../src/characters/CharacterCatalog.js';import {CATALOG_JSON} from '../test-support/catalog-helper.js';import {MenuStage} from '../src/ui/MenuStage.js';
const pub=p=>new URL('../public/'+p,import.meta.url);
test('soldier: lobby pack covers declared emotes, idles and all original lobby clips',async()=>{
 const s=normalizeCatalog(CATALOG_JSON()).byId.get('soldier');assert.ok(s.clips.lobby);assert.ok(s.emotes.length>=10);const pack=await loadWithoutImages(pub(s.clips.lobby));const names=new Set(pack.animations.map(c=>c.name));assert.equal(names.size,25);for(const e of s.emotes)assert.ok(names.has(e.clip),e.clip);for(const idle of s.lobbyIdles)if(idle!=='idle')assert.ok(names.has(idle),idle);
});
test('late lobby load cannot revive an own-rig operator after switching to a procedural operator',async()=>{
 let done;const promise=new Promise(r=>done=r);let p={item:{id:'soldier'},has:()=>true,addClips:()=>{},emote:()=>{}};const stage={actor:{puppetReady:promise,puppet:p},ownLobby:null};const old={item:{id:'soldier',rig:'own',clips:{},lobbyIdles:[],emotes:[]},placeholder:false};
 MenuStage.prototype.setupOwnLobby.call(stage,old,true);stage.actor.puppet=null;MenuStage.prototype.setupOwnLobby.call(stage,{item:{id:'other',rig:'ual'},placeholder:false},true);done(p);for(let i=0;i<5;i++)await Promise.resolve();assert.equal(stage.ownLobby,null,'stale puppet must never be restored');
});
test('soldier lobby motions stay near floor and resolve on the hi model',async()=>{
 const m=(await loadWithoutImages(pub('assets/characters/soldier/model-hi.glb'))).scene,pack=await loadWithoutImages(pub('assets/characters/soldier/clips-lobby.glb'));let mesh;m.traverse(o=>{if(o.isSkinnedMesh)mesh=o});
 for(const c of pack.animations){for(const t of c.tracks){assert.ok(m.getObjectByName(t.name.split('.')[0]),`${c.name} ${t.name}`)}let mix=new THREE.AnimationMixer(m),act=mix.clipAction(c);act.setLoop(THREE.LoopOnce,1);act.clampWhenFinished=true;act.play();for(let k=0;k<=10;k++){mix.setTime(c.duration*k/10);m.updateMatrixWorld(true);mesh.skeleton.update();const pos=mesh.geometry.attributes.position,p=new THREE.Vector3();let floor=Infinity;for(let i=0;i<pos.count;i+=24){p.fromBufferAttribute(pos,i);mesh.applyBoneTransform(i,p);p.applyMatrix4(mesh.matrixWorld);floor=Math.min(floor,p.y)}assert.ok(floor>-.06,`${c.name} floor ${floor}`)}mix.stopAllAction()}
});
