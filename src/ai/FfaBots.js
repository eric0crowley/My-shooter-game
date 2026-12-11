// v1.8 Free-for-all bot director: seven solo fighters who shoot at each other AND at the player.
//
// It reuses the S&D director's combat loop (targeting, reaction time, hearing, cover, personalities)
// and replaces everything team-shaped: opponents are "everybody else", objectives are gone, deaths
// respawn on the spawn point farthest from the nearest living fighter, and kills are credited to the
// FfaState leaderboard.
import * as THREE from 'three';
import { SndDirector } from './SndBots.js';
import { laneFor, laneGoal } from './BotTactics.js';
import { FFA, pickFfaSpawn } from '../modes/FreeForAll.js';

export const FFA_NAMES = ['عقاب', 'پلنگ', 'گرگ', 'شاهین', 'کبری', 'رعد', 'سایه'];

// The S&D combat loop reads a few objective fields. FFA has no objective, so it gets a neutral shim
// instead of inventing a bomb that can never be planted.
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

export class FfaDirector extends SndDirector {
  /**
   * @param state    FfaState (owns the leaderboard and the clock)
   * @param layout   { spawns: [{x,z}], flags: [{x,z}], centre: {x,z} }
   */
  constructor(manager, state, layout = {}) {
    super(manager, new NoObjective(), layout);
    this.ffa = state;
    this.spawns = layout.spawns || [];
    this.points = layout.flags?.length ? layout.flags : (layout.centre ? [layout.centre] : []);
    this.centre = layout.centre || { x: 0, z: 0 };
    this.investigateHeard = true;      // in FFA a gunshot is the only objective there is
    this.callout = null;
  }

  /** Seven solo bots. They carry no team, only an id the scoreboard understands. */
  createCombatants(EnemyClass, scene) {
    const count = FFA.size - 1;
    for (let i = 0; i < count; i++) {
      const team = `solo${i}`;
      const bot = this.m.registerEnemy(new EnemyClass(scene, new THREE.Vector3(0, 0, 0), this.m, 'bot', { team }));
      bot.slot = i;
      bot.team = team;
      bot.ffaId = `bot${i}`;
      bot.sndName = FFA_NAMES[i % FFA_NAMES.length];
      bot.group.userData.team = null;
      bot.group.userData.ffa = true;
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
  }

  /** Everyone alive except me — bots and the player are the same kind of target here. */
  opponentsOf(bot, player) {
    const out = [];
    for (const other of this.bots) {
      if (other === bot || !other.alive) continue;
      out.push({ bot: other, pos: other.group.position, isPlayer: false });
    }
    if (player && player.alive !== false && player.camera) out.push({ isPlayer: true, player, pos: player.camera.position });
    return out;
  }

  /** No sites, no bomb: roam the middle of the map, split across lanes, drift toward the nearest point. */
  goalFor(bot) {
    const from = bot.group.position;
    if (!bot.goal || (bot.goalAge || 0) > 9 || (bot.goalHeld || 0) > 3) {
      const pt = this.points.length ? this.points[bot.slot % this.points.length] : this.centre;
      const jitter = { x: pt.x + (Math.random() - .5) * 6, z: pt.z + (Math.random() - .5) * 6 };
      const axis = { x: this.centre.x - from.x, z: this.centre.z - from.z };
      bot.goal = { ...laneGoal(jitter, laneFor(bot.slot ?? 0), 6, axis), hold: true };
      bot.goalAge = 0;
      bot.goalHeld = 0;
    }
    return bot.goal;
  }

  watchPoint(bot) {
    const now = Number.isFinite(this.m?.elapsed) ? this.m.elapsed : 0;
    if (bot.lastKnownPlayer && now - (bot.lastKnownPlayer.at ?? -99) < 8) {
      return { x: bot.lastKnownPlayer.x, z: bot.lastKnownPlayer.z };
    }
    if (bot.heard && now - (bot.heard.at ?? -99) < 5) {
      return { x: bot.heard.x, z: bot.heard.z };
    }
    return this.centre;
  }

  /** Kills are credited to the leaderboard; the victim respawns on a timer. */
  onBotDied(bot) {
    bot.respawnAt = this.m.elapsed + FFA.respawn;
    const by = bot.lastHit?.by;
    const killerId = by ? (by.ffaId || (by === 'player' ? 'player' : null)) : null;
    if (killerId) this.ffa.addKill(killerId, bot.ffaId);
    return killerId;
  }

  update(dt, player) {
    // the combat loop asks this shim for the phase: keep it in step with the real match clock
    this.state.phase = this.ffa.phase === 'live' ? 'live' : this.ffa.phase;
    super.update(dt, player);
    for (const b of this.bots) {
      if (b.alive || b.respawnAt == null || this.m.elapsed < b.respawnAt) continue;
      const threats = this.bots.filter(o => o.alive && o !== b).map(o => o.group.position);
      if (player && player.alive !== false && player.camera) threats.push(player.camera.position);
      this.place(b, pickFfaSpawn(this.spawns, threats, { fallback: this.centre }));
    }
  }

  addMarker() {}
  ensureBombMesh() {}
  syncBombMesh() {}
  dispose() {}
}
