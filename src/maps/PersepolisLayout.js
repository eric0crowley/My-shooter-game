// v1.4 "Persepolis" (تخت‌جمشید) — pure layout data (unit-tested).
//
// The ruined Achaemenid terrace, built for Search & Destroy and team modes.
// Attackers come up the Grand Stairway in the south, defenders hold the
// Treasury in the north. Three lanes, like the Bazaar (Dust II lessons):
//  • WEST: the open terrace edge (long sightlines) into the Apadana — a grid of
//    columns, a few still standing 9 m tall, most broken to stumps = site A;
//  • MID: through the Gate of All Nations (lamassu bull-men at both doors,
//    four columns inside) into the central court; a fallen stone platform and
//    the Tripylon block break the spawn-to-spawn sightline;
//  • EAST: under Kuh-e Rahmat (rocks) into the walled Hall of a Hundred
//    Columns — low column bases everywhere, stone door frames = site B;
//  • lane dividers (ruined mud-brick walls) have one rotation gap each, and
//    "A short" / the west door of the hall link the court to both sites.
// Columns sit on the centres of the 2 m navigation cells (odd coordinates),
// so bots walk between them.

export const PERSEPOLIS_HALF = 32;
export const PARAPET_H = 3.2;
export const LOW_H = 1.15;

// zone rectangles [minX, maxX, minZ, maxZ, name] — only for the radar label; smaller wins
export const AREAS = [
  [-31, 31, 22, 31, 'پلکان بزرگ'],
  [-31, -11, -2, 22, 'تراس غربی'],
  [11, 31, -2, 22, 'دامنهٔ کوه رحمت'],
  [-9, 9, 8, 22, 'دروازهٔ ملل'],
  [-9, 9, -12, 8, 'میانه'],
  [-31, -10, -22, -2, 'آپادانا'],
  [10, 31, -22, -3, 'کاخ صد ستون'],
  [-10, -6, -13, -7, 'A کوتاه'],
  [-6, 6, -18, -12, 'کاخ سه‌دروازه'],
  [-31, 31, -31, -22, 'خزانه'],
];

export const SITES = {
  A: { x: -17, z: -11, r: 4.6, name: 'A', plants: [{ x: -17, z: -11 }, { x: -19, z: -11 }, { x: -15, z: -11 }] },
  B: { x: 19, z: -13, r: 4.6, name: 'B', plants: [{ x: 19, z: -13 }, { x: 17, z: -13 }, { x: 21, z: -13 }] },
};

const round = v => Math.round(v * 1000) / 1000;
export function box(minX, maxX, minZ, maxZ, h, minY = 0, tag = null) {
  const b = { minX: round(minX), maxX: round(maxX), minZ: round(minZ), maxZ: round(maxZ), minY, maxY: h };
  if (tag) b.tag = tag;
  return b;
}

// structures [minX, maxX, minZ, maxZ, h, tag]
const WALLS = [
  // south spawn wall (top of the Grand Stairway) with west / mid / east exits
  [-22, -3, 21, 22, 4, 'mud'], [3, 22, 21, 22, 4, 'mud'],
  // Gate of All Nations: thick 9 m walls, doors north + south
  [-6, -4, 10, 18, 9, 'gate'], [4, 6, 10, 18, 9, 'gate'],
  [-6, -2, 8, 10, 9, 'gate'], [2, 6, 8, 10, 9, 'gate'],
  [-6, -2, 18, 20, 9, 'gate'], [2, 6, 18, 20, 9, 'gate'],
  // lane dividers (ruined mud brick) — one rotation gap each at z 4…8
  [-11, -9, -2, 4, 3.4, 'mud'], [-11, -9, 8, 16, 3, 'mud'],
  [9, 11, -2, 4, 3.4, 'mud'], [9, 11, 8, 16, 3, 'mud'],
  // Apadana: east wall with the "A short" gap, relief stair wall on the south (stairs at x −22…−16)
  [-10, -9, -23, -13, 3, 'mud'], [-10, -9, -7, -2, 3, 'mud'],
  [-31.5, -22, -3, -2, 1.6, 'relief'], [-16, -11, -3, -2, 1.6, 'relief'],
  // Hall of a Hundred Columns: walls with door frames (south, west, north doors)
  [9, 17, -3, -2, 4.6, 'hall'], [21, 31.5, -3, -2, 4.6, 'hall'],
  [9, 10, -23, -15, 4.6, 'hall'], [9, 10, -11, -3, 4.6, 'hall'],
  [10, 17, -23, -22, 4.6, 'hall'], [21, 31.5, -23, -22, 4.6, 'hall'],
  // court: Tripylon block + fallen platform (breaks the mid sightline)
  [-5, 5, -18, -13, 5.2, 'tripylon'],
  [-3, 3, -4, 0, 2.4, 'platform'],
];

// columns: [x, z, height] — width 1.2; tall ones carry a double-bull capital
const APADANA_X = [-27, -23, -19, -15, -11], APADANA_Z = [-21, -17, -13, -9, -5];
const APADANA_TALL = new Set(['-27,-21', '-19,-21', '-11,-17', '-23,-9', '-27,-5', '-15,-5']);
const HALL_X = [13, 17, 21, 25, 29], HALL_Z = [-19, -15, -11, -7];
const HALL_TALL = new Set(['13,-19', '25,-19', '29,-11', '13,-7']);
export function persepolisColumns() {
  const out = [];
  const h = (x, z, lo, hi) => { const v = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1; return round(lo + v * (hi - lo)); };
  for (const x of APADANA_X) for (const z of APADANA_Z) {
    if (x === -11 && z === -9) continue; // keep "A short" open
    const tall = APADANA_TALL.has(`${x},${z}`);
    out.push({ x, z, h: tall ? 9 : h(x, z, .7, 2.6), tall, hall: 'apadana' });
  }
  for (const x of HALL_X) for (const z of HALL_Z) {
    const tall = HALL_TALL.has(`${x},${z}`);
    out.push({ x, z, h: tall ? h(x, z, 3.2, 5) : h(x, z, .55, 1.25), tall, hall: 'hundred' });
  }
  // the four columns inside the Gate of All Nations
  for (const [x, z] of [[-3, 11], [3, 11], [-3, 17], [3, 17]]) out.push({ x, z, h: 9, tall: true, hall: 'gate' });
  return out;
}

// cover props [x, z, w, d, h, tag]
const PROPS = [
  // west terrace: fallen column drums, stone blocks, a broken door frame
  [-26, 15, 3.2, 1.3, 1.3, 'drum'], [-18, 9, 1.3, 3.2, 1.3, 'drum'], [-25, 3, 2, 2, 1.6, 'ashlar'],
  [-15, 17, 2.4, 1.2, LOW_H, 'ashlar'], [-29, 8.6, 1.4, 1.4, 2.4, 'ashlar'], [-20.6, -0.2, 1.2, 1.2, 1.2, 'ashlar'],
  // east slope: rocks + drums
  [24, 13, 2.6, 2.2, 1.8, 'rock'], [16, 7, 2.2, 1.6, 1.3, 'rock'], [27, 3, 1.3, 3.2, 1.3, 'drum'],
  [15, 17, 3.2, 1.3, 1.3, 'drum'], [29, 18, 1.8, 1.8, 2.6, 'rock'], [20, 0.4, 1.4, 1.4, 1.2, 'ashlar'],
  // mid court: drum + blocks beside the Tripylon
  [-6.4, -6, 1.3, 3, 1.3, 'drum'], [6.6, -8, 1.4, 1.4, 1.6, 'ashlar'], [0, 4.4, 2.6, 1.2, LOW_H, 'ashlar'],
  // site A extras
  [-29, -13, 1.3, 1.3, 1.3, 'ashlar'], [-13, -21, 2.6, 1.2, LOW_H, 'ashlar'],
  // site B extras
  [27, -15, 1.3, 1.3, 2.2, 'ashlar'], [15, -9.2, 2.4, 1.2, LOW_H, 'ashlar'],
  // spawn shields
  [6.4, 25.6, 2.6, 1.2, 1.4, 'ashlar'], [-6.4, 25.6, 2.6, 1.2, 1.4, 'ashlar'],
  [-6, -26, 2.6, 1.2, 1.4, 'ashlar'], [6, -26, 2.6, 1.2, 1.4, 'ashlar'],
];

export function persepolisLayout() {
  return {
    walls: WALLS.map(([minX, maxX, minZ, maxZ, h, tag]) => ({ minX, maxX, minZ, maxZ, h, tag })),
    columns: persepolisColumns(),
    props: PROPS.map(([x, z, w, d, h, tag]) => ({ x, z, w, d, h, tag })),
    sites: SITES,
    // Route-balanced capture courts: east approach, Apadana passage, north-east court.
    flagSpots: [{ x: 25, z: 23 }, { x: -15, z: 1 }, { x: 25, z: -27 }],
    pickups: [
      { x: -21, z: 13, type: 'ammo' }, { x: 0, z: 6.4, type: 'health' }, { x: 21, z: 11, type: 'ammo' },
      { x: -25, z: -27, type: 'health' }, { x: 25, z: -27, type: 'ammo' },
    ],
    barrelSpots: [{ x: -29, z: 19 }, { x: 29, z: 9 }, { x: 7, z: -11 }],
    playerSpawn: { x: 0, y: 1.7, z: 28.6 },
    attackerSpawns: [{ x: 0, z: 28.6 }, { x: -5, z: 29.4 }, { x: 5, z: 29.4 }, { x: -3, z: 24.6 }, { x: 3, z: 24.6 }],
    defenderSpawns: [{ x: 0, z: -27 }, { x: -5, z: -29 }, { x: 5, z: -29 }, { x: -3, z: -24.4 }, { x: 3, z: -24.4 }],
  };
}

/** Every gameplay collider: perimeter parapet first, then walls, columns and cover. */
export function persepolisColliders(layout = persepolisLayout()) {
  const H = PERSEPOLIS_HALF, T = 1, W = PARAPET_H;
  const out = [
    box(-H - T / 2, H + T / 2, -H - T / 2, -H + T / 2, W, 0, 'rock'), box(-H - T / 2, H + T / 2, H - T / 2, H + T / 2, W, 0, 'rock'),
    box(-H - T / 2, -H + T / 2, -H - T / 2, H + T / 2, W, 0, 'rock'), box(H - T / 2, H + T / 2, -H - T / 2, H + T / 2, W, 0, 'rock'),
  ];
  for (const w of layout.walls) out.push(box(w.minX, w.maxX, w.minZ, w.maxZ, w.h, 0, w.tag));
  for (const c of layout.columns) out.push(box(c.x - .6, c.x + .6, c.z - .6, c.z + .6, c.h, 0, 'column'));
  for (const p of layout.props) out.push(box(p.x - p.w / 2, p.x + p.w / 2, p.z - p.d / 2, p.z + p.d / 2, p.h, 0, p.tag));
  return out;
}

const BY_SIZE = AREAS.slice().sort((a, b) => (a[1] - a[0]) * (a[3] - a[2]) - (b[1] - b[0]) * (b[3] - b[2]));
/** Zone name for the radar label ('' outside every area). */
export function persepolisZoneAt(x, z) {
  for (const s of Object.values(SITES)) if (Math.hypot(x - s.x, z - s.z) < s.r) return `سایت ${s.name}`;
  const a = BY_SIZE.find(([a0, a1, b0, b1]) => x >= a0 && x <= a1 && z >= b0 && z <= b1);
  return a ? a[4] : '';
}

/** Footsteps: stone inside the palaces and the court, gravel on the terrace edges and the stairway. */
export function persepolisSurfaceAt(x, z) {
  if (z > 22) return 'stone'; // Grand Stairway landing
  if (Math.abs(x) < 20 && Math.abs(z) < 20) return 'stone';
  if (z < -2 && Math.abs(x) > 9) return 'stone'; // palace floors
  return 'gravel';
}

export function persepolisHeightAt(x, z) {
  if (Math.abs(x) > PERSEPOLIS_HALF || Math.abs(z) > PERSEPOLIS_HALF) return -13;
  if (Math.abs(x) >= 13 && Math.abs(x) <= 31 && z >= -1 && z <= 21) return 0.016;
  return 0;
}
