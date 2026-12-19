import { insideObjective } from './ObjectiveSpace.js';

// v1.4 team modes (roadmap §9): Team Deathmatch and Domination (+ v1.5
// Hardpoint: one zone that moves every minute), 4 v 4 (the
// player + 3 allied bots against 4 enemy bots), everybody respawns.
// Pure state (unit-tested, no three.js). EnemyManager drives the bots through
// TeamDirector (TeamBots.js); main.js drives the player, HUD and flags.

// Avoid losing a score tick at exact second boundaries across display rates.
const EPS = 1e-9;
export const TEAM_MODES = ['tdm', 'dom', 'hp'];
export const isTeamMode = (mode) => TEAM_MODES.includes(mode);

export const TEAM = {
  size: 4,
  prepTime: 3,
  respawn: 4, // seconds dead before respawning (bots and the player)
};
export const TDM = { scoreLimit: 40, timeLimit: 420 };
export const DOM = {
  scoreLimit: 150,
  timeLimit: 540,
  radius: 3.6, // capture circle
  captureTime: 6, // seconds for one capper to flip a neutral flag (enemy flag: 2×)
  tickEvery: 2, // every owned flag scores 1 point this often
};

// v1.5 Hardpoint: the zone scores 1 point per second for a team that holds it
// alone; nobody scores while it is contested. It moves every `rotate` seconds
// (warning `warn` seconds before) through the spots in order.
export const HP = {
  scoreLimit: 150,
  timeLimit: 540,
  radius: 4.2,
  rotate: 60,
  warn: 10,
  firstDelay: 0, // the first zone is live right away
};
export const HP_NAMES = ['۱', '۲', '۳', '۴'];

export const TEAM_LABEL = { tdm: 'نبرد تیمی', dom: 'تسلط', hp: 'هاردپوینت' };
export const FLAG_NAMES = ['A', 'B', 'C'];

export class TeamMatchState {
  constructor(mode = 'tdm', flags = []) {
    this.flagSpots = flags;
    this.reset(mode);
  }

  reset(mode = this.mode) {
    this.mode = isTeamMode(mode) ? mode : 'tdm';
    this.cfg = this.mode === 'dom' ? DOM : this.mode === 'hp' ? HP : TDM;
    this.score = { ally: 0, enemy: 0 };
    this.kills = { ally: 0, enemy: 0 };
    this.phase = 'prep'; this.timer = TEAM.prepTime; this.clock = this.cfg.timeLimit;
    this.over = null; this.announced = false; this.tickT = 0;
    this.flags = this.mode === 'dom' ? this.flagSpots.map((f, i) => ({ name: f.name || FLAG_NAMES[i], x: f.x, z: f.z, y: f.y ?? 0, r: f.r || DOM.radius, owner: null, progress: 0, contested: false, capturing: null })) : [];
    // Hardpoint: `flags` holds only the live zone (bots, presence, markers and the radar reuse the Domination code)
    this.hills = this.mode === 'hp' ? (this.hillSpots || []).map((h, i) => ({ name: HP_NAMES[i % HP_NAMES.length], x: h.x, z: h.z, y: h.y || 0, r: h.r || HP.radius })) : [];
    this.hillIndex = 0; this.hillClock = HP.rotate; this.hillWarned = false; this.hillHolder = null; this.scoreT = 0;
    if (this.mode === 'hp' && this.hills.length) this.setHill(0);
    // S&D director compatibility (TeamDirector reuses SndDirector.stepBot)
    this.bomb = { state: 'none' };
  }

  // --- SndDirector compatibility: no sides, no bomb ---
  get playerSide() { return 'att'; }
  sideOf() { return 'att'; }
  teamOf() { return 'ally'; }
  siteAt() { return null; }
  cancelPlant() {}
  cancelDefuse() {}
  actorDied() { return null; }

  static other(team) { return team === 'ally' ? 'enemy' : 'ally'; }
  get leader() { return this.score.ally === this.score.enemy ? null : this.score.ally > this.score.enemy ? 'ally' : 'enemy'; }

  /** A kill by `team` (TDM scores it; Domination only counts it). */
  addKill(team) {
    if (this.phase !== 'live' || (team !== 'ally' && team !== 'enemy')) return false;
    this.kills[team]++;
    if (this.mode === 'tdm') { this.score[team]++; this.checkLimit(); }
    return true;
  }

  checkLimit() {
    for (const t of ['ally', 'enemy']) if (this.score[t] >= this.cfg.scoreLimit) { this.score[t] = this.cfg.scoreLimit; return this.finish(t); }
    return null;
  }
  finish(winner) { this.phase = 'over'; this.over = winner; return winner; }

  flagAt(x, z, y = 0) {
    for (const f of this.flags) if (insideObjective({ x, y, z }, f)) return f;
    return null;
  }

  /**
   * presence: { [flagName]: { ally: n, enemy: n } } (Domination only).
   * Returns events: [{ type: 'live' } | { type: 'captured'|'neutral', flag, team } | { type: 'over', winner }].
   */
  update(dt, presence = {}) {
    const events = [];
    if (this.phase === 'over') { // a kill can end TDM between updates: announce it once
      if (!this.announced) { this.announced = true; events.push({ type: 'over', winner: this.over }); }
      return events;
    }
    if (this.phase === 'prep') {
      this.timer -= dt;
      if (this.timer > EPS) return events;
      this.phase = 'live'; events.push({ type: 'live' });
      return events;
    }
    this.clock = Math.max(0, this.clock - dt);
    if (this.clock < EPS) this.clock = 0;
    if (this.mode === 'dom') {
      for (const f of this.flags) {
        const p = presence[f.name] || {}, a = p.ally || 0, e = p.enemy || 0;
        f.contested = a > 0 && e > 0; f.capturing = null;
        if (f.contested || (!a && !e)) {
          if (!a && !e) { // nobody on it: an unfinished capture bleeds back
            const home = f.owner === 'ally' ? 1 : f.owner === 'enemy' ? -1 : 0;
            f.progress += Math.sign(home - f.progress) * Math.min(Math.abs(home - f.progress), dt / DOM.captureTime * .5);
          }
          continue;
        }
        const team = a ? 'ally' : 'enemy', dir = team === 'ally' ? 1 : -1;
        const speed = (1 + .5 * (Math.min(3, a || e) - 1)) / DOM.captureTime; // 1 → 1×, 2 → 1.5×, 3+ → 2×
        if (f.owner === team) { f.progress = dir; continue; }
        f.capturing = team;
        const before = f.progress;
        f.progress = Math.max(-1, Math.min(1, f.progress + dir * speed * dt));
        if (Math.abs(f.progress) < EPS) f.progress = 0;
        if (f.owner && Math.sign(before) === -dir && Math.sign(f.progress) !== -dir) { f.owner = null; events.push({ type: 'neutral', flag: f.name, team }); }
        if (f.progress * dir >= 1 - EPS && f.owner !== team) { f.owner = team; f.progress = dir; events.push({ type: 'captured', flag: f.name, team }); }
      }
      this.tickT += dt;
      while (this.tickT >= DOM.tickEvery - EPS) {
        this.tickT = Math.max(0,this.tickT-DOM.tickEvery);
        for (const f of this.flags) if (f.owner) this.score[f.owner]++;
      }
      this.checkLimit();
    }
    if (this.mode === 'hp') { this.updateHill(dt, presence, events); this.checkLimit(); }
    if (this.phase === 'live' && this.clock <= 0) this.finish(this.leader || 'draw');
    if (this.phase === 'over' && !this.announced) { this.announced = true; events.push({ type: 'over', winner: this.over }); }
    return events;
  }

  owned(team) { return this.flags.filter(f => f.owner === team).length; }

  /** Hardpoint spots (set before reset('hp')). */
  setHillSpots(spots) { this.hillSpots = spots; if (this.mode === 'hp') this.reset('hp'); }
  get hill() { return this.mode === 'hp' ? this.flags[0] || null : null; }
  get nextHill() { return this.hills.length ? this.hills[(this.hillIndex + 1) % this.hills.length] : null; }
  setHill(i) {
    this.hillIndex = i % this.hills.length;
    const h = this.hills[this.hillIndex];
    this.flags = [{ name: h.name, x: h.x, z: h.z, y: h.y || 0, r: h.r, owner: null, progress: 0, contested: false, capturing: null, hill: true }];
    this.hillClock = HP.rotate; this.hillWarned = false; this.hillHolder = null;
  }

  /** Hardpoint tick: presence → holder, 1 point per held second, rotation. */
  updateHill(dt, presence, events) {
    const f = this.flags[0]; if (!f) return;
    const p = presence[f.name] || {}, a = p.ally || 0, e = p.enemy || 0;
    f.contested = a > 0 && e > 0;
    const holder = f.contested ? null : a ? 'ally' : e ? 'enemy' : null;
    f.owner = holder; f.capturing = null; f.progress = holder === 'ally' ? 1 : holder === 'enemy' ? -1 : 0;
    if (holder !== this.hillHolder) {
      if (holder) events.push({ type: 'hill-held', flag: f.name, team: holder });
      else if (f.contested) events.push({ type: 'hill-contested', flag: f.name });
      this.hillHolder = holder; this.scoreT = 0; // only continuously held time scores
    }
    if (holder) { this.scoreT += dt; while (this.scoreT >= 1 - EPS) { this.scoreT = Math.max(0,this.scoreT-1); this.score[holder]++; } }
    this.hillClock -= dt;
    if (!this.hillWarned && this.hillClock <= HP.warn + EPS && this.hills.length > 1) { this.hillWarned = true; events.push({ type: 'hill-warn', next: this.nextHill.name, in: HP.warn }); }
    if (this.hillClock <= EPS && this.hills.length) {
      this.setHill(this.hillIndex + 1); this.scoreT = 0;
      events.push({ type: 'hill-moved', flag: this.flags[0].name });
    }
  }
}

/**
 * Flag spots for Domination: A on the allied (+z) half, B in the middle, C on
 * the enemy half, each snapped to the nearest 2 m cell whose 3×3 neighbourhood
 * is walkable (so the capture circle is not inside cover).
 */
/** `wanted` (optional, v1.6.1): per-map A/B/C targets for maps whose centre is built over. */
export function pickFlagSpots(nav, half, wanted = [{ x: 0, z: half * .42 }, { x: 0, z: 0 }, { x: 0, z: -half * .42 }]) {
  const roomy = (cx, cz) => { for (let z = -1; z <= 1; z++) for (let x = -1; x <= 1; x++) if (!nav.isOpen(cx + x, cz + z)) return false; return true; };
  return wanted.map((w, i) => {
    const c = nav.cell(w);
    let best = null, bd = Infinity;
    for (let z = 1; z < nav.width - 1; z++) for (let x = 1; x < nav.width - 1; x++) {
      if (!roomy(x, z)) continue;
      const p = nav.position(x, z);
      if (i === 0 && p.z < half * .2) continue; // keep A / C on their halves
      if (i === 2 && p.z > -half * .2) continue;
      const d = (x - c.x) ** 2 + (z - c.z) ** 2 * 1.4;
      if (d < bd) { bd = d; best = p; }
    }
    const y = best && nav.heightAt ? nav.heightAt(nav.cell(best).x, nav.cell(best).z) : 0; // v1.5 multi-level maps
    return { name: FLAG_NAMES[i], x: best ? best.x : w.x, z: best ? best.z : w.z, y, r: DOM.radius };
  });
}

/** Walking distance (m) from `from` to every nav cell (BFS, 8-neighbour, Infinity = unreachable). */
export function distanceField(nav, from) {
  const W = nav.width, out = new Float32Array(W * W).fill(Infinity);
  const s = nav.nearestOpen ? nav.nearestOpen(nav.cell(from)) : nav.cell(from); if (!s) return out;
  // Dijkstra on a small grid with a bucketed queue (steps 1 and √2 → ×10 integer costs)
  const cost = new Int32Array(W * W).fill(-1), buckets = [[s.z * W + s.x]]; cost[s.z * W + s.x] = 0;
  for (let c = 0; c < buckets.length; c++) {
    const list = buckets[c]; if (!list) continue;
    for (const id of list) {
      if (cost[id] !== c) continue;
      const x = id % W, z = (id - x) / W;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = x + dx, nz = z + dz;
        // Use the same transitions the bots actually use. Otherwise a hill
        // may be scored as reachable/fair through a corner they cannot cross.
        if (nav.canTraverse) { if (!nav.canTraverse(x, z, nx, nz)) continue; }
        else {
          if (!nav.isOpen(nx, nz)) continue;
          if (dx && dz && (!nav.isOpen(x + dx, z) || !nav.isOpen(x, z + dz))) continue;
          if (nav.canStep && !nav.canStep(x, z, nx, nz)) continue;
        }
        const nid = nz * W + nx, nc = c + (dx && dz ? 14 : 10);
        if (cost[nid] !== -1 && cost[nid] <= nc) continue;
        cost[nid] = nc; (buckets[nc] ||= []).push(nid);
      }
    }
  }
  for (let i = 0; i < out.length; i++) if (cost[i] >= 0) out[i] = cost[i] / 10 * nav.cellSize;
  return out;
}

/**
 * Hardpoint zones: four roomy spots that rotate around the map — the middle,
 * then one flank, the other flank, then a second central spot. Every zone is
 * FAIR: the walking distance from both teams' spawns is about the same (the
 * picker weighs fairness over the wanted position), its 5×5 cell neighbourhood
 * is mostly walkable, and it is ≥ 8 m from the other zones and ≥ 12 m from spawns.
 */
const HILL_RELAX = [
  { fair: .2, open: .8, spawn: 12, sep: 8 },
  { fair: .3, open: .7, spawn: 11, sep: 8 },
  { fair: .45, open: .6, spawn: 10, sep: 7 },
  { fair: .7, open: .5, spawn: 9, sep: 6 },
];
export function pickHillSpots(nav, half, spawns = null) {
  let best = [];
  for (const lim of HILL_RELAX) { // tight first; loosen until four zones fit (S&D maps have uneven spawns)
    const got = pickHillSpotsWith(nav, half, spawns, lim);
    if (got.length > best.length) best = got;
    if (best.length >= 4) break;
  }
  return best;
}
function pickHillSpotsWith(nav, half, spawns, lim) {
  const wanted = [{ x: 0, z: 0 }, { x: -half * .5, z: 0 }, { x: half * .5, z: 0 }, { x: half * .2, z: 0 }];
  const openShare = (cx, cz) => { let n = 0, t = 0; for (let z = -2; z <= 2; z++) for (let x = -2; x <= 2; x++) { t++; if (nav.isOpen(cx + x, cz + z)) n++; } return n / t; };
  const spawnPts = spawns ? [...(spawns.ally || []), ...(spawns.enemy || [])] : [];
  const da = spawns?.ally?.length ? distanceField(nav, spawns.ally[0]) : null;
  const de = spawns?.enemy?.length ? distanceField(nav, spawns.enemy[0]) : null;
  const out = [];
  let carry = 0, bestGap = 0; // running (ally − enemy) distance: later zones even it out
  for (let i = 0; i < wanted.length; i++) {
    const w = wanted[i];
    let best = null, bd = Infinity;
    for (let z = 2; z < nav.width - 2; z++) for (let x = 2; x < nav.width - 2; x++) {
      if (!nav.isOpen(x, z) || openShare(x, z) < lim.open) continue;
      const p = nav.position(x, z), id = z * nav.width + x;
      if (spawnPts.some(s => Math.hypot(s.x - p.x, s.z - p.z) < lim.spawn)) continue;
      if (out.some(o => Math.hypot(o.x - p.x, o.z - p.z) < lim.sep)) continue;
      let fair = 0;
      if (da && de) {
        const a = da[id], e = de[id];
        if (!Number.isFinite(a) || !Number.isFinite(e)) continue;
        if (Math.abs(a - e) / Math.max(10, (a + e) / 2) > lim.fair) continue;
        fair = Math.abs(carry + a - e) / Math.max(10, (a + e) / 2); // 0 = equal (including earlier zones)
      } else if (Math.abs(p.z) > half * .62) continue;
      const d = Math.hypot(p.x - w.x, p.z - w.z) / half + fair * 3;
      if (d < bd) { bd = d; best = p; bestGap = da && de ? da[id] - de[id] : 0; }
    }
    if (best) carry += bestGap;
    if (best) out.push({ name: HP_NAMES[out.length], x: best.x, z: best.z, y: nav.heightAt ? nav.heightAt(nav.cell(best).x, nav.cell(best).z) : 0, r: HP.radius });
  }
  return out;
}

/** Team spawn points: S&D maps use attacker/defender spawns, the rest mirror the enemy spawns. */
export function teamSpawns(world, nav = null) {
  if (world.attackerSpawns && world.defenderSpawns) return { ally: world.attackerSpawns.map(p => ({ x: p.x, z: p.z })), enemy: world.defenderSpawns.map(p => ({ x: p.x, z: p.z })) };
  const far = (world.enemySpawns || []).filter(p => p.z < -5).map(p => ({ x: p.x, z: p.z }));
  const enemy = far.length >= 3 ? far : (world.enemySpawns || []).map(p => ({ x: p.x, z: p.z }));
  const snap = (p) => {
    if (!nav) return p;
    const c = nav.nearestOpen(nav.cell(p));
    return c ? nav.position(c.x, c.z) : p;
  };
  const ps = world.playerSpawn || { x: 0, z: 20 };
  const ally = [{ x: ps.x, z: ps.z }];
  for (const p of enemy.map(q => snap({ x: -q.x, z: -q.z }))) if (ally.every(a => Math.hypot(a.x - p.x, a.z - p.z) > 2.5)) ally.push(p); // no stacking on the player
  return { ally, enemy };
}

/** Respawn point for `team`: the own-side spawn farthest from any living opponent (top-2 random). */
export function pickTeamSpawn(spawns, threats, random = Math.random, occupied = []) {
  if (!spawns.length) return null;
  const scored = spawns.map(p => ({ p, d: threats.length ? Math.min(...threats.map(t => Math.hypot(t.x - p.x, t.z - p.z))) : 99 }));
  scored.sort((a, b) => b.d - a.d);
  // Reserve living teammates' footprints, including earlier respawns this tick.
  // Never trade the existing threat buffer for separation when camped.
  const safe = scored.filter(s => s.d > 8);
  const clear = safe.filter(({p}) => occupied.every(o => Math.hypot(o.x - p.x, o.z - p.z) >= 1.2));
  const pool = (clear.length ? clear : safe).slice(0, 2);
  return (pool.length ? pool[Math.floor(random() * pool.length)] : scored[0]).p;
}

/** Results/XP: a team win gives 120 coins, a draw 70, a loss 40. */
export function teamMatchBonus(result) { return result === 'win' ? 120 : result === 'draw' ? 70 : 40; }
