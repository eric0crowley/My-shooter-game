import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
function actual(start, end, ctx) { const a=main.indexOf(start), b=main.indexOf(end,a); assert.ok(a>=0 && b>a); return vm.runInNewContext(`(${main.slice(a,b).trim()})`, ctx); }
const noop=()=>{};
function harness(mode) {
  const tasks=[], calls=[]; const obj={clear:noop,reset:noop};
  const ctx={ matchAudioEpoch:0, createMatchId:()=>1, currentMatchId:null, showError:noop, opticReticle:null,
    document:{body:{classList:{remove:noop,toggle:noop}},getElementById:()=>({checked:false})},
    clearInput:noop, resetMobileAim:noop, bootDiagnostics:{mark:noop}, shotEffects:obj,killFx:obj,skinStage:0,explosionFx:obj,shells:obj,grenades:obj,barrels:obj,
    resetStamina:noop,stamina:{},cameraShake:0,cameraFeel:obj,stepDistance:0,performanceMeter:obj,perfReport:obj,zombieAudio:obj,
    enemyMgr:{setStylizedZombies:noop,setDetailedBots:noop,start:noop,enemies:[]}, useDetailedBotModels:()=>true,
    activeMode:mode,normalizeMode:x=>x,isTeamMode:x=>x==='tdm',teamRespawn:0,player:{reset:noop,maxHealth:100},
    world:{playerSpawn:{},playerSpawnYaw:0,pickups:[]},weapon:{setLoadout:noop,reset:noop},ggRespawn:0,ggLoadoutDirty:false,
    mainMenu:{loadout:{}},resetPerks:noop,usesSkillCard:()=>false,lanRole:null,streakTracker:{setSelected:noop,reset:noop},streakPrefs:{streaks:[]},
    uavUntil:0,strikeQueue:[],matchWeaponKills:{},teamFlagsFx:{clear:noop},resetPickups:noop,scoreKeeper:obj,matchStats:{reset:noop},
    statsActor:x=>x,pendingKills:[],combatFeed:obj,lowHealthEl:null,preferences:{botDifficulty:'normal'},updateHud:noop,updateStreakButton:noop,
    gameOver:true,overScreen:{style:{}},postMatch:{close:noop},stopVote:noop,ensureTeamLayout:noop,teamLayout:{flags:[],hills:[]},
    teamState:{reset:noop},teamStartOptions:()=>null,teamPlacePlayer:noop,teamAnnounce:()=>calls.push('team'),
    snd:{reset:noop},sndStartOptions:()=>null,sndPlacePlayer:noop,sndAnnounceRound:()=>calls.push('snd'),
    setTimeout:fn=>{tasks.push(fn);return tasks.length;}, scene:{} };
  if(main.includes('function scheduleMatchEffect(')) ctx.scheduleMatchEffect=actual('function scheduleMatchEffect(', '\nlet zoneTimer', ctx);
  return {ctx,tasks,calls,reset:actual('function resetGame(mode = activeMode) {','function returnToMenu()',ctx)};
}
for(const mode of ['tdm','snd']) test(`${mode} start announcement cannot leak into a replacement match`,()=>{
  const h=harness(mode); h.reset(mode); h.reset(mode); assert.equal(h.tasks.length,2);
  h.tasks.forEach(fn=>fn());
  assert.deepEqual(h.calls,[mode==='tdm'?'team':'snd']);
});
test('start announcement from a finished match is ignored',()=>{
  const h=harness('tdm');h.reset('tdm');h.ctx.matchAudioEpoch++;h.ctx.gameOver=true;h.tasks[0]();assert.deepEqual(h.calls,[]);
});
