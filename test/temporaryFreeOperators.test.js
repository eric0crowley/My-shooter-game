import test from 'node:test';import assert from 'node:assert/strict';import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {loadWithoutImages} from '../test-support/glb-helper.js';
import {loadGameData, PROGRESSION_JSON} from '../test-support/catalog-helper.js';
import {getItem,getCatalog,isUnlocked,crateItems,lookOf} from '../src/characters/CharacterCatalog.js';
import {useDetailedBotModels,botOperatorSkin,loadOperator,saveOperator,OPERATOR_KEY} from '../src/characters/OperatorSkins.js';
import {mateSkin} from '../src/ui/Squad.js';import {Wallet,getCrate} from '../src/progression/Crates.js';
import {RiggedLibrary,RiggedActor} from '../src/characters/RiggedCharacters.js';
const memory=()=>{let m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v))}};
const pub=s=>new URL('../public/'+s,import.meta.url);
test('shipped test mode gives both actual own rigs free without ?review, and restores their selection',()=>{
 loadGameData();assert.equal(useDetailedBotModels(true),true);assert.equal(useDetailedBotModels(false),true);const rules=PROGRESSION_JSON().unlocks,st=memory();assert.equal(getCatalog().testVisualsOnly,true);
 for(const id of ['soldier','immortal']){let item=getItem(id);assert.equal(item.status,'ready');assert.equal(item.rig,'own');assert.ok(isUnlocked(item,{rules,owned:new Set()}),id);assert.equal(lookOf(id).real,true);saveOperator(st,{skin:id});assert.equal(loadOperator(st).skin,id)}
 let w=new Wallet(memory());assert.ok(w.owns('soldier')&&w.owns('immortal'));
 for(const id of ['op-desert','commando_sentinel','soldier_night']){st.setItem(OPERATOR_KEY,JSON.stringify({skin:id}));assert.equal(loadOperator(st).skin,'soldier',id)}
 for(const difficulty of ['easy','normal','hard'])for(let i=0;i<20;i++)assert.equal(botOperatorSkin(i,difficulty),'soldier');
 for(const who of ['a','b','c'])assert.equal(mateSkin(who,'soldier'),'soldier');
 assert.deepEqual(crateItems(rules),[]);let c=getCrate('operator'),before=w.crateCount(c.id);assert.equal(w.open(c.id),null);assert.equal(w.crateCount(c.id),before);
});
test('actual rigged bot loads soldier own body, replaces old visible body, has a rifle and safely restores on detach',async()=>{
 loadGameData();const own=await loadWithoutImages(pub('assets/characters/soldier/model.glb')),clips=await loadWithoutImages(pub('assets/characters/soldier/clips-core.glb'));
 const ual=await loadWithoutImages(pub('third-party/ual-characters/soldier.glb')),anims=await loadWithoutImages(pub('third-party/ual-characters/animations.glb'));
 const loader=GLTFLoader.prototype.loadAsync;GLTFLoader.prototype.loadAsync=async p=>p.includes('clips-core.glb')?clips:own;
 try{let lib=new RiggedLibrary(ual.scene,ual.scene,anims.animations), gunTemplate=new THREE.Group();gunTemplate.userData.length=.56;
 const actor=new RiggedActor(lib,'bot','soldier',gunTemplate);const origin=actor.gun.parent;
 actor.setOperatorSkin('soldier',{botRifle:true});await actor.puppetReady;assert.equal(actor.puppet.item.id,'soldier');assert.ok(actor.botRifleStage.soldierLobbyRifle);assert.equal(actor.gun.parent,actor.group);
 let visibleOld=0;actor.model.traverse(o=>{if(o.isSkinnedMesh&&o.visible)visibleOld++});assert.equal(visibleOld,0);
 for(let i=0;i<60;i++)actor.update(1/60,false,0);assert.ok(actor.gun.visible);const hand=actor.botRifleStage.soldierLobbyRifle.arms.r.hand;let a=new THREE.Vector3(),b=new THREE.Vector3();hand.getWorldPosition(a);actor.gun.getWorldPosition(b);assert.ok(a.distanceTo(b)<.17);
 actor.dead=true;for(let i=0;i<60;i++)actor.tick(1/60);assert.equal(actor.gun.visible,false);actor.detachOwnRig();assert.equal(actor.gun.parent,origin);actor.dispose();
 }finally{GLTFLoader.prototype.loadAsync=loader}
});
