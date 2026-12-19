// Paired spawn tests, no player participation. Compare geography, NOT win
// rates: production teams retain 3 ally bots versus 4 enemy bots.
import {Scene,Vector3} from 'three';
import assert from 'node:assert/strict';
import {NavigationGrid} from '../src/ai/Navigation.js';
import {EnemyManager} from '../src/ai/EnemyManager.js';
import {metroLayout,metroColliders,METRO_HALF} from '../src/maps/MetroLayout.js';
import {persepolisLayout,persepolisColliders,PERSEPOLIS_HALF} from '../src/maps/PersepolisLayout.js';
import {TeamMatchState,pickFlagSpots,pickHillSpots,teamSpawns} from '../src/modes/TeamModes.js';
const maps={metro:[metroLayout,metroColliders,METRO_HALF,'hp'],persepolis:[persepolisLayout,persepolisColliders,PERSEPOLIS_HALF,'dom']};
function simulate(map,seed,reverse){
  let n=seed;
  Math.random=()=>((n=Math.imul(n,1664525)+1013904223>>>0)/4294967296);
  const [layout,boxes,half,mode]=maps[map];
  const world=layout(),cols=boxes(world),nav=new NavigationGrid(cols,half);
  const sp=teamSpawns(world,nav),flags=pickFlagSpots(nav,half,world.flagSpots),hills=pickHillSpots(nav,half,sp);
  if(reverse) [sp.ally,sp.enemy]=[sp.enemy,sp.ally];
  const state=new TeamMatchState(mode,flags);
  if(mode==='hp')state.setHillSpots(hills);
  const mgr=new EnemyManager(new Scene(),sp.enemy.map(p=>new Vector3(p.x,0,p.z)),cols,half);
  mgr.loadRigged=()=>{};
  mgr.start(mode,{state,layout:{...sp,flags,hills}});
  let overlaps=0,respawns=0;
  const director=mgr.team,place=director.place.bind(director);
  director.place=(bot,p,...args)=>{
    respawns++;
    if(director.teamBots(bot.team).some(other=>other!==bot && other.alive &&
      Math.hypot(other.group.position.x-p.x,other.group.position.z-p.z)<1.2))overlaps++;
    return place(bot,p,...args);
  };
  const player={alive:false,camera:{position:new Vector3(sp.ally[0].x,1.7,sp.ally[0].z)},damage(){}};
  const visits={},blocked=Array(7).fill(0);
  const dt=1/30;
  let tick=0;
  for(;tick<30*600&&!state.over;tick++){
    mgr.update(dt,player);
    const presence=mgr.team.presence(player);
    for(const [flag,counts] of Object.entries(presence)){
      const times=visits[flag]??={ally:0,enemy:0};
      for(const team of ['ally','enemy']) if(counts[team])times[team]++;
    }
    for(const bot of mgr.enemies)if(bot.alive && bot.motion?.blocked>.34)blocked[bot.slot]++;
    state.update(dt,presence);
  }
  assert.ok(state.over,`${map} did not finish`);
  return {map,mode,seed,reverse,tick,score:state.score,kills:state.kills,visits,blocked,respawns,overlaps};
}
const original=Math.random;
try {
  const seeds=process.argv.slice(2).map(Number);
  for(const seed of seeds.length?seeds:[1404,2201,3179])for(const map of Object.keys(maps))for(const reverse of [false,true]){
    assert.ok(Number.isSafeInteger(seed));
    console.log(JSON.stringify(simulate(map,seed,reverse)));
  }
}finally{Math.random=original;}
