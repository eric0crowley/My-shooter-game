// v1.9.11 — L4D-inspired zombie wanderers (unalerted until sight/sound/proximity)
// and rear-mob ambushes (roadmap 0.9). Pure: no Three.js, no DOM.

export const ZOMBIE_WANDER = Object.freeze({
  wanderFraction: 0.12,
  sightRange: 22,
  proximityRange: 11.5,
  shotAlertRange: 36,
  suppressedAlertRange: 9,
  explosionAlertRange: 42,
  rippleRadius: 12,
  wanderSpeedScale: 0.45,
  idleMin: 1.2,
  idleMax: 2.6,
  ambleMin: 1.8,
  ambleMax: 3.4,
  stragglerAlertMaxAlive: 5,
  stragglerAlertSeconds: 3.5,
});

export const ZOMBIE_MOB = Object.freeze({
  firstWaveMinInterval: 10,
  firstWaveMaxInterval: 15,
  minInterval: 8,
  maxInterval: 14,
  minSize: 3,
  maxSize: 6,
  mobInterval: 0.34,
  mobSpeedBoost: 1.15,
  rearDotMax: -0.2,
  minSpawnDist: 10,
  maxPreferredDist: 38,
});

export function playerForwardXZ(player) {
  const cam = player?.camera;
  const q = cam?.quaternion;
  if (q && Number.isFinite(q.x) && Number.isFinite(q.y) && Number.isFinite(q.z) && Number.isFinite(q.w)) {
    const fx = -2 * (q.x * q.z + q.w * q.y);
    const fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
    const len = Math.hypot(fx, fz);
    if (len > 1e-4) return { fx: fx / len, fz: fz / len };
  }
  const yaw = Number(cam?.rotation?.y);
  const angle = Number.isFinite(yaw) ? yaw : 0;
  return { fx: -Math.sin(angle), fz: -Math.cos(angle) };
}

/**
 * Pick a spawn point behind the player's current facing direction (dot <= -0.2)
 * and outside minimum safety distance (>= 10 m). Falls back gracefully to the
 * least-in-front safe spawn if the map layout has no spawn directly behind.
 */
export function chooseRearSpawn(spawns, targets, random = Math.random) {
  if (!Array.isArray(spawns) || !spawns.length) return null;
  const players = (Array.isArray(targets) ? targets : [targets])
    .filter((p) => p?.alive !== false && p?.camera?.position);
  if (!players.length) return spawns[0];

  const primary = players[0];
  const pPos = primary.camera.position;
  const { fx, fz } = playerForwardXZ(primary);

  const scored = spawns.map((spawn) => {
    const minDist = Math.min(...players.map((p) => Math.hypot(spawn.x - p.camera.position.x, spawn.z - p.camera.position.z)));
    const dx = spawn.x - pPos.x;
    const dz = spawn.z - pPos.z;
    const distPrimary = Math.hypot(dx, dz);
    const dot = distPrimary > 1e-4 ? (dx * fx + dz * fz) / distPrimary : 0;
    return { spawn, minDist, distPrimary, dot };
  });

  const rearSafe = scored.filter(
    (s) => s.minDist >= ZOMBIE_MOB.minSpawnDist
      && s.dot <= ZOMBIE_MOB.rearDotMax
      && s.distPrimary <= ZOMBIE_MOB.maxPreferredDist
  );
  if (rearSafe.length) {
    rearSafe.sort((a, b) => a.dot - b.dot);
    const pool = rearSafe.slice(0, Math.min(3, rearSafe.length));
    const u = Math.max(0, Math.min(0.9999, Number(random()) || 0));
    return pool[Math.floor(u * pool.length)].spawn;
  }

  const rearAnyDist = scored.filter((s) => s.minDist >= ZOMBIE_MOB.minSpawnDist && s.dot <= ZOMBIE_MOB.rearDotMax);
  if (rearAnyDist.length) {
    rearAnyDist.sort((a, b) => a.dot - b.dot);
    return rearAnyDist[0].spawn;
  }

  const safe = scored.filter((s) => s.minDist >= ZOMBIE_MOB.minSpawnDist);
  if (safe.length) {
    safe.sort((a, b) => a.dot - b.dot);
    return safe[0].spawn;
  }

  scored.sort((a, b) => (a.dot - b.dot) || (b.minDist - a.minDist));
  return scored[0].spawn;
}

export function hearingRangeFor(type, opts = {}) {
  if (type === 'explosion') return ZOMBIE_WANDER.explosionAlertRange;
  if (type === 'shot') return opts?.suppressed ? ZOMBIE_WANDER.suppressedAlertRange : ZOMBIE_WANDER.shotAlertRange;
  return 0;
}

export function stepWanderState(wander, dt, random = Math.random) {
  const r = () => {
    const v = Number(random());
    return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.5;
  };
  if (!wander) return { moving: false, angle: 0 };
  wander.timer -= dt;
  if (wander.timer <= 0) {
    wander.moving = !wander.moving;
    if (wander.moving) {
      wander.angle = (wander.angle || 0) + (r() * 2 - 1) * 1.4;
      wander.timer = ZOMBIE_WANDER.ambleMin + (ZOMBIE_WANDER.ambleMax - ZOMBIE_WANDER.ambleMin) * r();
    } else {
      wander.timer = ZOMBIE_WANDER.idleMin + (ZOMBIE_WANDER.idleMax - ZOMBIE_WANDER.idleMin) * r();
    }
  }
  return { moving: !!wander.moving, angle: wander.angle || 0 };
}
