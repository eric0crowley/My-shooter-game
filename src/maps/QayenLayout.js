// Roadmap 1.4a: "Qaen City" (شهر قاین) — 240 × 240 m Battle Royale urban map
// inspired by prototype `09 قاین — بازسازی ما v0.2.html` and upgraded with
// accurate AABB colliders, 5 distinct neighborhoods, 3-tier BR POIs, merged
// street geometry, and LOD building chunks.
//
// Pure layout data (unit-tested, no Three.js dependency).

export const QAYEN_HALF = 120;
const round = (v) => Math.round(v * 1000) / 1000;

export function box(minX, maxX, minZ, maxZ, maxY, minY = 0, tag = null) {
  const b = { minX: round(minX), maxX: round(maxX), minZ: round(minZ), maxZ: round(maxZ), minY, maxY: round(maxY) };
  if (tag) b.tag = tag;
  return b;
}

// Building families (South-Khorasan palette matching prototype `09 قاین v0.2`):
//   0 = fired brick (آجر قرمز/قهوه‌ای), 1 = cream plaster (گچ کرم),
//   2 = grey plaster (سیمان/گچ خاکستری), 3 = yellow brick (آجر زرد خشتی),
//   4 = white travertine (سنگ تراورتن روشن)
const bld = (x, z, w, d, h, fam = 1, tag = 'mud', extra = {}) => ({
  x, z, w, d, h, fam, tag, ...extra,
});

// 5 Neighborhoods:
//   1. مسجد جامع و مرکز شهر (central square + Mosque Iwan/Minarets/Mosalla/Library/Cinema)
//   2. ارگ و قلعهٔ قاین (north citadel + Shahrdari + Hospital)
//   3. محلهٔ خشتی (west mud-brick neighborhood)
//   4. بازار و جادهٔ سنتو (east commercial boulevard + 22 Bahman fuel station)
//   5. قنات و باغ‌های جنوب (south dry qanat channel + well-heads + pistachio orchards)
export const QAYEN_BUILDINGS = [
  // --- 1. Mosque Plaza & Civic Core ---
  bld(-17, 0, 6, 16, 6.8, 4, 'tile', { landmark: 'mosque-west' }), // ایوان غربی مسجد جامع + گنبد
  bld(17, 0, 6, 16, 6.2, 4, 'tile', { landmark: 'mosque-east' }), // شبستان شرقی مسجد جامع
  bld(-15, -10.5, 2.4, 2.4, 13.5, 4, 'tile', { landmark: 'minaret' }), // گلدستهٔ شمالی
  bld(-15, 10.5, 2.4, 2.4, 13.5, 4, 'tile', { landmark: 'minaret' }), // گلدستهٔ جنوبی
  bld(0, 26, 4.2, 2.2, 2.8, 4, 'stone'), // کتیبهٔ میدان (جلوی دید مستقیم شمال-جنوب)
  bld(0, -26, 4.2, 2.2, 2.8, 4, 'stone'),
  // Central ring civic blocks
  bld(-36, -30, 16, 12, 6.5, 1, 'concrete'), // مصلی قاین
  bld(-38, -16, 12, 8, 4.8, 3, 'mud'),
  bld(36, -30, 15, 12, 6.2, 4, 'concrete'), // کتابخانه مرکزی
  bld(38, -16, 11, 8, 4.8, 2, 'concrete'),
  bld(-36, 30, 15, 12, 5.2, 0, 'mud'), // خانهٔ تاریخی
  bld(-38, 16, 12, 8, 4.2, 1, 'mud'),
  bld(36, 30, 16, 12, 7.2, 2, 'concrete'), // سینما پارک
  bld(38, 16, 12, 8, 5.0, 4, 'concrete'),

  // --- 2. Citadel (ارگ و قلعهٔ قاین) + Shahrdari + Hospital ---
  // Curtain walls leaving wide 8 m gates at N, S, E, W
  bld(-14, -66, 12, 2.6, 4.8, 0, 'mud', { parapet: true }),
  bld(14, -66, 12, 2.6, 4.8, 0, 'mud', { parapet: true }),
  bld(-14, -92, 12, 2.6, 4.8, 0, 'mud', { parapet: true }),
  bld(14, -92, 12, 2.6, 4.8, 0, 'mud', { parapet: true }),
  bld(-22, -79, 2.6, 14, 4.8, 0, 'mud', { parapet: true }),
  bld(22, -79, 2.6, 14, 4.8, 0, 'mud', { parapet: true }),
  // 4 corner towers + central keep
  bld(-22, -66, 4.4, 4.4, 7.8, 0, 'mud', { tower: true }),
  bld(22, -66, 4.4, 4.4, 7.8, 0, 'mud', { tower: true }),
  bld(-22, -92, 4.4, 4.4, 7.8, 0, 'mud', { tower: true }),
  bld(22, -92, 4.4, 4.4, 7.8, 0, 'mud', { tower: true }),
  bld(0, -79, 5.4, 5.4, 6.4, 3, 'mud', { tower: true }),
  // Guardhouses & municipal buildings
  bld(-40, -78, 12, 10, 5.4, 2, 'concrete'),
  bld(40, -78, 12, 10, 5.6, 1, 'concrete'),
  bld(-88, -78, 20, 14, 7.5, 4, 'concrete'), // شهرداری قاین
  bld(-82, -100, 14, 10, 5.2, 1, 'mud'),
  bld(88, -78, 22, 14, 8.4, 4, 'concrete'), // ساختمان جدید بیمارستان
  bld(82, -100, 14, 10, 5.8, 2, 'concrete'),

  // --- 3. Kheshti Mud-Brick Quarter (محلهٔ خشتی غرب) ---
  bld(-80, -34, 14, 10, 4.4, 0, 'mud'),
  bld(-102, -34, 12, 10, 4.8, 3, 'mud'),
  bld(-80, -17, 12, 9, 3.8, 1, 'mud'),
  bld(-102, -17, 12, 11, 5.2, 0, 'mud'),
  bld(-80, 18, 14, 10, 4.2, 1, 'mud'),
  bld(-102, 18, 12, 10, 5.0, 0, 'mud'),
  bld(-80, 35, 12, 9, 4.0, 3, 'mud'),
  bld(-102, 35, 14, 10, 4.6, 1, 'mud'),
  bld(-106, -78, 10, 12, 4.5, 0, 'mud'),
  bld(-106, 78, 10, 12, 4.2, 1, 'mud'),

  // --- 4. Bazaar & Sento Road (بازار و جادهٔ سنتو شرق) ---
  // 22 Bahman fuel station canopy pillars (walkable drive-through!) + station office
  bld(82, -24, 1.1, 1.1, 4.8, 4, 'metal'),
  bld(94, -24, 1.1, 1.1, 4.8, 4, 'metal'),
  bld(82, -32, 1.1, 1.1, 4.8, 4, 'metal'),
  bld(94, -32, 1.1, 1.1, 4.8, 4, 'metal'),
  bld(88, -40, 14, 6, 4.4, 4, 'concrete', { landmark: 'fuel-station' }),
  bld(104, -17, 10, 10, 6.4, 2, 'concrete'),
  bld(74, -17, 10, 9, 5.8, 4, 'concrete'),
  bld(78, 18, 14, 10, 6.8, 3, 'concrete'),
  bld(102, 18, 12, 11, 8.2, 4, 'concrete'),
  bld(78, 36, 12, 9, 5.6, 2, 'concrete'),
  bld(102, 36, 14, 10, 7.4, 4, 'concrete'),

  // --- 5. Qanat & Southern Orchards (قنات و باغ‌های جنوب) ---
  bld(-88, 94, 14, 10, 4.2, 1, 'mud'),
  bld(-42, 90, 12, 9, 4.0, 0, 'mud'),
  bld(42, 90, 12, 9, 4.2, 1, 'mud'),
  bld(88, 94, 14, 10, 4.5, 3, 'mud'),
  bld(-22, 90, 9, 8, 4.4, 2, 'concrete'),
  bld(22, 90, 9, 8, 4.4, 2, 'concrete'),
];

// Asphalt road segments [x, z, w, d] (flush on ground, merged into 1 mesh in Qayen.js)
export const QAYEN_ROADS = [
  { x: 0, z: 0, w: 14, d: 232, axis: 'z' }, // بلوار مرکزی امام رضا / جاده سنتو
  { x: 0, z: 0, w: 232, d: 14, axis: 'x' }, // خیابان طالقانی / فردوسی
  { x: -57, z: 0, w: 10, d: 204, axis: 'z' }, // خیابان سعدی
  { x: 57, z: 0, w: 10, d: 204, axis: 'z' }, // خیابان بزرگمهر
  { x: 0, z: -53, w: 214, d: 10, axis: 'x' }, // بلوار قلعه و شهرداری
  { x: 0, z: 53, w: 214, d: 10, axis: 'x' }, // بلوار قنات
];

// 3-Tier POIs (S / A / B) across the 5 neighborhoods for BR loot clustering & HUD zone labels
export const QAYEN_POIS = [
  { id: 'masjed-jame', name: 'مسجد جامع قاین', x: 0, z: 0, tier: 'S', radius: 22 },
  { id: 'arg-qayen', name: 'ارگ و قلعهٔ قاین', x: 0, z: -79, tier: 'S', radius: 20 },
  { id: 'pump-22', name: 'پمپ بنزین ۲۲ بهمن', x: 88, z: -28, tier: 'S', radius: 16 },
  { id: 'cinema-park', name: 'سینما پارک', x: 36, z: 30, tier: 'S', radius: 16 },
  { id: 'mosalla', name: 'مصلی قاین', x: -36, z: -30, tier: 'A', radius: 16 },
  { id: 'library', name: 'کتابخانه مرکزی قاین', x: 36, z: -30, tier: 'A', radius: 16 },
  { id: 'shahrdari', name: 'شهرداری قاین', x: -88, z: -78, tier: 'A', radius: 18 },
  { id: 'hospital', name: 'بیمارستان جدید قاین', x: 88, z: -78, tier: 'A', radius: 18 },
  { id: 'kheshti-n', name: 'محلهٔ خشتی شمالی', x: -90, z: -25, tier: 'A', radius: 18 },
  { id: 'kheshti-s', name: 'محلهٔ خشتی جنوبی', x: -90, z: 26, tier: 'A', radius: 18 },
  { id: 'bazaar-east', name: 'بازار جادهٔ سنتو', x: 90, z: 26, tier: 'A', radius: 18 },
  { id: 'qanat-west', name: 'قنات و باغ‌های غرب', x: -56, z: 72, tier: 'A', radius: 18 },
  { id: 'qanat-east', name: 'قنات و باغ‌های شرق', x: 56, z: 72, tier: 'A', radius: 18 },
  { id: 'north-gate', name: 'بلوار قلعه', x: 0, z: -53, tier: 'B', radius: 14 },
  { id: 'south-gate', name: 'پل قنات', x: 0, z: 72, tier: 'B', radius: 14 },
  { id: 'west-gate', name: 'میدان فردوسی', x: -57, z: 0, tier: 'B', radius: 14 },
  { id: 'east-gate', name: 'چهارراه بزرگمهر', x: 57, z: 0, tier: 'B', radius: 14 },
];

// Orchard & street trees [x, z, scale] (kept away from roads, buildings, and covers)
export const QAYEN_TREES = [
  [-74, 82, 1.1], [-86, 80, 1.25], [-98, 82, 1.05], [-74, 98, 1.15], [-102, 98, 1.2],
  [-44, 64, 1.0], [-30, 64, 1.1], [-18, 64, 1.0], [18, 64, 1.05], [30, 64, 1.1], [44, 64, 1.0],
  [74, 82, 1.15], [86, 80, 1.2], [98, 82, 1.1], [74, 98, 1.2], [102, 98, 1.05],
  [-18, -104, 1.05], [18, -104, 1.05], [-34, -46, 1.0], [34, -46, 1.0],
  [-34, 46, 1.0], [34, 46, 1.0],
];

// Tactical cover items:
// - Jersey barriers (0.55 m thick, 0.95 m tall) — crisp gunfire cover along roads
// - Low mud walls (0.60 m thick, 1.05 m tall) — traditional alley & orchard walls
// - Well-heads (1.5 m square, 0.92 m tall) along the south Qanat
// - Supply crates (1.2 m square, 0.95 m tall) in open plazas — climbable in <4 s!
export const QAYEN_COVERS = [
  // Axis-aligned parking bays keep bot, bullet and player cover identical.
  ...[[24,-44,0],[-28,44,2],[48,20,1],[-48,-22,-1],[82,-16,0],[-71,34,2]].map(([x,z,turn]) => ({
    kind:'car', tag:'car', x, z, w:turn%2 ? 4.3 : 2, d:turn%2 ? 2 : 4.3, h:1.5, rotY:turn*Math.PI/2,
  })),
  // Jersey barriers along boulevards & plaza approaches
  { kind: 'jersey', x: -3.5, z: 16, w: 2.6, d: 0.55, h: 0.95, tag: 'jersey' },
  { kind: 'jersey', x: 3.5, z: 16, w: 2.6, d: 0.55, h: 0.95, tag: 'jersey' },
  { kind: 'jersey', x: -3.5, z: -16, w: 2.6, d: 0.55, h: 0.95, tag: 'jersey' },
  { kind: 'jersey', x: 3.5, z: -16, w: 2.6, d: 0.55, h: 0.95, tag: 'jersey' },
  { kind: 'jersey', x: -4.2, z: 42, w: 2.6, d: 0.55, h: 0.95, tag: 'jersey' },
  { kind: 'jersey', x: 4.2, z: 42, w: 2.6, d: 0.55, h: 0.95, tag: 'jersey' },
  { kind: 'jersey', x: -4.2, z: -42, w: 2.6, d: 0.55, h: 0.95, tag: 'jersey' },
  { kind: 'jersey', x: 4.2, z: -42, w: 2.6, d: 0.55, h: 0.95, tag: 'jersey' },
  { kind: 'jersey', x: 32, z: -3.5, w: 0.55, d: 2.6, h: 0.95, tag: 'jersey' },
  { kind: 'jersey', x: -32, z: 3.5, w: 0.55, d: 2.6, h: 0.95, tag: 'jersey' },
  { kind: 'jersey', x: 74, z: -3.5, w: 0.55, d: 2.6, h: 0.95, tag: 'jersey' },
  { kind: 'jersey', x: -74, z: 3.5, w: 0.55, d: 2.6, h: 0.95, tag: 'jersey' },
  { kind: 'jersey', x: 54, z: -26, w: 0.55, d: 2.6, h: 0.95, tag: 'jersey' },
  { kind: 'jersey', x: 54, z: 26, w: 0.55, d: 2.6, h: 0.95, tag: 'jersey' },
  { kind: 'jersey', x: -54, z: -26, w: 0.55, d: 2.6, h: 0.95, tag: 'jersey' },
  { kind: 'jersey', x: -54, z: 26, w: 0.55, d: 2.6, h: 0.95, tag: 'jersey' },
  // Low mud-brick walls in Kheshti & Qanat
  { kind: 'lowwall', x: -70, z: -25, w: 0.6, d: 5.5, h: 1.05, tag: 'lowwall' },
  { kind: 'lowwall', x: -70, z: 26, w: 0.6, d: 5.5, h: 1.05, tag: 'lowwall' },
  { kind: 'lowwall', x: -92, z: 0, w: 5.5, d: 0.6, h: 1.05, tag: 'lowwall' },
  { kind: 'lowwall', x: 92, z: 0, w: 5.5, d: 0.6, h: 1.05, tag: 'lowwall' },
  { kind: 'lowwall', x: -64, z: 82, w: 6.0, d: 0.6, h: 1.05, tag: 'lowwall' },
  { kind: 'lowwall', x: 64, z: 82, w: 6.0, d: 0.6, h: 1.05, tag: 'lowwall' },
  { kind: 'lowwall', x: -64, z: -66, w: 6.0, d: 0.6, h: 1.05, tag: 'lowwall' },
  { kind: 'lowwall', x: 64, z: -66, w: 6.0, d: 0.6, h: 1.05, tag: 'lowwall' },
  // Qanat stone well-heads (میلهٔ قنات along z = 72)
  { kind: 'well', x: -88, z: 72, w: 1.6, d: 1.6, h: 0.92, tag: 'well' },
  { kind: 'well', x: -44, z: 72, w: 1.6, d: 1.6, h: 0.92, tag: 'well' },
  { kind: 'well', x: -16, z: 72, w: 1.6, d: 1.6, h: 0.92, tag: 'well' },
  { kind: 'well', x: 16, z: 72, w: 1.6, d: 1.6, h: 0.92, tag: 'well' },
  { kind: 'well', x: 44, z: 72, w: 1.6, d: 1.6, h: 0.92, tag: 'well' },
  { kind: 'well', x: 88, z: 72, w: 1.6, d: 1.6, h: 0.92, tag: 'well' },
  // Climbable supply crates in open plazas & courtyards
  { kind: 'crate', x: -8, z: 8, w: 1.2, d: 1.2, h: 0.95, tag: 'crate' },
  { kind: 'crate', x: 8, z: -8, w: 1.2, d: 1.2, h: 0.95, tag: 'crate' },
  { kind: 'crate', x: -10, z: -79, w: 1.2, d: 1.2, h: 0.95, tag: 'crate' },
  { kind: 'crate', x: 10, z: -79, w: 1.2, d: 1.2, h: 0.95, tag: 'crate' },
  { kind: 'crate', x: 88, z: -28, w: 1.2, d: 1.2, h: 0.95, tag: 'crate' },
  { kind: 'crate', x: -90, z: -25, w: 1.2, d: 1.2, h: 0.95, tag: 'crate' },
  { kind: 'crate', x: -90, z: 26, w: 1.2, d: 1.2, h: 0.95, tag: 'crate' },
  { kind: 'crate', x: 90, z: 26, w: 1.2, d: 1.2, h: 0.95, tag: 'crate' },
  { kind: 'crate', x: -26, z: 0, w: 1.2, d: 1.2, h: 0.95, tag: 'crate' },
  { kind: 'crate', x: 26, z: 0, w: 1.2, d: 1.2, h: 0.95, tag: 'crate' },
];

export const FLAG_SPOTS = [{ x: 0, z: 40 }, { x: 0, z: 0 }, { x: 0, z: -40 }];

// Zone rectangles [minX, maxX, minZ, maxZ, name] — smallest wins
export const AREAS = [
  [-120, 120, -120, 120, 'شهر قاین'],
  [-120, -48, -46, 46, 'محلهٔ خشتی'],
  [48, 120, -46, 46, 'بازار و جادهٔ سنتو'],
  [-120, 120, 58, 120, 'قنات و باغ‌های جنوب'],
  [-120, 120, -120, -58, 'ارگ و محلهٔ شمالی'],
  [-26, 26, -96, -62, 'ارگ و قلعهٔ قاین'],
  [-26, 26, -24, 24, 'مسجد جامع قاین'],
  [-48, -24, -42, -10, 'مصلی قاین'],
  [24, 48, -42, -10, 'کتابخانه مرکزی قاین'],
  [24, 48, 10, 42, 'سینما پارک'],
  [-104, -68, -96, -64, 'شهرداری قاین'],
  [68, 106, -96, -64, 'بیمارستان جدید قاین'],
  [74, 102, -44, -18, 'پمپ بنزین ۲۲ بهمن'],
  [-112, 112, 66, 78, 'بستر قنات قاین'],
  [-8, 8, -118, 118, 'بلوار امام رضا'],
  [-118, 118, -8, 8, 'خیابان طالقانی'],
];

const BY_SIZE = AREAS.slice().sort((a, b) => (a[1] - a[0]) * (a[3] - a[2]) - (b[1] - b[0]) * (b[3] - b[2]));

export function qayenZoneAt(x, z) {
  const a = BY_SIZE.find(([x0, x1, z0, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1);
  return a ? a[4] : 'شهر قاین';
}

// Partition the crossing streets once. Crossings belong to the north-south
// road, but remain unpainted so drivers see a clear junction from either axis.
export function roadSections(roads) {
  const sections = [];
  for (const road of roads) {
    const vertical = road.axis === 'z';
    const center = vertical ? road.z : road.x;
    const half = (vertical ? road.d : road.w) / 2;
    let start = center - half;
    const end = center + half;
    const append = (a, b, paint) => {
      if (a >= b) return;
      const mid = (a + b) / 2;
      sections.push({ ...road, paint, ...(vertical ? { z: mid, d: b-a } : { x: mid, w: b-a }) });
    };
    const crossings = roads.filter(other => other.axis !== road.axis &&
      Math.abs(other.x-road.x) < (other.w+road.w)/2 && Math.abs(other.z-road.z) < (other.d+road.d)/2)
      .map(other => vertical ? [other.z, other.d/2] : [other.x, other.w/2])
      .sort(([a],[b]) => a-b);
    for (const [at, radius] of crossings) {
      append(start, at-radius, true);
      if (vertical) append(Math.max(start, at-radius), Math.min(end, at+radius), false);
      start = Math.max(start, at+radius);
    }
    append(start, end, true);
  }
  return sections;
}

export function qayenSurfaceAt(x, z) {
  for (const r of QAYEN_ROADS) {
    if (Math.abs(x-r.x) <= r.w/2 && Math.abs(z-r.z) <= r.d/2) return 'concrete';
  }
  if (Math.abs(x) <= 24 && Math.abs(z) <= 24) return 'stone';
  if (z >= 68 && z <= 76) return 'stone';
  return 'gravel';
}

export function qayenHeightAt(x, z) {
  void x; void z;
  return 0;
}

export function qayenLayout() {
  const pickups = [
    { x: 0, z: 20, type: 'ammo' },
    { x: 0, z: -20, type: 'ammo' },
    { x: -57, z: 0, type: 'ammo' },
    { x: 57, z: 0, type: 'ammo' },
    { x: -30, z: -53, type: 'ammo' },
    { x: 30, z: 53, type: 'ammo' },
    { x: -72, z: 53, type: 'ammo' },
    { x: 72, z: -53, type: 'ammo' },
  ].map(p => ({ ...p, y: 0 }));

  return {
    buildings: QAYEN_BUILDINGS,
    roads: QAYEN_ROADS,
    covers: QAYEN_COVERS,
    trees: QAYEN_TREES,
    pois: QAYEN_POIS,
    pickups,
    barrelSpots: [
      { x: 85, z: -24 },
      { x: -16, z: 14 },
      { x: -42, z: 53 },
      { x: 42, z: -53 },
    ],
    playerSpawn: { x: -22, y: 1.7, z: 102 },
    attackerSpawns: [
      { x: -22, z: 104 },
      { x: 22, z: 104 },
      { x: -34, z: 104 },
      { x: 34, z: 104 },
      { x: -72, z: 104 },
    ],
    defenderSpawns: [
      { x: 22, z: -104 },
      { x: -22, z: -104 },
      { x: 34, z: -104 },
      { x: -34, z: -104 },
      { x: 72, z: -104 },
    ],
    enemySpawns: [
      { x: 0, z: -102 },
      { x: 12, z: -102 },
      { x: -12, z: -102 },
      { x: 64, z: -53 },
      { x: -64, z: -53 },
      { x: 64, z: 3 },
      { x: -64, z: 3 },
      { x: 0, z: 60 },
    ],
  };
}

export function qayenColliders(layout = qayenLayout()) {
  const H = QAYEN_HALF, T = 1.2;
  const out = [
    box(-H - T / 2, H + T / 2, -H - T / 2, -H + T / 2, 4.5, 0, 'mud'),
    box(-H - T / 2, H + T / 2, H - T / 2, H + T / 2, 4.5, 0, 'mud'),
    box(-H - T / 2, -H + T / 2, -H, H, 4.5, 0, 'mud'),
    box(H - T / 2, H + T / 2, -H, H, 4.5, 0, 'mud'),
  ];
  for (const b of layout.buildings) {
    out.push(box(b.x - b.w / 2, b.x + b.w / 2, b.z - b.d / 2, b.z + b.d / 2, b.h, 0, b.tag));
    if (b.landmark === 'mosque-west' || b.landmark === 'mosque-east') {
      const side = b.landmark === 'mosque-west' ? 1 : -1;
      const cx = b.x + side * (b.w / 2 - .65);
      out.push(box(cx - .65, cx + .65, b.z - 4.2, b.z + 4.2, b.h + 2.3, b.h, b.tag));
      if (side === 1) {
        // Nested roof slabs approximate the drum and taper without blocking street-level movement.
        let base = b.h;
        for (const [radius, rise] of [[2.45,2.3],[2.1,3.25],[1.5,3.9],[.8,4.5]]) {
          out.push(box(b.x-radius, b.x+radius, b.z-radius, b.z+radius, b.h+rise, base, b.tag));
          base = b.h+rise;
        }
      }
    }
  }
  for (const c of layout.covers) {
    out.push(box(c.x - c.w / 2, c.x + c.w / 2, c.z - c.d / 2, c.z + c.d / 2, c.h, 0, c.tag));
  }
  for (const [tx, tz] of layout.trees) {
    out.push(box(tx - 0.32, tx + 0.32, tz - 0.32, tz + 0.32, 3.6, 0, 'tree'));
  }
  return out;
}
