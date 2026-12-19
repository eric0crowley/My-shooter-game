// v1.4 Team Deathmatch / Domination bot director. Reuses the S&D director's
// per-bot combat (targeting, reaction time, strafing, bot-vs-bot duels) and
// replaces the objective: respawning on the own side, roaming toward the
// enemy half (TDM) or capturing / holding flags (Domination).

import * as THREE from 'three';
import { SndDirector } from './SndBots.js';
import { insideObjective, playerFeetPosition } from '../modes/ObjectiveSpace.js';
import { SND_NAMES } from '../modes/SearchDestroy.js';
import { TEAM, TeamMatchState, pickTeamSpawn } from '../modes/TeamModes.js';
import { laneFor, laneGoal } from './BotTactics.js';

const ROAM_HOLD = 2.5; // seconds a TDM bot lingers on a reached roam point

export class TeamDirector extends SndDirector {
  /** layout: { ally: [{x,z}], enemy: [{x,z}], flags: [{name,x,z,r}] } */
  constructor(manager, state, layout) {
    super(manager, state, layout);
    this.spawns = { ally: layout.ally, enemy: layout.enemy };
    this.flags = layout.flags || [];
    this.mode = state.mode;
    // v1.8: the squad fans out across lanes, and a roaming bot will go and look at a gunshot.
    this.investigateHeard = true;
    const centre = (list = []) => (Array.isArray(list) && list.length
      ? list.reduce((a, p) => ({ x: a.x + p.x / list.length, z: a.z + p.z / list.length }), { x: 0, z: 0 })
      : null);
    const a0 = centre(this.spawns.ally), e0 = centre(this.spawns.enemy);
    this.advance = a0 && e0
      ? { ally: { x: e0.x - a0.x, z: e0.z - a0.z }, enemy: { x: a0.x - e0.x, z: a0.z - e0.z } }
      : { ally: { x: 0, z: -1 }, enemy: { x: 0, z: 1 } };
  }

  /** 3 allies + 4 enemies, created once per match. */
  createTeams(EnemyClass, scene) {
    const allyCount = TEAM.size - 1, enemyCount = TEAM.size;
    for (let i = 0; i < allyCount + enemyCount; i++) {
      const team = i < allyCount ? 'ally' : 'enemy';
      const bot = this.m.registerEnemy(new EnemyClass(scene, new THREE.Vector3(0, 0, 0), this.m, 'bot', { team }));
      bot.slot = i; bot.team = team;
      bot.sndName = team === 'ally' ? SND_NAMES.ally[i % SND_NAMES.ally.length] : SND_NAMES.enemy[(i - allyCount) % SND_NAMES.enemy.length];
      bot.group.userData.team = team;
      if (team === 'ally') this.addMarker(bot);
    }
  }

  /** Everybody on their own spawns (the player stands on ally spawn 0). */
  beginMatch(random = Math.random) {
    for (const team of ['ally', 'enemy']) {
      const spawns = this.spawns[team], offset = team === 'ally' ? 1 : 0;
      this.teamBots(team).forEach((b, i) => this.place(b, spawns[(i + offset) % spawns.length], random));
    }
  }

  place(bot, p, random = Math.random) {
    bot.spawnAt(new THREE.Vector3(p.x, 0, p.z));
    bot.respawnAt = null; bot.sndTarget = null; bot.sndRetarget = random() * .15;
    bot.lastHit = null; bot.inContact = false; bot.reactionLeft = 0; bot.lastShotAt = -9; bot.lastDamagedAt = -9;
    bot.goal = null; bot.goalAge = 0; bot.goalHeld = 0;
    const axis = this.advance[bot.team];
    bot.group.rotation.y = Math.atan2(axis.x, axis.z); // face the opposing spawn, including swapped sides
  }

  /** Kill bookkeeping: the killer's team scores (bot killers carry lastHit.by). */
  onBotDied(bot) {
    bot.respawnAt = this.m.elapsed + TEAM.respawn;
    const by = bot.lastHit?.by;
    const killerTeam = by ? by.team : (bot.team === 'enemy' ? 'ally' : null);
    if (killerTeam && killerTeam !== bot.team) this.state.addKill(killerTeam);
    return killerTeam;
  }

  opponentsOf(bot, player) { return super.opponentsOf(bot, player); }

  update(dt, player) {
    for (const b of this.bots) {
      if (b.alive || b.respawnAt == null || this.m.elapsed < b.respawnAt) continue;
      const threats = this.bots.filter(o => o.alive && o.team !== b.team).map(o => o.group.position);
      if (b.team === 'enemy' && player && player.alive !== false && player.camera) threats.push(player.camera.position);
      const occupied = this.teamBots(b.team).filter(o => o.alive).map(o => o.group.position);
      if (b.team === 'ally' && player?.alive !== false && player?.camera) occupied.push(player.camera.position);
      const p = pickTeamSpawn(this.spawns[b.team], threats, Math.random, occupied);
      if (p) this.place(b, p);
    }
  }

  /** Domination: a flag to take (nearest not owned; every third bot takes the second choice) or to hold. */
  pickFlag(bot) {
    const flags = this.state.flags; if (!flags.length) return null;
    const from = bot.group.position;
    const byDist = flags.slice().sort((a, b) => Math.hypot(a.x - from.x, a.z - from.z) - Math.hypot(b.x - from.x, b.z - from.z));
    const open = byDist.filter(f => f.owner !== bot.team);
    if (!open.length) { // all ours: defend the one closest to the enemy spawn
      const es = this.spawns[bot.team === 'ally' ? 'enemy' : 'ally'][0];
      return flags.slice().sort((a, b) => Math.hypot(a.x - es.x, a.z - es.z) - Math.hypot(b.x - es.x, b.z - es.z))[bot.slot % 2 ? 0 : Math.min(1, flags.length - 1)];
    }
    if (open.length > 1 && bot.slot % 3 === 2) return open[1];
    return open[0];
  }

  /** TDM: roam between flag spots and the enemy spawn area; enemies only hunt seen/heard memory. */
  pickRoam(bot, _player, random = Math.random) {
    const enemyHalf = this.spawns[bot.team === 'ally' ? 'enemy' : 'ally'];
    const pts = [...this.flags, ...enemyHalf.slice(0, 3)];
    const now = Number.isFinite(this.m?.elapsed) ? this.m.elapsed : 0;
    const clue = (bot.lastKnownPlayer && now - (bot.lastKnownPlayer.at ?? -99) < 10)
      ? bot.lastKnownPlayer
      : ((bot.heard && now - (bot.heard.at ?? -99) < 6) ? bot.heard : null);
    if (bot.team === 'enemy' && clue && random() < .35) {
      return { x: clue.x + (random() - .5) * 6, z: clue.z + (random() - .5) * 6 };
    }
    const allies = this.teamBots(bot.team).filter(b => b.alive && b !== bot);
    if (allies.length && random() < .3) { const a = allies[Math.floor(random() * allies.length)].group.position; return { x: a.x, z: a.z }; } // regroup
    const p = pts[Math.floor(random() * pts.length)] || { x: 0, z: 0 };
    const spot = { x: p.x + (random() - .5) * 4, z: p.z + (random() - .5) * 4 };
    // v1.8: each bot keeps its own lane across the advance, so the team arrives from three directions
    // instead of in single file down the middle.
    return laneGoal(spot, laneFor(bot.slot ?? 0), 6.5, this.advance[bot.team] || { x: 0, z: -1 });
  }

  goalFor(bot, player) {
    if (this.mode === 'dom' || this.mode === 'hp') { // v1.5 Hardpoint: the live zone is the only flag
      // Global slots start at 0 for allies and 3 for enemies. Use the
      // same local runner/guard assignment for selection and movement.
      const localSlot = bot.team === 'ally' ? bot.slot : bot.slot - (TEAM.size - 1);
      const runner = localSlot % 2 === 0;
      let f = bot.goal?.flag ? this.state.flags.find(x => x.name === bot.goal.flag) : null;
      // re-pick when our team took it (and others are open), or every few seconds
      // A solo flip needs 12 seconds. The seven-second routing timer
      // must not pull a flanker off a capture already in progress.
      const committing = this.mode === 'dom' && f && f.owner !== bot.team
        && insideObjective(bot.group.position, f) && (f.capturing === bot.team || f.contested);
      if (!f || (bot.goalAge > 7 && !committing) || (f.owner === bot.team && this.state.owned(bot.team) < this.state.flags.length && runner)) {
        f = this.pickFlag(bot); bot.goalAge = 0;
        if (!f) return { x: bot.group.position.x, z: bot.group.position.z, hold: true };
        const a = bot.slot * 2.4, r = f.r * .45;
        bot.goal = { flag: f.name, action: null, y: f.y ?? 0, x: f.x + Math.cos(a) * r, z: f.z + Math.sin(a) * r, hold: true };
      }
      bot.goal.action = runner && !insideObjective(bot.group.position, f) ? 'capture' : null;
      return bot.goal;
    }
    if (!bot.goal || bot.goalAge > 16 || bot.goalHeld > ROAM_HOLD) {
      bot.goal = { ...this.pickRoam(bot, player), hold: true }; bot.goalAge = 0; bot.goalHeld = 0;
    }
    return bot.goal;
  }

  /** Bots holding a point look toward the enemy half. */
  watchPoint(bot) {
    const s = this.spawns[bot.team === 'ally' ? 'enemy' : 'ally'][0];
    return { x: (s.x + bot.group.position.x) / 2, z: s.z };
  }

  /** Alive count per team (the player counts for the allies). */
  aliveTeams(player) {
    const out = { ally: 0, enemy: 0 };
    for (const b of this.bots) if (b.alive) out[b.team]++;
    if (player && player.alive !== false) out.ally++;
    return out;
  }

  /** Domination presence per flag (living actors inside each circle). */
  presence(player) {
    const out = {};
    for (const f of this.state.flags) {
      const p = { ally: 0, enemy: 0 };
      for (const b of this.bots) if (b.alive && insideObjective(b.group.position, f)) p[b.team]++;
      if (player && player.alive !== false && player.camera && insideObjective(playerFeetPosition(player), f)) p.ally++;
      out[f.name] = p;
    }
    return out;
  }

  syncBombMesh() {}
  dispose() {}
}

export { TeamMatchState };
