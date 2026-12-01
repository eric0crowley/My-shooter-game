import test from 'node:test';import assert from 'node:assert/strict';import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {loadWithoutImages} from '../test-support/glb-helper.js';import {loadGameData,CATALOG_JSON} from '../test-support/catalog-helper.js';
import {Enemy} from '../src/ai/EnemyManager.js';import {SndDirector} from '../src/ai/SndBots.js';import {TeamDirector} from '../src/ai/TeamBots.js';
import {RiggedActor,RiggedLibrary} from '../src/characters/RiggedCharacters.js';import {mapForMode,MENU_MAPS} from '../src/maps/index.js';import {Player} from '../src/player/Player.js';
import {lenjColliders,STAIRS,STEP,stepRange} from '../src/maps/LenjLayout.js';
import {MenuStage} from '../src/ui/MenuStage.js';import {normalizeCatalog} from '../src/characters/CharacterCatalog.js';
import {syncSoldierLobbyGun,updateSoldierLobbyGun} from '../src/ui/SoldierLobbyGun.js';
const pub=p=>new URL('../public/'+p,import.meta.url),load=p=>loadWithoutImages(pub(p));
for(const Director of [SndDirector,TeamDirector])test(`${Director.name}: actual enemy update targets and damages player when manager supplies an array`,()=>{
 const counts={shots:0,damage:0},player={alive:true,camera:{position:new THREE.Vector3(0,1.7,5)},damage(n){counts.damage+=n}};
 const mgr={enemies:[],botDifficulty:'normal',elapsed:1,useDetailedBots:false,spawnTracer(){counts.shots++}},state={phase:'live',sideOf(){return 'att'},cancelPlant(){},cancelDefuse(){}};
 const d=new Director(mgr,state,{});mgr.team=d;d.goalFor=()=>({x:0,z:0,hold:true});d.watchPoint=()=>({x:0,z:9});
 const bot=new Enemy(new THREE.Scene(),new THREE.Vector3(),mgr,'bot');bot.team='enemy';bot.slot=0;mgr.enemies.push(bot);bot.moveToward=()=>{};bot.navigateToward=()=>{};bot.attackCooldown=0;
 const rnd=Math.random;Math.random=()=>0;try{for(let n=0;n<40;n++){mgr.elapsed+=.05;bot.update(.05,[player],[],30)}}finally{Math.random=rnd}assert.ok(counts.shots>0,JSON.stringify(counts));assert.ok(counts.damage>0,JSON.stringify(counts));
});
test('each selected menu map is kept by training and other modes',()=>{for(const m of MENU_MAPS)for(const mode of ['training','zombie','gungame','tdm','dom','snd','hp'])assert.equal(mapForMode(mode,m.id),m.id)});
for(const s of STAIRS)test(`player can walk up and down Lenj stairs ${s.dir}`,()=>{
 const [z0,z1]=stepRange(s,STEP.n-1),camera=new THREE.PerspectiveCamera(),spawn=new THREE.Vector3((s.minX+s.maxX)/2,0,s.dir>0?z1+.6:z0-.6),p=new Player(camera,lenjColliders(),spawn);camera.rotation.y=s.dir>0?0:Math.PI;
 for(let i=0;i<52;i++)p.update(1/60,{forward:true},30);assert.ok(p.floorY>=2.49,`up: ${p.floorY}`);
 for(let i=0;i<75;i++)p.update(1/60,{back:true},30);assert.ok(p.floorY<.51,`down: ${p.floorY}`);
});
test('own rig death actually advances the visible skeleton',async()=>{
 loadGameData();const own=await load('assets/characters/soldier/model.glb'),clips=await load('assets/characters/soldier/clips-core.glb'),ual=await load('third-party/ual-characters/soldier.glb'),anims=await load('third-party/ual-characters/animations.glb');const orig=GLTFLoader.prototype.loadAsync;GLTFLoader.prototype.loadAsync=async p=>p.includes('clips-core')?clips:own;
 try{const lib=new RiggedLibrary(ual.scene,ual.scene,anims.animations),actor=new RiggedActor(lib,'bot','soldier');actor.setOperatorSkin('soldier');await actor.puppetReady;const mgr={useDetailedBots:false,botDifficulty:'normal',onKill(){},colliders:[]};const e=new Enemy(new THREE.Scene(),new THREE.Vector3(),mgr,'bot');e.animatedZombie=actor;e.group.add(actor.group);e.die();assert.ok(e.deathRemaining>3.2);const a=actor.puppet.current;assert.equal(actor.puppet.currentKey,'death');const t=a.time;for(let i=0;i<10;i++)e.update(.05,null,[],30);assert.ok(a.time>t+.3,`visible animation time ${a.time}`);actor.dispose()}
 finally{GLTFLoader.prototype.loadAsync=orig}
});
for(const id of ['soldier','immortal'])test(`${id} lobby selection plays salute and own gun follows the visible rig`,async()=>{
 const item=normalizeCatalog(CATALOG_JSON()).byId.get(id),model=(await load(item.modelHi)).scene,pack=await load(item.clips.lobby);let emote=null;const puppet={item,model,locked:false,has:k=>pack.animations.some(c=>c.name===k),addClips(){},emote(k){emote=k}};
 const orig=GLTFLoader.prototype.loadAsync;GLTFLoader.prototype.loadAsync=async()=>pack;try{const group=new THREE.Group(),scene=new THREE.Scene();scene.add(group);group.add(model);const hand=new THREE.Bone();group.add(hand);const gun=new THREE.Group(),inner=new THREE.Group();inner.userData.length=.54;gun.add(inner);hand.add(gun);const actor={group,gun,puppet,puppetReady:Promise.resolve(puppet),operatorSkin:{item,placeholder:false}};const stage={actor};MenuStage.prototype.setupOwnLobby.call(stage,actor.operatorSkin,false);for(let n=0;n<8;n++)await Promise.resolve();assert.equal(emote,'salute');syncSoldierLobbyGun(stage);assert.ok(stage.soldierLobbyRifle);for(let n=0;n<90;n++)updateSoldierLobbyGun(stage,1/60);let gp=new THREE.Vector3(),hp=new THREE.Vector3();gun.getWorldPosition(gp);stage.soldierLobbyRifle.arms.r.hand.getWorldPosition(hp);assert.ok(gp.distanceTo(hp)<.2,`grip gap ${gp.distanceTo(hp)}`)}finally{GLTFLoader.prototype.loadAsync=orig}
});
test('soldier bot selects walk/jog/sprint by actual speed, and firing does not freeze legs',async()=>{
 loadGameData();const own=await load('assets/characters/soldier/model.glb'),clips=await load('assets/characters/soldier/clips-core.glb'),ual=await load('third-party/ual-characters/soldier.glb'),anims=await load('third-party/ual-characters/animations.glb');const orig=GLTFLoader.prototype.loadAsync;GLTFLoader.prototype.loadAsync=async p=>p.includes('clips-core')?clips:own;
 try{const lib=new RiggedLibrary(ual.scene,ual.scene,anims.animations),gun=new THREE.Group();gun.userData.length=.56;const actor=new RiggedActor(lib,'bot','soldier',gun);actor.setOperatorSkin('soldier',{botRifle:true});await actor.puppetReady;
 for(const [speed,key] of [[1.1,'walk'],[3.2,'jog'],[5.6,'sprint']]){for(let i=0;i<12;i++)actor.update(.05,true,speed);assert.equal(actor.currentKey,key);assert.equal(actor.puppet.currentKey,key);if (speed === 3.2) assert.equal(actor.puppet.current.getClip().name,'jog','the visible bot must use the jog clip, not slowed-down sprint');assert.ok(actor.puppet.current.timeScale>0&&actor.puppet.current.timeScale<=2.2)}
 actor.shot();assert.equal(actor.currentKey,'sprint');assert.equal(actor.oneShotRemaining,0);actor.update(.05,true,5.6);assert.equal(actor.currentKey,'sprint');actor.update(.05,false,0);assert.equal(actor.currentKey,'aim');actor.dispose();
 }finally{GLTFLoader.prototype.loadAsync=orig}
});
test('jump while moving backwards does not reverse or freeze the jump animation',async()=>{
 const {PlayerBody}=await import('../src/player/ThirdPerson.js');loadGameData();const own=await load('assets/characters/soldier/model.glb'),clips=await load('assets/characters/soldier/clips-core.glb'),ual=await load('third-party/ual-characters/soldier.glb'),anims=await load('third-party/ual-characters/animations.glb');const orig=GLTFLoader.prototype.loadAsync;GLTFLoader.prototype.loadAsync=async p=>p.includes('clips-core')?clips:own;
 try{const body=new PlayerBody(new RiggedLibrary(ual.scene,ual.scene,anims.animations));body.actor.setOperatorSkin('soldier');await body.actor.puppetReady;const scene=new THREE.Scene();scene.add(body.group);let st={position:new THREE.Vector3(),feetY:0,yaw:0,pitch:0,velocity:new THREE.Vector3(0,0,3),sprint:false,crouch:false,onGround:false,aiming:false,reloading:false};for(let n=0;n<5;n++)body.update(.05,st);assert.equal(body.actor.puppet.currentKey,'jump');assert.ok(body.actor.puppet.current.timeScale>0);assert.ok(body.actor.puppet.current.time>0);body.actor.dispose()}finally{GLTFLoader.prototype.loadAsync=orig}
});
