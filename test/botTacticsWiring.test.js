import test from 'node:test';
import assert from 'node:assert/strict';
import { SndDirector } from '../src/ai/SndBots.js';

// Fixtures: a director needs a manager and a state object with a side map; the bots only need the
// few fields the tactics touch, so these tests run without three.js or a scene.
function fixture({ bots = [], elapsed = 0 } = {}) {
  const state = {
    phase: 'live',
    teamOf: () => 'att',
    sideOf: () => 'att',
    playerSide: 'att',
    bomb: { state: 'carried', pos: { x: 0, z: 0 }, carrier: 'player' },
  };
  const manager = { enemies: bots, elapsed, onBotShot() {}, spawnTracer() {}, onSndEvent() {} };
  return { director: new SndDirector(manager, state, { sites: { A: { x: 0, z: 0 }, B: { x: 1, z: 1 } } }), manager };
}

function fakeBot({ slot = 0, x = 0, z = 0, health = 100 } = {}) {
  const bot = {
    kind: 'bot', slot, team: 'att', alive: true, health, maxHealth: 100,
    speed: 4, shootRange: 30, detectRange: 40,
    group: { position: { x, y: 0, z }, rotation: { y: 0 }, userData: {} },
    calls: [],
    navigateToward(goal) { this.calls.push({ x: goal.x, z: goal.z }); },
  };
  return bot;
}

test('gunfire is heard only by the bots close enough to hear it', () => {
  const near = fakeBot({ slot: 0, x: 10, z: 0 });
  const far = fakeBot({ slot: 1, x: 90, z: 0 });
  const shooter = fakeBot({ slot: 2, x: 0, z: 0 });
  const { director } = fixture({ bots: [near, far, shooter] });
  const heard = director.hear({ x: 0, z: 0 }, 'shot', { by: shooter });
  assert.equal(heard, 1, 'one bot in range, the shooter is skipped');
  assert.ok(near.heard && near.heard.x === 0 && near.heard.type === 'shot');
  assert.equal(far.heard, undefined);
});

test('a suppressed shot does not carry across the map', () => {
  const mid = fakeBot({ x: 20, z: 0 });
  const { director } = fixture({ bots: [mid] });
  assert.equal(director.hear({ x: 0, z: 0 }, 'shot', { suppressed: true }), 0);
  assert.equal(mid.heard, undefined);
  assert.equal(director.hear({ x: 0, z: 0 }, 'shot'), 1, 'the same shot without a suppressor is heard');
});

test('an explosion is heard from much farther than a gunshot', () => {
  const far = fakeBot({ x: 45, z: 0 });
  const { director } = fixture({ bots: [far] });
  assert.equal(director.hear({ x: 0, z: 0 }, 'shot'), 0, '45 m is out of earshot for a rifle');
  assert.equal(director.hear({ x: 0, z: 0 }, 'explosion'), 1, 'but an explosion reaches');
  assert.equal(far.heard.type, 'explosion');
});

test('a hurt bot runs for cover instead of strafing in the open', () => {
  const bot = fakeBot({ x: 0, z: 0, health: 25 });
  bot.lastDamagedAt = 0;
  const { director } = fixture({ bots: [bot], elapsed: 1 });
  const wall = { minX: -3, maxX: 3, minZ: 1, maxZ: 2, minY: 0, maxY: 1.4 };
  const threat = { x: 0, y: 0, z: -20 };
  const retreating = director.tryCover(bot, threat, [wall], { minX: -40, maxX: 40, minZ: -40, maxZ: 40 }, 1 / 60, 20);
  assert.equal(retreating, true);
  assert.equal(bot.calls.length, 1, 'it moved this frame');
  assert.ok(bot.calls[0].z > wall.maxZ, 'and it moved behind the wall');
  assert.ok(bot.cover && bot.cover.x === 0);
});

test('a healthy bot keeps fighting, a bot with no cover keeps fighting', () => {
  const healthy = fakeBot({ x: 0, z: 0, health: 100 });
  healthy.lastDamagedAt = 0;
  const { director } = fixture({ bots: [healthy], elapsed: 1 });
  const wall = { minX: -3, maxX: 3, minZ: 1, maxZ: 2, minY: 0, maxY: 1.4 };
  assert.equal(director.tryCover(healthy, { x: 0, z: -20 }, [wall], {}, 1 / 60, 20), false);
  assert.equal(healthy.calls.length, 0);

  const hurt = fakeBot({ x: 0, z: 0, health: 20 });
  hurt.lastDamagedAt = 0;
  const { director: d2 } = fixture({ bots: [hurt], elapsed: 1 });
  assert.equal(d2.tryCover(hurt, { x: 0, z: -20 }, [], {}, 1 / 60, 20), false, 'nothing to hide behind');
  assert.equal(hurt.calls.length, 0);
});

test('a bot that never got shot does not break off', () => {
  const bot = fakeBot({ x: 0, z: 0, health: 20 });
  bot.lastDamagedAt = -99;
  const { director } = fixture({ bots: [bot], elapsed: 20 });
  const wall = { minX: -3, maxX: 3, minZ: 1, maxZ: 2, minY: 0, maxY: 1.4 };
  assert.equal(director.tryCover(bot, { x: 0, z: -20 }, [wall], {}, 1 / 60, 20), false);
});

test('team roam goals are split across lanes, so the squad does not single-file', async () => {
  const { TeamDirector } = await import('../src/ai/TeamBots.js');
  const state = { mode: 'tdm', flags: [] };
  const layout = {
    ally: [{ x: 0, z: 10 }, { x: 2, z: 10 }],
    enemy: [{ x: 0, z: -10 }, { x: 2, z: -10 }],
    flags: [{ name: 'A', x: 0, z: 0, r: 3 }],
  };
  const manager = { enemies: [], elapsed: 0 };
  const director = new TeamDirector(manager, state, layout);
  // a fixed "random" makes every bot pick the SAME base point, so any spread comes from the lane
  const goals = [0, 1, 2, 3].map((slot) => {
    const bot = fakeBot({ slot, x: 0, z: 8 });
    bot.team = 'ally';
    return director.pickRoam(bot, null, () => 0.42);
  });
  const xs = goals.map(g => g.x);
  assert.ok(Math.max(...xs) - Math.min(...xs) > 8, `the lanes must pull the goals apart, got ${xs}`);
  assert.equal(new Set(goals.map(g => g.lane)).size, 4, 'four bots, four lanes');
  assert.deepEqual(goals.map(g => g.z), goals.map(() => goals[0].z), 'the lane only moves them sideways');
});

test('a peek owns the movement tick, then retracts to the anchor even after losing sight', () => {
  const bot = fakeBot({health:20});
  const {director,manager} = fixture({bots:[bot],elapsed:1});
  const threat = {x:0,z:-18,at:1};
  Object.assign(bot,{cover:{x:0,z:0},coverUntil:4,coverPhase:'hide',coverPhaseUntil:.9,
    lastDamagedAt:0, lastKnownPlayer:threat, sndRetarget:10, moveToward(p){this.group.position.x=p.x;}});
  assert.equal(director.tryCover(bot,threat,[],50,.05,18),true);
  assert.equal(bot.coverPhase,'peek');
  assert.ok(Math.abs(bot.group.position.x)>.75);
  manager.elapsed=2;
  director.stepBot(bot,.05,null,[],50);
  assert.equal(bot.coverPhase,'hide');
  assert.deepEqual(bot.calls,[{x:0,z:0}]);
  bot.group.position.x=0;
  director.stepBot(bot,.05,null,[],50);
  assert.equal(bot.botCrouch,true);
});

test('a visible incumbent survives small distance changes but switching targets costs reaction time',()=>{
  const bot=fakeBot();
  const a=fakeBot({z:5}), b=fakeBot({z:4.9});
  a.team=b.team='def';
  const {director}=fixture({bots:[bot,a,b],elapsed:1});
  Object.assign(director.state,{cancelPlant(){},cancelDefuse(){}});
  Object.assign(bot,{contactActor:a,inContact:true,contactTime:3,attackCooldown:10,strafeT:2,strafeDir:0,hasLineOfSight:()=>true});
  director.stepBot(bot,.02,null,[],50);
  assert.equal(bot.contactActor,a);
  b.group.position.z=3;
  bot.sndRetarget=0;
  director.stepBot(bot,.02,null,[],50);
  assert.equal(bot.contactActor,b);
  assert.ok(bot.reactionLeft>0);
  assert.equal(bot.targetSpeed,0);
  assert.equal(bot.contactTime,0);
});

test('footstep awareness respects floors, allies, sprint range and recent shots',()=>{
  const near=fakeBot({x:5}), far=fakeBot({x:9}), ally=fakeBot(), upstairs=fakeBot();
  upstairs.group.position.y=12;
  ally.team='ally';
  const {director,manager}=fixture({bots:[near,far,ally,upstairs],elapsed:2});
  const noise=type=>director.hear({x:0,y:0,z:0},type,{playerNoise:true});
  assert.equal(noise('step'),1);
  assert.equal(near.heard.type,'step');
  assert.equal(noise('sprint'),2);
  assert.equal(far.heard.type,'sprint');
  assert.equal(ally.heard,undefined);
  assert.equal(upstairs.heard,undefined);
  director.hear({x:3,z:0},'shot');
  assert.equal(noise('land'),0);
  assert.equal(near.heard.type,'shot');
  manager.elapsed+=1;
  assert.equal(noise('land'),1);
});

test('crouch walking allows a rear approach, not frontal invisibility or sliding stealth',()=>{
  const bot=fakeBot();
  bot.hasLineOfSight=()=>true;
  const {director}=fixture({bots:[bot],elapsed:12});
  const opp={isPlayer:true,player:{crouchBlend:1},pos:{x:0,z:-5}};
  assert.equal(director.canSense(bot,opp,[]),false);
  opp.player.sliding=true;
  assert.equal(director.canSense(bot,opp,[]),true);
  opp.player.sliding=false;
  opp.pos.z=5;
  assert.equal(director.canSense(bot,opp,[]),true);
  bot.hasLineOfSight=()=>false;
  assert.equal(director.canSense(bot,opp,[]),false);
});
