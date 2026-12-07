// Roadmap 0.12 — L4D-style Active Area Set (AAS) for large maps (qayen 240x240, island 280x280).
// Maintains active spatial zones around the player, despawns distant unalerted wanderers and
// transfers their budget forward, suppresses visible zones, and pauses ambient spawns during Relax.

export const AAS_DEFAULTS = Object.freeze({
  cellSize: 32,
  activeRadius: 48,
  despawnRadius: 68,
  minSpawnDist: 16,
  sightDotMin: 0.35,
  targetAmbient: 8,
  maxPerZone: 3,
});

export class ZombieAas {
  constructor(options = {}) {
    this.bounds = Math.max(40, Number(options.bounds) || 120);
    this.cfg = { ...AAS_DEFAULTS, ...options };
    this.pendingTransfer = 0;
    this.zones = this.buildZones();
  }

  buildZones() {
    const step = this.cfg.cellSize;
    const limit = Math.max(step, this.bounds - 6);
    const zones = [];
    for (let x = -limit + step * 0.5; x < limit; x += step) {
      for (let z = -limit + step * 0.5; z < limit; z += step) {
        const cx = Math.max(-this.bounds + 4, Math.min(this.bounds - 4, x));
        const cz = Math.max(-this.bounds + 4, Math.min(this.bounds - 4, z));
        zones.push({
          key: `${Math.round(cx)}:${Math.round(cz)}`,
          x: cx,
          z: cz,
          active: false,
        });
      }
    }
    return zones;
  }

  reset() {
    this.pendingTransfer = 0;
    for (const z of this.zones) z.active = false;
  }

  /**
   * Step AAS once per update:
   * - `playerPos`: `{ x, z }`
   * - `playerForward`: `{ fx, fz }` normalized XZ facing
   * - `zombies`: iterable of zombie actors (`{ alive, kind, alerted, group: { position } }`)
   * - `directorState`: `'build_up' | 'sustain_peak' | 'peak_fade' | 'relax'`
   * - `canPlayerSee`: optional `(zone) => boolean` LOS hook
   */
  step({
    playerPos,
    playerForward = { fx: 0, fz: -1 },
    zombies = [],
    directorState = 'build_up',
    aliveCount = 0,
    maxAlive = 10,
    canPlayerSee = null,
    random = Math.random,
  } = {}) {
    if (!playerPos || !Number.isFinite(playerPos.x) || !Number.isFinite(playerPos.z)) {
      return { despawn: [], spawns: [], activeZones: 0, pendingTransfer: this.pendingTransfer };
    }

    const activeZones = [];
    for (const zone of this.zones) {
      const dist = Math.hypot(zone.x - playerPos.x, zone.z - playerPos.z);
      zone.active = dist <= this.cfg.activeRadius;
      if (zone.active) activeZones.push({ zone, dist });
    }

    const despawn = [];
    let activeAmbient = 0;
    const zonePop = new Map();
    for (const enemy of zombies) {
      if (!enemy?.alive || enemy.kind !== 'zombie' || !enemy.group?.position) continue;
      if (enemy.alerted) continue; // never despawn alerted zombies mid-chase
      const ep = enemy.group.position;
      const dist = Math.hypot(ep.x - playerPos.x, ep.z - playerPos.z);
      if (dist > this.cfg.despawnRadius) {
        despawn.push(enemy);
        this.pendingTransfer++;
      } else {
        activeAmbient++;
        // Credit nearest active zone for population cap
        let bestKey = null, bestD = Infinity;
        for (const { zone } of activeZones) {
          const zd = Math.hypot(ep.x - zone.x, ep.z - zone.z);
          if (zd < bestD) { bestD = zd; bestKey = zone.key; }
        }
        if (bestKey) zonePop.set(bestKey, (zonePop.get(bestKey) || 0) + 1);
      }
    }

    // L4D rule: no ambient wanderers spawned during Relax.
    if (directorState === 'relax' || this.pendingTransfer <= 0 || aliveCount >= maxAlive) {
      return { despawn, spawns: [], activeZones: activeZones.length, pendingTransfer: this.pendingTransfer };
    }

    const fx = Number.isFinite(playerForward?.fx) ? playerForward.fx : 0;
    const fz = Number.isFinite(playerForward?.fz) ? playerForward.fz : -1;
    const hiddenZones = [];
    for (const { zone, dist } of activeZones) {
      if (dist < this.cfg.minSpawnDist) continue;
      if ((zonePop.get(zone.key) || 0) >= this.cfg.maxPerZone) continue;
      const dx = zone.x - playerPos.x;
      const dz = zone.z - playerPos.z;
      const dot = dist > 1e-4 ? (dx * fx + dz * fz) / dist : 1;
      const inSight = dot > this.cfg.sightDotMin && (typeof canPlayerSee === 'function' ? canPlayerSee(zone) : true);
      if (inSight) continue; // L4D rule: visible area budget is zeroed out
      hiddenZones.push(zone);
    }

    const spawns = [];
    const room = Math.max(0, Math.min(maxAlive - aliveCount, this.cfg.targetAmbient - activeAmbient));
    const want = Math.min(this.pendingTransfer, room, hiddenZones.length);
    for (let i = 0; i < want; i++) {
      const idx = Math.min(hiddenZones.length - 1, Math.floor((Number(random()) || 0) * hiddenZones.length));
      const picked = hiddenZones.splice(idx, 1)[0];
      const jx = ((Number(random()) || 0.5) - 0.5) * (this.cfg.cellSize * 0.35);
      const jz = ((Number(random()) || 0.5) - 0.5) * (this.cfg.cellSize * 0.35);
      spawns.push({
        x: Math.max(-this.bounds + 3, Math.min(this.bounds - 3, picked.x + jx)),
        z: Math.max(-this.bounds + 3, Math.min(this.bounds - 3, picked.z + jz)),
        zoneKey: picked.key,
      });
      this.pendingTransfer--;
    }

    return { despawn, spawns, activeZones: activeZones.length, pendingTransfer: this.pendingTransfer };
  }
}
