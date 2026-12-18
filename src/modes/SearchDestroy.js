import { countdown, TIME_EPSILON } from './MatchTime.js';
import { insideObjective } from './ObjectiveSpace.js';

// v1.3 Search & Destroy (roadmap §9): two teams, one life per round, the
// attackers plant the bomb on site A or B, the defenders stop or defuse it.
// Pure state (unit-tested, no three.js); main.js drives the player side and
// EnemyManager drives the bots through the same plant/defuse/pickup calls.

export const SND = {
  teamSize: 4, // player + 3 allied bots vs 4 enemy bots
  prepTime: 5, // freeze time at the start of a round
  roundTime: 90,
  plantTime: 3,
  defuseTime: 5,
  fuse: 35,
  roundEnd: 4.5,
  toWin: 4, // first to 4 rounds (max 7)
  half: 3, // sides swap after 3 rounds
  defuseReach: 1.9,
  pickupReach: 1.3,
};

export const SND_NAMES = {
  ally: ['آرش', 'کاوه', 'بهرام', 'سهراب'],
  enemy: ['شغال', 'کفتار', 'گرگ', 'روباه', 'پلنگ'],
};

export const SND_REASON = {
  elim: 'همهٔ تیم حریف حذف شدند',
  time: 'زمان راند تمام شد',
  bomb: 'بمب منفجر شد',
  defuse: 'بمب خنثی شد',
};


export class SearchDestroyState {
  /** sites: { A: {x, z, r, name, plants?}, B: {...} } */
  constructor(sites, config = SND) {
    this.sites = sites; this.cfg = { ...SND, ...config };
    this.reset();
  }

  reset() {
    this.round = 0; this.us = 0; this.them = 0; this.over = null; this.history = [];
    this.startRound();
  }

  /** The player's team attacks in the first half and defends in the second. */
  get playerSide() { return this.round <= this.cfg.half ? 'att' : 'def'; }
  /** 'att' | 'def' for a team ('ally' = the player's team). */
  sideOf(team) { const s = this.playerSide; return team === 'ally' ? s : (s === 'att' ? 'def' : 'att'); }
  teamOf(side) { return side === this.playerSide ? 'ally' : 'enemy'; }
  get isMatchPoint() { return this.us === this.cfg.toWin - 1 || this.them === this.cfg.toWin - 1; }
  get isHalftime() { return this.round === this.cfg.half + 1; }

  startRound() {
    this.round++;
    this.phase = 'prep'; this.timer = this.cfg.prepTime;
    this.bomb = { state: 'carried', carrier: null, pos: null, site: null, fuse: 0 };
    this.plant = { actor: null, t: 0 };
    this.defuse = { actor: null, t: 0 };
    this.roundWinner = null; this.reason = null; this.pendingDefuseEnd = false;
  }

  /** Site containing a world-space feet position. Missing Y is legacy ground level. */
  siteAt(x, z, y = 0) {
    for (const site of Object.values(this.sites)) if (insideObjective({ x, y, z }, site)) return site.name;
    return null;
  }

  giveBomb(actor) { if (this.bomb.state === 'carried' || this.bomb.state === 'dropped') { this.bomb.state = 'carried'; this.bomb.carrier = actor; this.bomb.pos = null; } }

  /** The carrier died: the bomb falls where they stood. */
  actorDied(actor, pos) {
    if (this.plant.actor === actor) this.plant = { actor: null, t: 0 };
    if (this.defuse.actor === actor) this.defuse = { actor: null, t: 0 };
    if (this.bomb.state === 'carried' && this.bomb.carrier === actor) {
      this.bomb.state = 'dropped'; this.bomb.carrier = null; this.bomb.pos = { x: pos.x, y: pos.y ?? 0, z: pos.z };
      return { dropped: true };
    }
    return null;
  }

  /** An attacker walked over the dropped bomb. */
  tryPickup(actor, pos) {
    if (this.bomb.state !== 'dropped' || !this.livePhase) return false;
    if (!insideObjective(pos, this.bomb.pos, this.cfg.pickupReach)) return false;
    this.giveBomb(actor); return true;
  }

  get livePhase() { return this.phase === 'live' || this.phase === 'planted'; }
  get bombSite() { return this.bomb.site; }

  canPlant(actor, pos) {
    return this.phase === 'live' && this.bomb.state === 'carried' && this.bomb.carrier === actor && !!this.siteAt(pos.x, pos.z, pos.y ?? 0);
  }

  /** Hold-to-plant. Progress resets when interrupted. Returns { progress, done } or null. */
  plantTick(actor, dt, pos) {
    if (!this.canPlant(actor, pos)) { this.cancelPlant(actor); return null; }
    if (this.plant.actor !== actor) this.plant = { actor, t: 0 };
    this.plant.t += dt;
    if (this.plant.t + TIME_EPSILON < this.cfg.plantTime) return { progress: this.plant.t / this.cfg.plantTime, done: false };
    this.bomb = { state: 'planted', carrier: null, pos: { x: pos.x, y: pos.y ?? 0, z: pos.z }, site: this.siteAt(pos.x, pos.z, pos.y ?? 0), fuse: this.cfg.fuse };
    this.plant = { actor: null, t: 0 };
    this.phase = 'planted';
    return { progress: 1, done: true, site: this.bomb.site };
  }
  cancelPlant(actor) { if (this.plant.actor === actor) this.plant = { actor: null, t: 0 }; }

  canDefuse(pos) { return this.phase === 'planted' && insideObjective(pos, this.bomb.pos, this.cfg.defuseReach); }

  /** Hold-to-defuse (5 s, resets when interrupted). */
  defuseTick(actor, dt, pos) {
    if (!this.canDefuse(pos)) { this.cancelDefuse(actor); return null; }
    if (this.defuse.actor !== null && this.defuse.actor !== actor) return { progress: this.defuse.t / this.cfg.defuseTime, done: false, busy: true };
    if (this.defuse.actor !== actor) this.defuse = { actor, t: 0 };
    this.defuse.t += dt;
    if (this.defuse.t + TIME_EPSILON < this.cfg.defuseTime) return { progress: this.defuse.t / this.cfg.defuseTime, done: false };
    this.bomb.state = 'defused';
    this.defuse = { actor: null, t: 0 };
    this.endRound('def', 'defuse');
    // Defuses happen outside update() (player or bot); deliver the same end
    // notification that elimination and detonation produce from update().
    this.pendingDefuseEnd = true;
    return { progress: 1, done: true };
  }
  cancelDefuse(actor) { if (this.defuse.actor === actor) this.defuse = { actor: null, t: 0 }; }

  /**
   * alive: { att, def } living members per side. Returns a list of events:
   * 'live' (freeze over), 'end' (round decided), 'round' (next round began),
   * 'half' (sides swapped), 'match' (match over), 'tick10' (10 s of fuse left).
   */
  update(dt, alive) {
    const ev = [];
    if (this.phase === 'over') return ev;
    if (this.phase === 'prep') {
      this.timer = countdown(this.timer, dt);
      if (this.timer <= 0) { this.phase = 'live'; this.timer = this.cfg.roundTime; ev.push('live'); }
      return ev;
    }
    if (this.phase === 'live') {
      this.timer = countdown(this.timer, dt);
      if (alive.att <= 0) this.endRound('def', 'elim');
      else if (alive.def <= 0) this.endRound('att', 'elim');
      else if (this.timer <= 0) { this.timer = 0; this.endRound('def', 'time'); }
      if (this.phase === 'end') ev.push('end');
      return ev;
    }
    if (this.phase === 'planted') {
      const before = this.bomb.fuse;
      this.bomb.fuse = countdown(this.bomb.fuse, dt);
      if (before > 10 + TIME_EPSILON && this.bomb.fuse <= 10 + TIME_EPSILON) ev.push('tick10');
      if (alive.def <= 0) this.endRound('att', 'elim');
      else if (this.bomb.fuse <= 0) { this.bomb.fuse = 0; this.bomb.state = 'exploded'; this.endRound('att', 'bomb'); }
      if (this.phase === 'end') ev.push('end');
      return ev;
    }
    if (this.phase === 'end') {
      if (this.pendingDefuseEnd) { ev.push('end'); this.pendingDefuseEnd = false; }
      this.timer = countdown(this.timer, dt);
      if (this.timer > 0) return ev;
      if (this.over) { this.phase = 'over'; ev.push('match'); return ev; }
      this.startRound(); ev.push('round');
      if (this.isHalftime) ev.push('half');
    }
    return ev;
  }

  endRound(winnerSide, reason) {
    if (this.phase === 'end' || this.phase === 'over') return;
    this.phase = 'end'; this.timer = this.cfg.roundEnd; this.reason = reason;
    this.plant = { actor: null, t: 0 };
    const team = this.teamOf(winnerSide);
    this.roundWinner = team;
    if (team === 'ally') this.us++; else this.them++;
    this.history.push({ round: this.round, winner: team, side: winnerSide, reason });
    if (this.us >= this.cfg.toWin) this.over = 'ally';
    else if (this.them >= this.cfg.toWin) this.over = 'enemy';
  }
}

/** Defenders split between the sites; attackers stack on the plan site (pure helper for bots). */
export function sndAssignments(count, side, planSite, random = Math.random) {
  const out = [];
  for (let i = 0; i < count; i++) {
    if (side === 'att') out.push(planSite);
    else out.push(i % 2 === 0 ? 'A' : 'B');
  }
  if (side === 'def' && count >= 3 && random() < .5) out[count - 1] = planSite; // sometimes stack the likely site
  return out;
}
