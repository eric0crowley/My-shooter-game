import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { SIGNATURE_SKINS, UNIVERSAL_FX, KILL_FX, skinFx, skinAllowed, reactiveStage, stageReact, MYTHIC_LEVELS, MYTHIC_MAX, MYTHIC_CARD_PRICE } from '../src/progression/SkinFx.js';
import { WEAPON_SKINS, WEAPON_MODELS, normalizeLoadout, defaultLoadout, getSkin } from '../src/progression/Loadout.js';
import { Wallet, WALLET_KEY, getProgression } from '../src/progression/Crates.js';
import { loadGameData, PROGRESSION_JSON } from '../test-support/catalog-helper.js';

loadGameData();
import { KillFx, restoreKillFx, isFxTarget } from '../src/combat/KillFx.js';
import { tierLoadout, GUN_LADDER } from '../src/modes/GunGame.js';

const memStore = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), m }; };
const models = Object.values(WEAPON_MODELS).flat().map(m => m.id);

test('signature lines: two skins for every weapon model, unique ids, every top skin has effects', () => {
  for (const id of models) assert.equal(SIGNATURE_SKINS.filter(s => s.weapon === id).length, 2, id);
  assert.equal(new Set(WEAPON_SKINS.map(s => s.id)).size, WEAPON_SKINS.length);
  for (const s of WEAPON_SKINS.filter(k => k.rarity === 'legendary' || k.rarity === 'mythic')) {
    const fx = s.fx || UNIVERSAL_FX[s.id]; assert.ok(fx && Number.isInteger(fx.tracer), `${s.id} has a tracer colour`);
    if (s.rarity === 'mythic') { assert.ok(KILL_FX[fx.kill], `${s.id} kill effect`); assert.ok(s.animated && s.reactive); }
  }
  assert.ok(new Set(Object.values(UNIVERSAL_FX).concat(SIGNATURE_SKINS.map(s => s.fx).filter(Boolean)).map(f => f.kill).filter(Boolean)).size === 4, 'all four kill effects are used');
});

test('signature skins only fit their model (loadout validation + gun game tiers)', () => {
  assert.ok(skinAllowed(getSkin('ak-persepolis'), 'ak47')); assert.ok(!skinAllowed(getSkin('ak-persepolis'), 'm4a1'));
  assert.ok(skinAllowed(getSkin('royal'), 'm4a1'));
  const lo = defaultLoadout(); lo.rifle = { ...lo.rifle, model: 'ak47', skin: 'ak-persepolis' };
  assert.equal(normalizeLoadout(lo).rifle.skin, 'ak-persepolis');
  lo.rifle.model = 'm4a1'; assert.equal(normalizeLoadout(lo).rifle.skin, 'factory', 'wrong model → factory');
  const gg = normalizeLoadout(tierLoadout({ ...defaultLoadout(), rifle: { model: 'ak47', skin: 'ak-persepolis', wear: 'mw', seed: 0 } }, GUN_LADDER[0]));
  assert.equal(gg.rifle.model, 'm4a1'); assert.equal(gg.rifle.skin, 'factory');
});

test('skinFx: legendary shows everything, mythic unlocks by level 1..8, cosmetic only', () => {
  assert.deepEqual(skinFx(getSkin('factory')), { tracer: null, flash: null, kill: null, killPower: 1, stages: 1, baseReact: 0 });
  const leg = skinFx(getSkin('royal')); assert.equal(leg.kill, 'gold'); assert.ok(leg.tracer); assert.equal(leg.stages, 1);
  const m = getSkin('circuit');
  assert.equal(skinFx(m, 1).tracer, null); assert.ok(skinFx(m, 2).tracer); assert.equal(skinFx(m, 2).flash, null);
  assert.ok(skinFx(m, 3).flash); assert.equal(skinFx(m, 3).kill, null); assert.equal(skinFx(m, 4).kill, 'dissolve');
  assert.equal(skinFx(m, 5).stages, 2); assert.equal(skinFx(m, 6).stages, 3); assert.equal(skinFx(m, 7).killPower, 1.7);
  assert.equal(skinFx(m, 8).baseReact, .3); assert.deepEqual(skinFx(m, 99), skinFx(m, 8));
  assert.equal(MYTHIC_LEVELS.length, MYTHIC_MAX);
  for (const s of WEAPON_SKINS) assert.ok(!('damage' in s) && !('fireRate' in s) && !('spread' in s), 'skins never carry stats');
});

test('reactive camo: three stages by streak, capped by the unlocked stages', () => {
  assert.equal(reactiveStage(0, 3), 1); assert.equal(reactiveStage(3, 3), 2); assert.equal(reactiveStage(6, 3), 3);
  assert.equal(reactiveStage(9, 2), 2); assert.equal(reactiveStage(9, 1), 1);
  assert.equal(stageReact(1), 0); assert.equal(stageReact(3), 1); assert.equal(stageReact(1, .3), .3);
});

test('mythic cards: buy, duplicates, upgrade to 8, persisted and validated', () => {
  const store = memStore(); const w = new Wallet(store);
  assert.equal(w.cards, 0); assert.equal(w.mythicLevel('circuit'), 1);
  assert.equal(w.upgradeMythic('circuit'), 0, 'not owned, no cards');
  w.coins = MYTHIC_CARD_PRICE * 10; assert.ok(w.buyCard()); assert.equal(w.cards, 1); assert.equal(w.coins, MYTHIC_CARD_PRICE * 9);
  w.owned.add('circuit'); assert.equal(w.upgradeMythic('circuit'), 2); assert.equal(w.cards, 0);
  assert.equal(w.upgradeMythic('royal'), 0, 'legendaries have no levels');
  w.cards = 20; for (let i = 0; i < 10; i++) w.upgradeMythic('circuit');
  assert.equal(w.mythicLevel('circuit'), MYTHIC_MAX); assert.equal(w.cards, 20 - 6);
  const again = new Wallet(store); assert.equal(again.mythicLevel('circuit'), 8); assert.equal(again.cards, 14);
  store.setItem(WALLET_KEY, JSON.stringify({ coins: 5, cards: -3, levels: { circuit: 42, royal: 4, nope: 3 } }));
  const bad = new Wallet(store); assert.equal(bad.cards, 0); assert.deepEqual(bad.levels, { circuit: 8 });
  assert.deepEqual(PROGRESSION_JSON().duplicates.mythic_cards, { legendary: 1, mythic: 3 });
  assert.equal(getProgression().duplicates.cards.mythic, 3);
  // a duplicate mythic from a crate gives cards
  const w2 = new Wallet(memStore()); w2.grantCrate('black', 60); w2.owned.add('circuit'); w2.owned.add('nebula');
  for (const s of WEAPON_SKINS.filter(k => k.rarity === 'mythic')) w2.owned.add(s.id);
  let got = 0; for (let i = 0; i < 60 && !got; i++) { const r = w2.open('black', () => .999); if (r?.duplicate && r.skin.rarity === 'mythic') got = r.cards; }
  assert.equal(got, 3);
});

test('KillFx: swaps only drawn meshes, restores on respawn, particles expire', () => {
  const scene = new THREE.Scene(); const fx = new KillFx(scene);
  const group = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const hit = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ colorWrite: false }));
  group.add(body, hit); scene.add(group);
  const enemy = { group, deathRemaining: 1 };
  const own = body.material;
  assert.ok(isFxTarget(body)); assert.ok(!isFxTarget(hit));
  assert.ok(fx.play(enemy, 'gold')); assert.notEqual(body.material, own); assert.equal(hit.material.colorWrite, false);
  assert.ok(fx.points.visible);
  assert.equal(fx.play(enemy, 'nope'), false);
  for (let i = 0; i < 40; i++) fx.update(.1, i * .1);
  assert.equal(fx.points.visible, false); assert.equal(fx.active.length, 0);
  restoreKillFx(enemy); assert.equal(body.material, own); assert.equal(enemy.fxSaved, null);
  fx.play(enemy, 'dissolve'); fx.update(.5); assert.ok(fx.materials.dissolve.opacity < 1); fx.clear(); assert.equal(body.material, own);
  // Elevated floors (e.g. Alcatraz quay y=2.6) must clamp particles to enemy floor, not y=0.02 underground
  group.position.set(10, 2.6, -20);
  fx.play(enemy, 'gold', 1.7);
  for (let i = 0; i < 6; i++) fx.update(.05, i * .05);
  const ys = [];
  for (let i = 0; i < fx.pos.length; i += 3) if (fx.pos[i + 1] > -90) ys.push(fx.pos[i + 1]);
  assert.ok(ys.length > 0 && ys.every(y => y >= 2.6));
  fx.dispose(); assert.equal(fx.points.parent, null);
});

test('skins 2.0 wiring: weapon applies tracer/flash colours, kills trigger the effect, menu panel exists', () => {
  const weapon = readFileSync(new URL('../src/player/Weapon.js', import.meta.url), 'utf8');
  assert.match(weapon, /tracers\?\.mesh\?\.material\?\.color\?\.setHex\(this\.skinFx\.tracer \?\? 0xffd28a\)/);
  const combat = readFileSync(new URL('../src/match/CombatFeedbackBinder.js', import.meta.url), 'utf8');
  const frameLoop = readFileSync(new URL('../src/match/FrameLoop.js', import.meta.url), 'utf8');
  assert.match(combat, /killFx\.play\(enemy, weapon\.skinFx\.kill, weapon\.skinFx\.killPower\)/);
  assert.match(frameLoop, /reactiveStage\(scoreKeeper\.streak/);
  assert.match(readFileSync(new URL('../index.html', import.meta.url), 'utf8'), /id="mythic-panel"/);
  assert.match(readFileSync(new URL('../src/ai/EnemyManager.js', import.meta.url), 'utf8'), /restoreKillFx\(this\)/);
});
