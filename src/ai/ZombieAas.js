// Roadmap 0.12 — L4D-style Active Area Set (AAS) for large maps (qayen 240x240, island 280x280).
// Maintains active spatial zones around the player, despawns distant unalerted wanderers and
// transfers their budget forward, suppresses visible zones, validates final jittered coordinates
// against distance/sight/colliders, and pauses ambient spawns during Relax.

export const AAS_DEFAULTS = Object.freeze({
  cellSize: 32,
  activeRadius: 48,
  despawnRadius: 68,
  minSpawnDist: 16,
  sightDotMin: 0.35,
  targetAmbient: 8,
  maxPerZone: 3,
  spawnRadius: 0.55,
});

function pointHitsSolidCollider(x, z, colliders = [], radius = AAS_DEFAULTS.spawnRadius, footY = 0) {
  if (!Array.isArray(colliders) || !colliders.length) return false;
  for (const b of colliders) {
    if (!b) continue;
    const minY = b.minY || 0;
    const maxY = b.maxY ?? Infinity;
    if (minY >= footY + 1.8 || maxY <= footY + 0.05) continue;
    if (b.floor && maxY <= footY + 0.55) continue;
    if (x >= b.minX - radius && x <= b.maxX + radius && z >= b.minZ - radius && z <= b.maxZ + radius) {
      return true;
    }
  }
  return false;
}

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
   * - `colliders`: optional array of AABB colliders to keep final spawn points clear of obstacles
   * - `canPlayerSee`: optional `(pointOrZone) => boolean` LOS hook
   * - `isValidSpawn`: optional `(point) => boolean` surface/reachability hook
   */
  step({
    playerPos,
    playerForward = { fx: 0, fz: -1 },
    zombies = [],
    directorState = 'build_up',
    aliveCount = 0,
    maxAlive = 10,
    colliders = [],
    canPlayerSee = null,
    isValidSpawn = null,
    random = Math.random,
  } = {}) {
    if (!playerPos || !Number.isFinite(playerPos.x) || !Number.isFinite(playerPos.z)) {
      return { despawn: [], spawns: [], activeZones: 0, pendingTransfer: this.pendingTransfer, blockedByNoSpot: false };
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

    // Adjust aliveCount for wanderers despawned in this step so recycled population
    // can respawn immediately even at maxAlive === 1.
    const effectiveAlive = Math.max(0, aliveCount - despawn.length);

    // L4D rule: no ambient wanderers spawned during Relax.
    if (directorState === 'relax' || this.pendingTransfer <= 0 || effectiveAlive >= maxAlive) {
      return {
        despawn,
        spawns: [],
        activeZones: activeZones.length,
        pendingTransfer: this.pendingTransfer,
        blockedByNoSpot: false,
      };
    }

    const fx = Number.isFinite(playerForward?.fx) ? playerForward.fx : 0;
    const fz = Number.isFinite(playerForward?.fz) ? playerForward.fz : -1;
    const clampCoord = (v) => Math.max(-this.bounds + 3, Math.min(this.bounds - 3, v));
    const maxDist = this.cfg.activeRadius + this.cfg.cellSize * 0.5;

    const validCandidate = (sx, sz, zone) => {
      const cx = clampCoord(sx);
      const cz = clampCoord(sz);
      const dx = cx - playerPos.x;
      const dz = cz - playerPos.z;
      const d = Math.hypot(dx, dz);
      if (d < this.cfg.minSpawnDist || d > maxDist) return null;
      const dot = d > 1e-4 ? (dx * fx + dz * fz) / d : 1;
      const candidate = { x: cx, z: cz, zoneKey: zone.key, zone };
      const inSight = dot > this.cfg.sightDotMin && (typeof canPlayerSee === 'function' ? canPlayerSee(candidate) : true);
      if (inSight) return null;
      if (pointHitsSolidCollider(cx, cz, colliders, this.cfg.spawnRadius, 0)) return null;
      if (typeof isValidSpawn === 'function' && !isValidSpawn(candidate)) return null;
      return { x: cx, z: cz, zoneKey: zone.key };
    };

    const pickSpotInZone = (zone) => {
      const jx = ((Number(random()) || 0.5) - 0.5) * (this.cfg.cellSize * 0.35);
      const jz = ((Number(random()) || 0.5) - 0.5) * (this.cfg.cellSize * 0.35);
      const step = this.cfg.cellSize * 0.25;
      const offsets = [
        [jx, jz],
        [0, 0],
        [step, 0], [-step, 0], [0, step], [0, -step],
        [step, step], [-step, step], [step, -step], [-step, -step],
      ];
      for (const [ox, oz] of offsets) {
        const hit = validCandidate(zone.x + ox, zone.z + oz, zone);
        if (hit) return hit;
      }
      return null;
    };

    const availableZones = activeZones
      .map((entry) => entry.zone)
      .filter((zone) => (zonePop.get(zone.key) || 0) < this.cfg.maxPerZone);

    const spawns = [];
    const room = Math.max(0, Math.min(maxAlive - effectiveAlive, this.cfg.targetAmbient - activeAmbient));
    while (spawns.length < Math.min(this.pendingTransfer, room) && availableZones.length > 0) {
      const idx = Math.min(availableZones.length - 1, Math.floor((Number(random()) || 0) * availableZones.length));
      const pickedZone = availableZones.splice(idx, 1)[0];
      const spot = pickSpotInZone(pickedZone);
      if (!spot) continue;
      spawns.push(spot);
      this.pendingTransfer--;
    }

    return {
      despawn,
      spawns,
      activeZones: activeZones.length,
      pendingTransfer: this.pendingTransfer,
      blockedByNoSpot: this.pendingTransfer > 0 && room > 0 && spawns.length === 0,
    };
  }
}
