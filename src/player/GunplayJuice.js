import * as THREE from 'three';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/**
 * AAA-P1-2 (A): Fixed-size pooled PointLight flash emitter for both player and
 * enemy gunfire. Pre-allocates lights once at boot so shots never allocate
 * lights or recompile scene shaders mid-match.
 */
export class MuzzleLightPool {
  constructor(scene, { capacity = 3, viewLayer = 1 } = {}) {
    this.capacity = Math.max(1, capacity | 0);
    this.slots = [];
    for (let i = 0; i < this.capacity; i++) {
      const light = new THREE.PointLight(0xffc872, 0, 9, 2);
      if (light.layers && viewLayer != null) light.layers.enable(viewLayer);
      scene?.add?.(light);
      this.slots.push({ light, life: 0, maxLife: 0.055, peak: 0 });
    }
  }

  flash(position, {
    color = 0xffc872,
    intensity = 5.4,
    distance = 9,
    duration = 0.055,
    quiet = false,
    noFlash = false,
  } = {}) {
    if (noFlash || !position || !Number.isFinite(position.x) || !Number.isFinite(position.y) || !Number.isFinite(position.z)) {
      return false;
    }
    let chosen = this.slots[0];
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (s.life <= 0) { chosen = s; break; }
      if (s.life < chosen.life) chosen = s;
    }
    const peak = intensity * (quiet ? 0.42 : 1);
    const range = distance * (quiet ? 0.65 : 1);
    const life = Math.max(0.016, duration);
    chosen.light.position.set(position.x, position.y, position.z);
    chosen.light.color?.setHex?.(color);
    chosen.light.distance = range;
    chosen.light.intensity = peak;
    chosen.peak = peak;
    chosen.life = life;
    chosen.maxLife = life;
    return true;
  }

  update(dt) {
    if (!(dt > 0)) return;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (s.life <= 0) continue;
      s.life = Math.max(0, s.life - dt);
      s.light.intensity = s.life > 0 ? s.peak * Math.pow(s.life / s.maxLife, 1.6) : 0;
    }
  }

  clear() {
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      s.life = 0;
      s.peak = 0;
      s.light.intensity = 0;
    }
  }

  get activeCount() {
    let n = 0;
    for (let i = 0; i < this.slots.length; i++) if (this.slots[i].life > 0) n++;
    return n;
  }
}

/**
 * AAA-P1-2 (B): Render-only directional camera flinch spring when taking damage.
 * Tilts/rolls subtly relative to hit bearing and settles cleanly without
 * disturbing gameplay aim or violating reduceMotion.
 */
export class DamageFlinchController {
  constructor() {
    this.out = { pitch: 0, yaw: 0, roll: 0 };
    this.reset();
  }

  reset() {
    this.pitch = 0; this.pitchV = 0;
    this.yaw = 0; this.yawV = 0;
    this.roll = 0; this.rollV = 0;
    this.out.pitch = 0; this.out.yaw = 0; this.out.roll = 0;
  }

  trigger(amount = 10, bearingRad = 0, { reduceMotion = false, scoped = false } = {}) {
    if (reduceMotion || !(amount > 0)) return 0;
    const sev = clamp(amount / 55, 0.12, 1) * (scoped ? 1.35 : 1);
    const side = Number.isFinite(bearingRad) ? Math.sin(bearingRad) : 0;
    const front = Number.isFinite(bearingRad) ? Math.cos(bearingRad) : 1;
    this.pitchV += sev * (front >= 0 ? 1.25 : -1.0);
    this.rollV += -side * sev * 2.2;
    this.yawV += -side * sev * 0.75;
    return sev;
  }

  update(dt, { reduceMotion = false } = {}) {
    if (reduceMotion) {
      this.reset();
      return this.out;
    }
    if (!(dt > 0)) return this.out;
    const stepDt = Math.min(dt, 0.05);
    const omega = 28;
    const zeta = 0.78;
    const k = omega * omega;
    const c = 2 * zeta * omega;
    // Split slow ticks to keep semi-implicit springs stable at 20 Hz.
    const steps = Math.ceil(stepDt * 60);
    const h = stepDt / steps;
    for (let i = 0; i < steps; i++) {
      const stepAxis = (x, v) => {
        const a = -k * x - c * v;
        const nv = v + a * h;
        const nx = x + nv * h;
        return [clamp(nx, -0.09, 0.09), clamp(nv, -4, 4)];
      };
      [this.pitch, this.pitchV] = stepAxis(this.pitch, this.pitchV);
      [this.yaw, this.yawV] = stepAxis(this.yaw, this.yawV);
      [this.roll, this.rollV] = stepAxis(this.roll, this.rollV);
    }
    this.out.pitch = this.pitch;
    this.out.yaw = this.yaw;
    this.out.roll = this.roll;
    return this.out;
  }
}

/**
 * AAA-P1-2 (C): Syncs multi-stage reload audio (mag-out, mag-in, bolt) to
 * ReloadHands.js phase progression and stops cleanly on reload cancel/switch.
 */
export function createReloadAudioSync({ resolveReloadPhase, soundEffects, onStage = null } = {}) {
  let lastWeaponId = null;
  let magOutPlayed = false;
  let magInPlayed = false;
  let boltPlayed = false;
  let shotgunShellBucket = -1;

  function reset() {
    lastWeaponId = null;
    magOutPlayed = false;
    magInPlayed = false;
    boltPlayed = false;
    shotgunShellBucket = -1;
  }

  function update({
    reloading = false,
    reloadRemaining = 0,
    reloadTotal = 1.4,
    weaponId = 'rifle',
    modelId = null,
    paused = false,
    playerDead = false,
  } = {}) {
    if (paused || playerDead || !reloading || !resolveReloadPhase) {
      reset();
      return null;
    }
    if (weaponId !== lastWeaponId) {
      reset();
      lastWeaponId = weaponId;
    }
    const state = resolveReloadPhase({ reloading, reloadRemaining, reloadTotal, weaponId });
    if (!state.active) {
      reset();
      return null;
    }

    if (weaponId === 'shotgun') {
      if (state.phase === 'start' && !magOutPlayed) {
        magOutPlayed = true;
        soundEffects?.reloadStage?.('mag-out', weaponId, modelId, reloadTotal);
        onStage?.('mag-out', weaponId);
        return 'mag-out';
      }
      if (state.phase === 'mag-in') {
        const bucket = Math.floor(Math.max(0, state.progress - 0.14) / 0.18);
        if (bucket > shotgunShellBucket) {
          shotgunShellBucket = bucket;
          magInPlayed = true;
          soundEffects?.reloadStage?.('mag-in', weaponId, modelId, reloadTotal);
          onStage?.('mag-in', weaponId);
          return 'mag-in';
        }
      }
      if (state.phase === 'bolt' && !boltPlayed) {
        boltPlayed = true;
        soundEffects?.reloadStage?.('bolt', weaponId, modelId, reloadTotal);
        onStage?.('bolt', weaponId);
        return 'bolt';
      }
      return null;
    }

    if ((state.phase === 'release' || state.phase === 'mag-out') && !magOutPlayed) {
      magOutPlayed = true;
      soundEffects?.reloadStage?.('mag-out', weaponId, modelId, reloadTotal);
      onStage?.('mag-out', weaponId);
      return 'mag-out';
    }
    if (state.phase === 'mag-in' && !magInPlayed) {
      magInPlayed = true;
      soundEffects?.reloadStage?.('mag-in', weaponId, modelId, reloadTotal);
      onStage?.('mag-in', weaponId);
      return 'mag-in';
    }
    if (state.phase === 'bolt' && !boltPlayed) {
      boltPlayed = true;
      soundEffects?.reloadStage?.('bolt', weaponId, modelId, reloadTotal);
      onStage?.('bolt', weaponId);
      return 'bolt';
    }
    return null;
  }

  return { update, reset };
}

/**
 * AAA-P1-2 (D): Rate-limited mobile haptic feedback controller across shots,
 * hitmarkers, reload snaps, damage impacts, and explosions.
 */
export function createHapticsController({
  isTouch = () => false,
  isEnabled = () => true,
  vibrate = null,
  now = () => globalThis.performance?.now?.() ?? Date.now(),
} = {}) {
  const lastAt = { shot: -1e9, hit: -1e9, reload: -1e9, damage: -1e9, explosion: -1e9 };

  function emit(kind, pattern, cooldownMs) {
    if (!isTouch?.() || !isEnabled?.()) return false;
    const fn = vibrate || (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function' ? navigator.vibrate.bind(navigator) : null);
    if (!fn) return false;
    const t = now();
    if (t - lastAt[kind] < cooldownMs) return false;
    lastAt[kind] = t;
    try { fn(pattern); return true; } catch { return false; }
  }

  return {
    shot(weaponId = 'rifle', { suppressed = false } = {}) {
      const base = { pistol: 8, rifle: 10, shotgun: 18, sniper: 22 }[weaponId] || 10;
      const ms = suppressed ? Math.max(6, Math.round(base * 0.55)) : base;
      return emit('shot', ms, 55);
    },
    hit({ headshot = false, killed = false } = {}) {
      const pattern = headshot || killed ? [12, 16, 16] : 9;
      return emit('hit', pattern, 40);
    },
    reloadStage(stage) {
      if (stage === 'mag-in') return emit('reload', 10, 60);
      if (stage === 'bolt') return emit('reload', 14, 60);
      return false;
    },
    damage(amount = 10) {
      const pattern = amount >= 25 ? [28, 24, 34] : [18, 22, 18];
      return emit('damage', pattern, 90);
    },
    explosion(distance = 0, radius = 6) {
      if (!(distance < radius * 2.5)) return false;
      const proximity = clamp(1 - distance / (radius * 2.5), 0.25, 1);
      return emit('explosion', Math.round(30 + 45 * proximity), 120);
    },
  };
}
