// Small static 2D grid used by enemy AI. Obstacles are expanded by the actor's
// radius, so a path through a cell cannot clip a wall at a corner.
const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

export class NavigationGrid {
  constructor(colliders, bounds, cellSize = 2, clearance = 0.65) {
    this.bounds = bounds;
    this.cellSize = cellSize;
    this.width = Math.ceil(bounds * 2 / cellSize);
    this.blocked = new Uint8Array(this.width * this.width);
    // v1.9.2: A* scratch buffers, allocated once. They used to be three fresh typed arrays per
    // findPath() call (20.8 KB for a 40 m map), which eight bots chasing cover turned into ~166 KB
    // of garbage every second. `searchStamp` replaces fill(Infinity): a node is only valid when its
    // stamp matches the current search.
    const n = this.width * this.width;
    this._cost = new Float64Array(n);
    this._parent = new Int32Array(n);
    this._done = new Int32Array(n); // which search settled this node (0 = never)
    this._stampOf = new Int32Array(n);
    this._searchStamp = 0;
    this._heapId = new Int32Array(n);
    this._heapF = new Float64Array(n);
    // v1.5 multi-level maps: walkable boxes (`floor`) give each cell a height;
    // decks marked `over` (bridges above another walkable level) are left to
    // the player — the grid keeps the level underneath. Neighbouring cells
    // connect only when the height step is climbable.
    const floors = colliders.filter(b => b.floor && !b.over);
    this.multiLevel = floors.length > 0;
    this.height = this.multiLevel ? new Float32Array(this.width * this.width) : null;
    this.maxClimb = 1.3;
    if (!this.multiLevel) {
      // Rasterize only cells near each obstacle rather than testing every
      // obstacle against every cell. Keep the exact center-point predicate;
      // expanded candidate ranges tolerate floating-point boundary rounding.
      const w = this.width, pos = i => -bounds + (i + .5) * cellSize;
      const low = v => Math.max(0, Math.min(w - 1, Math.floor((v + bounds) / cellSize - .5) - 1));
      const high = v => Math.max(0, Math.min(w - 1, Math.ceil((v + bounds) / cellSize - .5) + 1));
      for (const b of colliders) {
        const minX = b.minX - clearance, maxX = b.maxX + clearance;
        const minZ = b.minZ - clearance, maxZ = b.maxZ + clearance;
        if ([minX, maxX, minZ, maxZ].some(Number.isNaN) || minX > maxX || minZ > maxZ) continue;
        const x0 = low(minX), x1 = high(maxX), z0 = low(minZ), z1 = high(maxZ);
        for (let z = z0; z <= z1; z++) {
          const pz = pos(z); if (pz < minZ || pz > maxZ) continue;
          for (let x = x0; x <= x1; x++) {
            const px = pos(x);
            if (px >= minX && px <= maxX) this.blocked[z * w + x] = 1;
          }
        }
      }
      return;
    }
    for (let z = 0; z < this.width; z++) for (let x = 0; x < this.width; x++) {
      const p = this.position(x, z), id = z * this.width + x;
      let h = 0;
      if (this.multiLevel) {
        for (const b of floors) if (b.maxY > h && p.x >= b.minX && p.x <= b.maxX && p.z >= b.minZ && p.z <= b.maxZ) h = b.maxY;
        this.height[id] = h;
      }
      this.blocked[id] = colliders.some(b => {
        if (this.multiLevel) {
          if (b.floor && !b.over && b.maxY <= h + .05) return false; // the surface we stand on (or lower)
          if (b.over || (b.minY || 0) >= h + 2.3 || (!b.floor && b.maxY <= h + .05)) return false; // overhead / below
          if (b.floor && b.maxY - h <= this.maxClimb && !(p.x >= b.minX && p.x <= b.maxX && p.z >= b.minZ && p.z <= b.maxZ)) return false; // a climbable edge beside us
        }
        return p.x >= b.minX - clearance && p.x <= b.maxX + clearance &&
          p.z >= b.minZ - clearance && p.z <= b.maxZ + clearance;
      }) ? 1 : 0;
    }
  }
  /** Walkable height of a cell (0 on single-level maps). */
  heightAt(x, z) { return this.height ? this.height[z * this.width + x] : 0; }
  /** Can a bot step from cell a to the neighbouring cell b? */
  canStep(ax, az, bx, bz) { return !this.height || Math.abs(this.height[az * this.width + ax] - this.height[bz * this.width + bx]) <= this.maxClimb; }
  /** One legal neighbour transition, shared by bot paths and objective distance fields. */
  canTraverse(x, z, nx, nz) {
    const dx = nx - x, dz = nz - z;
    if ((dx === 0 && dz === 0) || Math.abs(dx) > 1 || Math.abs(dz) > 1 || !this.isOpen(x, z) || !this.isOpen(nx, nz)) return false;
    if (dx && dz && (!this.isOpen(nx, z) || !this.isOpen(x, nz))) return false;
    if (!this.canStep(x, z, nx, nz)) return false;
    return !(dx && dz) || (this.canStep(x, z, nx, z) && this.canStep(x, z, x, nz) &&
      this.canStep(nx, z, nx, nz) && this.canStep(x, nz, nx, nz));
  }
  position(x, z) { return { x: -this.bounds + (x + 0.5) * this.cellSize, z: -this.bounds + (z + 0.5) * this.cellSize }; }
  cell(p) {
    const clamp = v => Math.max(0, Math.min(this.width - 1, Math.floor((v + this.bounds) / this.cellSize)));
    return { x: clamp(p.x), z: clamp(p.z) };
  }
  isOpen(x, z) { return x >= 0 && z >= 0 && x < this.width && z < this.width && !this.blocked[z * this.width + x]; }
  nearestOpen(cell) {
    if (this.isOpen(cell.x, cell.z)) return cell;
    for (let r = 1; r <= 3; r++) {
      let best = null, distance = Infinity;
      for (let z = cell.z - r; z <= cell.z + r; z++) for (let x = cell.x - r; x <= cell.x + r; x++) {
        if (!this.isOpen(x, z)) continue;
        const d = (x - cell.x) ** 2 + (z - cell.z) ** 2;
        if (d < distance) { distance = d; best = { x, z }; }
      }
      if (best) return best;
    }
    return null;
  }
  findPath(from, to) {
    const start = this.nearestOpen(this.cell(from));
    const goal = this.nearestOpen(this.cell(to));
    if (!start || !goal) return [];
    const startId = start.z * this.width + start.x, goalId = goal.z * this.width + goal.x;
    // scratch state, reused between searches (see the constructor): nothing new is allocated here
    const stamp = (this._searchStamp = (this._searchStamp + 1) >>> 0) || 1;
    const costs = this._cost, parent = this._parent, stamps = this._stampOf, done = this._done;
    costs[startId] = 0; parent[startId] = -1; stamps[startId] = stamp;
    // binary min-heap over two plain arrays (ids + f), so a search allocates no objects at all
    const heapId = this._heapId, heapF = this._heapF;
    let size = 0;
    const push = (id, f) => {
      let i = size++;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heapF[p] <= f) break;
        heapId[i] = heapId[p]; heapF[i] = heapF[p]; i = p;
      }
      heapId[i] = id; heapF[i] = f;
    };
    const pop = () => {
      const topId = heapId[0], lastId = heapId[--size], lastF = heapF[size];
      if (size > 0) {
        let i = 0;
        for (;;) {
          let c = i * 2 + 1;
          if (c >= size) break;
          if (c + 1 < size && heapF[c + 1] < heapF[c]) c++;
          if (heapF[c] >= lastF) break;
          heapId[i] = heapId[c]; heapF[i] = heapF[c]; i = c;
        }
        heapId[i] = lastId; heapF[i] = lastF;
      }
      return topId;
    };
    const estimate = (x, z) => Math.hypot(goal.x - x, goal.z - z);
    push(startId, estimate(start.x, start.z));
    while (size > 0) {
      const id = pop();
      if (done[id] === stamp) continue;   // already settled by this search
      done[id] = stamp;
      if (id === goalId) break;
      const x = id % this.width, z = Math.floor(id / this.width);
      for (const [dx, dz] of NEIGHBOURS) {
        const nx = x + dx, nz = z + dz;
        if (!this.canTraverse(x, z, nx, nz)) continue;
        const next = nz * this.width + nx;
        const cost = costs[id] + (dx && dz ? Math.SQRT2 : 1);
        // a node from an older search has no cost yet: treat it as unreached
        if (stamps[next] === stamp && cost >= costs[next]) continue;
        costs[next] = cost; parent[next] = id; stamps[next] = stamp;
        push(next, cost + estimate(nx, nz));
      }
    }
    if (done[goalId] !== stamp) return [];
    const result = [];
    for (let id = goalId; id !== startId; id = parent[id]) {
      if (id < 0) return [];
      result.push(this.position(id % this.width, Math.floor(id / this.width)));
    }
    return result.reverse();
  }
}
