import {BrDirector} from '../src/ai/BrBots.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Weapon} from '../src/player/Weapon.js';
import {Scene, PerspectiveCamera, Vector3} from 'three';
import {Player} from '../src/player/Player.js';
import {BrRuntime} from '../src/modes/battleRoyale/BrRuntime.js';
import {BR} from '../src/modes/battleRoyale/BrMatch.js';
import {brLootById} from '../src/modes/battleRoyale/BrLoot.js';

function solo() {
  const br=new BrRuntime();
  br.squad=false;
  br.state.reset([{id:'player'},{id:'bot'}]);
  br.state.update(BR.prep+.1);
  const camera=new PerspectiveCamera();
  const player=new Player(camera,[],new Vector3(0,1.7,0));
  const results=[];
  const deps={camera,player,enemyMgr:{kills:0,enemies:[],colliders:[],lastAttacker:{brId:'bot'}},
    weapon:{setTrigger(){}},combatFeed:{showBanner(){}},soundEffects:{pickup(){},death(){}},
    scoreKeeper:{died(){}},matchStats:{playerDied(){}},statsActor:a=>a,
    clearInput(){},updateHud(){},endGame:r=>results.push(r.br)};
  player.onDeath=()=>br.onPlayerDeath(deps);
  return {br,deps,results};
}

test('ground loot cannot pass through a solid wall; clearing it allows a single pickup',()=>{
  const {br,deps}=solo();
  const item=brLootById('ammo-rifle');
  const entry=br.spawnLootEntry({x:1.5,z:0,item},[]);
  deps.enemyMgr.colliders.push({minX:.7,maxX:.8,minY:0,maxY:3,minZ:-2,maxZ:2});
  br.update(.05,deps);
  assert.equal(entry.active,true);
  deps.enemyMgr.colliders.length=0;
  br.update(.05,deps);
  br.update(.05,deps);
  assert.equal(entry.active,false);
  assert.equal(br.inventory.ammo.rifle,item.quantity);
});

for(const hz of [20,60,120]) test(`closed storm at ${hz} Hz: environmental DPS, one solo result, no stale attacker credit`,()=>{
  const {br,deps,results}=solo();
  br.storm.update(120);
  assert.equal(br.storm.state,'closed');
  deps.player.mutators={oneShot:true};
  deps.player.armorFilter=()=>0;
  for(let i=0;i<hz;i++)br.update(1/hz,deps);
  assert.ok(Math.abs(deps.player.health-78)<1e-6);
  for(let i=0;i<4*hz && deps.player.alive;i++)br.update(1/hz,deps);
  assert.equal(results.length,1);
  assert.equal(results[0].place,2);
  assert.equal(br.state.actors.get('bot').kills,0);
});

test('bot pickups respect the same wall as player pickups',()=>{
  const {br,deps}=solo();
  const bot={group:{position:new Vector3()},brInventory:br.inventory};
  const entry=br.spawnLootEntry({x:1.5,z:0,item:brLootById('ammo-rifle')},[]);
  const director=new BrDirector(deps.enemyMgr,br.state,{
    loot:br.loot,onLootPicked:e=>{e.active=false;},
  });
  deps.enemyMgr.colliders.push({minX:.7,maxX:.8,minY:0,maxY:3,minZ:-2,maxZ:2});
  director.pickupNearbyLoot(bot);
  assert.equal(entry.active,true);
  deps.enemyMgr.colliders.length=0;
  director.pickupNearbyLoot(bot);
  assert.equal(entry.active,false);
});

for(const hz of [20,24,30,60,120]) test(`storm phases stay on schedule at ${hz} Hz`,()=>{
  const {br}=solo();
  const events=[];
  for(let frame=1;frame<=98*hz;frame++) {
    const event=br.storm.update(1/hz);
    if(event.phaseChanged) events.push([frame/hz,event.state]);
  }
  assert.deepEqual(events,[[14,'shrink'],[32,'wait'],[42,'shrink'],[58,'wait'],
    [66,'shrink'],[80,'wait'],[86,'shrink'],[98,'closed']]);
  assert.equal(br.storm.radius,0);
});

test('live BR pickup path: duplicate loot preserves trigger slot and in-flight reload; upgrade retires it',()=>{
  const {br,deps}=solo();
  const gun=new Weapon(deps.camera,new Scene(),()=>[],[]);
  gun.buildViewModel=()=>{};
  gun.loadCC0Model=()=>Promise.resolve();
  gun.allowedSlots=br.allowedSlots;
  gun.ammoSupply=br.inventory.ammo;
  for(const w of gun.weapons) w.ammo=0;
  gun.setUnarmed(true);
  deps.weapon=gun;
  const pickup=id=>{
    const entry=br.spawnLootEntry({x:1,z:0,item:brLootById(id)},[]);
    br.update(.05,deps);
    assert.equal(entry.active,false);
  };
  pickup('rifle-ak47');
  pickup('ammo-rifle');
  gun.current.ammo=8;
  gun.startReload();
  const beat=gun.current.reloadBeat;
  pickup('rifle-ak47');
  assert.equal(gun.current.reloadBeat,beat);
  assert.equal(gun.ammo,8);
  assert.equal(gun.reserve,60);
  pickup('rifle-carbine');
  assert.equal(gun.reloading,false);
  assert.equal(gun.ammo+gun.reserve,98);
  pickup('pistol-makarov');
  pickup('rifle-m4a1');
  assert.equal(gun.current.id,'pistol');
  assert.equal(gun.loadout.rifle.model,'carbine');
  assert.equal(br.inventory.ammo.rifle,98);
});

for(const outcome of ['bleed','wipe','revive']) test(`squad ${outcome}: account for the player only on final elimination`,()=>{
  const {br,deps,results}=solo();
  br.squad=true;
  br.state.reset([{id:'player',team:'alpha'},{id:'mate',team:'alpha'},{id:'bot',team:'bravo'}],{squad:true});
  br.state.update(BR.prep+.1);
  let deaths=0, scores=0, sounds=0;
  deps.soundEffects.tone=()=>{};
  deps.soundEffects.death=()=>sounds++;
  deps.weapon.setUnarmed=v=>{deps.weapon.unarmed=v;};
  deps.matchStats.playerDied=()=>deaths++;
  deps.scoreKeeper.died=()=>scores++;
  br.onPlayerDeath(deps);
  assert.equal(deaths,0);
  if(outcome==='revive') {
    br.state.reviveTick('player','mate',10,true);
    br.handlePlayerRevived(deps.player,deps.weapon,deps.combatFeed,deps.soundEffects);
    br.state.eliminate('bot','mate');
  } else if(outcome==='wipe') br.state.eliminate('mate','bot');
  else br.state.actors.get('player').bleedLeft=.01;
  br.update(.05,deps);
  assert.equal(results.length,1);
  assert.equal(results[0].won,outcome==='revive');
  const expected=outcome==='revive'?0:1;
  assert.deepEqual([deaths,scores,sounds],[expected,expected,expected]);
});
