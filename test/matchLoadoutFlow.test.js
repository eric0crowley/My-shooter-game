import { pickTeamSpawn } from '../src/modes/TeamModes.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as THREE from 'three';
import { Weapon, WEAPONS } from '../src/player/Weapon.js';
import { defaultLoadout } from '../src/progression/Loadout.js';
import { GUN_LADDER, tierLoadout } from '../src/modes/GunGame.js';
import { createMatchLifecycle } from '../src/match/Lifecycle.js';

// Execute the production match functions rather than duplicating their ordering.
// Rendering, transport and unrelated gameplay services are lightweight fakes.
const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const modeSrc = readFileSync(new URL('../src/match/ModeControllersBinder.js', import.meta.url), 'utf8');
function actualFrom(src, start, end, context) { const a = src.indexOf(start), b = src.indexOf(end, a); assert.ok(a >= 0 && b > a, start); return vm.runInNewContext(`(${src.slice(a, b).trim()})`, context); }
function actual(start, end, context) { return actualFrom(main, start, end, context); }
function makeWeapon() { const w = Object.create(Weapon.prototype); Object.assign(w, { weapons: WEAPONS.map(x => ({ ...x, ammo: x.mag, cooldown: 0, reloading: false, reloadRemaining: 0 })), index: 0, view: new THREE.Group(), camera: new THREE.PerspectiveCamera(), baseFov: 75, builds: {}, cc0Models: new Map(), cc0Loading: new Map(), loadCC0Model: async () => {}, buildViewModel: () => {} }); return w; }
const noop = () => {};
function prep() {
  const saved = defaultLoadout(); saved.rifle.model = 'ak47'; saved.pistol.model = 'makarov';
  const stale = defaultLoadout(); stale.rifle.model = 'm4a1'; stale.pistol.model = 'deagle';
  const w = makeWeapon(); w.setLoadout(stale); w.rebuilds = 0; w.buildViewModel = () => { w.rebuilds++; }; w.weapons.forEach(x => { x.ammo = 0; x.reloading = true; });
  return { saved, w };
}
function expectSelectedFull(w, saved) {
  for (const slot of ['rifle', 'pistol', 'shotgun', 'sniper']) assert.equal(w.loadout[slot].model, saved[slot].model, slot);
  assert.ok(w.weapons.every(x => x.ammo === x.mag && !x.reloading)); assert.equal(w.lockedSlot, null);
}

test('real team respawn reinstates the selected loadout even if runtime state drifted', () => {
  const { saved, w } = prep(); let placed = 0, resets = 0;
  const ctx = { pickTeamSpawn, enemyMgr: { enemies: [{alive:true,team:'ally',group:{position:{x:1,z:1}}}] }, state: { getTeamLayout: () => ({ ally: [{ x: 1, z: 1 },{x:5,z:1}] }) }, teamPlacePlayer: p => { assert.equal(p.x,5); placed++; }, weapon: w, grenades: { reset: () => resets++ }, getMainMenu: () => ({ loadout: saved }) };
  actualFrom(modeSrc, 'function teamRespawnPlayer() {', 'function teamHudStats()', ctx)();
  assert.equal(placed, 1); assert.equal(resets, 1); expectSelectedFull(w, saved); assert.equal(w.rebuilds, 1, 'one rebuild for team respawn');
});
test('real S&D round spawn reinstates selected loadout and full magazine', () => {
  const { saved, w } = prep(); let positions = 0;
  const ctx = { THREE, armPlayerShield: noop, snd: { playerSide: 'att' }, world: { attackerSpawns: [{ x: 2, z: 3 }], defenderSpawns: [{ x: 3, z: 3 }], playerSpawn: { y: 1.7 }, pickups: [] }, player: { reset: () => positions++, maxHealth: 100 }, weapon: w, grenades: { reset: noop }, bootDiagnostics: { mark: noop }, resetPickups: noop, document: { body: { classList: { remove: noop } } }, sndHold: true, mainMenu: { loadout: saved } };
  actual('function sndPlacePlayer() {', 'function sndBombExploded()', ctx)();
  assert.equal(positions, 1); assert.equal(ctx.player.health, 100); expectSelectedFull(w, saved); assert.equal(w.rebuilds, 1, 'one rebuild for S&D spawn');
});
test('real match reset reapplies selected loadout on normal start without a Gun Game dirty flag', () => {
  const { saved, w } = prep(); const obj = { clear: noop, reset: noop };
  const player = { reset: noop, maxHealth: 100 };
  const state = {
    matchAudioEpoch: 0, currentMatchId: null, skinStage: 0, cameraShake: 0, stepDistance: 0,
    activeMode: 'training', teamRespawn: 0, ggRespawn: 0, uavUntil: 0, strikeQueue: [],
    matchWeaponKills: {}, teamFlagsFx: null, pendingKills: [], gameOver: true, ffaRespawn: 0,
  };
  const { resetGame } = createMatchLifecycle({
    state,
    deps: {
      armPlayerShield: noop, createMatchId: () => 1, showError: noop, opticReticle: null,
      document: { body: { classList: { remove: noop, toggle: noop } }, getElementById: () => ({ checked: false }) },
      clearInput: noop, resetMobileAim: noop, bootDiagnostics: { mark: noop },
      shotEffects: obj, killFx: obj, explosionFx: obj, shells: obj, grenades: obj, barrels: obj,
      resetStamina: noop, stamina: {}, cameraFeel: obj, performanceMeter: obj, perfReport: obj, zombieAudio: obj,
      enemyMgr: { setStylizedZombies: noop, setDetailedBots: noop, start: noop, enemies: [] },
      useDetailedBotModels: () => true, normalizeMode: x => x, isTeamMode: () => false,
      player, world: { playerSpawn: {}, playerSpawnYaw: 0, pickups: [] },
      weapon: w, mainMenu: { loadout: saved }, resetPerks: noop, usesSkillCard: () => false,
      getLanRole: () => null, streakTracker: { setSelected: noop, reset: noop }, streakPrefs: { streaks: [] },
      resetPickups: noop, scoreKeeper: obj, matchStats: { reset: noop }, statsActor: x => x,
      combatFeed: obj, lowHealthEl: null, preferences: { botDifficulty: 'normal' },
      updateHud: noop, updateStreakButton: noop, overScreen: { style: {} }, postMatch: { close: noop }, stopVote: noop,
    },
  });
  resetGame('training');
  expectSelectedFull(w, saved); assert.equal(player.health, 100); assert.equal(w.rebuilds, 1, 'one rebuild for match start');
});

test('real Gun Game equip and respawn keep ladder instead of the saved model', () => {
  const { saved, w } = prep(), tier = GUN_LADDER[3], original = structuredClone(saved); let placed = 0;
  const ctx = { THREE, gunGame: { tier }, tierLoadout, mainMenu: { loadout: saved }, weapon: w, syncTouchAimButton: noop, ggLoadoutDirty: false, updateHud: noop,
    enemyMgr: { enemies: [] }, world: { playerSpawn: { x: 0, y: 1.7, z: 0 }, enemySpawns: [], colliders: [] }, pickRespawn: points => points[0], openYaw: () => 0,
    player: { reset: () => placed++ }, document: { body: { classList: { remove: noop } } } };
  ctx.ggEquip = actual('function ggEquip() {', '// ---------- v1.3 zone name', ctx);
  ctx.ggEquip(); w.current.ammo = 0;
  actualFrom(modeSrc, 'function gunGameRespawn() {', 'function updateGunGame(', ctx)();
  assert.equal(placed, 1); assert.equal(w.current.id, tier.slot); assert.equal(w.loadout[tier.slot].model, tier.model);
  assert.equal(w.current.ammo, w.current.mag); assert.equal(w.lockedSlot, w.index); assert.deepEqual(saved, original);
});

test('regular loadout edit still refreshes the current view immediately', () => { const { saved, w } = prep(); w.setLoadout(saved); assert.equal(w.rebuilds, 1); assert.equal(w.loadout.rifle.model, 'ak47'); });