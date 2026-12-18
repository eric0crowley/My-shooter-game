// Battle Royale Core (1.1): shrinking safe-zone storm ring.
// Pure simulation math with injectable RNG so every phase transition,
// linear shrink, out-of-zone distance and tick damage can be unit-tested.

export const STORM_PHASES = Object.freeze([
  Object.freeze({ wait: 14, shrink: 18, radiusFrac: 0.65, dps: 4 }),
  Object.freeze({ wait: 10, shrink: 16, radiusFrac: 0.36, dps: 8 }),
  Object.freeze({ wait: 8, shrink: 14, radiusFrac: 0.16, dps: 14 }),
  Object.freeze({ wait: 6, shrink: 12, radiusFrac: 0, dps: 22 }),
]);

export class StormRing {
  constructor(phases = STORM_PHASES) {
    this.phases = phases;
    this.reset(48);
  }

  reset(bounds = 48, random = Math.random) {
    this.bounds = Math.max(16, Number(bounds) || 48);
    this.random = typeof random === 'function' ? random : Math.random;
    this.phase = 0;
    this.state = 'wait';
    this.centerX = 0;
    this.centerZ = 0;
    this.radius = this.bounds * 1.15;
    this.startCenterX = 0;
    this.startCenterZ = 0;
    this.startRadius = this.radius;
    this.nextCenterX = 0;
    this.nextCenterZ = 0;
    this.nextRadius = this.radius;
    this.timeLeft = 0;
    this.phaseDur = 1;
    this.damagePerSec = this.phases[0]?.dps ?? 4;
    this._planPhase(0);
  }

  _planPhase(index) {
    const cfg = this.phases[index];
    if (!cfg) {
      this.state = 'closed';
      this.radius = 0;
      this.nextRadius = 0;
      this.timeLeft = 0;
      return;
    }
    this.phase = index;
    this.state = 'wait';
    this.timeLeft = cfg.wait;
    this.phaseDur = Math.max(0.001, cfg.wait);
    this.damagePerSec = cfg.dps;
    this.startCenterX = this.centerX;
    this.startCenterZ = this.centerZ;
    this.startRadius = this.radius;
    this.nextRadius = Math.max(0, this.bounds * cfg.radiusFrac);
    if (this.nextRadius <= 0) {
      this.nextCenterX = this.centerX;
      this.nextCenterZ = this.centerZ;
      return;
    }
    const maxShift = Math.max(0, (this.radius - this.nextRadius) * 0.55);
    const angle = this.random() * Math.PI * 2;
    const dist = this.random() * maxShift;
    const limit = Math.max(0, this.bounds * 0.72 - this.nextRadius);
    const rawX = this.centerX + Math.cos(angle) * dist;
    const rawZ = this.centerZ + Math.sin(angle) * dist;
    const mag = Math.hypot(rawX, rawZ);
    if (mag > limit && mag > 1e-6) {
      const k = limit / mag;
      this.nextCenterX = rawX * k;
      this.nextCenterZ = rawZ * k;
    } else {
      this.nextCenterX = rawX;
      this.nextCenterZ = rawZ;
    }
  }

  update(dt) {
    if (!Number.isFinite(dt) || dt <= 0 || this.state === 'closed') {
      return { phaseChanged: false, state: this.state, shrinking: false };
    }
    let remaining = dt;
    let phaseChanged = false;

    // Subtracting a frame many times can leave a sub-nanosecond residue.
    // Resolve the boundary on this tick rather than extending a whole phase by one frame.
    const epsilon = 1e-9;
    while (remaining > 0 && this.state !== 'closed') {
      const cfg = this.phases[this.phase];
      if (!cfg) { this.state = 'closed'; break; }

      if (this.state === 'wait') {
        if (remaining + epsilon < this.timeLeft) {
          this.timeLeft -= remaining;
          remaining = 0;
        } else {
          remaining = Math.max(0, remaining - this.timeLeft);
          this.state = 'shrink';
          this.phaseDur = Math.max(0.001, cfg.shrink);
          this.timeLeft = this.phaseDur;
          this.startCenterX = this.centerX;
          this.startCenterZ = this.centerZ;
          this.startRadius = this.radius;
          phaseChanged = true;
        }
        continue;
      }

      if (this.state === 'shrink') {
        if (remaining + epsilon < this.timeLeft) {
          this.timeLeft -= remaining;
          remaining = 0;
          const t = Math.min(1, Math.max(0, 1 - this.timeLeft / this.phaseDur));
          this.centerX = this.startCenterX + (this.nextCenterX - this.startCenterX) * t;
          this.centerZ = this.startCenterZ + (this.nextCenterZ - this.startCenterZ) * t;
          this.radius = this.startRadius + (this.nextRadius - this.startRadius) * t;
        } else {
          remaining = Math.max(0, remaining - this.timeLeft);
          this.centerX = this.nextCenterX;
          this.centerZ = this.nextCenterZ;
          this.radius = this.nextRadius;
          phaseChanged = true;
          this._planPhase(this.phase + 1);
        }
      }
    }

    return { phaseChanged, state: this.state, shrinking: this.state === 'shrink' };
  }

  contains(x, z) {
    if (this.state === 'closed' || this.radius <= 0) return false;
    return Math.hypot(x - this.centerX, z - this.centerZ) <= this.radius;
  }

  outsideDistance(x, z) {
    const d = Math.hypot(x - this.centerX, z - this.centerZ);
    return Math.max(0, d - Math.max(0, this.radius));
  }

  damageAt(x, z, dt) {
    if (!Number.isFinite(dt) || dt <= 0) return 0;
    return !this.contains(x, z) ? this.damagePerSec * dt : 0;
  }

  snapshot() {
    return {
      phase: this.phase + 1,
      totalPhases: this.phases.length,
      state: this.state,
      timeLeft: this.timeLeft,
      center: { x: this.centerX, z: this.centerZ },
      radius: this.radius,
      nextCenter: { x: this.nextCenterX, z: this.nextCenterZ },
      nextRadius: this.nextRadius,
      damagePerSec: this.damagePerSec,
    };
  }
}
