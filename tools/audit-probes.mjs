// Read-only diagnostic probes from the independent review of 90c9dfe (C01–C05).
// Run: node tools/audit-probes.mjs .   (needs npm ci). Prints observed behaviour.
// Each finding should become a real regression test (see docs/TASKS-FA.md).
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
const root = path.resolve(process.argv[2] || '.');
const load = p => import(pathToFileURL(path.join(root,p)).href);
const T = await load('node_modules/three/build/three.module.js');
const {Weapon}=await load('src/player/Weapon.js');
const {stepSimulation}=await load('src/core/SimulationTime.js');
const {SndDirector}=await load('src/ai/SndBots.js');
const {botLineOfSight}=await load('src/ai/EnemyManager.js');
const {TeamDirector}=await load('src/ai/TeamBots.js');
const {SearchDestroyState}=await load('src/modes/SearchDestroy.js');
const {Player}=await load('src/player/Player.js');
let testedCommit = null;
try { testedCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { /* source ZIP has no .git */ }
const out={historicalBaseline:'90c9dfe',testedCommit,note:'Synthetic diagnostic probes against actual source modules. Not an end-to-end device benchmark.'};
function cadence(fps,interval){
 const gun=Object.create(Weapon.prototype);
 Object.assign(gun,{weapons:[{id:'rifle',color:0x333333,auto:true,ammo:100000,mag:100000,reload:1.4,cooldown:0,reloading:false,reloadRemaining:0,fireRate:interval}],index:0,triggerDown:true,firedThisPress:false,onReload:null,view:new T.Group(),flashTime:0,flash:{intensity:0},recoveredModels:new Map(),openStrikeModels:new Map(),dustlineModels:new Map()});
 let count=0; gun.fire=()=>{count++;gun.current.ammo--;gun.current.cooldown=gun.current.fireRate};
 for(let i=0;i<fps*10;i++)stepSimulation(1/fps,dt=>gun.update(dt));
 return count;
}
out.fireCadence={durationSeconds:10,interval:.082,shotsAt30fps:cadence(30,.082),shotsAt60fps:cadence(60,.082),shotsAt120fps:cadence(120,.082),theoreticalRatePerSecond:1/.082};
{
 const from=new T.Vector3(0,0,0),target=new T.Vector3(0,1.7,5);
 const wall={minX:-2,maxX:2,minZ:2,maxZ:3,minY:0,maxY:3};let damage=0,shots=0;
 const player={alive:true,camera:{position:target},damage:a=>damage+=a};
 const bot={group:{position:from,rotation:{y:0}},sndRetarget:1,sndTarget:{pos:target,isPlayer:true,player},inContact:true,contactTime:3,lastTargetPos:{x:0,z:5},reactionLeft:0,attackCooldown:0,strafeT:1,strafeDir:0,shootRange:22,damage:10};
 const director={m:{elapsed:10,botDifficulty:'normal',spawnTracer:()=>shots++},state:{phase:'live',cancelPlant(){},cancelDefuse(){}}};
 Object.setPrototypeOf(director,SndDirector.prototype);
 const original=Math.random; Math.random=()=>0;
 try{SndDirector.prototype.stepBot.call(director,bot,.05,player,[wall],30)}finally{Math.random=original}
 out.botShotBehindCover={actualLineOfSight:botLineOfSight(from,target,[wall]),shots,damage,scenario:'Previously acquired target behind a wall, before next retarget. TeamDirector inherits this shooting method.'};
}
{
 const result=TeamDirector.prototype.presence.call({state:{flags:[{name:'A',x:0,z:0,y:5,r:3.6}]},bots:[]},{alive:true,camera:{position:new T.Vector3(0,1.7,0)},eyeNow:()=>1.7});
 out.objectiveHeight={objectiveY:5,playerFeetY:0,result};
 const snd=new SearchDestroyState({A:{name:'A',x:0,z:0,y:5,r:3},B:{name:'B',x:10,z:10,y:0,r:3}});
 snd.phase='planted';snd.bomb={state:'planted',pos:{x:0,y:5,z:0}};
 out.defuseHeight={bombY:5,playerFeetY:0,canDefuse:snd.canDefuse({x:0,y:0,z:0})};
}
{
 const cam=new T.PerspectiveCamera();
 const roof={minX:-3,maxX:3,minZ:-3,maxZ:3,minY:2.4,maxY:2.7};
 const p=new Player(cam,[roof],new T.Vector3());p.reset(new T.Vector3(0,1.7,0));
 let max=cam.position.y;
 for(let i=0;i<80;i++){p.update(1/120,{jump:i===0},30);max=Math.max(max,cam.position.y)}
 out.jumpCeiling={ceilingUnderside:roof.minY,maximumEyeY:max,eyeCrossesSolidCeiling:max>roof.minY};
}
console.log(JSON.stringify(out,null,2));
// Nonzero exit on regressions, in addition to the human-readable measurements.
const {shotsAt30fps,shotsAt60fps,shotsAt120fps,interval,durationSeconds}=out.fireCadence;
if (![shotsAt30fps,shotsAt60fps,shotsAt120fps].every(n=>n===Math.ceil(durationSeconds/interval))) throw Error('Fire cadence drift');
if (out.botShotBehindCover.actualLineOfSight || shotsThroughCover(out.botShotBehindCover)) throw Error('Bot shot through cover');
if (out.objectiveHeight.result.A.ally || out.defuseHeight.canDefuse) throw Error('Objective interaction through floors');
if (out.jumpCeiling.eyeCrossesSolidCeiling || out.jumpCeiling.maximumEyeY<=1.7) throw Error('Jump ceiling regression');
function shotsThroughCover({shots,damage}) {return shots!==0 || damage!==0;}
