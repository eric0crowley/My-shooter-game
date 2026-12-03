// Battle Royale Core (1.3): solo last-survivor match state, alive counter,
// and placement tracking. Pure state — no Three.js or DOM.

export const BR = Object.freeze({
  size: 8,
  prep: 4,
});

export class BrMatchState {
  constructor() {
    this.reset();
  }

  reset(actors = [{ id: 'player', name: 'تو' }]) {
    this.actors = new Map();
    for (const a of actors) {
      this.actors.set(a.id, {
        id: a.id,
        name: a.name || a.id,
        alive: true,
        kills: 0,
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

  update(dt) {
    if (this.over || !Number.isFinite(dt) || dt <= 0) return [];
    const events = [];
    if (this.phase === 'prep') {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.phase = 'live';
        this.timer = 0;
        events.push({ type: 'live' });
      }
      return events;
    }
    this.elapsed += dt;
    if (this.aliveCount <= 1 && !this.over) {
      const last = this.aliveActors[0] || null;
      if (last) last.place = 1;
      this.over = true;
      this.phase = 'over';
      this.winner = last?.id || null;
      events.push({ type: 'over', winner: this.winner });
    }
    return events;
  }

  eliminate(victimId, killerId = null) {
    const victim = this.actors.get(victimId);
    if (!victim || !victim.alive || this.over) return null;
    const aliveBefore = this.aliveCount;
    victim.alive = false;
    victim.place = aliveBefore;
    const killer = killerId && killerId !== victimId ? this.actors.get(killerId) || null : null;
    if (killer) killer.kills++;

    const remaining = this.aliveActors;
    if (remaining.length <= 1 || victimId === 'player') {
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
    return {
      mode: 'br',
      phase: this.phase,
      timer: this.timer,
      elapsed: this.elapsed,
      alive: this.aliveCount,
      total: this.totalCount,
      kills: me?.kills || 0,
      place: me?.place ?? (me?.alive ? 1 : this.totalCount),
      over: this.over,
      winner: this.winner,
      storm,
      armor: Math.max(0, Math.round(armor || 0)),
    };
  }
}
