import { countdown } from './MatchTime.js';
// v1.8 Free-for-all: eight fighters, no teams, first to the kill limit wins.
//
// Pure state so the whole match can be tested without a scene: who scored, who leads, when the match
// is over and where a respawn has to go so nobody reappears in someone's crosshair.

export const FFA = Object.freeze({
  size: 8,          // the player + 7 bots
  scoreLimit: 30,   // first to this many kills wins
  timeLimit: 480,   // 8 minutes, then the leader takes it
  respawn: 3,       // seconds dead (player and bots)
  prep: 3,
  spawnClearance: 9, // a respawn should be at least this far from every living fighter
});

export class FfaState {
  /** actors: [{ id, name }] or plain ids; `player` is normally one of them. */
  constructor(actors = []) {
    this.reset(actors);
  }

  reset(actors = this.actors || []) {
    this.actors = actors.map((a) => (typeof a === 'string' ? { id: a, name: a } : { id: a.id, name: a.name || a.id }));
    this.scores = Object.create(null);
    for (const a of this.actors) this.scores[a.id] = 0;
    this.phase = 'prep';
    this.timer = FFA.prep;
    this.clock = FFA.timeLimit;
    this.over = null;      // 'limit' | 'time' | null
    this.winner = null;
    this.killFeed = [];
  }

  nameOf(id) {
    return this.actors.find((a) => a.id === id)?.name || String(id);
  }

  has(id) { return Object.prototype.hasOwnProperty.call(this.scores, id); }

  /** Register a kill. Self-kills and kills after the whistle are ignored. */
  addKill(killerId, victimId = null) {
    if (this.over || killerId == null || killerId === victimId || !this.has(killerId)) return null;
    this.scores[killerId] += 1;
    const kills = this.scores[killerId];
    this.killFeed.push({ killerId, victimId, at: this.clock });
    if (this.killFeed.length > 24) this.killFeed.shift();
    let finished = null;
    if (kills >= FFA.scoreLimit) {
      this.over = 'limit';
      this.winner = killerId;
      this.phase = 'over';
      finished = { type: 'over', winner: killerId, reason: 'limit' };
    }
    return { killerId, kills, victimId, over: this.over, finished };
  }

  /** Highest kills first; ties keep the table order so the HUD does not flicker. */
  leaderboard() {
    return this.actors
      .map((a, i) => ({ id: a.id, name: a.name, kills: this.scores[a.id] || 0, seat: i }))
      .sort((x, y) => y.kills - x.kills || x.seat - y.seat);
  }

  leader() { return this.leaderboard()[0] || null; }

  placeOf(id) { return this.leaderboard().findIndex((r) => r.id === id) + 1; }

  /** prep countdown, then the clock; returns match events for the UI. */
  update(dt = 0) {
    const events = [];
    if (this.over || !(dt > 0)) return events;
    if (this.phase === 'prep') {
      this.timer = countdown(this.timer, dt);
      if (this.timer === 0) { this.phase = 'live'; events.push({ type: 'live' }); }
      return events;
    }
    this.clock = countdown(this.clock, dt);
    if (this.clock === 0) {
      this.over = 'time';
      this.phase = 'over';
      this.winner = this.leader()?.id ?? null;
      events.push({ type: 'over', winner: this.winner, reason: 'time' });
    }
    return events;
  }

  /** HUD view: the player's kills, the leader, the clock and the top few names. */
  stats(playerId = 'player') {
    const board = this.leaderboard();
    const lead = board[0] || null;
    return {
      mode: 'ffa',
      us: this.scores[playerId] || 0,
      them: lead ? lead.kills : 0,
      leader: lead,
      place: this.placeOf(playerId),
      limit: FFA.scoreLimit,
      phase: this.phase,
      timer: this.phase === 'prep' ? this.timer : this.clock,
      top: board.slice(0, 3),
    };
  }
}

/** Top `count` finishers, for the result screen. */
export function ffaRanking(board = [], count = 3) {
  return board.slice(0, Math.max(0, count)).map((row, i) => ({ ...row, place: i + 1 }));
}

/**
 * The spawn farthest from every living fighter. `threats` are positions ({x,z}); a spot inside
 * `spawnClearance` of someone is avoided when a better one exists, but the farthest is still better
 * than nothing on a small map.
 */
export function pickFfaSpawn(spawns = [], threats = [], { fallback = { x: 0, z: 0 } } = {}) {
  if (!Array.isArray(spawns) || !spawns.length) return fallback;
  const live = (threats || []).filter((t) => t && Number.isFinite(t.x) && Number.isFinite(t.z));
  let best = spawns[0], bestDistance = -Infinity;
  for (const s of spawns) {
    if (!s || !Number.isFinite(s.x) || !Number.isFinite(s.z)) continue;
    const d = live.length ? Math.min(...live.map((t) => Math.hypot(t.x - s.x, t.z - s.z))) : Infinity;
    if (d > bestDistance) { bestDistance = d; best = s; }
  }
  return { x: best.x, z: best.z, clearance: Number.isFinite(bestDistance) ? bestDistance : null };
}
