// v1.5 "Lenj Dock" (اسکلهٔ لنج) — pure layout data (unit-tested).
//
// A Persian Gulf boatyard (Qeshm / Bandar Kong style), 60 × 60 m. The sea is
// east of the quay edge (x = 30, outside the play bounds); moored lenjes and a
// fishing boat sit in the water. Three lanes between the south (attackers)
// and north (defenders) spawns:
//  • WEST — the coral-stone village: blocky houses with wind towers (badgir),
//    tight alleys; site B is the village square by the water cistern;
//  • MID — the boatyard: an unfinished lenj on its cradle in the middle. Its
//    deck (2.5 m) is a second level reached by scaffold stairs (south-west and
//    north-east, point-symmetric), with a bulwark rail and a deck cabin; the
//    hull blocks the spawn-to-spawn line. Timber stacks and two workshop
//    sheds give low cover;
//  • EAST — the quay: the open fish market (roof on columns, stalls) is site
//    A, plus the cold store, cargo under tarps, tyres and a beached rowboat.
// Columns sit on navigation-cell centres (odd coordinates). The hull never
// overlaps another walkable level, so the 2D grid with heights covers it all.

export const LENJ_HALF = 30;
export const DECK_Y = 2.5;
export const STEP = { rise: .25, run: .5, n: 9 };
export const QUAY_X = 29.6; // quay edge (curb + bollards); the sea is beyond
// hull footprint pieces (all walkable on top at DECK_Y)
export const HULL = {
  main: { minX: -8, maxX: 6, minZ: -2.5, maxZ: 2.5 },
  bow: { minX: 6, maxX: 8, minZ: -1.35, maxZ: 1.35 },
  stern: { minX: -9.2, maxX: -8, minZ: -2, maxZ: 2 },
};
// scaffold stairs: x range + direction (+1 = steps run south from the hull, −1 = north)
export const STAIRS = [{ minX: -6, maxX: -4, dir: 1 }, { minX: 4, maxX: 6, dir: -1 }];
export const CABIN = { minX: -8, maxX: -6.2, minZ: -1.4, maxZ: 1.4, h: 2.1 };
export const MARKET = { minX: 14.4, maxX: 27.6, minZ: -17.6, maxZ: -6.4, roofY: 4.2 };
// S&D: A under the fish-market roof (quay), B in the village square (both nearer the defenders)
export const SITES = {
  A: { x: 21, z: -12, r: 4.6, name: 'A', plants: [{ x: 21, z: -12 }, { x: 21, z: -14 }, { x: 21, z: -10 }] },
  B: { x: -19, z: -16, r: 4.6, name: 'B', plants: [{ x: -19, z: -16 }, { x: -21, z: -17 }, { x: -18, z: -14 }] },
};

// houses [minX, maxX, minZ, maxZ, h] — coral-stone blocks (badgir towers on the tall ones)
export const HOUSES = [
  [-30, -24, -30, -22, 6.4], [-21, -13, -30, -25, 5], [-30, -25, -12, -5, 5.5],
  [-30, -22, -1, 5, 5], [-19, -14, -6, 1, 5.2],
  [-30, -24, 12, 20, 5.8], [-20, -13, 9, 15, 5], [-30, -20, 25, 30, 5], [-17, -11, 22, 30, 4.6],
  // quay buildings: cold store (north-east), dock office (south-east)
  [13, 19, -30, -24, 4.6], [23, 30, -30, -26, 5.2], [19, 26, 22, 30, 4.6],
];
const HOUSE_TAG = i => (i >= 9 ? (i === 11 ? 'office' : 'coldstore') : 'coral');
export const BADGIR = { s: 2.2, h: 3.4 }; // wind tower on the tall village houses (h ≥ 5.4)

// zone rectangles [minX, maxX, minZ, maxZ, name] — smallest wins
export const AREAS = [
  [-30, 30, 0, 30, 'اسکلهٔ جنوبی'],
  [-30, 30, -30, 0, 'اسکلهٔ شمالی'],
  [-30, -12, -30, 30, 'روستای ساحلی'],
  [-24, -12, -22, -8, 'میدان آب‌انبار'],
  [-12, 12, -9, 9, 'کارگاه لنج‌سازی'],
  [HULL.stern.minX, HULL.bow.maxX, HULL.main.minZ, HULL.main.maxZ, 'عرشهٔ لنج'],
  [MARKET.minX, MARKET.maxX, MARKET.minZ, MARKET.maxZ, 'بازار ماهی'],
  [24, 30, -6, 22, 'لب اسکله'],
  [-8, 8, 20, 30, 'ورودی جنوبی'],
  [-8, 8, -30, -20, 'ورودی شمالی'],
  [SITES.A.x - 4.6, SITES.A.x + 4.6, SITES.A.z - 4.6, SITES.A.z + 4.6, 'سایت A'],
  [SITES.B.x - 4.6, SITES.B.x + 4.6, SITES.B.z - 4.6, SITES.B.z + 4.6, 'سایت B'],
];

const round = v => Math.round(v * 1000) / 1000;
/** Collider. `floor` boxes are walkable on top (hull deck, scaffold steps). */
export function box(minX, maxX, minZ, maxZ, maxY, minY = 0, tag = null, floor = false) {
  const b = { minX: round(minX), maxX: round(maxX), minZ: round(minZ), maxZ: round(maxZ), minY, maxY: round(maxY) };
  if (tag) b.tag = tag;
  if (floor) b.floor = true;
  return b;
}
const inRect = (x, z, r) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;
export const onDeck = (x, z) => inRect(x, z, HULL.main) || inRect(x, z, HULL.bow) || inRect(x, z, HULL.stern);

/** Step k (0 = top, next to the hull) of a flight: its z range. */
export function stepRange(s, k) {
  const edge = s.dir > 0 ? HULL.main.maxZ : HULL.main.minZ;
  const a = edge + s.dir * STEP.run * k, b = edge + s.dir * STEP.run * (k + 1);
  return [Math.min(a, b), Math.max(a, b)];
}

/** Walkable height at (x, z), ignoring props (0 = the yard). */
export function levelAt(x, z) {
  if (onDeck(x, z)) return DECK_Y;
  for (const s of STAIRS) if (x >= s.minX && x <= s.maxX) for (let k = 0; k < STEP.n; k++) {
    const [z0, z1] = stepRange(s, k);
    if (z >= z0 && z <= z1) return DECK_Y - STEP.rise * (k + 1);
  }
  return 0;
}

// columns [x, z] (0.6 m square) — odd coordinates: fish-market roof + two workshop sheds
const MARKET_POSTS = [15, 21, 27].flatMap(x => [-17, -7].map(z => [x, z]));
const SHED_POSTS = [[-7, 11], [-1, 11], [-7, 15], [-1, 15], [1, -11], [7, -11], [1, -15], [7, -15]];
export const SHEDS = [{ minX: -7.6, maxX: -.4, minZ: 10.4, maxZ: 15.6, roofY: 3.4 }, { minX: .4, maxX: 7.6, minZ: -15.6, maxZ: -10.4, roofY: 3.4 }];
// palms [x, z] (trunk collider 0.6 m)
export const PALMS = [[11, 17], [-9, -19], [27, 9], [9, 27], [-11, 19], [27, -21]];

// props [x, z, w, d, h, tag, model?, rotY?] — models are Sketchfab GLBs (fallback: boxes)
const PROPS = [
  // boatyard: timber stacks (low cover), workbenches under the sheds
  [2, 8.6, 4, 1.4, 1.1, 'timber'], [-2, -8.6, 4, 1.4, 1.1, 'timber'],
  [-12, 3, 1.4, 3.6, 1.1, 'timber'], [12, -3, 1.4, 3.6, 1.1, 'timber'],
  [-4, 13, 3, 1, .95, 'bench'], [4, -13, 3, 1, .95, 'bench'],
  // spawn shields: cargo under tarps
  [6, 21, 2.3, 4.5, 1.1, 'cargo', 'crates-tarp', 0], [-6, -21, 2.3, 4.5, 1.1, 'cargo', 'crates-tarp', Math.PI],
  // quay: cargo, wooden boxes, tyres, the beached rowboat
  [19, 2, 2.3, 4.5, 1.1, 'cargo', 'crates-tarp', Math.PI], [17, 13, 1.8, .6, 1, 'crate', 'wooden-boxes', 0],
  [26, -3, 1.8, .6, 1, 'crate', 'wooden-boxes', Math.PI / 2], [14, 5, 1.1, 2.1, .95, 'tires', 'tires', 0],
  [25, 9, 1.7, 5.2, .95, 'boat', 'rowboat', 0], [-10, -9, 1.1, 2.1, .95, 'tires', 'tires', Math.PI / 2],
  // fish market: two stall rows, ice chests
  [17.5, -12, 1.2, 4, .9, 'stall'], [24.5, -12, 1.2, 4, .9, 'stall'], [21, -16.2, 2.2, .9, .8, 'icebox'],
  // village: the water cistern (ab-anbar) and a low wall in the square, a well
  [-13.5, -17.5, 3, 3, 2.2, 'cistern'], [-22.5, -11.2, 3, .5, 1.1, 'lowwall'], [-19, 6.5, 1.4, 1.4, .9, 'well'],
  // more village cover
  [-22, 21.5, 2.4, .5, 1.1, 'lowwall'], [-9.5, -26, 2.4, 1.4, 1.1, 'timber'],
];

export function lenjLayout() {
  const props = PROPS.map(([x, z, w, d, h, tag, model, rotY]) => ({ x, z, w, d, h, tag, model: model || null, rotY: rotY || 0, y: levelAt(x, z) }));
  const pickups = [
    { x: -1, z: 0, type: 'ammo' }, { x: 3, z: 0, type: 'health' }, // on the deck
    { x: -21, z: -3, type: 'ammo' }, { x: 21, z: 3, type: 'ammo' },
    { x: -9, z: 21, type: 'health' }, { x: 9, z: -21, type: 'health' },
    { x: 27, z: 15, type: 'ammo' }, { x: -27, z: -17, type: 'health' },
  ].map(p => ({ ...p, y: levelAt(p.x, p.z) }));
  return {
    houses: HOUSES.map(([minX, maxX, minZ, maxZ, h], i) => ({ minX, maxX, minZ, maxZ, h, tag: HOUSE_TAG(i) })),
    // badgirs stand on the street-side corner (toward the middle of the map)
    badgirs: HOUSES.filter((h, i) => i < 9 && h[4] >= 5.4).map(([minX, maxX, minZ, maxZ, h]) => ({ x: maxX - 1.6, z: (minZ + maxZ) / 2 > 0 ? minZ + 1.6 : maxZ - 1.6, y: h })),
    posts: [...MARKET_POSTS, ...SHED_POSTS].map(([x, z]) => ({ x, z })),
    palms: PALMS.map(([x, z]) => ({ x, z })),
    props,
    pickups,
    barrelSpots: [{ x: 11, z: 9 }, { x: -11, z: -13 }, { x: 23, z: 17 }],
    playerSpawn: { x: 0, y: 1.7, z: 27 },
    attackerSpawns: [{ x: 0, z: 27 }, { x: -4, z: 26.6 }, { x: 4, z: 26.6 }, { x: -2, z: 24.5 }, { x: 2, z: 24.5 }],
    defenderSpawns: [{ x: 0, z: -27 }, { x: 4, z: -26.6 }, { x: -4, z: -26.6 }, { x: 2, z: -24.5 }, { x: -2, z: -24.5 }],
  };
}

/** Every gameplay collider. Order: perimeter, houses, hull + rails + cabin, stairs, posts, roofs, palms, props. */
export function lenjColliders(layout = lenjLayout()) {
  const H = LENJ_HALF, T = 1, W = 4.2;
  const out = [
    box(-H - T / 2, QUAY_X, -H - T / 2, -H + T / 2, W, 0, 'wall'), box(-H - T / 2, QUAY_X, H - T / 2, H + T / 2, W, 0, 'wall'),
    box(-H - T / 2, -H + T / 2, -H, H, W, 0, 'wall'),
    box(QUAY_X, H + T / 2, -H, H, .9, 0, 'quay'), // quay curb + bollards (the sea beyond)
  ];
  for (const h of layout.houses) out.push(box(h.minX, h.maxX, h.minZ, h.maxZ, h.h, 0, h.tag));
  for (const b of layout.badgirs) out.push(box(b.x - BADGIR.s / 2, b.x + BADGIR.s / 2, b.z - BADGIR.s / 2, b.z + BADGIR.s / 2, b.y + BADGIR.h, b.y, 'badgir'));
  for (const k of ['main', 'bow', 'stern']) { const r = HULL[k]; out.push(box(r.minX, r.maxX, r.minZ, r.maxZ, DECK_Y, 0, 'hull', true)); }
  // bulwark rail (0.9 m above the deck), gaps where the stairs land
  const R = .25, top = DECK_Y + .9, m = HULL.main, bw = HULL.bow, st = HULL.stern;
  const rail = (a, b, c, d) => out.push(box(a, b, c, d, top, DECK_Y, 'rail'));
  rail(m.minX, STAIRS[0].minX, m.maxZ - R, m.maxZ); rail(STAIRS[0].maxX, m.maxX, m.maxZ - R, m.maxZ); // south side
  rail(m.minX, STAIRS[1].minX, m.minZ, m.minZ + R); rail(STAIRS[1].maxX, m.maxX, m.minZ, m.minZ + R); // north side
  rail(m.maxX - R, m.maxX, bw.maxZ, m.maxZ); rail(m.maxX - R, m.maxX, m.minZ, bw.minZ); // shoulders to the bow
  rail(bw.minX, bw.maxX, bw.maxZ - R, bw.maxZ); rail(bw.minX, bw.maxX, bw.minZ, bw.minZ + R); rail(bw.maxX - R, bw.maxX, bw.minZ, bw.maxZ);
  rail(m.minX, m.minX + R, st.maxZ, m.maxZ); rail(m.minX, m.minX + R, m.minZ, st.minZ); // quarters to the stern
  rail(st.minX, st.minX + R, st.minZ, st.maxZ);
  out.push(box(CABIN.minX, CABIN.maxX, CABIN.minZ, CABIN.maxZ, DECK_Y + CABIN.h, DECK_Y, 'cabin'));
  // scaffold stairs: 9 steps, 0.25 m rise, 0.5 m run
  for (const s of STAIRS) for (let k = 0; k < STEP.n; k++) { const [z0, z1] = stepRange(s, k); out.push(box(s.minX, s.maxX, z0, z1, DECK_Y - STEP.rise * (k + 1), 0, 'scaffold', true)); }
  for (const p of layout.posts) out.push(box(p.x - .3, p.x + .3, p.z - .3, p.z + .3, 4, 0, 'post'));
  out.push(box(MARKET.minX, MARKET.maxX, MARKET.minZ, MARKET.maxZ, MARKET.roofY + .3, MARKET.roofY, 'roof'));
  for (const s of SHEDS) out.push(box(s.minX, s.maxX, s.minZ, s.maxZ, s.roofY + .25, s.roofY, 'roof'));
  for (const p of layout.palms) out.push(box(p.x - .3, p.x + .3, p.z - .3, p.z + .3, 6, 0, 'palm'));
  for (const p of layout.props) {
    const swap = Math.abs(Math.sin(p.rotY)) > .7, w = swap ? p.d : p.w, d = swap ? p.w : p.d;
    out.push(box(p.x - w / 2, p.x + w / 2, p.z - d / 2, p.z + d / 2, p.y + p.h, p.y, p.tag));
  }
  return out;
}

const BY_SIZE = AREAS.slice().sort((a, b) => (a[1] - a[0]) * (a[3] - a[2]) - (b[1] - b[0]) * (b[3] - b[2]));
/** Zone name for the radar label. */
export function lenjZoneAt(x, z) {
  if (levelAt(x, z) > 0 && !onDeck(x, z)) return 'داربست لنج';
  const a = BY_SIZE.find(([a0, a1, b0, b1]) => x >= a0 && x <= a1 && z >= b0 && z <= b1);
  return a ? a[4] : '';
}

/** Footsteps: wood on the deck / scaffold, stone in the village and on the quay, sand in the boatyard. */
export function lenjSurfaceAt(x, z) {
  if (levelAt(x, z) > 0) return 'wood';
  if (x < -12 || x > 13) return 'stone';
  return 'gravel';
}
