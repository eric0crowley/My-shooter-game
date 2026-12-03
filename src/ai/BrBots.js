// Battle Royale Core (1.1–1.3): bot director for 7 solo survival bots.
// Bots loot weapons & armor, move inward ahead of the shrinking storm ring,
// fight every living opponent (bots and player alike), and never respawn.
import * as THREE from 'three';
import { SndDirector } from './SndBots.js';
import { laneFor, laneGoal } from './BotTactics.js';
import { BR } from '../modes/battleRoyale/BrMatch.js';
import { absorbBrArmor, applyBrLoot, createBrInventory } from '../modes/battleRoyale/BrLoot.js';

export const BR_NAMES = ['شبح', 'عقاب', 'شاهین', 'گرگ', 'پلنگ', 'رعد', 'سایه'];

class NoObjective {
  constructor() {
    this.phase = 'live';
    this.playerSide = 'att';
    this.bomb = { state: 'carried', pos: { x: 0, z: 0 }, carrier: null, site: null, fuse: 0 };
  }
  sideOf() { return 'att'; }
  teamOf(team) { return team; }
  siteAt() { return null; }
  tryPickup() { return false; }
  plantTick() { return null; }
  defuseTick() { return null; }
  canDefuse() { return false; }
  cancelPlant() {}
  cancelDefuse() {}
}

export class BrDirector extends SndDirector {
  /**
   * @param manager EnemyManager
   * @param state   BrMatchState
   * @param layout  { spawns, flags, centre, storm, loot, onLootPicked }
   */
  constructor(manager, state, layout = {}) {
    super(manager, new NoObjective(), layout);
    this.br = state;
    this.storm = layout.storm || null;
    this.loot = layout.loot || [];
    this.onLootPicked = layout.onLootPicked || null;
    this.onBotEliminated = layout.onBotEliminated || null;
    this.spawns = layout.spawns || [];
    this.points = layout.flags?.length ? layout.flags : (layout.centre ? [layout.centre] : []);
    this.centre = layout.centre || { x: 0, z: 0 };
    this.investigateHeard = true;
    this.callout = null;
  }

  createCombatants(EnemyClass, scene) {
    const count = BR.size - 1;
    for (let i = 0; i < count; i++) {
      const bot = this.m.registerEnemy(new EnemyClass(scene, new THREE.Vector3(0, 0, 0), this.m, 'bot'));
      bot.slot = i;
      bot.team = `solo${i}`;
      bot.brId = `bot${i}`;
      bot.sndName = BR_NAMES[i % BR_NAMES.length];
      bot.group.userData.team = null;
      bot.group.userData.br = true;
    }
    this.bots.forEach((b, i) => this.place(b, this.spawns[i % Math.max(1, this.spawns.length)] || this.centre));
  }

  place(bot, spot, random = Math.random) {
    const p = spot || this.centre;
    bot.spawnAt(new THREE.Vector3(p.x, 0, p.z));
    bot.respawnAt = null;
    bot.sndTarget = null;
    bot.sndRetarget = random() * .15;
    bot.lastHit = null;
    bot.heard = null;
    bot.cover = null;
    bot.inContact = false;
    bot.reactionLeft = 0;
    bot.lastShotAt = -9;
    bot.lastDamagedAt = -9;
    bot.goal = null;
    bot.goalAge = 0;
    bot.goalHeld = 0;
    bot.brInventory = createBrInventory();
    bot.brHasWeapon = false;
    bot.brBaseDamage = bot.damage;
    bot.armorFilter = (amount) => absorbBrArmor(bot.brInventory, amount).hpDamage;
  }

  opponentsOf(bot, player) {
    const out = [];
    for (const other of this.bots) {
      if (other === bot || !other.alive) continue;
      out.push({ bot: other, pos: other.group.position, isPlayer: false });
    }
    if (player && player.alive !== false && player.camera) out.push({ isPlayer: true, player, pos: player.camera.position });
    return out;
  }

  canSense(bot, opp, colliders) {
    if (!bot.brHasWeapon) return false;
    return super.canSense(bot, opp, colliders);
  }

  nearestLoot(bot, { weaponOnly = false } = {}) {
    const p = bot.group.position;
    let best = null, bestD = Infinity;
    for (const entry of this.loot) {
      if (!entry.active) continue;
      if (weaponOnly && entry.item.type !== 'weapon') continue;
      if (entry.item.type === 'armor' && (bot.brInventory?.armor?.value || 0) >= entry.item.quantity) continue;
      if (this.storm && !this.storm.contains(entry.x, entry.z)) continue;
      const d = Math.hypot(entry.x - p.x, entry.z - p.z);
      if (d < bestD) { bestD = d; best = entry; }
    }
    return best;
  }

  goalFor(bot) {
    const from = bot.group.position;
    // 1. Storm priority: run back inside the safe ring before looting or fighting.
    if (this.storm) {
      const snap = this.storm.snapshot();
      const targetCenter = snap.state === 'shrink' ? snap.nextCenter : snap.center;
      const safeRadius = Math.max(2, snap.radius * 0.78);
      const dist = Math.hypot(from.x - snap.center.x, from.z - snap.center.z);
      if (dist > safeRadius || !this.storm.contains(from.x, from.z)) {
        const angle = (bot.slot * 0.9) % (Math.PI * 2);
        const inset = Math.min(4, safeRadius * 0.35);
        return {
          x: targetCenter.x + Math.cos(angle) * inset,
          z: targetCenter.z + Math.sin(angle) * inset,
          hold: false,
          action: 'storm',
        };
      }
    }

    // 2. Unarmed bots prioritize grabbing the closest available weapon pickup.
    if (!bot.brHasWeapon) {
      const wLoot = this.nearestLoot(bot, { weaponOnly: true });
      if (wLoot) return { x: wLoot.x, z: wLoot.z, hold: false, action: 'loot' };
    }

    // 3. Roam toward nearby loot or safe-zone landmarks.
    if (!bot.goal || (bot.goalAge || 0) > 8 || (bot.goalHeld || 0) > 3) {
      const loot = Math.random() < 0.45 ? this.nearestLoot(bot) : null;
      if (loot) {
        bot.goal = { x: loot.x, z: loot.z, hold: false };
      } else {
        const pt = this.points.length ? this.points[bot.slot % this.points.length] : this.centre;
        const center = this.storm ? this.storm.snapshot().center : this.centre;
        const mix = { x: (pt.x + center.x) * 0.5 + (Math.random() - .5) * 6, z: (pt.z + center.z) * 0.5 + (Math.random() - .5) * 6 };
        const axis = { x: center.x - from.x, z: center.z - from.z };
        bot.goal = { ...laneGoal(mix, laneFor(bot.slot ?? 0), 6, axis), hold: true };
      }
      bot.goalAge = 0;
      bot.goalHeld = 0;
    }
    return bot.goal;
  }

  watchPoint(bot) {
    const opp = this.opponentsOf(bot, null)[0];
    return opp ? { x: opp.pos.x, z: opp.pos.z } : (this.storm ? this.storm.snapshot().center : this.centre);
  }

  pickupNearbyLoot(bot) {
    const p = bot.group.position;
    for (const entry of this.loot) {
      if (!entry.active) continue;
      if (Math.hypot(entry.x - p.x, entry.z - p.z) > 1.75 || Math.abs((entry.y || 0) - p.y) > 1.8) continue;
      const res = applyBrLoot(bot.brInventory, entry.item);
      if (!res.applied) continue;
      if (entry.item.type === 'weapon') {
        bot.brHasWeapon = true;
        const tierBoost = entry.item.tier === 3 ? 1.25 : entry.item.tier === 2 ? 1.1 : 0.95;
        bot.damage = Math.round((bot.brBaseDamage || 10) * tierBoost);
      }
      this.onLootPicked?.(entry, bot);
      break;
    }
  }

  onBotDied(bot) {
    bot.respawnAt = null;
    const hit = bot.lastHit;
    const killerId = hit?.storm ? null : (hit?.by ? (hit.by.brId || (hit.by === 'player' ? 'player' : null)) : (hit ? 'player' : null));
    const ev = this.br.eliminate(bot.brId, killerId);
    this.onBotEliminated?.(bot, killerId, ev);
    return killerId;
  }

  update(dt, player) {
    this.state.phase = this.br.phase === 'live' ? 'live' : this.br.phase;
    super.update(dt, player);
    if (this.br.phase !== 'live') return;
    for (const b of this.bots) {
      if (!b.alive) continue;
      this.pickupNearbyLoot(b);
      if (this.storm) {
        const dmg = this.storm.damageAt(b.group.position.x, b.group.position.z, dt);
        if (dmg > 0) b.takeDamage(dmg, { storm: true, bypassArmor: true });
      }
    }
  }

  addMarker() {}
  ensureBombMesh() {}
  syncBombMesh() {}
  dispose() {}
}
