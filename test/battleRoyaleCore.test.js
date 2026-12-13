import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

import { StormRing, STORM_PHASES } from '../src/modes/battleRoyale/StormRing.js';
import { BR_LOOT_TABLE, absorbBrArmor, applyBrLoot, brLootById, createBrInventory, planBrLootSpawns } from '../src/modes/battleRoyale/BrLoot.js';
import { validateBrLoot } from '../src/modes/battleRoyale/LootRules.js';
import { BR, BrMatchState } from '../src/modes/battleRoyale/BrMatch.js';
import { BrRuntime } from '../src/modes/battleRoyale/BrRuntime.js';
import { NavigationGrid } from '../src/ai/Navigation.js';
import { EnemyManager } from '../src/ai/EnemyManager.js';
import { Player } from '../src/player/Player.js';
import { Weapon } from '../src/player/Weapon.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('1.1 StormRing transitions wait -> shrink -> closed, keeps safe zone inside bounds, and deals outside damage', () => {
  const storm = new StormRing();
  storm.reset(50, () => 0.5);
  assert.equal(storm.state, 'wait');
  assert.equal(storm.contains(0, 0), true);
  assert.equal(storm.damageAt(0, 0, 1), 0);

  // Advance just past phase 0 wait (14 s) into shrink.
  const ev1 = storm.update(STORM_PHASES[0].wait + 1);
  assert.equal(ev1.phaseChanged, true);
  assert.equal(ev1.shrinking, true);
  assert.ok(storm.radius < 50 * 1.15);

  // Advance to far outside the ring and verify damage scales with dt and phase DPS.
  assert.ok(storm.outsideDistance(120, 0) > 50);
  assert.equal(storm.damageAt(120, 0, 2), STORM_PHASES[0].dps * 2);

  // Advance through all phases until fully closed.
  for (let i = 0; i < 120; i++) storm.update(1);
  assert.equal(storm.state, 'closed');
  assert.equal(storm.radius, 0);
  assert.equal(storm.contains(0, 0), false);
  assert.ok(storm.damageAt(0, 0, 1) > 0);
});

test('1.2 every BR loot item obeys LootRules (weapon/ammo/armor only) and inventory/armor work', () => {
  assert.ok(BR_LOOT_TABLE.length >= 12);
  for (const item of BR_LOOT_TABLE) {
    assert.equal(validateBrLoot(item), true, item.id);
  }

  const inv = createBrInventory();
  assert.deepEqual(inv, { weapon: null, ammo: {}, armor: null });

  const pistol = brLootById('pistol-makarov');
  const rifle = brLootById('rifle-ak47');
  const ammo = brLootById('ammo-rifle');
  const light = brLootById('armor-light');
  const heavy = brLootById('armor-heavy');

  const r1 = applyBrLoot(inv, pistol);
  assert.equal(r1.applied, true);
  assert.equal(r1.equipped, true);
  assert.equal(inv.weapon.slot, 'pistol');
  assert.equal(inv.ammo.pistol, 12);

  const r2 = applyBrLoot(inv, rifle);
  assert.equal(r2.equipped, true);
  assert.equal(inv.weapon.slot, 'rifle');
  assert.equal(inv.ammo.rifle, 30);

  applyBrLoot(inv, ammo);
  assert.equal(inv.ammo.rifle, 60);

  // Armor upgrade & no-downgrade protection.
  assert.equal(applyBrLoot(inv, heavy).applied, true);
  assert.equal(inv.armor.value, 100);
  assert.equal(applyBrLoot(inv, light).applied, false);
  assert.equal(inv.armor.value, 100);

  // Gunfire absorbs 60%; depleting clears armor.
  const hit1 = absorbBrArmor(inv, 50);
  assert.equal(hit1.absorbed, 30);
  assert.equal(hit1.hpDamage, 20);
  assert.equal(inv.armor.value, 70);

  const hit2 = absorbBrArmor(inv, 200);
  assert.equal(hit2.absorbed, 70);
  assert.equal(hit2.hpDamage, 130);
  assert.equal(inv.armor, null);
});

test('1.2 planBrLootSpawns places starter weapons near spawns and validated loot across map', () => {
  const spawns = [{ x: -20, z: -20 }, { x: 20, z: 20 }, { x: -20, z: 20 }, { x: 20, z: -20 }];
  const flags = [{ x: 0, z: 0 }, { x: 10, z: 0 }];
  let seed = 1;
  const rng = () => { seed = (seed * 48271) % 2147483647; return (seed - 1) / 2147483646; };
  const planned = planBrLootSpawns({ spawns, flags, bounds: 40, random: rng });
  assert.ok(planned.length >= 16);
  for (const spot of planned) {
    assert.equal(validateBrLoot(spot.item), true);
  }
  // Every spawn has a Tier-1 weapon within 6 m.
  for (const s of spawns) {
    const nearWeapon = planned.some(p => p.item.type === 'weapon' && Math.hypot(p.x - s.x, p.z - s.z) < 6);
    assert.equal(nearWeapon, true);
  }
});

test('1.2 Player storm bypasses armor & Weapon uses finite BR ammo supply + slot locks', () => {
  const cam = new THREE.PerspectiveCamera();
  const player = new Player(cam, [], new THREE.Vector3(0, 1.7, 0));
  const inv = createBrInventory();
  applyBrLoot(inv, brLootById('armor-light'));
  player.armorFilter = (amt) => absorbBrArmor(inv, amt).hpDamage;

  player.damage(50); // 60% absorbed by armor (30), 20 HP taken
  assert.equal(player.health, 80);
  assert.equal(inv.armor.value, 20);

  player.damage(10, null, { bypassArmor: true, bypassShield: true }); // storm bypasses armor
  assert.equal(player.health, 70);
  assert.equal(inv.armor.value, 20);

  const weapon = new Weapon(cam, new THREE.Scene(), () => [], []);
  weapon.allowedSlots = new Set(['rifle']);
  weapon.ammoSupply = { rifle: 10 };
  weapon.setUnarmed(true);
  weapon.setTrigger(true);
  assert.equal(weapon.triggerDown, false, 'unarmed cannot fire');

  weapon.setUnarmed(false);
  const pistolIdx = weapon.weapons.findIndex(w => w.id === 'pistol');
  weapon.switchTo(pistolIdx);
  assert.equal(weapon.current.id, 'rifle', 'locked out of unowned pistol slot');

  weapon.weapons[0].ammo = 20;
  weapon.startReload();
  weapon.update(3.0, { grounded: true, speed: 0 });
  assert.equal(weapon.current.ammo, 30, 'reloaded 10 from finite reserve');
  assert.equal(weapon.ammoSupply.rifle, 0);
});

test('1.3 BrMatchState tracks alive counter, placements, storm eliminations, and last survivor win', () => {
  const st = new BrMatchState();
  const actors = [{ id: 'player', name: 'تو' }, ...Array.from({ length: 7 }, (_, i) => ({ id: `bot${i}`, name: `B${i}` }))];
  st.reset(actors);
  assert.equal(st.aliveCount, BR.size);
  assert.equal(st.phase, 'prep');
  const liveEv = st.update(BR.prep + 0.1);
  assert.equal(liveEv[0]?.type, 'live');

  // Storm kills bot0 (no killer) -> alive drops to 7, placement #8.
  const e1 = st.eliminate('bot0', null);
  assert.equal(e1.place, 8);
  assert.equal(e1.aliveCount, 7);
  assert.equal(e1.over, false);

  // Player eliminates bot1..bot6 -> player is #1 Winner!
  for (let i = 1; i <= 5; i++) {
    const ev = st.eliminate(`bot${i}`, 'player');
    assert.equal(ev.over, false);
  }
  const winEv = st.eliminate('bot6', 'player');
  assert.equal(winEv.over, true);
  assert.equal(winEv.winner, 'player');
  assert.equal(st.stats('player').alive, 1);
  assert.equal(st.stats('player').kills, 6);
  assert.equal(st.stats('player').place, 1);
});

test('1.3 BrDirector runs 7 non-respawning solo bots that loot, flee storm, and never credit storm deaths to player', () => {
  const scene = new THREE.Scene();
  const spawns = [
    new THREE.Vector3(-18, 0, -18),
    new THREE.Vector3(18, 0, -18),
    new THREE.Vector3(-18, 0, 18),
    new THREE.Vector3(18, 0, 18),
  ];
  const manager = new EnemyManager(scene, spawns, [], 40);
  const storm = new StormRing();
  storm.reset(40, () => 0.5);
  const state = new BrMatchState();
  const loot = [{ x: -18, z: -18, item: brLootById('rifle-ak47'), active: true }];
  let picked = 0;

  manager.start('br', {
    state,
    layout: {
      spawns: spawns.map(p => ({ x: p.x, z: p.z })),
      flags: [{ x: 0, z: 0 }],
      centre: { x: 0, z: 0 },
      storm,
      loot,
      onLootPicked: (entry) => { entry.active = false; picked++; },
    },
  });
  state.reset([{ id: 'player', name: 'تو' }, ...manager.enemies.map(e => ({ id: e.brId, name: e.sndName }))]);

  assert.equal(manager.enemies.length, 7);
  assert.equal(manager.br.sameTeam(manager.enemies[0], manager.enemies[1]), false);

  // Move past prep and step 1 frame: bot0 stands on starter loot -> picks it up and arms.
  state.update(BR.prep + 0.1);
  const bot0 = manager.enemies[0];
  bot0.group.position.set(-18, 0, -18);
  manager.update(0.05, null);
  assert.equal(picked, 1);
  assert.equal(bot0.brHasWeapon, true);

  // Put bot1 outside the storm ring -> goalFor points inward toward storm center.
  const bot1 = manager.enemies[1];
  bot1.group.position.set(80, 0, 0);
  const goal = manager.br.goalFor(bot1);
  assert.equal(goal.action, 'storm');
  assert.ok(Math.hypot(goal.x, goal.z) < 10);

  // Storm kill does NOT increment player kills.
  bot1.takeDamage(500, { storm: true, bypassArmor: true });
  assert.equal(bot1.alive, false);
  assert.equal(manager.kills, 0);
  assert.equal(state.aliveCount, 7);

  // Bots do NOT respawn after elapsed time passes.
  manager.update(10, null);
  assert.equal(bot1.alive, false);
});

test('Battle Royale Core is wired into menu, HTML, HUD, Radar, EnemyManager, and main.js', () => {
  assert.match(read('src/ui/MenuV2.js'), /id: 'br'/);
  assert.match(read('index.html'), /id="start-br-btn"/);
  assert.match(read('index.html'), /id="armor-bar"/);
  assert.match(read('src/ui/HUD.js'), /isBr = stats\.mode === 'br'/);
  assert.match(read('src/ui/Radar.js'), /storm = null/);
  assert.match(read('src/ai/EnemyManager.js'), /this\.br = new BrDirector\(/);
  const main = read('src/main.js');
  const combat = read('src/match/CombatFeedbackBinder.js');
  const lifecycle = read('src/match/Lifecycle.js');
  const frameLoop = read('src/match/FrameLoop.js');
  assert.match(main, /mode === 'br'/);
  assert.match(lifecycle, /brRuntime\.start\(/);
  assert.match(frameLoop, /brRuntime\.update\(/);
  assert.match(combat, /brRuntime\.onPlayerDeath\(/);
  assert.match(frameLoop, /weapon\.view\.visible\s*=\s*!scoped\s*&&\s*!weapon\.unarmed/);
});

test('BR regression fixes (r58/TESTER_SEQ 4): real NavigationGrid loot, exact ammo load, vertical Y gate, storm attribution, closed center', () => {
  // 1. planBrLootSpawns works with a real NavigationGrid and puts starter weapons near spawns
  const nav = new NavigationGrid([], 40);
  const spawns = [{ x: -20, z: -20 }, { x: 20, z: -20 }, { x: -20, z: 20 }, { x: 20, z: 20 }];
  let seed = 42;
  const rng = () => { seed = (Math.imul(1664525, seed) + 1013904223) | 0; return (seed >>> 0) / 4294967296; };
  const planned = planBrLootSpawns({ spawns, flags: [{ x: 0, z: 0 }], nav, bounds: 40, random: rng });
  assert.ok(planned.length >= 18, `real NavigationGrid generated ${planned.length} loot entries`);
  for (const s of spawns) {
    assert.ok(planned.some(p => p.item.type === 'weapon' && p.item.tier === 1 && Math.hypot(p.x - s.x, p.z - s.z) < 6));
  }

  // 2. Closed storm center deals full damage consistently with contains(center) === false
  const storm = new StormRing();
  storm.reset(40, () => 0.5);
  storm.update(600);
  assert.equal(storm.state, 'closed');
  assert.equal(storm.contains(storm.centerX, storm.centerZ), false);
  assert.equal(storm.damageAt(storm.centerX, storm.centerZ, 1), 22);

  // 3. BrRuntime: exact ammo budget on Makarov pickup (9 mag + 3 reserve = 12), vertical Y gate, and storm death attribution
  const br = new BrRuntime();
  br.allowedSlots = new Set();
  br.inventory = createBrInventory();
  const makarov = BR_LOOT_TABLE.find(i => i.id === 'pistol-makarov');
  const weapons = [
    { id: 'rifle', mag: 30, ammo: 0 },
    { id: 'shotgun', mag: 8, ammo: 0 },
    { id: 'pistol', mag: 9, ammo: 0 },
    { id: 'sniper', mag: 5, ammo: 0 },
  ];
  const mockWeapon = {
    unarmed: true,
    index: 0,
    weapons,
    loadout: { rifle: {}, shotgun: {}, pistol: {}, sniper: {} },
    setLoadout(l) { this.loadout = l; this.weapons.forEach(w => { w.ammo = w.mag; }); },
    setUnarmed(v) { this.unarmed = v; },
    switchTo(i) { this.index = i; },
    buildViewModel() {},
    setTrigger() {},
  };
  // Put loot at y=0 and player 10 m above (y=11.7 -> feet ~10): must NOT pick up
  br.loot = [{ x: 0, y: 0, z: 0, item: makarov, active: true }];
  br.state.reset([{ id: 'player', name: 'تو' }, { id: 'br-0', name: 'bot0' }]);
  br.state.update(BR.prep + 0.1);
  const playerStub = { alive: true, health: 100, damage(d) { this.health -= d; if (this.health <= 0) this.alive = false; } };
  const dummyDeps = {
    camera: { position: new THREE.Vector3(0, 11.7, 0) },
    player: playerStub,
    weapon: mockWeapon,
    enemyMgr: { kills: 0, lastAttacker: { brId: 'br-0', sndName: 'bot0' } },
    combatFeed: { showBanner() {}, botKill() { throw new Error('storm death must not credit botKill'); } },
    soundEffects: { pickup() {}, tone() {}, matchStart() {}, death() {} },
    endGame() {},
    updateHud() {},
    scoreKeeper: { died() {} },
    clearInput() {},
    matchStats: { playerDied(actor) { assert.equal(actor, null); } },
    statsActor: (by) => by,
  };
  br.update(0.05, dummyDeps);
  assert.equal(br.loot[0].active, true, 'player 10m above cannot pick up ground loot');

  // Drop player to ground y=1.7 -> picks up Makarov: 9 in mag + 3 reserve = 12 total (not 21)
  dummyDeps.camera.position.set(0, 1.7, 0);
  br.update(0.05, dummyDeps);
  assert.equal(br.loot[0].active, false);
  assert.equal(mockWeapon.unarmed, false);
  assert.equal(weapons[2].ammo, 9);
  assert.equal(br.inventory.ammo.pistol, 3);

  // Storm kills player even with stale lastAttacker = bot0 -> attributed to storm (null), not bot0
  br.storm = storm;
  br.update(10, dummyDeps);
  assert.equal(playerStub.alive, false);
  assert.equal(br.lastDeathByStorm, true);
  br.onPlayerDeath(dummyDeps);
  assert.equal(br.state.actors.get('player').alive, false);
  assert.equal(br.state.stats('br-0').kills, 0);
});

test('BR sync Player.onDeath storm race, Player.eyeNow() crouch/slide height gate, and BrDirector bot vertical pickup gate', () => {
  const storm = new StormRing();
  storm.reset(40, () => 0.5);
  storm.update(600); // closed: center damage = 22/s

  // 1. Real Player with synchronous onDeath callback matching main.js wiring
  const cam = new THREE.PerspectiveCamera();
  const realPlayer = new Player(cam, [], new THREE.Vector3(0, 0, 0));
  realPlayer.health = 1;
  const br = new BrRuntime();
  br.storm = storm;
  br.state.reset([{ id: 'player', name: 'تو' }, { id: 'br-0', name: 'bot0' }]);
  br.state.update(BR.prep + 0.1);
  let diedActor = 'unset';
  let botKillBanner = false;
  const deps = {
    camera: cam,
    player: realPlayer,
    weapon: { unarmed: true, setTrigger() {} },
    enemyMgr: { kills: 0, lastAttacker: { brId: 'br-0', sndName: 'bot0' } },
    combatFeed: { showBanner() {}, botKill() { botKillBanner = true; } },
    soundEffects: { pickup() {}, tone() {}, matchStart() {}, death() {} },
    endGame() {},
    updateHud() {},
    scoreKeeper: { died() {} },
    clearInput() {},
    matchStats: { playerDied(actor) { diedActor = actor; } },
    statsActor: (by) => by,
  };
  realPlayer.onDeath = () => br.onPlayerDeath(deps);

  // Lethal storm tick fires onDeath synchronously inside Player.damage()
  br.update(1, deps);
  assert.equal(realPlayer.alive, false);
  assert.equal(diedActor, null, 'synchronous storm death must not attribute to stale lastAttacker');
  assert.equal(botKillBanner, false);
  assert.equal(br.state.stats('br-0').kills, 0);
  assert.equal(br.lastDeathByStorm, false);

  // 2. Non-lethal storm tick clears lastDeathByStorm so subsequent gunfire still credits bot0
  realPlayer.reset(new THREE.Vector3(0, 0, 0), 0);
  br.state.reset([{ id: 'player', name: 'تو' }, { id: 'br-0', name: 'bot0' }]);
  br.state.update(BR.prep + 0.1);
  diedActor = 'unset';
  br.update(0.5, deps); // 11 dmg (non-lethal: 89 HP left)
  assert.equal(realPlayer.alive, true);
  assert.equal(br.lastDeathByStorm, false);
  realPlayer.damage(200, new THREE.Vector3(5, 0, 0), { bypassShield: true }); // lethal gunfire
  assert.equal(realPlayer.alive, false);
  assert.equal(diedActor?.brId, 'br-0');
  assert.equal(br.state.stats('br-0').kills, 1);

  // 3. Crouched/sliding player at 2.3m above ground loot (eye = crouchHeight 1.12 -> cam.y = 3.42) must NOT pick up y=0 loot
  realPlayer.reset(new THREE.Vector3(0, 0, 0), 0);
  br.clear();
  br.storm = new StormRing();
  br.storm.reset(40, () => 0.5);
  br.state.reset([{ id: 'player', name: 'تو' }, { id: 'br-0', name: 'bot0' }]);
  br.state.update(BR.prep + 0.1);
  realPlayer.crouchBlend = 1;
  cam.position.set(0, 2.3 + realPlayer.eyeNow(), 0);
  const armor = BR_LOOT_TABLE.find(i => i.id === 'armor-light');
  br.loot = [{ x: 0, y: 0, z: 0, item: armor, active: true }];
  br.update(0.05, deps);
  assert.equal(br.loot[0].active, true, 'crouched player 2.3m above cannot pick up ground loot');

  // Same-floor crouched pickup (feet at y=0, cam.y = eyeNow()) succeeds
  cam.position.set(0, realPlayer.eyeNow(), 0);
  br.update(0.05, deps);
  assert.equal(br.loot[0].active, false, 'crouched player on same floor picks up ground loot');

  // 4. BrDirector bot at y=10 cannot pick up loot at y=0, while same-floor bot picks it up
  const scene = new THREE.Scene();
  let botPicked = 0;
  const botSpawns = [new THREE.Vector3(-18, 0, -18), new THREE.Vector3(18, 0, -18), new THREE.Vector3(-18, 0, 18), new THREE.Vector3(18, 0, 18)];
  const botLoot = [{ x: -18, y: 0, z: -18, item: BR_LOOT_TABLE[0], active: true }];
  const mgr = new EnemyManager(scene, botSpawns, [], 40);
  const botState = new BrMatchState();
  mgr.start('br', {
    state: botState,
    layout: {
      spawns: botSpawns.map(p => ({ x: p.x, z: p.z })),
      flags: [{ x: 0, z: 0 }],
      centre: { x: 0, z: 0 },
      storm: br.storm,
      loot: botLoot,
      onLootPicked: (e) => { e.active = false; botPicked++; },
    },
  });
  botState.reset([{ id: 'player', name: 'تو' }, ...mgr.enemies.map(e => ({ id: e.brId, name: e.sndName }))]);
  botState.update(BR.prep + 0.1);
  const bot0 = mgr.enemies[0];
  bot0.group.position.set(-18, 10, -18);
  mgr.br.pickupNearbyLoot(bot0);
  assert.equal(botPicked, 0, 'bot 10m above cannot pick up ground loot');
  bot0.group.position.set(-18, 0, -18);
  mgr.br.pickupNearbyLoot(bot0);
  assert.equal(botPicked, 1, 'bot on same floor picks up ground loot');
});

test('BR equipPickedWeapon clamps shrinking magazine to target.mag, preserves total ammo, and guards Weapon reload on overfull mags', () => {
  const cam = new THREE.PerspectiveCamera();
  const scene = new THREE.Scene();
  const weapon = new Weapon(cam, scene, () => [], []);
  weapon.buildViewModel = () => {};
  const br = new BrRuntime();
  br.inventory = createBrInventory();
  weapon.allowedSlots = br.allowedSlots;
  weapon.ammoSupply = br.inventory.ammo;

  // 1. Tester scenario: AK47 + valid extmag (cap 45) -> reload to 45/45 -> pick Tier-3 Carbine (cap 30)
  weapon.setBuilds({ ak47: { ammo: 'extmag' } });
  weapon.setLoadout({ rifle: { model: 'ak47' } }, { deferViewBuild: true });
  for (const w of weapon.weapons) w.ammo = 0; // match start unarmed/empty
  const ak = weapon.weapons.find(w => w.id === 'rifle');
  assert.equal(ak.mag, 45);
  const akLoot = brLootById('rifle-ak47');
  const ammoPack = brLootById('ammo-rifle');
  const carbineLoot = brLootById('rifle-carbine');

  applyBrLoot(br.inventory, akLoot); // +30
  applyBrLoot(br.inventory, ammoPack); // +30 -> 60 total
  br.allowedSlots.add('rifle');
  br.equipPickedWeapon(weapon, akLoot); // fills 45/15 (60 total)
  assert.equal(weapon.current.ammo, 45);
  assert.equal(br.inventory.ammo.rifle, 15);

  applyBrLoot(br.inventory, carbineLoot); // +30 -> 45 in reserve (90 total)
  br.equipPickedWeapon(weapon, carbineLoot); // Carbine cap is 30 -> must clamp to 30/60 (90 total)
  assert.equal(weapon.current.mag, 30);
  assert.equal(weapon.current.ammo, 30, 'mag must never exceed target.mag');
  assert.equal(br.inventory.ammo.rifle, 60, 'excess 15 rounds returned to reserve');
  assert.equal(weapon.current.ammo + br.inventory.ammo.rifle, 90, 'total ammo strictly conserved');

  // 2. Shrink with half-full (20/45 + 5 reserve -> 25/30 + 0 reserve) & empty (0/45 + 12 -> 12/30 + 0)
  weapon.setLoadout({ rifle: { model: 'ak47' } }, { deferViewBuild: true });
  weapon.weapons.find(w => w.id === 'rifle').ammo = 20;
  br.inventory.ammo.rifle = 5;
  br.equipPickedWeapon(weapon, carbineLoot);
  assert.equal(weapon.current.ammo, 25);
  assert.equal(br.inventory.ammo.rifle, 0);

  weapon.setLoadout({ rifle: { model: 'ak47' } }, { deferViewBuild: true });
  weapon.weapons.find(w => w.id === 'rifle').ammo = 0;
  br.inventory.ammo.rifle = 12;
  br.equipPickedWeapon(weapon, carbineLoot);
  assert.equal(weapon.current.ammo, 12);
  assert.equal(br.inventory.ammo.rifle, 0);

  // 3. Grow mag (30/30 Carbine + 20 reserve -> AK47 w/ extmag cap 45 -> 45/5, total 50)
  weapon.setLoadout({ rifle: { model: 'carbine' } }, { deferViewBuild: true });
  weapon.weapons.find(w => w.id === 'rifle').ammo = 30;
  br.inventory.ammo.rifle = 20;
  br.equipPickedWeapon(weapon, akLoot);
  assert.equal(weapon.current.mag, 45);
  assert.equal(weapon.current.ammo, 45);
  assert.equal(br.inventory.ammo.rifle, 5);

  // 4. Weapon.startReload & Weapon.update guard when magazine is artificially overfull
  weapon.setLoadout({ rifle: { model: 'carbine' } }, { deferViewBuild: true });
  const w = weapon.current;
  w.ammo = 45; // > w.mag (30)
  br.inventory.ammo.rifle = 10;
  weapon.startReload();
  assert.equal(w.reloading, false, 'startReload must reject overfull mag (ammo >= mag)');

  w.reloading = true;
  w.reloadRemaining = 0;
  weapon.update(0.05, { grounded: true, speed: 0 });
  assert.equal(w.reloading, false);
  assert.equal(w.ammo, 45, 'update must clamp take >= 0 and never subtract ammo');
  assert.equal(br.inventory.ammo.rifle, 10, 'update must never invent reserve ammo from negative take');
});
