// Alcatraz Island (آلکاتراز) — 400 × 400 m multi-elevation coastal fortress map.
// Pure layout, heightfield query, zone, surface, POI, and AABB collider module
// (unit-tested, no Three.js dependency).
//
// Vertical origin: raw standalone heights are shifted by ALCATRAZ_Y_OFFSET (+2.0 m)
// so sea level sits at y = 0.0 m and all walkable basements, piers, beaches,
// roads, and interiors sit strictly above y > 0.

import {
  ALCATRAZ_TERRAIN_MX,
  ALCATRAZ_TERRAIN_MZ,
  ALCATRAZ_X0,
  ALCATRAZ_X1,
  ALCATRAZ_Z0,
  ALCATRAZ_Z1,
  ALCATRAZ_NX,
  ALCATRAZ_NZ,
  getAlcatrazHeights,
  getAlcatrazBeach,
} from './AlcatrazTerrainData.js';

export const ALCATRAZ_HALF = 200;
export const ALCATRAZ_Y_OFFSET = 2.0;
export const ALCATRAZ_WATER_Y = 0.0;

const round = (v) => Math.round(v * 1000) / 1000;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export function box(minX, maxX, minZ, maxZ, maxY, minY = 0, tag = null, extra = null) {
  const b = {
    minX: round(minX),
    maxX: round(maxX),
    minZ: round(minZ),
    maxZ: round(maxZ),
    minY: round(minY),
    maxY: round(maxY),
  };
  if (tag) b.tag = tag;
  if (extra) Object.assign(b, extra);
  return b;
}

function rawTerrainHeight(x, z) {
  const H = getAlcatrazHeights();
  const mx = ALCATRAZ_TERRAIN_MX;
  const mz = ALCATRAZ_TERRAIN_MZ;
  const ax = clamp(((x - ALCATRAZ_X0) / (ALCATRAZ_X1 - ALCATRAZ_X0)) * (ALCATRAZ_NX - 1), 0, ALCATRAZ_NX - 1);
  const az = clamp(((z - ALCATRAZ_Z0) / (ALCATRAZ_Z1 - ALCATRAZ_Z0)) * (ALCATRAZ_NZ - 1), 0, ALCATRAZ_NZ - 1);
  const i = Math.min(mx - 2, Math.floor(ax / 2));
  const j = Math.min(mz - 2, Math.floor(az / 2));
  const oi = i * 2;
  const oj = j * 2;
  const u = (ax - oi) / Math.min(2, ALCATRAZ_NX - 1 - oi);
  const v = (az - oj) / Math.min(2, ALCATRAZ_NZ - 1 - oj);
  const get = (ci, cj) => H[cj * mx + ci] * 0.01;
  const a = get(i, j);
  const b = get(i + 1, j);
  const c = get(i, j + 1);
  const d = get(i + 1, j + 1);
  return u + v <= 1 ? a * (1 - u - v) + b * u + c * v : b * (1 - v) + c * (1 - u) + d * (u + v - 1);
}

/** World-space terrain height (m) matching the rendered triangulated island mesh. */
export function alcatrazHeightAt(x, z) {
  if (x < ALCATRAZ_X0 || x > ALCATRAZ_X1 || z < ALCATRAZ_Z0 || z > ALCATRAZ_Z1) return -2.5 + ALCATRAZ_Y_OFFSET;
  return rawTerrainHeight(x, z) + ALCATRAZ_Y_OFFSET;
}

export function alcatrazIsBeachAt(x, z) {
  if (x < ALCATRAZ_X0 || x > ALCATRAZ_X1 || z < ALCATRAZ_Z0 || z > ALCATRAZ_Z1) return false;
  const B = getAlcatrazBeach();
  const i = clamp(Math.round((((x - ALCATRAZ_X0) / (ALCATRAZ_X1 - ALCATRAZ_X0)) * (ALCATRAZ_NX - 1)) / 2), 0, ALCATRAZ_TERRAIN_MX - 1);
  const j = clamp(Math.round((((z - ALCATRAZ_Z0) / (ALCATRAZ_Z1 - ALCATRAZ_Z0)) * (ALCATRAZ_NZ - 1)) / 2), 0, ALCATRAZ_TERRAIN_MZ - 1);
  return B[j * ALCATRAZ_TERRAIN_MX + i] === 1;
}

// Battle Royale 3-tier POIs across the island
export const ALCATRAZ_POIS = [
  { id: 'cellhouse', name: 'زندان مرکزی', x: -24, z: -2, tier: 'S', radius: 34 },
  { id: 'docks', name: 'اسکله و انبار', x: 31, z: -58, tier: 'S', radius: 28 },
  { id: 'model', name: 'صنایع مدل', x: -145, z: 5, tier: 'S', radius: 24 },
  { id: 'new-industries', name: 'صنایع جدید', x: -100, z: 22, tier: 'A', radius: 26 },
  { id: 'powerhouse', name: 'نیروگاه', x: -111, z: -30, tier: 'A', radius: 24 },
  { id: 'warden', name: 'خانهٔ رئیس و فانوس', x: 52, z: -18, tier: 'A', radius: 20 },
  { id: 'parade', name: 'میدان و چادرها', x: 96, z: 4, tier: 'A', radius: 24 },
  { id: 'cell-yard', name: 'حیاط هواخوری', x: -77, z: -7, tier: 'B', radius: 18 },
  { id: 'officers-club', name: 'باشگاه افسران', x: -45, z: -44, tier: 'B', radius: 20 },
  { id: 'ruins', name: 'خرابه‌های جنوب', x: 20, z: 47, tier: 'B', radius: 16 },
  { id: 'shipwreck', name: 'ساحل و لاشهٔ کشتی', x: 141, z: 3, tier: 'B', radius: 22 },
  { id: 'coastal-homes', name: 'خانه‌های ساحلی', x: 92, z: -43, tier: 'B', radius: 20 },
];

export const FLAG_SPOTS = [
  { x: -13, z: 56 },
  { x: -77, z: -7 },
  { x: 20, z: -44 },
];

export const AREAS = [
  [-200, 200, -200, 200, 'آلکاتراز'],
  [-65, 17, -23, 19, 'زندان مرکزی'],
  [-90, -64, -17, 3, 'حیاط هواخوری'],
  [-158, -113, -10, 19, 'صنایع مدل'],
  [-128, -72, 11, 33, 'صنایع جدید'],
  [-138, -84, -40, -10, 'نیروگاه'],
  [-68, -22, -52, -36, 'باشگاه افسران'],
  [0, 67, -92, -46, 'اسکله و انبار'],
  [40, 78, -31, -1, 'خانهٔ رئیس و فانوس'],
  [72, 120, -18, 26, 'میدان و چادرها'],
  [6, 34, 38, 56, 'خرابه‌ها'],
  [124, 176, -18, 42, 'ساحل و لاشهٔ کشتی'],
  [70, 114, -54, -32, 'خانه‌های ساحلی'],
];

const BY_SIZE = AREAS.slice().sort((a, b) => (a[1] - a[0]) * (a[3] - a[2]) - (b[1] - b[0]) * (b[3] - b[2]));

export function alcatrazZoneAt(x, z) {
  const a = BY_SIZE.find(([x0, x1, z0, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1);
  return a ? a[4] : 'آلکاتراز';
}

const ROAD_POLYS = [
  [[-82, -54], [-70, -55], [-46, -55], [-19, -55], [-5, -50], [2, -43.5], [20, -43.5], [40, -43.5], [60, -43], [76, -39], [91, -30], [111, -26], [123, -25], [124, -10], [124, 14], [120, 30], [109, 33], [101, 31], [94, 31], [85, 31]],
  [[-156, 24], [-146, 27], [-130, 36], [-110, 37], [-90, 40], [-70, 44], [-52, 49], [-31, 56], [-13, 58], [8, 54], [32, 56], [53, 53], [70, 45], [85, 31]],
  [[-82, -54], [-82, -43], [-82, -20.5], [-82, -16]],
  [[-43, 52], [-46, 39], [-44, 30], [-42.45, 27.34]],
  [[3, -43.5], [3, -35], [2.65, -31.34]],
];

function nearRoad(x, z) {
  for (const poly of ROAD_POLYS) {
    for (let i = 1; i < poly.length; i++) {
      const a = poly[i - 1], b = poly[i];
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz), 0, 1);
      if (Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz) < 3.0) return true;
    }
  }
  return false;
}

export function alcatrazSurfaceAt(x, z) {
  // Two wooden piers & shipwreck timber deck
  if ((Math.abs(x - 14) <= 2.4 || Math.abs(x - 50) <= 2.4) && z >= -93 && z <= -82) return 'wood';
  if (Math.abs(x - 141) <= 12 && Math.abs(z - 3) <= 3.5) return 'wood';
  // Building concrete/masonry decks
  if (x >= -65 && x <= 17 && z >= -23 && z <= 19) return 'concrete';
  if (x >= 0 && x <= 66 && z >= -83.5 && z <= -46) return 'concrete';
  if (x >= -157.5 && x <= -113 && z >= -10 && z <= 18) return 'concrete';
  if (x >= -137 && x <= -85 && z >= -40 && z <= -10) return 'concrete';
  if (x >= -67.5 && x <= -22.5 && z >= -51.5 && z <= -36.5) return 'concrete';
  if (x >= 40 && x <= 78 && z >= -29 && z <= -9) return 'stone';
  if (x >= -89.5 && x <= -64.5 && z >= -16 && z <= 2) return 'stone';
  if (x >= 72.5 && x <= 119.5 && z >= -17.5 && z <= 25.5) return 'gravel';
  if (x >= 8 && x <= 29 && z >= 39 && z <= 51) return 'stone';
  if (nearRoad(x, z)) return 'gravel';
  const y = alcatrazHeightAt(x, z);
  if (y < ALCATRAZ_WATER_Y + 0.15) return 'water';
  if (alcatrazIsBeachAt(x, z)) return 'sand';
  return 'grass';
}

// Helper to emit perimeter walls with doorway gaps along X or Z
function wallSegmentsX(out, x1, x2, z, y, h, doors = [], doorW = 3.2, tag = 'brick') {
  const sorted = doors.slice().sort((a, b) => a - b);
  let cur = x1;
  for (const d of sorted) {
    const a = Math.max(x1, d - doorW / 2);
    const b = Math.min(x2, d + doorW / 2);
    if (a - cur > 0.25) out.push(box(cur, a, z - 0.3, z + 0.3, y + h, y, tag));
    cur = Math.max(cur, b);
  }
  if (x2 - cur > 0.25) out.push(box(cur, x2, z - 0.3, z + 0.3, y + h, y, tag));
}

function wallSegmentsZ(out, z1, z2, x, y, h, doors = [], doorW = 3.2, tag = 'brick') {
  const sorted = doors.slice().sort((a, b) => a - b);
  let cur = z1;
  for (const d of sorted) {
    const a = Math.max(z1, d - doorW / 2);
    const b = Math.min(z2, d + doorW / 2);
    if (a - cur > 0.25) out.push(box(x - 0.3, x + 0.3, cur, a, y + h, y, tag));
    cur = Math.max(cur, b);
  }
  if (z2 - cur > 0.25) out.push(box(x - 0.3, x + 0.3, cur, z2, y + h, y, tag));
}

// Ground-level industrial shell with doorways on all 4 sides and solid ceiling/roof slab
function industrialShell(out, x, z, w, d, y, levels, tag = 'brick', { endDoor = null, endDoorW = 2.8 } = {}) {
  const x0 = x - w / 2, x1 = x + w / 2;
  const z0 = z - d / 2, z1 = z + d / 2;
  const roofH = levels * 3.9;
  out.push(box(x0, x1, z0, z1, y, y - 0.6, 'concrete', { floor: true }));
  wallSegmentsX(out, x0, x1, z0, y, roofH, [x - w * 0.25, x + w * 0.25], 2.8, tag);
  wallSegmentsX(out, x0, x1, z1, y, roofH, [x - w * 0.25, x + w * 0.25], 2.8, tag);
  wallSegmentsZ(out, z0, z1, x0, y, roofH, [z], endDoorW, tag);
  wallSegmentsZ(out, z0, z1, x1, y, roofH, [endDoor !== null ? z + endDoor : z], endDoorW, tag);
  // Solid roof/upper ceiling slab starting above headroom (y + 3.9 m)
  out.push(box(x0 - 0.2, x1 + 0.2, z0 - 0.2, z1 + 0.2, y + roofH + 0.3, y + 3.9, 'concrete'));
}

export function alcatrazLayout() {
  const O = ALCATRAZ_Y_OFFSET;

  // Deterministic trees matching map.js placement (kept clear of roads and buildings)
  const trees = [
    [-125, 36], [-70, 43], [-48, 41], [-8, 36], [15, 36], [39, 30], [58, 33], [91, 28],
    [-70, -40], [-21, -36], [5, -37], [64, -37], [103, -12],
    [-108, 48], [-92, 50], [-36, 44], [46, 38], [66, 32], [-64, -50], [72, -58], [112, -16],
  ];

  // Low tactical cover crates & rocks (<= 1.0 m above local surface so cleanly climbable/navigable)
  const covers = [
    { x: 26, z: -77, w: 1.5, d: 1.5, h: 1.0, tag: 'crate' },
    { x: 30, z: -77, w: 1.3, d: 1.3, h: 0.95, tag: 'crate' },
    { x: 34, z: -76, w: 2.2, d: 1.5, h: 1.0, tag: 'crate' },
    { x: 47, z: -74.5, w: 2.0, d: 1.4, h: 1.0, tag: 'crate' },
    { x: 54, z: -76, w: 1.8, d: 1.4, h: 0.95, tag: 'crate' },
    { x: -143, z: 18, w: 1.2, d: 1.2, h: 0.95, tag: 'crate' },
    { x: -91, z: 26, w: 1.2, d: 1.2, h: 0.95, tag: 'crate' },
    { x: 75, z: 12, w: 1.2, d: 1.2, h: 0.95, tag: 'crate' },
    { x: -52, z: 0, w: 1.4, d: 1.4, h: 1.0, tag: 'crate' },
    { x: -30, z: 1.8, w: 1.5, d: 1.5, h: 1.0, tag: 'crate' },
    { x: -6, z: 1.2, w: 1.3, d: 1.3, h: 0.95, tag: 'crate' },
    // Low sandbag/concrete parapets on roads & shore
    { x: -50, z: 24, w: 2.2, d: 1.1, h: 0.95, tag: 'concrete' },
    { x: 15, z: 23, w: 2.2, d: 1.1, h: 0.95, tag: 'concrete' },
    { x: 52, z: 40, w: 2.2, d: 1.1, h: 0.95, tag: 'concrete' },
    { x: 76, z: 28, w: 2.2, d: 1.1, h: 0.95, tag: 'concrete' },
    { x: 10, z: -46, w: 2.2, d: 1.1, h: 0.95, tag: 'concrete' },
    { x: -105, z: 33, w: 2.2, d: 1.1, h: 0.95, tag: 'concrete' },
    { x: -80, z: 30, w: 2.2, d: 1.1, h: 0.95, tag: 'concrete' },
    // Tall coastal rock boulders near shipwreck/beach (blocking cross-beach sightlines)
    { x: 134, z: 26, w: 3.0, d: 2.4, h: 2.2, tag: 'rock', noClimb: true },
    { x: 148, z: 35, w: 3.0, d: 2.4, h: 2.2, tag: 'rock', noClimb: true },
  ];

  // Pickups placed at key tactical landmarks on exact floor/terrain heights
  const pickups = [
    { x: -24, z: -2, type: 'ammo' },
    { x: -77, z: -7, type: 'ammo' },
    { x: 24, z: -75, type: 'ammo' },
    { x: 31, z: -58, type: 'ammo' },
    { x: -145, z: 5, type: 'ammo' },
    { x: -100, z: 22, type: 'ammo' },
    { x: -111, z: -30, type: 'ammo' },
    { x: 96, z: 12, type: 'ammo' },
    { x: 20, z: 44, type: 'ammo' },
    { x: 52, z: -18, type: 'ammo' },
  ].map((p) => {
    let y = alcatrazHeightAt(p.x, p.z);
    if (p.x >= -65 && p.x <= 17 && p.z >= -23 && p.z <= 19) y = 10 + O;
    else if (p.x >= -89.5 && p.x <= -64.5 && p.z >= -16 && p.z <= 2) y = 8.5 + O;
    else if (p.x >= 0 && p.x <= 66 && p.z >= -83.5 && p.z <= -69) y = 0.8 + O;
    else if (p.x >= 4 && p.x <= 58 && p.z >= -69 && p.z <= -47) y = 1.0 + O;
    else if (p.x >= -157.5 && p.x <= -132.5 && p.z >= -8 && p.z <= 18) y = 3.0 + O;
    else if (p.x >= -126 && p.x <= -74 && p.z >= 12 && p.z <= 32) y = 3.2 + O;
    else if (p.x >= -137 && p.x <= -85 && p.z >= -39.5 && p.z <= -20.5) y = 4.5 + O;
    else if (p.x >= 72.5 && p.x <= 119.5 && p.z >= -17.5 && p.z <= 25.5) y = 2.4 + O;
    else if (p.x >= 40.5 && p.x <= 63.5 && p.z >= -26.5 && p.z <= -9.5) y = 8.0 + O;
    return { ...p, y };
  });

  const floorYAt = (x, z) => {
    if (x >= 0 && x <= 66 && z >= -83.5 && z <= -69) return 0.8 + O;
    if (x >= 4 && x <= 58 && z >= -69 && z <= -47) return 1.0 + O;
    if (x >= -65 && x <= 17 && z >= -23 && z <= 19) return 10.0 + O;
    if (x >= -89.5 && x <= -64.5 && z >= -16 && z <= 2) return 8.5 + O;
    if (x >= 72.5 && x <= 119.5 && z >= -17.5 && z <= 25.5) return 2.4 + O;
    return alcatrazHeightAt(x, z);
  };

  const barrelSpots = [
    { x: 10, z: -76 },
    { x: 44, z: -75 },
    { x: -140, z: 22 },
    { x: -108, z: -44 },
    { x: 104, z: -4 },
    { x: -74, z: -4 },
  ].map((b) => ({ ...b, y: floorYAt(b.x, b.z) }));

  const makeSpawn = (x, z) => ({ x, z });

  return {
    trees,
    covers,
    pickups,
    barrelSpots,
    pois: ALCATRAZ_POIS,
    playerSpawn: { x: 20, y: 1.7 + floorYAt(20, -76), z: -76 },
    attackerSpawns: [
      makeSpawn(20, -76),
      makeSpawn(40, -76),
      makeSpawn(16.6, -43.5),
      makeSpawn(-19, -55),
      makeSpawn(76, -39),
    ],
    defenderSpawns: [
      makeSpawn(-13, 58),
      makeSpawn(32, 56),
      makeSpawn(-70, 44),
      makeSpawn(85, 31),
      makeSpawn(96, 12),
    ],
    enemySpawns: [
      makeSpawn(-24, -2),
      makeSpawn(-77, -7),
      makeSpawn(-145, 5),
      makeSpawn(-100, 22),
      makeSpawn(-111, -30),
      makeSpawn(96, 12),
      makeSpawn(31, -58),
      makeSpawn(20, 44),
    ],
  };
}

export function alcatrazColliders(layout = alcatrazLayout()) {
  const O = ALCATRAZ_Y_OFFSET;
  const H = ALCATRAZ_HALF;
  const T = 2.0;
  const out = [
    // Map edge perimeter
    box(-H - T, H + T, -H - T, -H, 24, 0, 'rock'),
    box(-H - T, H + T, H, H + T, 24, 0, 'rock'),
    box(-H - T, -H, -H, H, 24, 0, 'rock'),
    box(H, H + T, -H, H, 24, 0, 'rock'),
    // Deep-water coastline sea barriers (keeps players/bots on the island & piers/shallows)
    box(-H, H, -H, -94, 8, 0, 'rock'),
    box(-H, H, 74, H, 8, 0, 'rock'),
    box(-H, -166, -94, 74, 8, 0, 'rock'),
    box(186, H, -94, 74, 8, 0, 'rock'),
    // Deep water off the north docks quay (leaves the two wooden piers at x=14 and x=50 open)
    box(-10, 11.7, -94, -83.6, 4.5, 0, 'rock'),
    box(16.3, 47.7, -94, -83.6, 4.5, 0, 'rock'),
    box(52.3, 72, -94, -83.6, 4.5, 0, 'rock'),
  ];

  // --- 1. Cellhouse (y = 10 + O = 12.0 m) ---
  const cy = 10 + O;
  const cx = -24, cz = -2, cw = 82, cd = 42;
  const cx0 = cx - cw / 2, cx1 = cx + cw / 2, cz0 = cz - cd / 2, cz1 = cz + cd / 2;
  out.push(box(cx0, cx1, cz0, cz1, cy, cy - 1.5, 'concrete', { floor: true }));
  // Exterior walls with entrance openings matching map.js (north/south wings + west yard door + east door)
  wallSegmentsX(out, cx0, cx1, cz0, cy, 11.7, [-42.45, 2.65], 3.4, 'brick');
  wallSegmentsX(out, cx0, cx1, cz1, cy, 11.7, [-42.45, 2.65], 3.4, 'brick');
  wallSegmentsZ(out, cz0, cz1, cx0, cy, 11.7, [cz], 3.2, 'brick');
  wallSegmentsZ(out, cz0, cz1, cx1, cy, 11.7, [cz], 3.2, 'brick');
  // Cellhouse interior cell rows (center blocks with corridors & open passageways)
  for (const side of [-1, 1]) {
    const line = cz + side * 6.5;
    out.push(box(cx0 + 5, -35, line - 0.2, line + 0.2, cy + 3.6, cy, 'concrete'));
    out.push(box(-24, cx1 - 5, line - 0.2, line + 0.2, cy + 3.6, cy, 'concrete'));
  }
  // Cellhouse roof overhead (above headroom, solid landing surface from parachute)
  out.push(box(cx0 - 0.4, cx1 + 0.4, cz0 - 0.4, cz1 + 0.4, cy + 12.0, cy + 11.5, 'concrete'));
  // North & south entrance wing corridors + steps to road
  for (const [wx, side] of [[-42.45, 1], [2.65, -1]]) {
    const outer = side > 0 ? cz1 + 6 : cz0 - 6;
    const inner = side > 0 ? cz1 : cz0;
    const zmin = Math.min(inner, outer), zmax = Math.max(inner, outer);
    out.push(box(wx - 8.5, wx + 8.5, zmin, zmax, cy, cy - 1.5, 'concrete', { floor: true }));
    wallSegmentsX(out, wx - 8.5, wx + 8.5, outer, cy, 7.8, [wx], 3.5, 'brick');
    out.push(box(wx - 8.8, wx - 8.2, zmin, zmax, cy + 7.8, cy, 'brick'));
    out.push(box(wx + 8.2, wx + 8.8, zmin, zmax, cy + 7.8, cy, 'brick'));
    out.push(box(wx - 8.6, wx + 8.6, zmin, zmax, cy + 8.1, cy + 7.7, 'concrete'));
    for (let i = 0; i < 6; i++) {
      const sz = outer + side * (2.6 - i * 0.44);
      const sy = cy - 1.05 + i * 0.20;
      out.push(box(wx - 1.8, wx + 1.8, sz - 0.25, sz + 0.25, sy, sy - 0.8, 'concrete', { floor: true }));
    }
  }

  // --- 2. Recreation Yard (y = 8.5 + O = 10.5 m) & 3 access stairs ---
  const yy = 8.5 + O;
  out.push(box(-89.5, -64.5, -16, 2, yy, yy - 1.5, 'stone', { floor: true }));
  // Yard walls with north gate (-82), west gate (-7), east Cellhouse stairs (-0.25)
  out.push(box(-89.5, -83.8, -16.25, -15.75, yy + 1.8, yy, 'brick'));
  out.push(box(-80.2, -64.5, -16.25, -15.75, yy + 1.8, yy, 'brick'));
  out.push(box(-89.5, -64.5, 1.75, 2.25, yy + 1.8, yy, 'brick'));
  out.push(box(-89.75, -89.25, -16, -8.8, yy + 1.8, yy, 'brick'));
  out.push(box(-89.75, -89.25, -5.2, 2, yy + 1.8, yy, 'brick'));
  // Yard north gate stairs (rising from 8.9 to 10.5)
  for (let i = 0; i < 8; i++) {
    const sz = -19.6 + i * 0.5;
    const sy = 6.85 + O + (i + 1) * 0.2;
    out.push(box(-83.5, -80.5, sz - 0.26, sz + 0.26, sy, sy - 1.2, 'concrete', { floor: true }));
  }
  // Yard west gate stairs (rising from 9.2 to 10.5)
  for (let i = 0; i < 7; i++) {
    const sx = -93.2 + i * 0.6;
    const sy = 7.2 + O + (i + 1) * 0.2;
    out.push(box(sx - 0.32, sx + 0.32, -8.5, -5.5, sy, sy - 1.2, 'concrete', { floor: true }));
  }
  // Yard east stairs up to Cellhouse west door (10.5 -> 12.0)
  for (let i = 0; i < 8; i++) {
    const sx = -69.0 + i * 0.55;
    const sy = 8.55 + O + i * 0.18;
    out.push(box(sx - 0.28, sx + 0.28, -1.75, 1.25, sy, sy - 1.0, 'concrete', { floor: true }));
  }

  // --- 3. Docks Quay (y = 2.8 m), 2 Piers, & Warehouse (y = 3.0 m) ---
  const dy = 0.8 + O;
  out.push(box(-0.5, 66.5, -83.5, -66.5, dy, 0, 'concrete', { floor: true }));
  // Two wooden piers extending north
  for (const px of [14, 50]) {
    out.push(box(px - 2.3, px + 2.3, -93.5, -82.5, dy, 0, 'wood', { floor: true }));
  }
  // Warehouse stairs & floor
  for (let i = 0; i < 4; i++) {
    const sz = -71.1 + i * 0.5;
    const sy = dy + (i + 1) * 0.05;
    out.push(box(15.0, 18.2, sz - 0.26, sz + 0.26, sy, 0, 'concrete', { floor: true }));
  }
  industrialShell(out, 31, -58, 54, 22, 1.0 + O, 3, 'brick');

  // --- 4. Industrial & Coastal Buildings ---
  // Model Industries + Annex (y = 5.0 m)
  industrialShell(out, -145, 5, 25, 26, 3.0 + O, 3, 'brick', { endDoor: -7.5, endDoorW: 2.8 });
  industrialShell(out, -122.3, -3.5, 18, 12, 3.0 + O, 3, 'brick', { endDoorW: 2.8 });
  // Powerhouse + Annex (y = 6.5 m)
  industrialShell(out, -111, -30, 52, 19, 4.5 + O, 2, 'brick');
  industrialShell(out, -103.5, -14.8, 23, 9, 4.5 + O, 1, 'brick');
  // Officers' Club (y = 7.0 m)
  industrialShell(out, -45, -44, 45, 15, 5.0 + O, 2, 'brick');

  // New Industries (rotated -0.3 rad around (-100, 22), y = 5.2 m)
  const niy = 3.2 + O;
  const nia = -0.3;
  const rotNI = (u, v) => [-100 + u * Math.cos(nia) + v * Math.sin(nia), 22 - u * Math.sin(nia) + v * Math.cos(nia)];
  // Walkable floor segments approximating the angled factory pad
  for (let u = -24; u <= 24; u += 6) {
    const [fx, fz] = rotNI(u, 0);
    out.push(box(fx - 4.2, fx + 4.2, fz - 9.8, fz + 9.8, niy, niy - 1.5, 'concrete', { floor: true }));
  }
  // Angled perimeter walls (with doorway openings) + overhead roof slab
  for (const s of [-1, 1]) {
    for (let u = -25; u <= 25; u += 4) {
      if (Math.abs(u + 13.5) < 2.2 || Math.abs(u - 13.5) < 2.2) continue;
      const [wx, wz] = rotNI(u, s * 9.5);
      out.push(box(wx - 1.8, wx + 1.8, wz - 0.6, wz + 0.6, niy + 7.8, niy, 'brick'));
    }
    const [ex, ez] = rotNI(s * 27, 0);
    out.push(box(ex - 0.8, ex + 0.8, ez - 8.5, ez + 8.5, niy + 7.8, niy + 3.2, 'brick'));
  }
  for (let u = -22; u <= 22; u += 8) {
    const [rx, rz] = rotNI(u, 0);
    out.push(box(rx - 5.0, rx + 5.0, rz - 9.6, rz + 9.6, niy + 8.1, niy + 3.9, 'concrete'));
  }

  // --- 5. Warden's House (y = 10.0 m), Annex (y = 8.0 m), Stairs, & Residences ---
  const wy = 8.0 + O;
  industrialShell(out, 52, -18, 23, 17, wy, 2, 'brick');
  industrialShell(out, 71.2, -25, 13, 11, 6.0 + O, 1, 'brick');
  // Stairs from Parade/Road up to Warden's House (23 treads, z = 9.6 .. -9.5)
  for (let i = 0; i < 23; i++) {
    const sz = 9.6 - i * 0.87;
    const sy = 2.4 + O + (i + 1) * 0.24;
    out.push(box(55.75, 59.75, sz - 0.45, sz + 0.45, sy, sy - 1.0, 'concrete', { floor: true }));
  }
  // Short flight between Warden House and Annex
  for (let i = 0; i < 10; i++) {
    const sx = 63.8 + i * 0.6;
    const sy = 7.9 + O - i * 0.2;
    out.push(box(sx - 0.31, sx + 0.31, -19.6, -16.4, sy, sy - 1.0, 'concrete', { floor: true }));
  }
  // Three coastal residences
  for (const [rx, rz, rw, rd, levels, ry] of [
    [75, -49, 8, 7, 2, 3.1],
    [98, -43, 9, 8, 2, 2.4],
    [108, -37, 8, 7, 1, 1.7],
  ]) {
    industrialShell(out, rx, rz, rw, rd, ry + O, levels, 'brick');
  }

  // --- 6. Parade Grounds (y = 4.4 m) & Tents ---
  const py = 2.4 + O;
  out.push(box(72.5, 119.5, -17.5, 25.5, py, py - 1.2, 'gravel', { floor: true }));
  for (let tx = 74; tx <= 110; tx += 9) {
    for (const tz of [-8, 4, 16]) {
      // Open-ended tent side walls & overhead canvas roof
      out.push(box(tx - 3, tx + 3, tz - 2.05, tz - 1.9, py + 2.2, py, 'cloth'));
      out.push(box(tx - 3, tx + 3, tz + 1.9, tz + 2.05, py + 2.2, py, 'cloth'));
      out.push(box(tx - 3.1, tx + 3.1, tz - 2.1, tz + 2.1, py + 3.1, py + 2.2, 'cloth'));
    }
  }

  // --- 7. Landmarks: Water Tower, Lighthouse, Ruins, Shipwreck ---
  // Water Tower legs (-75, -22)
  const wty = alcatrazHeightAt(-75, -22);
  for (const lx of [-77.3, -72.7]) {
    for (const lz of [-24.3, -19.7]) {
      out.push(box(lx - 0.3, lx + 0.3, lz - 0.3, lz + 0.3, wty + 13, wty, 'metal'));
    }
  }
  // Lighthouse cylinder (64, -4)
  const lhy = alcatrazHeightAt(64, -4);
  out.push(box(61.5, 66.5, -6.5, -1.5, lhy + 22, lhy, 'stone'));
  // Ruins low walls
  for (let i = 0; i < 7; i++) {
    const rx = 8 + i * 3.6;
    const ry = alcatrazHeightAt(rx, 47);
    out.push(box(rx - 1.15, rx + 1.15, 46.75, 47.25, ry + 1.8, ry, 'stone'));
  }
  for (const rx of [8, 29]) {
    const ry = alcatrazHeightAt(rx, 43);
    out.push(box(rx - 0.25, rx + 0.25, 39, 47, ry + 1.8, ry, 'stone'));
  }
  // Shipwreck hull (141, 3) & Rocky islet (168, 24)
  const wky = alcatrazHeightAt(141, 3);
  out.push(box(130, 152, 0.2, 5.8, wky + 2.4, wky, 'wood'));
  const isy = alcatrazHeightAt(168, 24);
  out.push(box(162, 174, 20, 28, isy + 1.8, isy, 'rock'));

  // --- 8. Tactical Cover Props & Trees ---
  for (const c of layout.covers) {
    let base = alcatrazHeightAt(c.x, c.z);
    if (c.x >= 0 && c.x <= 66 && c.z >= -83.5 && c.z <= -69) base = 0.8 + O;
    else if (c.x >= -65 && c.x <= 17 && c.z >= -23 && c.z <= 19) base = 10.0 + O;
    else if (c.x >= 72.5 && c.x <= 119.5 && c.z >= -17.5 && c.z <= 25.5) base = 2.4 + O;
    out.push(box(c.x - c.w / 2, c.x + c.w / 2, c.z - c.d / 2, c.z + c.d / 2, base + c.h, base, c.tag, c.noClimb ? { noClimb: true } : null));
  }
  for (const [tx, tz] of layout.trees) {
    const ty = alcatrazHeightAt(tx, tz);
    if (ty > ALCATRAZ_WATER_Y + 0.5) {
      out.push(box(tx - 0.35, tx + 0.35, tz - 0.35, tz + 0.35, ty + 4.5, ty, 'tree'));
    }
  }

  // Attach terrain heightfield hook for Player, NavigationGrid, Ballistics & Bot LOS
  out.terrainHeightAt = alcatrazHeightAt;
  return out;
}
