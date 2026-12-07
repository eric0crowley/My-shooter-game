// v1.9.10–1.9.11 — L4D-inspired adaptive intensity director, wave rhythm (0.8),
// and rear-mob ambush cadence (0.9). Pure: no Three.js, no DOM, no clock.
import { ZOMBIE_MOB } from './ZombieHorde.js';

export const DIRECTOR_STATES = Object.freeze({
  BUILD_UP: 'build_up',
  SUSTAIN_PEAK: 'sustain_peak',
  PEAK_FADE: 'peak_fade',
  RELAX: 'relax',
});

export const ZOMBIE_DIRECTOR = Object.freeze({
  peakThreshold: 1.0,
  fadeExitThreshold: 0.35,
  fadeMaxSeconds: 10,
  sustainMin: 3, // Valve GDC 2009: Sustain Peak lasts 3–5 s
  sustainMax: 5,
  // Arena waves are shorter than L4D's linear corridors: 12–18 s while stragglers
  // remain (4.5 s cap if the arena is empty), and broken early if the player moves far.
  relaxMin: 12,
  relaxMax: 18,
  emptyArenaMaxRelax: 4.5,
  relaxBreakDistance: 14,
  decayPerSecond: 0.08,
  contactRange: 8,
  damageWeight: 0.014,
  lowHealthRatio: 0.25, // L4D: dropping below 25% HP triggers a large intensity bump
  lowHealthRearmRatio: 0.32,
  lowHealthSpike: 0.4,
  lowHealthDamageMultiplier: 1.6,
  killRadius: 6, // L4D: close-range kills add inverse-distance intensity
  killBase: 0.06,
  killCloseBonus: 0.14,
  maxIntensity: 1.5,
  burstInterval: 0.45,
  baseInterval: 0.82,
  minInterval: 0.5,
  sustainInterval: 0.65,
  waveStepInterval: 0.025,
});

export class ZombieDirector {
  constructor(options = {}) {
    this.cfg = { ...ZOMBIE_DIRECTOR, ...options };
    this.random = typeof options.random === 'function' ? options.random : Math.random;
    this.reset();
  }

  reset() {
    this.state = DIRECTOR_STATES.BUILD_UP;
    this.intensity = 0;
    this.stateTimer = 0;
    this.wave = 1;
    this.waveElapsed = 0;
    this.burstRemaining = 0;
    this.lowHealthTriggered = false;
    this.lastHealth = null;
    this.recordedDamageThisStep = 0;
    this.relaxAnchorX = NaN;
    this.relaxAnchorZ = NaN;
    this.transitions = 0;
    this.mobCooldown = 0;
    this.mobRemaining = 0;
    this.mobPendingBanner = false;
    this.mobsTriggered = 0;
    this.maxAlive = 6;
  }

  pickRange(min, max) {
    const lo = Math.min(min, max);
    const hi = Math.max(min, max);
    const r = Number(this.random());
    const u = Number.isFinite(r) ? Math.max(0, Math.min(1, r)) : 0.5;
    return lo + (hi - lo) * u;
  }

  startWave(wave, { count = 0, maxAlive = 6 } = {}) {
    this.wave = Math.max(1, Math.floor(Number(wave) || 1));
    this.waveElapsed = 0;
    this.state = DIRECTOR_STATES.BUILD_UP;
    this.stateTimer = 0;
    // Cap residual intensity at wave start so every new wave opens in Build Up with a surge.
    this.intensity = Math.min(this.intensity, this.cfg.peakThreshold * 0.55);
    const queue = Math.max(0, Math.floor(Number(count) || 0));
    const cap = Math.max(1, Math.floor(Number(maxAlive) || 6));
    this.maxAlive = cap;
    this.burstRemaining = Math.min(queue, Math.max(2, Math.min(4, Math.ceil(cap * 0.5))));
    this.mobRemaining = 0;
    this.mobPendingBanner = false;
    const lo = this.wave <= 1 ? ZOMBIE_MOB.firstWaveMinInterval : ZOMBIE_MOB.minInterval;
    const hi = this.wave <= 1 ? ZOMBIE_MOB.firstWaveMaxInterval : ZOMBIE_MOB.maxInterval;
    this.mobCooldown = this.pickRange(lo, hi);
  }

  recordDamage(amount, healthAfter = null, maxHealth = 100) {
    if (!(amount > 0) || !Number.isFinite(amount)) return 0;
    const maxHp = Number.isFinite(maxHealth) && maxHealth > 0 ? maxHealth : 100;
    const ratio = Number.isFinite(healthAfter) ? Math.max(0, healthAfter / maxHp) : 1;
    const mult = ratio < this.cfg.lowHealthRatio ? this.cfg.lowHealthDamageMultiplier : 1;
    let delta = amount * this.cfg.damageWeight * mult;
    if (ratio < this.cfg.lowHealthRatio && !this.lowHealthTriggered) {
      delta += this.cfg.lowHealthSpike;
      this.lowHealthTriggered = true;
    }
    this.intensity = Math.min(this.cfg.maxIntensity, this.intensity + delta);
    this.recordedDamageThisStep += amount;
    return delta;
  }

  recordKill(distance) {
    if (!Number.isFinite(distance) || distance < 0 || distance > this.cfg.killRadius) return 0;
    const closeness = 1 - distance / this.cfg.killRadius;
    const delta = this.cfg.killBase + this.cfg.killCloseBonus * closeness;
    this.intensity = Math.min(this.cfg.maxIntensity, this.intensity + delta);
    return delta;
  }

  notifySpawn(waveQueueAfter = 0, spawnKind = 'normal') {
    if (spawnKind === 'rear_mob' && this.mobRemaining > 0) {
      this.mobRemaining--;
    } else if (this.burstRemaining > 0) {
      this.burstRemaining--;
    }
    const remaining = Math.max(0, Math.floor(Number(waveQueueAfter) || 0));
    if (this.burstRemaining > remaining) this.burstRemaining = remaining;
    if (this.mobRemaining > remaining) this.mobRemaining = remaining;
  }

  consumeMobStarted() {
    if (!this.mobPendingBanner) return false;
    this.mobPendingBanner = false;
    return true;
  }

  triggerImmediateMob(waveQueue = 0, requested = ZOMBIE_MOB.minSize) {
    const queue = Math.max(0, Math.floor(Number(waveQueue) || 0));
    if (queue <= 0) return 0;
    if (this.state === DIRECTOR_STATES.RELAX || this.state === DIRECTOR_STATES.PEAK_FADE) {
      this.state = DIRECTOR_STATES.BUILD_UP;
      this.stateTimer = 0;
      this.transitions++;
    }
    const desired = Math.max(2, Math.min(ZOMBIE_MOB.maxSize, Math.floor(Number(requested) || ZOMBIE_MOB.minSize)));
    const next = Math.min(queue, desired);
    if (next > this.mobRemaining) this.mobRemaining = next;
    if (this.mobRemaining > 0) {
      this.mobPendingBanner = true;
      this.mobsTriggered++;
      this.mobCooldown = this.pickRange(ZOMBIE_MOB.minInterval, ZOMBIE_MOB.maxInterval);
    }
    return this.mobRemaining;
  }

  spawnPolicy(waveQueue = 0) {
    if (this.state === DIRECTOR_STATES.PEAK_FADE || this.state === DIRECTOR_STATES.RELAX) {
      return { state: this.state, intensity: this.intensity, allowSpawn: false, spawnInterval: this.cfg.baseInterval, spawnKind: 'normal' };
    }
    if (this.mobRemaining > 0 && waveQueue > 0) {
      return { state: this.state, intensity: this.intensity, allowSpawn: true, spawnInterval: ZOMBIE_MOB.mobInterval, spawnKind: 'rear_mob' };
    }
    if (this.state === DIRECTOR_STATES.SUSTAIN_PEAK) {
      return { state: this.state, intensity: this.intensity, allowSpawn: true, spawnInterval: this.cfg.sustainInterval, spawnKind: 'normal' };
    }
    if (this.burstRemaining > 0 && waveQueue > 0) {
      return { state: this.state, intensity: this.intensity, allowSpawn: true, spawnInterval: this.cfg.burstInterval, spawnKind: 'normal' };
    }
    const tempo = Math.max(this.cfg.minInterval, this.cfg.baseInterval - (this.wave - 1) * this.cfg.waveStepInterval);
    const tensionSlow = this.intensity >= this.cfg.peakThreshold * 0.7 ? 1.15 : 1;
    return { state: this.state, intensity: this.intensity, allowSpawn: true, spawnInterval: tempo * tensionSlow, spawnKind: 'normal' };
  }

  step({
    dt = 0,
    engagedCount = 0,
    aliveCount = 0,
    waveQueue = 0,
    playerHealth = null,
    playerMaxHealth = 100,
    playerX = NaN,
    playerZ = NaN,
  } = {}) {
    const stepDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    this.waveElapsed += stepDt;

    if (Number.isFinite(playerHealth)) {
      const maxHp = Number.isFinite(playerMaxHealth) && playerMaxHealth > 0 ? playerMaxHealth : 100;
      if (this.lastHealth !== null && playerHealth < this.lastHealth) {
        const drop = this.lastHealth - playerHealth;
        const unrecorded = drop - this.recordedDamageThisStep;
        if (unrecorded > 0) this.recordDamage(unrecorded, playerHealth, maxHp);
      } else if (playerHealth / maxHp >= this.cfg.lowHealthRearmRatio) {
        this.lowHealthTriggered = false;
      }
      this.lastHealth = playerHealth;
    }
    this.recordedDamageThisStep = 0;

    // L4D rule: intensity decays with time, except while actively engaged with zombies.
    if (engagedCount <= 0 && stepDt > 0) {
      this.intensity = Math.max(0, this.intensity - this.cfg.decayPerSecond * stepDt);
    }

    if (this.state === DIRECTOR_STATES.BUILD_UP) {
      if (this.intensity >= this.cfg.peakThreshold) {
        this.state = DIRECTOR_STATES.SUSTAIN_PEAK;
        this.stateTimer = this.pickRange(this.cfg.sustainMin, this.cfg.sustainMax);
        this.mobRemaining = 0;
        this.mobPendingBanner = false;
        this.transitions++;
      } else if (this.burstRemaining <= 0 && this.mobRemaining <= 0) {
        this.mobCooldown -= stepDt;
        const queue = Math.max(0, Math.floor(Number(waveQueue) || 0));
        if (this.mobCooldown <= 0 && queue >= 2 && aliveCount < this.maxAlive) {
          const desired = Math.min(ZOMBIE_MOB.maxSize, ZOMBIE_MOB.minSize + Math.floor((this.wave - 1) / 2));
          this.mobRemaining = Math.min(queue, desired);
          this.mobPendingBanner = this.mobRemaining > 0;
          this.mobsTriggered++;
          this.mobCooldown = this.pickRange(ZOMBIE_MOB.minInterval, ZOMBIE_MOB.maxInterval);
        }
      }
    } else if (this.state === DIRECTOR_STATES.SUSTAIN_PEAK) {
      this.stateTimer -= stepDt;
      if (this.stateTimer <= 0) {
        this.state = DIRECTOR_STATES.PEAK_FADE;
        this.stateTimer = 0;
        this.mobRemaining = 0;
        this.mobPendingBanner = false;
        this.transitions++;
      }
    } else if (this.state === DIRECTOR_STATES.PEAK_FADE) {
      this.stateTimer += stepDt;
      const naturalLull = engagedCount <= 0 && this.intensity <= this.cfg.fadeExitThreshold;
      const arenaCleared = aliveCount <= 0 && waveQueue > 0 && this.stateTimer >= 1.5;
      const safetyCap = this.stateTimer >= this.cfg.fadeMaxSeconds;
      if (naturalLull || arenaCleared || safetyCap) {
        this.state = DIRECTOR_STATES.RELAX;
        this.stateTimer = this.pickRange(this.cfg.relaxMin, this.cfg.relaxMax);
        this.relaxAnchorX = Number.isFinite(playerX) ? playerX : NaN;
        this.relaxAnchorZ = Number.isFinite(playerZ) ? playerZ : NaN;
        this.transitions++;
      }
    } else if (this.state === DIRECTOR_STATES.RELAX) {
      this.stateTimer -= stepDt;
      if (aliveCount <= 0 && waveQueue > 0) {
        this.stateTimer = Math.min(this.stateTimer, this.cfg.emptyArenaMaxRelax);
      }
      const movedDist = Number.isFinite(this.relaxAnchorX) && Number.isFinite(playerX)
        ? Math.hypot(playerX - this.relaxAnchorX, playerZ - this.relaxAnchorZ)
        : 0;
      if (this.stateTimer <= 0 || movedDist >= this.cfg.relaxBreakDistance) {
        this.state = DIRECTOR_STATES.BUILD_UP;
        this.stateTimer = 0;
        this.burstRemaining = Math.min(Math.max(0, Math.floor(Number(waveQueue) || 0)), 2);
        this.transitions++;
      }
    }

    return this.spawnPolicy(waveQueue);
  }
}
