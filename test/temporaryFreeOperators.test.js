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
 for(const difficulty of ['easy','normal','hard']){
  const counts={trooper:0,heavy:0,sniper:0};
  for(let i=0;i<20;i++){
   const pick=botOperatorSkin(i,difficulty);
   assert.ok(pick in counts,`${difficulty} enemy pick ${pick}`);
   counts[pick]++;
  }
  assert.deepEqual(counts,{trooper:16,heavy:2,sniper:2},`${difficulty} enforces 80/10/10 trooper/heavy/sniper enemy mix`);
 }
 for(const who of ['a','b','c'])assert.equal(mateSkin(who,'soldier'),'soldier');
 assert.deepEqual(crateItems(rules),[]);let c=getCrate('operator'),before=w.crateCount(c.id);assert.equal(w.open(c.id),null);assert.equal(w.crateCount(c.id),before);
});
for(const skinId of ['soldier','immortal'])test(`actual rigged bot loads ${skinId} own body, holds rifle from frame 0 through rotation/death/reset and restores on detach`,async()=>{
 loadGameData();
 const modelPath = `assets/characters/${skinId}/model.glb`;
 const clipsPath = `assets/characters/${skinId}/clips-core.glb`;
 const own=await loadWithoutImages(pub(modelPath)),clips=await loadWithoutImages(pub(clipsPath));
 const ual=await loadWithoutImages(pub('third-party/ual-characters/soldier.glb')),anims=await loadWithoutImages(pub('third-party/ual-characters/animations.glb'));
 const loader=GLTFLoader.prototype.loadAsync;GLTFLoader.prototype.loadAsync=async p=>p.includes('clips-core.glb')?clips:own;
 try{let lib=new RiggedLibrary(ual.scene,ual.scene,anims.animations), gunTemplate=new THREE.Group();gunTemplate.userData.length=.56;
 const actor=new RiggedActor(lib,'bot','soldier',gunTemplate);const origin=actor.gun.parent;
 actor.setOperatorSkin(skinId,{botRifle:true});await actor.puppetReady;assert.equal(actor.puppet.item.id,skinId);assert.ok(actor.botRifleStage.soldierLobbyRifle);assert.equal(actor.gun.parent,actor.group);
 assert.equal(actor.gun.visible,true,'rifle visible from frame 0');
 let visibleOld=0;actor.model.traverse(o=>{if(o.isSkinnedMesh&&o.visible)visibleOld++});assert.equal(visibleOld,0);
 const hand=actor.botRifleStage.soldierLobbyRifle.arms.r.hand;let a=new THREE.Vector3(),b=new THREE.Vector3();
 hand.getWorldPosition(a);actor.gun.getWorldPosition(b);assert.ok(a.distanceTo(b)<.17,'frame 0 grip aligned');
 actor.group.rotation.y=Math.PI/2;actor.update(1/60,true,3.2);actor.syncWeaponPose(0);
 hand.getWorldPosition(a);actor.gun.getWorldPosition(b);assert.ok(a.distanceTo(b)<.17,'rotated grip aligned');
 actor.dead=true;for(let i=0;i<60;i++)actor.tick(1/60);assert.equal(actor.gun.visible,false);
 actor.reset();actor.tick(1/60);assert.equal(actor.gun.visible,true,'rifle restored on respawn reset');
 actor.detachOwnRig();assert.equal(actor.gun.parent,origin);actor.dispose();
 }finally{GLTFLoader.prototype.loadAsync=loader}
});
