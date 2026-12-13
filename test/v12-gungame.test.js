import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GunGameState, GUN_LADDER, totalKills, pickRespawn, tierLoadout, GG_BOT_SIM, openYaw } from '../src/modes/GunGame.js';
import { shahrakLayout, shahrakColliders } from '../src/maps/ShahrakLayout.js';
import { WEAPON_MODELS, defaultLoadout, normalizeLoadout } from '../src/progression/Loadout.js';
import { EnemyManager } from '../src/ai/EnemyManager.js';
import * as THREE from 'three';

test('gun game ladder: 8 real weapons, every slot used, ends on a pistol', () => {
  assert.equal(GUN_LADDER.length, 8);
  for (const t of GUN_LADDER) assert.ok(WEAPON_MODELS[t.slot].some(m => m.id === t.model), `${t.slot}/${t.model} exists`);
  assert.deepEqual([...new Set(GUN_LADDER.map(t => t.slot))].sort(), ['pistol', 'rifle', 'shotgun', 'sniper']);
  assert.equal(GUN_LADDER.at(-1).slot, 'pistol');
  assert.equal(new Set(GUN_LADDER.map(t => t.slot + t.model)).size, 8, 'no weapon twice');
  assert.equal(totalKills(), 13);
});

test('gun game: kills promote, a death costs only the tier progress, the last weapon wins', () => {
  const g = new GunGameState(GUN_LADDER, () => .5); g.reset(6);
  assert.equal(g.level, 0); assert.equal(g.tier.model, 'm4a1');
  assert.deepEqual(g.playerKill(), { promoted: false, won: false, tier: GUN_LADDER[0] });
  g.playerDied(); assert.equal(g.tierKills, 0); assert.equal(g.level, 0);
  g.playerKill(); const r = g.playerKill();
  assert.ok(r.promoted && !r.won); assert.equal(r.tier.model, 'ak47'); assert.equal(g.level, 1);
  let last;
  for (let i = 0; i < 100 && !g.finished; i++) last = g.playerKill();
  assert.ok(last.won); assert.equal(g.finished, 'player'); assert.equal(g.rank, 1);
  assert.deepEqual(g.playerKill().won, false, 'no progress after the match ended');
});

test('gun game bots: killing the player and simulated fights move bots up; a bot can win', () => {
  const g = new GunGameState(GUN_LADDER, () => 0); g.reset(3);
  const r = g.playerDied(2); assert.equal(r.bot.id, 2); assert.equal(g.bots[2].level, 1); assert.equal(g.leader.id, 2);
  assert.equal(g.rank, 2);
  assert.equal(g.update(GG_BOT_SIM[0] - 1), null, 'no fight before the timer');
  const sim = g.update(5); assert.ok(sim && sim.bot);
  for (let i = 0; i < 10 && !g.finished; i++) g.botScored(2);
  assert.equal(g.finished, 'bot'); assert.equal(g.winner.id, 2);
  assert.equal(g.update(100), null);
  assert.equal(g.playerDied(99), null, 'unknown bot ids are ignored');
});

test('gun game helpers: respawn far from bots; tier loadout keeps skins and is valid', () => {
  const pts = [{ x: 0, z: 20 }, { x: 0, z: -20 }, { x: 18, z: 0 }];
  assert.deepEqual(pickRespawn(pts, [{ x: 0, z: 19 }, { x: 15, z: 2 }]), { x: 0, z: -20 });
  assert.deepEqual(pickRespawn(pts, []), pts[0]);
  const base = defaultLoadout(); base.rifle.skin = 'factory';
  const lo = tierLoadout(base, GUN_LADDER[1]);
  assert.equal(lo.rifle.model, 'ak47'); assert.equal(lo.rifle.skin, base.rifle.skin);
  assert.equal(base.rifle.model, 'carbine', 'the saved loadout is not modified');
  assert.deepEqual(normalizeLoadout(lo), lo);
});

test('EnemyManager runs gun game as respawning bots with stable slots and remembers the attacker', () => {
  const scene = new THREE.Scene();
  const mgr = new EnemyManager(scene, [new THREE.Vector3(5, 0, 5), new THREE.Vector3(-5, 0, -5)], [], 30);
  mgr.loadRigged = () => {};
  mgr.start('gungame');
  assert.equal(mgr.mode, 'gungame');
  const bots = mgr.enemies.filter(e => e.kind === 'bot');
  assert.equal(bots.length, 6); assert.deepEqual(bots.map(b => b.slot), [0, 1, 2, 3, 4, 5]);
  assert.equal(mgr.lastAttacker, null);
  bots[0].alive = false; mgr.onKill(bots[0]);
  assert.ok(bots[0].respawnAt > mgr.elapsed, 'gun game bots respawn');
  mgr.start('nonsense'); assert.equal(mgr.mode, 'training');
});

test('gun game wiring: menu card, HUD panel, weapon lock, death → respawn instead of game over', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /id="start-gungame-btn"/); assert.match(html, /id="gg-panel"/); assert.match(html, /id="over-title"/);
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const combat = readFileSync(new URL('../src/match/CombatFeedbackBinder.js', import.meta.url), 'utf8');
  assert.match(combat, /activeMode === 'gungame'\) \{ gunGameDeath\(\);/);
  // v1.5 menu 2: the card selects the mode, launchMode() starts it
  assert.match(main, /function launchMode\(mode\) \{[\s\S]*?startGame\(mode\);\n\}/);
  assert.match(main, /initMenuV2\(startScreen, \{[\s\S]*?launch: launchMode/);
  const menu = readFileSync(new URL('../src/ui/MenuV2.js', import.meta.url), 'utf8');
  assert.match(menu, /\{ id: 'gungame', btn: 'start-gungame-btn'/);
  const weapon = readFileSync(new URL('../src/player/Weapon.js', import.meta.url), 'utf8');
  assert.match(weapon, /setGunGameTier\(loadout, slot\)/);
  assert.match(weapon, /this\.lockedSlot !== null && this\.lockedSlot !== undefined && i !== this\.lockedSlot\) return/);
});

test('gun game respawn facing: never into a wall on Shahrak', () => {
  const layout = shahrakLayout(), colliders = shahrakColliders(layout);
  const free = (p, yaw) => { let d = 0; const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
    while (d < 20 && !colliders.some(b => { const x = p.x + dx * (d + .5), z = p.z + dz * (d + .5); return x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ && b.maxY > 1.6 && (b.minY || 0) < 1.6; })) d += .5; return d; };
  for (const p of [layout.playerSpawn, ...layout.enemySpawns]) assert.ok(free(p, openYaw(p, colliders)) >= 6, `open view at ${p.x},${p.z}`);
  assert.ok(Math.abs(openYaw({ x: 0, z: 10 }, []) - 0) < .01, 'no walls: face the middle');
});
