import { countdown, TIME_EPSILON } from '../MatchTime.js';
// Battle Royale Core (1.3–1.5): solo & 4-player squad match state, alive
// counter, downed/bleedout & revive timers, squad wipes, and placement.
// Pure state — no Three.js or DOM.
import { segmentBoxEntry } from '../../core/collision.js';

export const BR = Object.freeze({
  size: 8,
  prep: 4,
});

export const BR_SQUAD = Object.freeze({
  teamSize: 4,
  bleedout: 18,
  reviveTime: 3.0,
  reviveDist: 2.6,
  reviveHeight: 1.8,
  reviveHp: 45,
  downedHp: 100,
});

/** Explicit wall/obstacle line-of-sight gate for revives: solid walls and cover
 *  between reviver chest height and downed ally torso block through-wall revives. */
export function canReviveLineOfSight(fromFeet, targetFeet, colliders) {
  if (!Array.isArray(colliders) || !colliders.length || !fromFeet || !targetFeet) return true;
  const fromY = fromFeet.y || 0;
  const targetY = targetFeet.y || 0;
  const a = { x: fromFeet.x, y: fromY + 1.0, z: fromFeet.z };
  const b = { x: targetFeet.x, y: targetY + 0.65, z: targetFeet.z };
  const floorCap = Math.max(fromY, targetY) + 0.05;
  for (let i = 0; i < colliders.length; i++) {
    const box = colliders[i];
    if (!box) continue;
    if (box.floor && (box.maxY ?? 0) <= floorCap) continue;
    if (segmentBoxEntry(a, b, box) !== null) return false;
  }
  return true;
}

export class BrMatchState {
  constructor() {
    this.reset();
  }

  reset(actors = [{ id: 'player', name: 'تو' }], { squad = false } = {}) {
    this.squad = !!squad;
    this.actors = new Map();
    for (const a of actors) {
      this.actors.set(a.id, {
        id: a.id,
        name: a.name || a.id,
        team: a.team || (this.squad ? 'alpha' : a.id),
        alive: true,
        downed: false,
        bleedLeft: 0,
        reviveProgress: 0,
        revivedBy: null,
        kills: 0,
        revives: 0,
        place: null,
      });
    }
    this.phase = 'prep';
    this.timer = BR.prep;
    this.elapsed = 0;
    this.over = false;
    this.winner = null;
  }

  get totalCount() {
    return this.actors.size;
  }

  get aliveActors() {
    const out = [];
    for (const a of this.actors.values()) if (a.alive) out.push(a);
    return out;
  }

  get aliveCount() {
    let n = 0;
    for (const a of this.actors.values()) if (a.alive) n++;
    return n;
  }

  livingTeams() {
    const teams = [];
    const seen = new Set();
    for (const a of this.actors.values()) {
      if (!a.alive || seen.has(a.team)) continue;
      seen.add(a.team);
      teams.push(a.team);
    }
    return teams;
  }

  teamStandingCount(team) {
    let n = 0;
    for (const a of this.actors.values()) {
      if (a.team === team && a.alive && !a.downed) n++;
    }
    return n;
  }

  wonBy(id = 'player') {
    const a = this.actors.get(id);
    if (!a || !this.winner) return false;
    return this.winner === a.id || (this.squad && this.winner === a.team);
  }

  down(victimId, killerId = null) {
    if (!this.squad) return this.eliminate(victimId, killerId);
    const victim = this.actors.get(victimId);
    if (!victim || !victim.alive || victim.downed || this.over) return null;
    // Last standing member of a squad cannot stay downed — immediate squad wipe.
    if (this.teamStandingCount(victim.team) <= 1) {
      return this.eliminate(victimId, killerId);
    }
    victim.downed = true;
    victim.bleedLeft = BR_SQUAD.bleedout;
    victim.reviveProgress = 0;
    victim.revivedBy = null;
    this.cancelReviveBy(victimId);
    const killer = killerId && killerId !== victimId ? this.actors.get(killerId) || null : null;
    return {
      type: 'downed',
      victim,
      killer,
      bleedLeft: victim.bleedLeft,
    };
  }

  reviveTick(targetId, reviverId, dt, inRange = true) {
    const target = this.actors.get(targetId);
    const reviver = this.actors.get(reviverId);
    if (!target || !target.alive || !target.downed || !reviver || !reviver.alive || reviver.downed || target.team !== reviver.team || this.over) {
      if (target && target.revivedBy === reviverId) {
        target.reviveProgress = 0;
        target.revivedBy = null;
      }
      return { state: 'idle', progress: 0, target: target || null };
    }
    if (!inRange || !Number.isFinite(dt) || dt <= 0) {
      if (target.revivedBy === reviverId) {
        target.reviveProgress = 0;
        target.revivedBy = null;
      }
      return { state: 'idle', progress: 0, target };
    }
    if (target.revivedBy && target.revivedBy !== reviverId) {
      const owner = this.actors.get(target.revivedBy);
      if (owner && owner.alive && !owner.downed) {
        return { state: 'reviving', progress: target.reviveProgress, target, reviver: owner };
      }
    }
    target.revivedBy = reviverId;
    target.reviveProgress = Math.min(1, target.reviveProgress + dt / BR_SQUAD.reviveTime);
    if (target.reviveProgress >= 1 - TIME_EPSILON / BR_SQUAD.reviveTime) {
      target.downed = false;
      target.bleedLeft = 0;
      target.reviveProgress = 0;
      target.revivedBy = null;
      reviver.revives = (reviver.revives || 0) + 1;
      return { state: 'revived', progress: 1, target, reviver };
    }
    return { state: 'reviving', progress: target.reviveProgress, target, reviver };
  }

  cancelRevive(targetId) {
    const target = this.actors.get(targetId);
    if (!target) return;
    target.reviveProgress = 0;
    target.revivedBy = null;
  }

  cancelReviveBy(reviverId, exceptTargetId = null) {
    if (!reviverId) return;
    for (const a of this.actors.values()) {
      if (a.revivedBy === reviverId && a.id !== exceptTargetId) {
        a.reviveProgress = 0;
        a.revivedBy = null;
      }
    }
  }

  update(dt) {
    if (this.over || !Number.isFinite(dt) || dt <= 0) return [];
    const events = [];
    if (this.phase === 'prep') {
      this.timer = countdown(this.timer, dt);
      if (this.timer <= 0) {
        this.phase = 'live';
        this.timer = 0;
        events.push({ type: 'live' });
      }
      return events;
    }
    this.elapsed += dt;
    if (this.squad) {
      const expired = [];
      for (const a of this.actors.values()) {
        if (!a.alive || !a.downed || a.revivedBy) continue;
        a.bleedLeft = countdown(a.bleedLeft, dt);
        if (a.bleedLeft <= 0) expired.push(a.id);
      }
      for (const id of expired) {
        const ev = this.eliminate(id, null);
        if (ev) events.push({ type: 'bleedout', ...ev });
      }
    }
    const done = this.squad ? this.livingTeams().length <= 1 : this.aliveCount <= 1;
    if (done && !this.over) {
      if (this.squad) {
        const winTeam = this.livingTeams()[0] || null;
        for (const a of this.actors.values()) {
          if (a.alive && a.team === winTeam) a.place = 1;
        }
        this.winner = winTeam;
      } else {
        const last = this.aliveActors[0] || null;
        if (last) last.place = 1;
        this.winner = last?.id || null;
      }
      this.over = true;
      this.phase = 'over';
      events.push({ type: 'over', winner: this.winner });
    }
    return events;
  }

  eliminate(victimId, killerId = null) {
    const victim = this.actors.get(victimId);
    if (!victim || !victim.alive || this.over) return null;
    const teamsBefore = this.livingTeams().length;
    const aliveBefore = this.aliveCount;
    const place = this.squad ? teamsBefore : aliveBefore;

    victim.alive = false;
    victim.downed = false;
    victim.bleedLeft = 0;
    victim.reviveProgress = 0;
    victim.revivedBy = null;
    victim.place = place;
    for (const a of this.actors.values()) {
      if (a.revivedBy === victimId) {
        a.revivedBy = null;
        a.reviveProgress = 0;
      }
    }
    const killer = killerId && killerId !== victimId ? this.actors.get(killerId) || null : null;
    if (killer) killer.kills++;

    if (this.squad && this.teamStandingCount(victim.team) === 0) {
      for (const tm of this.actors.values()) {
        if (tm.team === victim.team && tm.alive) {
          tm.alive = false;
          tm.downed = false;
          tm.bleedLeft = 0;
          tm.reviveProgress = 0;
          tm.revivedBy = null;
          tm.place = place;
        }
      }
    }

    const remaining = this.aliveActors;
    if (this.squad) {
      const teamsAfter = this.livingTeams();
      if (teamsAfter.length <= 1 || victimId === 'player') {
        if (teamsAfter.length === 1) {
          for (const a of remaining) if (a.team === teamsAfter[0]) a.place = 1;
          this.winner = teamsAfter[0];
        } else {
          this.winner = teamsAfter.find(t => t !== victim.team) || teamsAfter[0] || null;
        }
        this.over = true;
        this.phase = 'over';
      }
    } else if (remaining.length <= 1 || victimId === 'player') {
      if (remaining.length === 1) remaining[0].place = 1;
      this.over = true;
      this.phase = 'over';
      this.winner = remaining.length === 1 ? remaining[0].id : (remaining[0]?.id || null);
    }
    return {
      victim,
      killer,
      aliveCount: remaining.length,
      over: this.over,
      winner: this.winner,
      place: victim.place,
    };
  }

  stats(playerId = 'player', storm = null, armor = 0) {
    const me = this.actors.get(playerId);
    const myTeam = me?.team || 'alpha';
    const squadMembers = [];
    let teamAlive = 0, enemyAlive = 0;
    for (const a of this.actors.values()) {
      if (a.team === myTeam) {
        if (a.alive) teamAlive++;
        squadMembers.push({
          id: a.id,
          name: a.name,
          alive: a.alive,
          downed: a.downed,
          bleedLeft: a.bleedLeft,
          reviveProgress: a.reviveProgress,
          isPlayer: a.id === playerId,
        });
      } else if (a.alive) {
        enemyAlive++;
      }
    }
    return {
      mode: 'br',
      squad: this.squad,
      phase: this.phase,
      timer: this.timer,
      elapsed: this.elapsed,
      alive: this.aliveCount,
      total: this.totalCount,
      teamAlive,
      enemyAlive,
      squadTotal: squadMembers.length,
      totalTeams: this.squad ? 2 : this.totalCount,
      squadMembers,
      downed: !!me?.downed,
      bleedLeft: me?.bleedLeft || 0,
      reviveProgress: me?.reviveProgress || 0,
      kills: me?.kills || 0,
      revives: me?.revives || 0,
      place: me?.place ?? (me?.alive ? 1 : (this.squad ? 2 : this.totalCount)),
      over: this.over,
      winner: this.winner,
      won: this.wonBy(playerId),
      storm,
      armor: Math.max(0, Math.round(armor || 0)),
    };
  }
}
