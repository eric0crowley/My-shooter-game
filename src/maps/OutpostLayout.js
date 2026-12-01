// v1.6.1 "Desert Outpost" (پاسگاه کویر) — pure layout data (unit-tested).
//
// An abandoned compound in the Lut desert, 60 × 60 m, built from real
// Sketchfab models (YadroGames desert packs + Fevzi Beydili's hangars, CC BY —
// see public/third-party/sketchfab/NOTICE.md). Every piece below has the exact
// footprint of its model (measured by tools/sketchfab-extract.mjs), so the
// colliders match what the player sees.
//
// The plan is point-symmetric about the centre (x, z) → (−x, −z), attackers in
// the south (z = +27), defenders in the north (z = −27):
//  • MID — the old general store (corrugated roof, porch) blocks the spawn
//    line; two container cabins flank it and split the middle into lanes;
//  • two-storey shanty houses (NW / SE) and rusty Quonset hangars (NE / SW)
//    hold the corners; between them a courtyard on each side (west: site B);
//  • the north-east yard between the store and the hangar is site A;
//  • north and south: concrete-and-barbed-wire compound fences behind the
//    spawns; west and east: the compound backs onto sandstone cliffs.

export const OUTPOST_HALF = 30;
const round = v => Math.round(v * 1000) / 1000;

/** Collider; `tag` drives impact sounds (Materials.js). */
export function box(minX, maxX, minZ, maxZ, maxY, minY = 0, tag = null) {
  const b = { minX: round(minX), maxX: round(maxX), minZ: round(minZ), maxZ: round(maxZ), minY, maxY: round(maxY) };
  if (tag) b.tag = tag;
  return b;
}

// Model footprints in model space (metres, bottom-centre pivot after extraction).
// `solid` is the blocking part (a porch / balcony on posts stays walkable).
export const MODELS = {
  shop: { file: 'desert/shop.glb', solid: { minX: -5.98, maxX: 4.02, minZ: -2.09, maxZ: 4.91 }, h: 4.9, tag: 'shack' },
  shanty: { file: 'desert/shanty.glb', solid: { minX: -2.7, maxX: 4.45, minZ: -7.15, maxZ: 7.4 }, h: 7.1, tag: 'shanty' },
  hangar: { file: 'desert/hangar.glb', solid: { minX: -7.55, maxX: 7.55, minZ: -4.47, maxZ: 4.47 }, h: 4.7, tag: 'hangar' },
  shed: { file: 'desert/cabin.glb', solid: { minX: -4.29, maxX: 4.29, minZ: -2, maxZ: 2 }, h: 3.4, tag: 'shed' },
  jersey: { file: 'desert/jersey.glb', solid: { minX: -.3, maxX: .3, minZ: -1, maxZ: 1 }, h: 1.08, tag: 'jersey' },
  block: { file: 'desert/block.glb', solid: { minX: -.4, maxX: .4, minZ: -1.5, maxZ: 1.5 }, h: .94, tag: 'cblock' },
  block2: { file: 'desert/block2.glb', solid: { minX: -.4, maxX: .4, minZ: -1.5, maxZ: 1.5 }, h: 1.73, tag: 'cblock' },
  blockstack: { file: 'desert/blockstack.glb', solid: { minX: -2.17, maxX: 2.17, minZ: -2.1, maxZ: 2.1 }, h: 3.05, tag: 'cblock' },
  twall: { file: 'desert/twall.glb', solid: { minX: -.2, maxX: .2, minZ: -2.13, maxZ: 2.13 }, h: 3.07, tag: 'twall' },
  lowwall: { file: 'desert/lowwall.glb', solid: { minX: -.2, maxX: .2, minZ: -2.63, maxZ: 2.63 }, h: 1.07, tag: 'cwall' },
  rockS: { file: 'desert/rock-s.glb', solid: { minX: -1.2, maxX: 1.2, minZ: -1.3, maxZ: 1.3 }, h: 1.87, tag: 'rock' },
  rockT: { file: 'desert/rock-t.glb', solid: { minX: -1.15, maxX: 1.15, minZ: -1.2, maxZ: 1.2 }, h: 3.05, tag: 'rock' },
  tires: { file: 'tires.glb', fit: ['z', 2.1], solid: { minX: -.55, maxX: .55, minZ: -1.05, maxZ: 1.05 }, h: .95, tag: 'tires' },
  crates: { file: 'wooden-boxes.glb', fit: ['x', 1.8], solid: { minX: -.9, maxX: .9, minZ: -.3, maxZ: .3 }, h: 1, tag: 'crate' },
  cargo: { file: 'crates-tarp.glb', fit: ['z', 4.5], solid: { minX: -1.15, maxX: 1.15, minZ: -2.25, maxZ: 2.25 }, h: 1.1, tag: 'cargo' },
};

// S&D sites (both nearer the defenders): A in the north-east yard, B in the west courtyard
export const SITES = {
  A: { x: 9, z: -12, r: 4.4, name: 'A', plants: [{ x: 9, z: -12 }, { x: 7, z: -13 }, { x: 11, z: -11 }] },
  B: { x: -21, z: -1, r: 4.4, name: 'B', plants: [{ x: -21, z: -1 }, { x: -19, z: -2 }, { x: -22, z: -3 }] },
};

const Q = Math.PI / 2;
// One half of the compound [model, x, z, rotY]; the other half is its point mirror.
const HALF_PLACEMENTS = [
  ['shanty', -19, -14, Math.PI], // NW, balcony toward the middle
  ['hangar', 19, -13, Q], // NE, doors north / south
  ['shed', 0, -20, 0], // defender spawn shield
  ['shed', -10, -8, Q], // west of the store
  // site A (north-east yard): stacked blocks, a barrier line, tyres
  ['blockstack', 10.5, -17.5, 0], ['block2', 6.2, -9, Q], ['jersey', 12.4, -10.5, 0], ['tires', 5.6, -15.2, 0],
  // west courtyard (site B): T-walls, a barrier, a rock, cargo
  ['twall', -26.2, -3.5, 0], ['jersey', -16.8, 1.5, Q], ['rockS', -24.6, 2.2, 0], ['cargo', -16, -4.2, Q],
  // north lanes: low walls and rocks along the cliffs, crates by the store porch
  ['lowwall', -26.8, -14, 0], ['rockT', 27, -24.5, 0], ['crates', 6.3, -5.2, 0], ['block', -6.8, -16, Q],
  ['twall', 2.5, -12.5, Q], ['rockS', -12.8, -23.5, 0],
];
const mirror = ([m, x, z, r]) => [m, -x, -z, r + Math.PI];
export const PLACEMENTS = [...HALF_PLACEMENTS, ...HALF_PLACEMENTS.map(mirror)];
// the store sits alone in the middle (its walls centred on the origin)
/** Domination flags: the store fills the centre, so B sits in the west lane (equal walk from both spawns ±1 m). */
export const FLAG_SPOTS = [{ x: 3, z: 11 }, { x: -11, z: -1 }, { x: -3, z: -11 }];
export const SHOP = { x: .98, z: -1.41, rotY: 0 };

// zone rectangles [minX, maxX, minZ, maxZ, name] — smallest wins
export const AREAS = [
  [-30, 30, 0, 30, 'محوطهٔ جنوبی'],
  [-30, 30, -30, 0, 'محوطهٔ شمالی'],
  [-6, 7.5, -6, 6, 'فروشگاه متروکه'],
  [-24, -14, -22, -6, 'کلبهٔ دوطبقه'], [14, 24, 6, 22, 'کلبهٔ دوطبقه'],
  [14, 24, -21, -5, 'آشیانه'], [-24, -14, 5, 21, 'آشیانه'],
  [-30, -14, -6, 5, 'حیاط غربی'], [14, 30, -5, 6, 'حیاط شرقی'],
  [-8, 8, 22, 30, 'ورودی جنوبی'], [-8, 8, -30, -22, 'ورودی شمالی'],
  [SITES.A.x - 4.4, SITES.A.x + 4.4, SITES.A.z - 4.4, SITES.A.z + 4.4, 'سایت A'],
  [SITES.B.x - 4.4, SITES.B.x + 4.4, SITES.B.z - 4.4, SITES.B.z + 4.4, 'سایت B'],
];

/** World-space blocking box of a model placed at (x, z, rotY) — rotY in quarter turns. */
export function footprint(model, x, z, rotY = 0) {
  const s = MODELS[model].solid, k = ((Math.round(rotY / Q) % 4) + 4) % 4;
  const c = [[s.minX, s.minZ], [s.maxX, s.maxZ]].map(([a, b]) => {
    // rotation about Y by k quarter turns: (x, z) → (x cos + z sin, −x sin + z cos)
    if (k === 1) return [b, -a]; if (k === 2) return [-a, -b]; if (k === 3) return [-b, a]; return [a, b];
  });
  return { minX: x + Math.min(c[0][0], c[1][0]), maxX: x + Math.max(c[0][0], c[1][0]), minZ: z + Math.min(c[0][1], c[1][1]), maxZ: z + Math.max(c[0][1], c[1][1]) };
}

export function outpostLayout() {
  const pieces = [{ model: 'shop', ...SHOP }, ...PLACEMENTS.map(([model, x, z, rotY]) => ({ model, x, z, rotY }))]
    .map(p => ({ ...p, ...footprint(p.model, p.x, p.z, p.rotY), h: MODELS[p.model].h, tag: MODELS[p.model].tag }));
  const pickups = [
    { x: -3, z: 6.5, type: 'ammo' }, { x: 3, z: -6.5, type: 'ammo' }, // store porch / back
    { x: -12, z: 3, type: 'health' }, { x: 12, z: -3, type: 'health' },
    { x: 27, z: -1, type: 'ammo' }, { x: -27, z: 1, type: 'ammo' },
    { x: -9, z: 24, type: 'health' }, { x: 9, z: -24, type: 'health' },
  ].map(p => ({ ...p, y: 0 }));
  return {
    pieces,
    pickups,
    barrelSpots: [{ x: -3, z: 14.5 }, { x: 3, z: -14.5 }, { x: 26, z: 9 }, { x: -26, z: -9 }],
    playerSpawn: { x: 0, y: 1.7, z: 27 },
    attackerSpawns: [{ x: 0, z: 26.5 }, { x: -4, z: 26 }, { x: 4, z: 26 }, { x: -7, z: 24.5 }, { x: 7, z: 24.5 }],
    defenderSpawns: [{ x: 0, z: -26.5 }, { x: 4, z: -26 }, { x: -4, z: -26 }, { x: 7, z: -24.5 }, { x: -7, z: -24.5 }],
  };
}

export const FENCE_H = 2.33;
/** Every gameplay collider. Order: perimeter (fences N/S, cliff walls W/E), then the pieces. */
export function outpostColliders(layout = outpostLayout()) {
  const H = OUTPOST_HALF, T = 1;
  const out = [
    box(-H - T / 2, H + T / 2, -H - T / 2, -H + T / 2, FENCE_H, 0, 'cfence'), box(-H - T / 2, H + T / 2, H - T / 2, H + T / 2, FENCE_H, 0, 'cfence'),
    box(-H - T / 2, -H + T / 2, -H, H, 6, 0, 'rock'), box(H - T / 2, H + T / 2, -H, H, 6, 0, 'rock'),
  ];
  for (const p of layout.pieces) out.push(box(p.minX, p.maxX, p.minZ, p.maxZ, p.h, 0, p.tag));
  return out;
}

const BY_SIZE = AREAS.slice().sort((a, b) => (a[1] - a[0]) * (a[3] - a[2]) - (b[1] - b[0]) * (b[3] - b[2]));
/** Zone name for the radar label. */
export function outpostZoneAt(x, z) {
  const a = BY_SIZE.find(([a0, a1, b0, b1]) => x >= a0 && x <= a1 && z >= b0 && z <= b1);
  return a ? a[4] : '';
}

/** Footsteps: boards on the store porch, gravel (packed sand) everywhere else. */
export function outpostSurfaceAt(x, z) {
  const s = footprint('shop', SHOP.x, SHOP.z, SHOP.rotY);
  if (x >= s.minX - .2 && x <= s.maxX + 2.2 && z >= s.minZ - 2 && z <= s.maxZ) return 'wood';
  return 'gravel';
}
