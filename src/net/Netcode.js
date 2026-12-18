import { anyColliderSegmentHit } from '../core/ColliderBvh.js';
// AAA-P1-7: Host lag compensation history buffer, per-peer rate/movement anti-cheat,
// and client/host RTT + packet-loss telemetry. Pure JS so everything is unit-tested.

export class LagCompensationHistory {
  constructor({ maxFrames = 32, maxAgeMs = 1000 } = {}) {
    this.maxFrames = maxFrames;
    this.maxAgeMs = maxAgeMs;
    this.frames = [];
  }

  clear() {
    this.frames.length = 0;
  }

  /** Capture enemy & player world positions at host timestamp `tMs`. */
  record(tMs, enemies = [], players = []) {
    if (!Number.isFinite(tMs)) return;
    const entities = new Map();
    for (const e of enemies) {
      if (!e || !e.alive || !Number.isInteger(e.netId)) continue;
      const p = e.group?.position || e.position;
      if (!p) continue;
      entities.set(`e:${e.netId}`, { x: p.x || 0, y: p.y || 0, z: p.z || 0 });
    }
    for (const p of players) {
      if (!p || !p.id || p.alive === false) continue;
      entities.set(`p:${p.id}`, { x: p.x || 0, y: p.y || 0, z: p.z || 0 });
    }
    this.frames.push({ t: tMs, entities });
    while (this.frames.length > this.maxFrames) this.frames.shift();
    const cutoff = tMs - this.maxAgeMs;
    while (this.frames.length > 2 && this.frames[0].t < cutoff) this.frames.shift();
  }

  /** Rewind an entity (`e:<netId>` or `p:<playerId>`) to `clientTs`, clamped to `maxRewindMs`. */
  rewind(key, clientTs, { nowMs = null, maxRewindMs = 300 } = {}) {
    if (!this.frames.length || !Number.isFinite(clientTs)) return null;
    const latest = this.frames[this.frames.length - 1];
    const refNow = Number.isFinite(nowMs) ? nowMs : latest.t;
    const targetT = Math.max(refNow - maxRewindMs, Math.min(refNow, clientTs));

    if (targetT <= this.frames[0].t) return this.frames[0].entities.get(key) || null;
    if (targetT >= latest.t) return latest.entities.get(key) || null;

    for (let i = this.frames.length - 2; i >= 0; i--) {
      const a = this.frames[i];
      const b = this.frames[i + 1];
      if (targetT >= a.t && targetT <= b.t) {
        const pa = a.entities.get(key);
        const pb = b.entities.get(key);
        if (!pa) return pb || null;
        if (!pb) return pa;
        const span = Math.max(1, b.t - a.t);
        const alpha = (targetT - a.t) / span;
        return {
          x: pa.x + (pb.x - pa.x) * alpha,
          y: pa.y + (pb.y - pa.y) * alpha,
          z: pa.z + (pb.z - pa.z) * alpha,
        };
      }
    }
    return latest.entities.get(key) || null;
  }
}

export class PeerRateValidator {
  constructor({
    maxHorizSpeed = 16.5,
    maxVertSpeed = 14,
    maxDamagePerSec = 320,
    minDamageIntervalMs = 45,
  } = {}) {
    this.maxHorizSpeed = maxHorizSpeed;
    this.maxVertSpeed = maxVertSpeed;
    this.maxDamagePerSec = maxDamagePerSec;
    this.minDamageIntervalMs = minDamageIntervalMs;
    this.peers = new Map();
  }

  clear() {
    this.peers.clear();
  }

  drop(peerId) {
    this.peers.delete(peerId);
  }

  entry(peerId) {
    let e = this.peers.get(peerId);
    if (!e) {
      e = {
        lastMoveAt: null,
        lastPos: null,
        lastAlive: null,
        lastDamageAt: -Infinity,
        damageEvents: [],
        damageInWindow: 0,
        violations: 0,
      };
      this.peers.set(peerId, e);
    }
    return e;
  }

  /**
   * Validate incoming client movement update; clamps speed spikes instead of letting
   * teleport/fly hacks land across the arena (respawn dead->alive bypasses clamping).
   */
  validateMovement(peerId, state, nowMs, colliders) {
    if (!state) return state;
    const e = this.entry(peerId);
    const alive = state.alive !== false;
    const respawned = e.lastAlive === false && alive;
    if (!e.lastPos || !Number.isFinite(e.lastMoveAt) || respawned || !alive) {
      e.horizontalSlack = 1.5;
      e.verticalSlack = 1.4;
      e.lastPos = { x: state.x, y: state.y, z: state.z };
      e.lastMoveAt = nowMs;
      e.lastAlive = alive;
      return state;
    }

    // Jitter allowance belongs to a connection, not each packet. Never
    // replenish it by resending snapshots or by moving the clock backwards.
    const dt = Math.min(.5, Math.max(0, (nowMs - e.lastMoveAt) / 1000));
    const dx = state.x - e.lastPos.x;
    const dy = state.y - e.lastPos.y;
    const dz = state.z - e.lastPos.z;
    const horizDist = Math.hypot(dx, dz);
    const maxHorizDist = this.maxHorizSpeed * dt + e.horizontalSlack;
    const maxVertDist = this.maxVertSpeed * dt + e.verticalSlack;

    let out = state;
    if (horizDist > maxHorizDist || Math.abs(dy) > maxVertDist) {
      e.violations++;
      const hScale = horizDist > maxHorizDist ? maxHorizDist / horizDist : 1;
      const vScale = Math.abs(dy) > maxVertDist ? maxVertDist / Math.abs(dy) : 1;
      out = {
        ...state,
        x: e.lastPos.x + dx * hScale,
        z: e.lastPos.z + dz * hScale,
        y: e.lastPos.y + dy * vScale,
      };
    }

    // Reject the entire update before committing timing, position or jitter
    // credit. Repeated small packets must not tunnel the eye through a wall.
    if (anyColliderSegmentHit(e.lastPos, out, colliders)) {
      e.violations++;
      return null;
    }
    e.horizontalSlack = Math.min(1.5, Math.max(0, maxHorizDist - horizDist));
    e.verticalSlack = Math.min(1.4, Math.max(0, maxVertDist - Math.abs(dy)));
    if (Number.isFinite(state.feetY)) {
      const eye = Math.min(1.9, Math.max(.5, state.y - state.feetY));
      out = { ...out, feetY: Math.max(0, out.y - eye) };
    }
    e.lastPos = { x: out.x, y: out.y, z: out.z };
    e.lastMoveAt = Math.max(e.lastMoveAt, nowMs);
    e.lastAlive = alive;
    return out;
  }

  /** Validate incoming client damage packet rate and DPS budget. */
  validateDamage(peerId, amount, nowMs) {
    if (!Number.isFinite(amount) || amount <= 0 || amount > 75) return false;
    const e = this.entry(peerId);
    if (nowMs - e.lastDamageAt < this.minDamageIntervalMs) {
      e.violations++;
      return false;
    }
    // Rolling host-time window: adjacent bursts must not straddle a reset.
    while (e.damageEvents.length && nowMs - e.damageEvents[0].at >= 1000) {
      e.damageInWindow -= e.damageEvents.shift().amount;
    }
    if (!e.damageEvents.length) e.damageInWindow = 0;
    if (e.damageInWindow + amount > this.maxDamagePerSec) {
      e.violations++;
      return false;
    }
    e.lastDamageAt = nowMs;
    e.damageEvents.push({at:nowMs,amount});
    e.damageInWindow += amount;
    return true;
  }
}

export class NetMetricsTracker {
  constructor() {
    this.reset();
  }

  reset() {
    this.rttMs = 0;
    this.jitterMs = 0;
    this.lossPct = 0;
    this.reconnecting = false;
    this.lastSeq = null;
    this.window = [];
    this.lastPongAt = 0;
  }

  recordPong(sentAtMs, nowMs) {
    if (!Number.isFinite(sentAtMs) || !Number.isFinite(nowMs)) return;
    const sample = Math.max(0, Math.min(2000, nowMs - sentAtMs));
    this.jitterMs = this.rttMs ? Math.round(this.jitterMs * 0.75 + Math.abs(sample - this.rttMs) * 0.25) : 0;
    this.rttMs = this.rttMs ? Math.round(this.rttMs * 0.7 + sample * 0.3) : Math.round(sample);
    this.lastPongAt = nowMs;
    this.reconnecting = false;
  }

  recordSequence(seq) {
    if (!Number.isSafeInteger(seq) || seq < 0) return false;
    if (this.lastSeq === null) {
      this.lastSeq = seq;
      this.window.push(1);
      this.lossPct = 0;
      return true;
    }
    if (seq <= this.lastSeq) return false;
    const gap = Math.min(24, seq - this.lastSeq - 1);
    for (let i = 0; i < gap; i++) this.window.push(0);
    this.window.push(1);
    this.lastSeq = seq;
    while (this.window.length > 32) this.window.shift();
    const ok = this.window.reduce((s, v) => s + v, 0);
    this.lossPct = Math.round(((this.window.length - ok) / this.window.length) * 100);
    return true;
  }

  quality() {
    if (this.reconnecting) return 'reconnecting';
    if (this.rttMs >= 180 || this.lossPct >= 10) return 'poor';
    if (this.rttMs >= 95 || this.lossPct >= 3) return 'fair';
    return 'good';
  }

  format(lang = 'fa') {
    if (this.reconnecting) return lang === 'en' ? 'Reconnecting…' : 'اتصال مجدد…';
    return `${this.rttMs}ms · ${this.lossPct}%`;
  }
}
