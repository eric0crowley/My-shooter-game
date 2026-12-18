// Roadmap 1.4b: "Open Island" (جزیرهٔ جهان‌باز) — 280 × 280 m Battle Royale & tactical map
// inspired by prototype `07 open-world (جهان باز ما).html`, engineered with
// fast procedural terrain, AABB colliders, walkable stepped highland terraces &
// coastal pier, 5 distinct regions, and 3-tier BR POIs within mobile frame budgets.
//
// Pure layout data (unit-tested, no Three.js dependency).

export const ISLAND_HALF = 140;
const round = (v) => Math.round(v * 1000) / 1000;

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

// Building families:
//   0 = weathered concrete (بتن ساحلی), 1 = coastal timber (چوب کلبه‌ای),
//   2 = corrugated hangar metal (سولهٔ فلزی), 3 = limestone ruin (سنگ آهک),
//   4 = shipping container / painted steel (کانتینر)
const bld = (x, z, w, d, h, fam = 0, tag = 'concrete', extra = {}) => ({
  x, z, w, d, h, fam, tag, ...extra,
});

// Walkable stepped surfaces (`floor: true`, step <= 0.85 m so bots & zombies climb cleanly)
export const ISLAND_PLATFORMS = [
  // Central Highland — West & East adjacent stepped terraces (0 -> 0.8 -> 1.6 m)
  { minX: -28, maxX: -8, minZ: 2, maxZ: 22, minY: 0, maxY: 0.8, tag: 'rock', kind: 'terrace' },
  { minX: -26, maxX: -10, minZ: -14, maxZ: 2, minY: 0, maxY: 1.6, tag: 'rock', kind: 'terrace' },
  { minX: 8, maxX: 28, minZ: -22, maxZ: -2, minY: 0, maxY: 0.8, tag: 'rock', kind: 'terrace' },
  { minX: 10, maxX: 26, minZ: -2, maxZ: 14, minY: 0, maxY: 1.6, tag: 'rock', kind: 'terrace' },

  // Southern Cove — Timber Pier (0 -> 0.55 m)
  { minX: -5.5, maxX: 5.5, minZ: 92, maxZ: 118, minY: 0, maxY: 0.55, tag: 'pier', kind: 'pier' },
  { minX: -13, maxX: 13, minZ: 118, maxZ: 126, minY: 0, maxY: 0.55, tag: 'pier', kind: 'pier' },

  // Eastern Cliff Ruins — Adjacent stepped limestone platform (0 -> 0.85 -> 1.65 m)
  { minX: 74, maxX: 98, minZ: -12, maxZ: 4, minY: 0, maxY: 0.85, tag: 'stone', kind: 'ruin' },
  { minX: 78, maxX: 94, minZ: 4, maxZ: 16, minY: 0, maxY: 1.65, tag: 'stone', kind: 'ruin' },
];

// Solid structures (all >= 3.4 m tall so standSurfaces never places unreachable roofs)
export const ISLAND_BUILDINGS = [
  // --- 1. Central Highland & Radio Outpost ---
  bld(0, 0, 12, 6, 4.4, 0, 'concrete', { landmark: 'bunker-gate' }), // سنگر مرکزی گذرگاه
  bld(-18, -19, 8, 5, 5.2, 0, 'concrete'), // پناهگاه فرماندهی غربی
  bld(-31, -12, 2.8, 2.8, 16.0, 2, 'metal', { landmark: 'radio-tower' }), // دکل مخابراتی جزیره
  bld(18, 19, 8, 5, 5.0, 0, 'concrete'), // برج دیده‌بانی شرقی
  bld(-34, 0, 8, 7, 4.2, 0, 'concrete'), // سنگر جناح غربی (قطع خط دید اسپاون)
  bld(34, 0, 8, 7, 4.2, 0, 'concrete'), // سنگر جناح شرقی
  bld(-42, 18, 10, 8, 4.0, 3, 'stone'), // سنگربند غربی کوهپایه
  bld(42, -18, 10, 8, 4.0, 3, 'stone'), // سنگربند شرقی کوهپایه
  bld(36, 22, 9, 7, 3.8, 0, 'concrete'),
  bld(-36, -22, 9, 7, 3.8, 0, 'concrete'),

  // --- 2. Northern Radar Base & Airstrip Hangar ---
  bld(-14, -92, 16, 12, 6.2, 2, 'metal', { landmark: 'hangar' }), // آشیانهٔ شمالی
  bld(16, -94, 10, 10, 5.0, 0, 'concrete', { landmark: 'radar' }), // پایگاه رادار
  bld(16, -94, 2.4, 2.4, 10.8, 2, 'metal', { landmark: 'radar-mast' }),
  bld(-38, -82, 11, 8, 4.2, 4, 'container'), // کانتینر پشتیبانی شمال‌غرب
  bld(42, -80, 10, 8, 4.0, 0, 'concrete'), // انبار سوخت شمال‌شرق
  bld(0, -68, 9, 5, 3.8, 0, 'concrete'), // پست نگهبانی جادهٔ شمالی

  // --- 3. Southern Cove, Pier & Boathouse ---
  bld(-20, 94, 11, 8, 4.2, 1, 'wood'), // کلبهٔ اسکله و قایقرانی
  bld(20, 96, 10, 7, 4.0, 4, 'container'), // کانتینر بندرگاه
  bld(-42, 86, 10, 8, 3.8, 1, 'wood'),
  bld(44, 88, 10, 8, 4.0, 0, 'concrete'),
  bld(0, 68, 10, 5, 3.8, 3, 'stone'), // طاق سنگی مسیر بندر

  // --- 4. Western Palm Village (روستای نخلستان غرب) ---
  bld(-84, -18, 11, 8, 3.9, 1, 'wood'),
  bld(-104, -14, 10, 9, 4.1, 1, 'wood'),
  bld(-84, 16, 11, 8, 3.9, 1, 'wood'),
  bld(-104, 18, 10, 9, 4.2, 0, 'concrete'),
  bld(-72, -46, 9, 7, 3.8, 1, 'wood'),
  bld(-98, -56, 10, 8, 4.0, 3, 'stone'),
  bld(-72, 48, 9, 7, 3.8, 1, 'wood'),
  bld(-98, 56, 10, 8, 4.0, 1, 'wood'),

  // --- 5. Eastern Forest & Cliff Ruins (جنگل شرق و ویرانه‌های صخره‌ای) ---
  bld(86, 20.5, 4.4, 3.6, 6.0, 3, 'stone', { landmark: 'ruin-obelisk' }), // ستون ویرانه‌های شرق
  bld(106, -24, 10, 8, 4.2, 3, 'stone'),
  bld(106, 28, 10, 8, 4.0, 3, 'stone'),
  bld(72, -46, 9, 7, 3.9, 0, 'concrete'),
  bld(98, -56, 10, 8, 4.1, 2, 'metal'),
  bld(72, 48, 9, 7, 3.9, 1, 'wood'),
  bld(98, 58, 10, 8, 4.0, 3, 'stone'),
];

// Packed sand/gravel dirt trails across the island
export const ISLAND_TRAILS = [
  { x: 0, z: 0, w: 12, d: 184 }, // محور شمالی-جنوبی (آشیانه تا اسکله)
  { x: 0, z: 0, w: 188, d: 12 }, // محور غربی-شرقی (روستا تا ویرانه‌ها)
  { x: 0, z: -84, w: 96, d: 10 }, // جادهٔ پایگاه رادار
  { x: 0, z: 84, w: 96, d: 10 }, // جادهٔ ساحلی جنوب
];

// 3-Tier POIs (S / A / B) across the 5 island regions for BR loot & zone awareness
export const ISLAND_POIS = [
  { id: 'central-outpost', name: 'دکل مخابرات و قلهٔ مرکزی', x: 0, z: 0, tier: 'S', radius: 24 },
  { id: 'north-radar', name: 'پایگاه رادار و آشیانه', x: 0, z: -90, tier: 'S', radius: 22 },
  { id: 'south-pier', name: 'اسکلهٔ ماهیگیری جنوب', x: 0, z: 106, tier: 'S', radius: 20 },
  { id: 'east-ruins', name: 'ویرانه‌های صخره‌ای شرق', x: 86, z: 2, tier: 'S', radius: 18 },
  { id: 'palm-village-n', name: 'روستای نخلستان شمال', x: -92, z: -16, tier: 'A', radius: 18 },
  { id: 'palm-village-s', name: 'روستای نخلستان جنوب', x: -92, z: 17, tier: 'A', radius: 18 },
  { id: 'nw-container', name: 'انبار ساحلی شمال‌غرب', x: -42, z: -82, tier: 'A', radius: 16 },
  { id: 'ne-fuel', name: 'مخازن سوخت شمال‌شرق', x: 44, z: -80, tier: 'A', radius: 16 },
  { id: 'sw-cove', name: 'کلبهٔ خلیج جنوب‌غرب', x: -42, z: 86, tier: 'A', radius: 16 },
  { id: 'se-cove', name: 'پست ساحلی جنوب‌شرق', x: 44, z: 88, tier: 'A', radius: 16 },
  { id: 'ne-forest', name: 'جنگل شمالی شرق', x: 84, z: -50, tier: 'A', radius: 18 },
  { id: 'se-forest', name: 'جنگل جنوبی شرق', x: 84, z: 52, tier: 'A', radius: 18 },
  { id: 'west-pass', name: 'گذرگاه جنگل غرب', x: -48, z: 0, tier: 'B', radius: 14 },
  { id: 'east-pass', name: 'گذرگاه صخرهٔ شرق', x: 48, z: 0, tier: 'B', radius: 14 },
  { id: 'north-road', name: 'جادهٔ شمالی', x: 0, z: -48, tier: 'B', radius: 14 },
  { id: 'south-road', name: 'جادهٔ بندرگاه', x: 0, z: 48, tier: 'B', radius: 14 },
];

// Instanced palm & pine trees [x, z, scale, kind(0=pine,1=palm)] — away from trails, buildings, platforms & spawns
export const ISLAND_TREES = [
  // Western Palm Groves
  [-62, -28, 1.15, 1], [-66, -12, 1.05, 1], [-64, 14, 1.2, 1], [-62, 30, 1.1, 1],
  [-86, -34, 1.25, 1], [-108, -32, 1.1, 1], [-88, 34, 1.2, 1], [-110, 34, 1.15, 1],
  [-116, -2, 1.1, 1], [-116, 42, 1.05, 1], [-116, -42, 1.15, 1],
  [-54, -64, 1.1, 1], [-84, -74, 1.2, 1], [-54, 66, 1.1, 1], [-84, 74, 1.2, 1],
  // Eastern Pine Forest
  [56, -28, 1.2, 0], [58, 28, 1.15, 0], [64, -14, 1.25, 0], [64, 14, 1.15, 0],
  [84, -30, 1.3, 0], [108, -40, 1.1, 0], [84, 32, 1.25, 0], [108, 42, 1.15, 0],
  [114, -8, 1.2, 0], [116, 12, 1.1, 0], [56, -64, 1.15, 0], [86, -74, 1.25, 0],
  [56, 64, 1.15, 0], [86, 74, 1.2, 0],
  // Central Foothills & Coastal Palms
  [-32, -38, 1.1, 0], [32, -38, 1.1, 0], [-32, 38, 1.1, 0], [32, 38, 1.1, 0],
  [-30, 102, 1.15, 1], [30, 102, 1.15, 1], [-58, 106, 1.1, 1], [58, 106, 1.1, 1],
  [-56, -104, 1.05, 0], [56, -104, 1.05, 0],
];

// Tactical cover items (all h <= 1.05 m -> climbable by players & bots/zombies)
export const ISLAND_COVERS = [
  // Central road & highland approaches
  { kind: 'jersey', x: -3.5, z: 24, w: 2.8, d: 0.6, h: 0.95, tag: 'jersey' },
  { kind: 'jersey', x: 3.5, z: 24, w: 2.8, d: 0.6, h: 0.95, tag: 'jersey' },
  { kind: 'jersey', x: -3.5, z: -24, w: 2.8, d: 0.6, h: 0.95, tag: 'jersey' },
  { kind: 'jersey', x: 3.5, z: -24, w: 2.8, d: 0.6, h: 0.95, tag: 'jersey' },
  { kind: 'sandbag', x: -24, z: 3.5, w: 0.6, d: 2.8, h: 0.9, tag: 'sandbag' },
  { kind: 'sandbag', x: 24, z: -3.5, w: 0.6, d: 2.8, h: 0.9, tag: 'sandbag' },
  // Sightline-breakers & cover along N-S / E-W trails
  { kind: 'crate', x: -4.2, z: 54, w: 1.4, d: 1.4, h: 1.0, tag: 'crate' },
  { kind: 'crate', x: 4.2, z: -54, w: 1.4, d: 1.4, h: 1.0, tag: 'crate' },
  { kind: 'crate', x: -54, z: -3.5, w: 1.4, d: 1.4, h: 1.0, tag: 'crate' },
  { kind: 'crate', x: 54, z: 3.5, w: 1.4, d: 1.4, h: 1.0, tag: 'crate' },
  // Northern radar & hangar cover
  { kind: 'jersey', x: -3.2, z: -80, w: 2.8, d: 0.6, h: 0.95, tag: 'jersey' },
  { kind: 'jersey', x: 3.2, z: -80, w: 2.8, d: 0.6, h: 0.95, tag: 'jersey' },
  { kind: 'barrel', x: 24, z: -86, w: 0.9, d: 0.9, h: 1.0, tag: 'barrel' },
  { kind: 'crate', x: -26, z: -88, w: 1.4, d: 1.4, h: 1.0, tag: 'crate' },
  // Southern pier & beach cover
  { kind: 'crate', x: -3.2, z: 108, w: 1.3, d: 1.3, h: 0.95, tag: 'crate' },
  { kind: 'crate', x: 3.2, z: 116, w: 1.3, d: 1.3, h: 0.95, tag: 'crate' },
  { kind: 'barrel', x: -12, z: 92, w: 0.9, d: 0.9, h: 1.0, tag: 'barrel' },
  { kind: 'barrel', x: 12, z: 92, w: 0.9, d: 0.9, h: 1.0, tag: 'barrel' },
  // Coastal rocks & village cover (low enough to vault/climb cleanly)
  { kind: 'rock', x: -92, z: 0, w: 2.2, d: 1.8, h: 1.0, tag: 'rock' },
  { kind: 'rock', x: 64, z: 0, w: 2.2, d: 1.8, h: 1.0, tag: 'rock' },
  { kind: 'crate', x: -80, z: -4, w: 1.3, d: 1.3, h: 0.95, tag: 'crate' },
  { kind: 'crate', x: 86, z: 24, w: 1.3, d: 1.3, h: 0.95, tag: 'crate' },
  // Coastal sightline-blocking boulders between outer spawn lanes (tall & noClimb)
  { kind: 'rock', x: -46, z: 36, w: 4.4, d: 3.8, h: 3.5, tag: 'rock', noClimb: true },
  { kind: 'rock', x: 46, z: -36, w: 4.4, d: 3.8, h: 3.5, tag: 'rock', noClimb: true },
  { kind: 'rock', x: -58, z: -22, w: 4.2, d: 4.0, h: 3.6, tag: 'rock', noClimb: true },
  { kind: 'rock', x: 58, z: 22, w: 4.2, d: 4.0, h: 3.6, tag: 'rock', noClimb: true },
];

export const FLAG_SPOTS = [{ x: 0, z: 48 }, { x: 0, z: 16 }, { x: 0, z: -48 }];

// Zone rectangles [minX, maxX, minZ, maxZ, name] — smallest area wins
export const AREAS = [
  [-140, 140, -140, 140, 'جزیرهٔ جهان‌باز'],
  [-140, -48, -60, 60, 'روستای نخلستان غرب'],
  [48, 140, -60, 60, 'جنگل شرق'],
  [-140, 140, 66, 140, 'خلیج و اسکلهٔ جنوب'],
  [-140, 140, -140, -66, 'پایگاه شمالی'],
  [-32, 32, -26, 26, 'قله و دکل مخابرات'],
  [-28, 28, -112, -72, 'پایگاه رادار و آشیانه'],
  [-18, 18, 88, 130, 'اسکلهٔ ماهیگیری'],
  [70, 104, -18, 22, 'ویرانه‌های صخره‌ای شرق'],
  [-10, 10, -108, 108, 'جادهٔ اصلی جزیره'],
  [-108, 108, -10, 10, 'مسیر شرقی-غربی'],
];

const BY_SIZE = AREAS.slice().sort((a, b) => (a[1] - a[0]) * (a[3] - a[2]) - (b[1] - b[0]) * (b[3] - b[2]));

export function islandZoneAt(x, z) {
  const a = BY_SIZE.find(([x0, x1, z0, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1);
  return a ? a[4] : 'جزیرهٔ جهان‌باز';
}

export function islandSurfaceAt(x, z) {
  if (Math.abs(x) <= 5.5 && z >= 92 && z <= 126) return 'wood';
  if (Math.abs(x) <= 13 && z >= 118 && z <= 126) return 'wood';
  if (Math.abs(x) <= 28 && Math.abs(z) <= 22) return 'stone';
  if (x >= 74 && x <= 98 && z >= -12 && z <= 16) return 'stone';
  if (Math.abs(x) <= 26 && z <= -76 && z >= -104) return 'concrete';
  if (Math.abs(x - 20) <= 10 && Math.abs(z - 96) <= 10) return 'gravel';
  if (Math.abs(x) <= 46 && Math.abs(Math.abs(z) - 84) <= 3.5) return 'gravel';
  if (Math.abs(x) <= 3.5 || Math.abs(z) <= 3.5) return 'gravel';
  if (Math.abs(x) > 102 || Math.abs(z) > 102) return 'sand';
  return 'grass';
}

export function islandHeightAt(x, z) {
  return Math.max(Math.abs(x), Math.abs(z)) > 143 ? -0.35 : 0;
}

export function islandLayout() {
  const pickups = [
    { x: 0, z: 18, type: 'ammo' },
    { x: 0, z: -18, type: 'ammo' },
    { x: -48, z: 0, type: 'ammo' },
    { x: 48, z: 0, type: 'ammo' },
    { x: -30, z: -84, type: 'ammo' },
    { x: 30, z: 84, type: 'ammo' },
    { x: -84, z: 2, type: 'ammo' },
    { x: 64, z: -26, type: 'ammo' },
  ].map(p => ({ ...p, y: 0 }));

  return {
    platforms: ISLAND_PLATFORMS,
    buildings: ISLAND_BUILDINGS,
    trails: ISLAND_TRAILS,
    covers: ISLAND_COVERS.map(c => {
      const deck = ISLAND_PLATFORMS.find(p => c.x >= p.minX && c.x <= p.maxX && c.z >= p.minZ && c.z <= p.maxZ);
      return { ...c, baseY: deck?.maxY ?? 0 };
    }),
    trees: ISLAND_TREES,
    pois: ISLAND_POIS,
    pickups,
    barrelSpots: [
      { x: -14, z: -84 },
      { x: 14, z: -84 },
      { x: -18, z: 16 },
      { x: 42, z: -10 },
    ],
    playerSpawn: { x: -20, y: 1.7, z: 114 },
    attackerSpawns: [
      { x: -24, z: 114 },
      { x: 24, z: 114 },
      { x: -38, z: 114 },
      { x: 38, z: 114 },
      { x: -64, z: 112 },
    ],
    defenderSpawns: [
      { x: 24, z: -114 },
      { x: -24, z: -114 },
      { x: 38, z: -114 },
      { x: -38, z: -114 },
      { x: 64, z: -112 },
    ],
    enemySpawns: [
      { x: 0, z: -112 },
      { x: 14, z: -112 },
      { x: -14, z: -112 },
      { x: 66, z: -60 },
      { x: -66, z: -60 },
      { x: 66, z: 4 },
      { x: -66, z: 4 },
      { x: 0, z: 78 },
    ],
  };
}

export function islandColliders(layout = islandLayout()) {
  const H = ISLAND_HALF, T = 1.4;
  const out = [
    // Perimeter coastal sea-wall (3.6 m > MANTLE.maxHeight so not treated as climbable surface)
    box(-H - T / 2, H + T / 2, -H - T / 2, -H + T / 2, 3.6, 0, 'rock'),
    box(-H - T / 2, H + T / 2, H - T / 2, H + T / 2, 3.6, 0, 'rock'),
    box(-H - T / 2, -H + T / 2, -H, H, 3.6, 0, 'rock'),
    box(H - T / 2, H + T / 2, -H, H, 3.6, 0, 'rock'),
  ];
  for (const p of layout.platforms) {
    out.push(box(p.minX, p.maxX, p.minZ, p.maxZ, p.maxY, p.minY, p.tag, { floor: true }));
  }
  for (const b of layout.buildings) {
    out.push(box(b.x - b.w / 2, b.x + b.w / 2, b.z - b.d / 2, b.z + b.d / 2, b.h, b.baseY || 0, b.tag));
  }
  for (const c of layout.covers) {
    out.push(box(c.x - c.w / 2, c.x + c.w / 2, c.z - c.d / 2, c.z + c.d / 2, c.h + (c.baseY || 0), c.baseY || 0, c.tag, c.noClimb ? { noClimb: true } : null));
  }
  for (const [tx, tz] of layout.trees) {
    out.push(box(tx - 0.34, tx + 0.34, tz - 0.34, tz + 0.34, 3.8, 0, 'tree'));
  }
  return out;
}
