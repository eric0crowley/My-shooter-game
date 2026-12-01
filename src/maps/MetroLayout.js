// v1.5 "Tehran Metro" (مترو تهران) — pure layout data (unit-tested).
//
// The first two-level map. An underground station, 44 × 64 m:
//  • UPPER level (y 3.5): the south and north ticket halls (spawns) with
//    turnstile banks, ticket booths and pillars. Each hall has a front wall
//    with three doorways onto stairs (0.25 m steps) down to the platforms;
//  • LOWER level: the platform hall — two side platforms and a centre island
//    (y 1.0) with the two track beds between them (y 0). A train stands on the
//    east track (cover / lane divider); a maintenance cart on the west track;
//  • five parallel lanes (west platform, west track, island, east track,
//    east platform), crossed anywhere by dropping onto the tracks (bots climb
//    the 1 m platform edge, players jump it or use the service steps);
//  • a signage beam across the middle of the hall (above head height) breaks
//    the long sightline between the two ticket halls.
// Levels never overlap in plan (no walkable area under another), so the 2D
// navigation grid with per-cell heights covers the whole station. Columns sit
// on navigation-cell centres (odd coordinates).

export const METRO_HALF = 32;
export const HALL_X = 22; // inner side walls at x = ±22
export const CONC_Y = 3.5; // ticket-hall floor
export const PLAT_Y = 1.0; // platform floor
export const CEIL_Y = 8.4;
export const HALL_Z = 18; // ticket halls beyond |z| = 18
export const STEP = { rise: 0.25, run: 0.5 };
export const TRACKS = [[-11, -5], [5, 11]]; // track beds [minX, maxX]
export const PLATFORMS = [[-HALL_X, -11], [-5, 5], [11, HALL_X]];
export const STAIRS_X = [[-HALL_X, -16], [-2.5, 2.5], [16, HALL_X]]; // the side flights run along the walls
export const TRAIN = { minX: 6.4, maxX: 9.6, minZ: -13, maxZ: 7, h: 3.7 };
export const SIGN_BEAM = { minZ: -0.4, maxZ: 0.4, minY: 4.6, maxY: 6.4 };
// S&D: A on the west platform (lower level), B in the north ticket hall (upper level, at the top of the east stairs)
export const SITES = {
  A: { x: -17, y: PLAT_Y, z: -9, r: 4.6, name: 'A', plants: [{ x: -17, z: -9 }, { x: -15, z: -11 }, { x: -19, z: -9 }] },
  B: { x: 15, y: CONC_Y, z: -24, r: 4.6, name: 'B', plants: [{ x: 15, z: -23 }, { x: 13, z: -25 }, { x: 17, z: -23 }] },
};

// zone rectangles [minX, maxX, minZ, maxZ, name] — smallest wins
export const AREAS = [
  [-HALL_X, HALL_X, HALL_Z, 32, 'سالن ورودی جنوبی'],
  [-HALL_X, HALL_X, -32, -HALL_Z, 'سالن ورودی شمالی'],
  [-HALL_X, -11, -HALL_Z, HALL_Z, 'سکوی غربی'],
  [11, HALL_X, -HALL_Z, HALL_Z, 'سکوی شرقی'],
  [-5, 5, -HALL_Z, HALL_Z, 'سکوی میانی'],
  [-11, -5, -HALL_Z, HALL_Z, 'ریل غربی'],
  [5, 11, -HALL_Z, HALL_Z, 'ریل شرقی'],
  [TRAIN.minX - .6, TRAIN.maxX + .6, TRAIN.minZ, TRAIN.maxZ, 'کنار قطار'],
  [-6, 6, 19, 24, 'گیت‌های جنوبی'],
  [-6, 6, -24, -19, 'گیت‌های شمالی'],
  [SITES.A.x - 4.6, SITES.A.x + 4.6, SITES.A.z - 4.6, SITES.A.z + 4.6, 'سایت A'],
  [SITES.B.x - 4.6, SITES.B.x + 4.6, SITES.B.z - 4.6, SITES.B.z + 4.6, 'سایت B'],
];

const round = v => Math.round(v * 1000) / 1000;
/** Collider. `floor` boxes are walkable on top (stairs, platforms, the ticket halls). */
export function box(minX, maxX, minZ, maxZ, maxY, minY = 0, tag = null, floor = false) {
  const b = { minX: round(minX), maxX: round(maxX), minZ: round(minZ), maxZ: round(maxZ), minY, maxY: round(maxY) };
  if (tag) b.tag = tag;
  if (floor) b.floor = true;
  return b;
}

/** Floor height of the station at (x, z), ignoring props (0 = track bed). */
export function levelAt(x, z) {
  if (Math.abs(z) >= HALL_Z) return CONC_Y;
  const az = Math.abs(z);
  for (const [a, b] of STAIRS_X) if (x >= a && x <= b && az > HALL_Z - STEP.run * 9) {
    const k = Math.floor((HALL_Z - az) / STEP.run); // 0 at the top
    return Math.max(PLAT_Y, CONC_Y - STEP.rise * (k + 1));
  }
  for (const [a, b] of PLATFORMS) if (x >= a && x <= b) return PLAT_Y;
  return 0;
}

// pillars [x, z] (1 × 1, floor to ceiling) — odd coordinates
const PILLARS = [
  ...[-19, -13, 13, 19].flatMap(x => [-11, -3, 3, 11].map(z => [x, z])),
  [-3, -11], [3, -11], [-3, 11], [3, 11],
  [-11, 25], [11, 25], [-11, -25], [11, -25],
  [-19, 27], [19, 27], [-19, -27], [19, -27],
];

// props [x, z, w, d, h (above the floor), tag] — the floor is found with levelAt
const PROPS_SOUTH = [
  // turnstile banks across the ticket hall (wide gaps in the middle and along both walls, toward the stairs)
  [-13, 21, 3, .7, 1.1, 'turnstile'], [-6.5, 21, 4, .7, 1.1, 'turnstile'], [6.5, 21, 4, .7, 1.1, 'turnstile'], [13, 21, 3, .7, 1.1, 'turnstile'],
  // ticket booths + benches + bins
  [-16, 29.4, 5, 2.6, 2.6, 'booth'], [16, 29.4, 5, 2.6, 2.6, 'booth'],
  [-6, 24.6, 2.4, .7, .55, 'bench'], [6, 24.6, 2.4, .7, .55, 'bench'],
];
const PROPS_HALL = [
  // west platform: vending machines against the wall, benches, bins
  [-21.2, 7, .9, 1.6, 2, 'vending'], [-21.2, -7, .9, 1.6, 2, 'vending'],
  [-16, 5, .7, 2.6, .55, 'bench'], [-21.4, -14, .7, 2.6, .55, 'bench'],
  [-12.4, 0, .7, .7, 1, 'bin'],
  // east platform
  [21.2, 7, .9, 1.6, 2, 'vending'], [21.2, -7, .9, 1.6, 2, 'vending'],
  [16, 5, .7, 2.6, .55, 'bench'], [16, -7, .7, 2.6, .55, 'bench'],
  [12.4, 0, .7, .7, 1, 'bin'],
  // island: newspaper kiosk in the middle, benches
  [0, 0, 2.6, 3.4, 2.4, 'kiosk'], [0, -6, .7, 2.6, .55, 'bench'], [0, 6, .7, 2.6, .55, 'bench'],
  // west track: maintenance cart + buffer stops at both ends; east track: buffers
  [-8, 6, 2.4, 3.4, 1.4, 'mcart'],
  [-8, 17.2, 3.4, .8, 1.2, 'buffer'], [-8, -17.2, 3.4, .8, 1.2, 'buffer'], [8, 17.2, 3.4, .8, 1.2, 'buffer'], [8, -17.2, 3.4, .8, 1.2, 'buffer'],
];
const mirror = list => list.map(([x, z, w, d, h, tag]) => [-x, -z, w, d, h, tag]);

/** Service steps (0.5 m) at the platform edges: players climb out of the track bed without jumping. */
const SERVICE_STEPS = [
  [-11.8, -11, -1, 1], [-5.8, -5, -1, 1], [5, 5.8, 10, 12], [10.2, 11, 10, 12],
  [-11.8, -11, 12, 14], [-5.8, -5, -14, -12], [5, 5.8, -16, -14], [10.2, 11, -16, -14],
];

export function metroLayout() {
  const props = [...PROPS_SOUTH, ...mirror(PROPS_SOUTH), ...PROPS_HALL]
    .map(([x, z, w, d, h, tag]) => ({ x, z, w, d, h, tag, y: levelAt(x, z) }));
  const pickups = [
    { x: -17, z: 1, type: 'ammo' }, { x: 17, z: -1, type: 'ammo' }, { x: 0, z: 9, type: 'health' }, { x: 0, z: -9, type: 'health' },
    { x: -8, z: -9, type: 'health' }, { x: 8, z: 9, type: 'ammo' },
    { x: -6, z: 28.6, type: 'ammo' }, { x: 6, z: -28.6, type: 'ammo' },
  ].map(p => ({ ...p, y: levelAt(p.x, p.z) }));
  return {
    pillars: PILLARS.map(([x, z]) => ({ x, z })),
    props,
    pickups,
    barrelSpots: [{ x: -8, z: -14.6 }, { x: 8, z: 14.6 }],
    playerSpawn: { x: 0, y: CONC_Y + 1.7, z: 28.6 },
    attackerSpawns: [{ x: 0, z: 28.6 }, { x: -5, z: 29.4 }, { x: 5, z: 29.4 }, { x: -3, z: 25.4 }, { x: 3, z: 25.4 }],
    defenderSpawns: [{ x: 0, z: -28.6 }, { x: 5, z: -29.4 }, { x: -5, z: -29.4 }, { x: 3, z: -25.4 }, { x: -3, z: -25.4 }],
  };
}

/** Every gameplay collider. Order: perimeter, ticket halls, platforms, stairs, walls, train, pillars, props. */
export function metroColliders(layout = metroLayout()) {
  const H = METRO_HALF, T = 1, W = CEIL_Y + .6;
  const out = [
    box(-H - T / 2, H + T / 2, -H - T / 2, -H + T / 2, W, 0, 'wall'), box(-H - T / 2, H + T / 2, H - T / 2, H + T / 2, W, 0, 'wall'),
    box(-H - T / 2, -HALL_X, -H, H, W, 0, 'wall'), box(HALL_X, H + T / 2, -H, H, W, 0, 'wall'),
  ];
  // ticket halls: solid floors from the track bed up to 3.5 m
  out.push(box(-HALL_X, HALL_X, HALL_Z, H, CONC_Y, 0, 'concourse', true));
  out.push(box(-HALL_X, HALL_X, -H, -HALL_Z, CONC_Y, 0, 'concourse', true));
  // platforms
  for (const [a, b] of PLATFORMS) out.push(box(a, b, -HALL_Z, HALL_Z, PLAT_Y, 0, 'platform', true));
  // stairs: 9 steps per flight, 0.25 m rise, 0.5 m run, top step 3.25
  for (const s of [1, -1]) for (const [a, b] of STAIRS_X) for (let k = 0; k < 9; k++) {
    const z0 = HALL_Z - STEP.run * (k + 1), z1 = HALL_Z - STEP.run * k;
    out.push(box(a, b, s > 0 ? z0 : -z1, s > 0 ? z1 : -z0, CONC_Y - STEP.rise * (k + 1), 0, 'step', true));
  }
  for (const [a, b, z0, z1] of SERVICE_STEPS) out.push(box(a, b, z0, z1, .5, 0, 'step', true));
  // ticket-hall front walls (above the hall level) with a doorway at each stair
  for (const s of [1, -1]) {
    const z0 = s > 0 ? HALL_Z : -HALL_Z - .4, z1 = s > 0 ? HALL_Z + .4 : -HALL_Z;
    let x = -HALL_X;
    for (const [a, b] of STAIRS_X) { if (a > x) out.push(box(x, a, z0, z1, CEIL_Y, CONC_Y, 'front')); x = b; }
    if (x < HALL_X) out.push(box(x, HALL_X, z0, z1, CEIL_Y, CONC_Y, 'front'));
  }
  // signage beam over the middle of the hall
  out.push(box(-HALL_X, HALL_X, SIGN_BEAM.minZ, SIGN_BEAM.maxZ, SIGN_BEAM.maxY, SIGN_BEAM.minY, 'sign'));
  out.push(box(TRAIN.minX, TRAIN.maxX, TRAIN.minZ, TRAIN.maxZ, TRAIN.h, 0, 'train'));
  for (const p of layout.pillars) { const y = levelAt(p.x, p.z); out.push(box(p.x - .5, p.x + .5, p.z - .5, p.z + .5, CEIL_Y, y, 'pillar')); }
  for (const p of layout.props) out.push(box(p.x - p.w / 2, p.x + p.w / 2, p.z - p.d / 2, p.z + p.d / 2, p.y + p.h, p.y, p.tag));
  return out;
}

const BY_SIZE = AREAS.slice().sort((a, b) => (a[1] - a[0]) * (a[3] - a[2]) - (b[1] - b[0]) * (b[3] - b[2]));
/** Zone name for the radar label. */
export function metroZoneAt(x, z) {
  if (Math.abs(z) < HALL_Z && Math.abs(z) > HALL_Z - STEP.run * 9 && STAIRS_X.some(([a, b]) => x >= a && x <= b)) return 'پله‌ها';
  const a = BY_SIZE.find(([a0, a1, b0, b1]) => x >= a0 && x <= a1 && z >= b0 && z <= b1);
  return a ? a[4] : '';
}

/** Footsteps: ballast on the track beds, stone tiles everywhere else. */
export function metroSurfaceAt(x, z) {
  if (Math.abs(z) < HALL_Z && TRACKS.some(([a, b]) => x > a && x < b)) return 'gravel';
  return 'stone';
}
