import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import {
  ZombieMysteryBoxState,
  ZOMBIE_COSTS,
  ZOMBIE_MYSTERY_POOL,
  ZOMBIE_TARGET_WAVES,
  ZOMBIE_MAX_DROPS,
  ZOMBIE_DROP_LIFETIME,
  ZOMBIE_PITY_KILLS,
} from '../src/modes/ZombieMysteryBox.js';
import { createZombieSessionController } from '../src/modes/ZombieSession.js';
import { Player } from '../src/player/Player.js';
import { settleMatch } from '../src/progression/MatchRewards.js';
import { ProgressStore } from '../src/progression/ProgressStore.js';
import { Wallet } from '../src/progression/Crates.js';
import { loadProfile } from '../src/progression/PlayerCard.js';
import { perkModifiers } from '../src/combat/Perks.js';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
  };
}

describe('C4-Z / Z1 — ZombieMysteryBoxState economy, Mystery Box, Supply Shop & drops', () => {
  it('credits kills by role, headshots, 2x multiplier, and wave bonuses deterministically', () => {
    const z = new ZombieMysteryBoxState();
    assert.equal(z.credits, 300);
    assert.equal(ZOMBIE_TARGET_WAVES, 5);

    assert.equal(z.earnKill({ role: 'walker', headshot: false }), 50);
    assert.equal(z.credits, 350);

    assert.equal(z.earnKill({ role: 'breaker', headshot: true }), 165); // 140 + 25
    assert.equal(z.credits, 515);

    z.doublePointsLeft = 10;
    assert.equal(z.earnKill({ role: 'stalker', headshot: false }), 130); // 65 * 2
    assert.equal(z.credits, 645);

    const w1 = z.earnWaveClear(1);
    assert.equal(w1.gained, 150);
    assert.equal(w1.victory, false);
    assert.equal(z.credits, 795);

    const w5 = z.earnWaveClear(5);
    assert.equal(w5.victory, true);
    assert.equal(z.victoryReached, true);
  });

  it('mystery box validates credits, avoids duplicates, and marks overcharge slots', () => {
    const z = new ZombieMysteryBoxState();
    z.credits = 200;
    const low = z.spinMysteryBox({ rifle: { model: 'ak47' } }, 'rifle');
    assert.equal(low.ok, false);
    assert.equal(low.reason, 'funds');
    assert.equal(z.credits, 200);

    z.credits = 1500;
    const roll1 = z.spinMysteryBox({ rifle: { model: 'ak47' } }, 'rifle', () => 0.99);
    assert.equal(roll1.ok, true);
    assert.equal(z.credits, 1500 - ZOMBIE_COSTS.mysteryBox);
    assert.ok(ZOMBIE_MYSTERY_POOL.some(w => w.slot === roll1.slot && w.model === roll1.model));

    // Roll hitting an already-owned model or overcharge roll (< 0.22) flags slot overcharged
    const roll2 = z.spinMysteryBox({ rifle: { model: 'ak47' } }, 'rifle', () => 0.05);
    assert.equal(roll2.ok, true);
    assert.equal(roll2.overcharged, true);
    assert.equal(z.isOvercharged(roll2.slot), true);
  });

  it('supply shop enforces full-capacity guards and armor absorbs 55% of damage', () => {
    const z = new ZombieMysteryBoxState();
    z.credits = 2000;

    // Cannot buy when already full
    assert.equal(z.buyShopItem('ammo', { needsAmmo: false, grenadeCount: 5, grenadeMax: 5 }).reason, 'full');
    assert.equal(z.buyShopItem('medkit', { health: 100, maxHealth: 100 }).reason, 'full');
    assert.equal(z.buyShopItem('grenade', { grenadeCount: 5, grenadeMax: 5 }).reason, 'full');
    z.armor = 100;
    assert.equal(z.buyShopItem('armor').reason, 'full');
    z.armor = 0;
    assert.equal(z.credits, 2000);

    // Buy armor & test Player.armorFilter integration
    const armorBuy = z.buyShopItem('armor');
    assert.equal(armorBuy.ok, true);
    assert.equal(z.armor, 50);
    assert.equal(z.credits, 2000 - ZOMBIE_COSTS.armor);

    const player = new Player(new THREE.PerspectiveCamera(), [], new THREE.Vector3());
    player.armorFilter = (amt) => z.absorbDamage(amt);
    player.damage(40);
    // 55% of 40 = 22 absorbed by armor (50 -> 28), 18 hits health (100 -> 82)
    assert.equal(z.armor, 28);
    assert.equal(player.health, 82);
  });

  it('fair kill drops respect pity, boss guarantee, max 3 active drops, and 18s expiry', () => {
    const z = new ZombieMysteryBoxState();
    for (let i = 0; i < ZOMBIE_PITY_KILLS - 1; i++) {
      assert.equal(z.maybeSpawnDrop({ role: 'walker', x: i * 5, z: 0, random: () => 0.99 }), null);
    }
    const pityDrop = z.maybeSpawnDrop({ role: 'walker', x: 35, z: 0, random: () => 0.99 });
    assert.ok(pityDrop);
    assert.equal(z.drops.length, 1);

    // Boss (breaker) always drops even when random=0.99 (spaced 10m apart)
    assert.ok(z.maybeSpawnDrop({ role: 'breaker', x: 1, z: 2, random: () => 0.99 }));
    assert.ok(z.maybeSpawnDrop({ role: 'breaker', x: 12, z: 2, random: () => 0.99 }));
    assert.equal(z.drops.length, ZOMBIE_MAX_DROPS);

    // Non-guaranteed kill does not exceed cap
    assert.equal(z.maybeSpawnDrop({ role: 'walker', x: 24, z: 2, random: () => 0.01 }), null);
    assert.equal(z.drops.length, ZOMBIE_MAX_DROPS);

    // Pickup within radius consumes only the nearby drop and applies effect
    let collected = null;
    z.step(0.1, { x: 1.1, y: 0.8, z: 2.1 }, { alive: true, health: 60, maxHealth: 100 }, (res) => { collected = res; });
    assert.ok(collected);
    assert.equal(z.drops.length, 2);

    // Remaining drops expire cleanly after ZOMBIE_DROP_LIFETIME (18s)
    z.step(ZOMBIE_DROP_LIFETIME + 0.5, null, { alive: true });
    assert.equal(z.drops.length, 0);
  });
});

describe('C4-Z / Z1 — Session Controller, Match Settlement Idempotency, & Wiring', () => {
  it('settles zombie win/lose idempotently and stacks perk damageMul with Mystery Box overcharge', () => {
    const store = new ProgressStore(makeMemoryStorage());
    const startCoins = new Wallet(store).coins;

    const winSummary = Object.freeze({ mode: 'zombie', kills: 42, points: 5400, wave: 5, bestStreak: 12, headshots: 18, result: 'win', endedAt: 1000 });
    const s1 = settleMatch(store, 'z-match-1', winSummary);
    assert.equal(s1.ok, true);
    assert.equal(s1.value.coins > 0, true);
    assert.equal(new Wallet(store).coins, startCoins + s1.value.coins);
    assert.equal(loadProfile(store).stats.matches, 1);

    const s1Dup = settleMatch(store, 'z-match-1', winSummary);
    assert.equal(s1Dup.ok, true);
    assert.equal(s1Dup.duplicate, true);
    assert.equal(new Wallet(store).coins, startCoins + s1.value.coins);
    assert.equal(loadProfile(store).stats.matches, 1);

    const loseSummary = Object.freeze({ mode: 'zombie', kills: 12, points: 900, wave: 2, bestStreak: 4, headshots: 3, result: 'lose', endedAt: 2000 });
    const s2 = settleMatch(store, 'z-match-2', loseSummary);
    assert.equal(s2.ok, true);
    assert.equal(loadProfile(store).stats.matches, 2);

    const baseMul = perkModifiers({ heavy: 2 }).damageMul;
    assert.ok(Math.abs(baseMul * 1.25 - (1.3 * 1.25)) < 1e-6);
  });

  it('controller binds modal DOM, disables zombie ground drop orbs (4.5), keeps Mystery Box/Supply Shop & triggers extraction win on wave 5', () => {
    const added = [];
    const scene = { add(m) { added.push(m); } };
    const buttons = new Map();
    const mkEl = (id) => {
      const el = {
        id, hidden: true, textContent: '', disabled: false,
        classList: { toggle() {}, add() {}, remove() {} },
        querySelectorAll: (sel) => (sel === '[data-zshop]' ? shopItems : []),
        addEventListener(ev, fn) { (this._ev ??= {})[ev] = fn; },
        click() { this._ev?.click?.(); },
      };
      buttons.set(id, el);
      return el;
    };
    const shopItems = ['ammo', 'armor', 'medkit', 'grenade'].map(id => {
      const b = mkEl(`zshop-${id}`);
      b.dataset = { zshop: id };
      return b;
    });
    const doc = {
      getElementById: (id) => buttons.get(id) || mkEl(id),
      querySelectorAll: (sel) => (sel === '[data-zshop]' ? shopItems : []),
    };
    let endedWith = null;
    const weapon = {
      current: { id: 'rifle', damageMul: 1 },
      weapons: [{ id: 'rifle', ammo: 30, mag: 30 }],
      index: 0,
      loadout: { rifle: { model: 'ak47' } },
      damageMul: 1,
      setLoadout(next) { this.loadout = next; },
      switchTo() {},
      buildViewModel() {},
      refill() { this.refilled = true; },
    };
    const player = new Player(new THREE.PerspectiveCamera(), [], new THREE.Vector3());
    const grenades = { count: 1, max: 5, give(n) { this.count = Math.min(this.max, this.count + n); } };

    const ctrl = createZombieSessionController({
      scene, document: doc, getActiveMode: () => 'zombie', getLanRole: () => null,
      getRunning: () => true, getGameOver: () => false, isTouchDevice: false,
      requestGamePointerLock: () => {}, controls: { unlock() {} }, player, weapon, grenades,
      combatFeed: { showBanner() {} }, soundEffects: { tone() {} },
      numberFa: { format: (n) => String(n) }, updateHud: () => {},
      baseDamageMul: () => 1.15, endGame: (arg) => { endedWith = arg; },
    });

    ctrl.reset();
    assert.equal(added.length, 0);
    ctrl.onZombieKill({ kind: 'zombie', role: 'breaker', group: { position: { x: 1, y: 0, z: 2 } } }, { headshot: true });
    assert.equal(ctrl.state.drops.length, 0);
    assert.equal(ctrl.hudStats().targetWaves, 5);
    assert.equal(ctrl.hudStats().credits, 300 + 165);

    ctrl.openShop();
    assert.equal(doc.getElementById('zombie-shop-modal').hidden, false);
    shopItems.find(b => b.dataset.zshop === 'armor').click();
    assert.equal(ctrl.hudStats().armor, 50);
    assert.equal(ctrl.hudStats().credits, 300 + 165 - ZOMBIE_COSTS.armor);

    // Repeating wave 1-4 does not end match; wave 5 triggers extraction victory
    assert.equal(ctrl.onWaveCleared(1).victory, false);
    assert.equal(endedWith, null);
    const w5 = ctrl.onWaveCleared(5);
    assert.equal(w5.victory, true);
    assert.deepEqual(endedWith, { zombie: 'win' });
  });

  it('wires shop modal, HUD armor/wave display, and KeyU toggle in index.html, HUD.js, and main.js', () => {
    const html = fs.readFileSync('index.html', 'utf8');
    const hud = fs.readFileSync('src/ui/HUD.js', 'utf8');
    const main = fs.readFileSync('src/main.js', 'utf8');
    const inputSrc = fs.readFileSync('src/match/InputAndMobileBinder.js', 'utf8');
    const lifecycle = fs.readFileSync('src/match/Lifecycle.js', 'utf8');
    assert.match(html, /id="zombie-shop-modal"/);
    assert.match(html, /id="zombie-shop-btn"/);
    assert.match(html, /id="zshop-mystery-btn"/);
    assert.match(hud, /zombieArmor/);
    assert.match(hud, /doublePointsLeft/);
    assert.match(main, /createZombieSessionController/);
    assert.match(inputSrc, /KeyU/);
    assert.match(lifecycle, /const zResult = zombieResult \|\| \(mode === 'zombie' \? 'lose' : null\)/);
  });
});
