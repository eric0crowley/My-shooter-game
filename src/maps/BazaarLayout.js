// v1.3 "Tehran Bazaar" (بازار تهران) — pure layout data (unit-tested).
//
// Map lessons (roadmap §4): Dust II (three lanes, simple + balanced), Mirage
// (middle control, several entries), Zula "Tahran" (Iranian setting). Built for
// Search & Destroy: attackers spawn south in a caravanserai yard, defenders in a
// merchants' house in the north.
//  • LONG (west): a wide open street (sniper/rifle) into the square = site A;
//  • MID: a narrow alley to the "hoz" courtyard with a saqqakhaneh kiosk that
//    breaks the spawn-to-spawn sightline; it links to A ("A short") and to the
//    timcheh ("در تیمچه"), and north to the defender spawn;
//  • B (east): the covered bazaar — a 4 m vaulted corridor with stalls (close
//    quarters) into the domed timcheh hall = site B;
//  • two rotation links in the south (گذر جنوبی, دالان);
//  • site A is open (easy to take, hard to hold), site B closed (the reverse).
// The walkable areas below are the source of truth: every other cell inside
// the walls is a building (greedy-merged into a few large blocks).

export const BAZAAR_HALF = 32;
export const BAZAAR_WALL_H = 6.5;
export const LOW_H = 1.15;

// walkable rectangles [minX, maxX, minZ, maxZ, zone] — zone = name shown under the radar
export const AREAS = [
  [-10, 10, 22, 31, 'کاروانسرا'],
  [-18, -10, 22, 28, 'خروجی لانگ'],
  [-26, -18, -6, 28, 'خیابان بلند (لانگ)'],
  [-28, -10, -24, -6, 'میدان — سایت A'],
  [-2, 2, -2, 22, 'کوچهٔ وسط'],
  [-8, 8, -12, -2, 'حیاط حوض'],
  [-10, -8, -10, -6, 'A کوتاه'],
  [-6, -2, -22, -12, 'کوچهٔ شمالی'],
  [-8, 8, -31, -22, 'خانهٔ تجار'],
  [-14, -8, -28, -22, 'گذر A'],
  [8, 14, -28, -18, 'گذر B'],
  [10, 16, 22, 28, 'سردر بازار'],
  [16, 20, -6, 28, 'بازار سرپوشیده'],
  [12, 28, -20, -4, 'تیمچه — سایت B'],
  [8, 12, -9, -5, 'در تیمچه'],
  [-18, -2, 12, 16, 'گذر جنوبی'],
  [2, 16, 6, 10, 'دالان'],
];

export const SITES = {
  // the centre holds the fountain / the merchant platform; bots plant at the open spots
  A: { x: -20, z: -16, r: 4.6, name: 'A', plants: [{ x: -23, z: -16 }, { x: -20, z: -19 }, { x: -17, z: -16 }] },
  B: { x: 20, z: -12, r: 4.6, name: 'B', plants: [{ x: 17, z: -12 }, { x: 20, z: -15 }, { x: 23, z: -12 }] },
};

const round = v => Math.round(v * 1000) / 1000;
export function box(minX, maxX, minZ, maxZ, h, minY = 0, tag = null) {
  const b = { minX: round(minX), maxX: round(maxX), minZ: round(minZ), maxZ: round(maxZ), minY, maxY: h };
  if (tag) b.tag = tag;
  return b;
}
const inArea = (x, z) => AREAS.some(([a, b, c, d]) => x > a && x < b && z > c && z < d);

/** Building blocks = everything inside the walls that is not walkable, merged into rectangles. */
export function bazaarBlocks() {
  const H = BAZAAR_HALF - 1; // inner edge of the 1 m perimeter wall band (blocks touch it)
  const N = 2 * H; const solid = [];
  for (let j = 0; j < N; j++) { const row = []; for (let i = 0; i < N; i++) row.push(!inArea(-H + i + .5, -H + j + .5)); solid.push(row); }
  // greedy: horizontal runs, extended downwards while the same run stays solid
  const used = solid.map(r => r.map(() => false)); const out = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    if (!solid[j][i] || used[j][i]) continue;
    let w = 0; while (i + w < N && solid[j][i + w] && !used[j][i + w]) w++;
    let h = 1;
    while (j + h < N) { let ok = true; for (let k = 0; k < w; k++) if (!solid[j + h][i + k] || used[j + h][i + k]) { ok = false; break; } if (!ok) break; h++; }
    for (let y = 0; y < h; y++) for (let k = 0; k < w; k++) used[j + y][i + k] = true;
    const minX = -H + i, minZ = -H + j;
    // deterministic roof height per block (5.2 … 7.6 m)
    const hash = Math.abs(Math.sin(minX * 12.9898 + minZ * 78.233) * 43758.5453) % 1;
    out.push(box(minX, minX + w, minZ, minZ + h, round(5.2 + Math.floor(hash * 4) * .8), 0, 'block'));
  }
  return out;
}

// cover props [x, z, w, d, h, tag]
const PROPS = [
  // long street: parked Nissan pickup, newspaper kiosk, planters, electricity box
  [-23.6, 18.6, 2, 4.6, 2.1, 'truck'],
  [-20.2, 6.4, 1.6, 1.6, 2.4, 'kiosk'],
  [-24.6, -1.6, 2.2, .7, LOW_H, 'planter'],
  [-19.4, 12.6, .7, 2.2, LOW_H, 'planter'],
  [-25.2, 26.2, 1.1, .7, 1.6, 'elec'],
  // square A (site): fountain basin, carts, crates, low wall
  [-20, -16, 2.6, 2.6, .75, 'basin'],
  [-15, -10.4, 2.4, 1.2, LOW_H, 'cart'],
  [-25.2, -20.6, 1.3, 1.3, 1.3, 'crate'], [-23.9, -20.6, 1.3, 1.3, 2.6, 'crate'],
  [-13.4, -19.6, 3, .6, LOW_H, 'lowwall'],
  [-26.2, -9.6, .6, 2.6, LOW_H, 'lowwall'],
  // mid: saqqakhaneh kiosk (full cover, breaks spawn sightline), barrels, pool rim
  [-1.6, -6.6, 5.2, 2.2, 3, 'saqqa'],
  [4.6, -9.8, 2.4, 1.6, .6, 'pool'],
  [1.1, 12.4, .8, .8, 1.1, 'barrel'], [-1.2, 4.8, .8, .8, 1.1, 'barrel'],
  [-4.4, -17.4, 1.2, 1.2, 1.2, 'crate'],
  // covered bazaar: stall goods (sacks / carpet piles), staggered
  [16.6, 20.4, 1.1, 2.2, LOW_H, 'sacks'],
  [19.4, 13.2, 1.1, 2.2, LOW_H, 'carpets'],
  [16.6, 5.4, 1.1, 2.2, LOW_H, 'sacks'],
  [19.4, -1.4, 1.1, 2.2, LOW_H, 'carpets'],
  // timcheh B (site): stone platform, four columns, crates, carpet piles
  [20, -12, 3.2, 2.2, LOW_H, 'platform'],
  [15.6, -16.4, .9, .9, 6, 'column'], [24.4, -16.4, .9, .9, 6, 'column'], [15.6, -7.6, .9, .9, 6, 'column'], [24.4, -7.6, .9, .9, 6, 'column'],
  [26.4, -18.4, 1.3, 1.3, 2.6, 'crate'], [13.7, -5.4, 1.3, 1.3, 1.3, 'crate'],
  [25.6, -6, 2.2, 1.1, LOW_H, 'carpets'],
  // spawns: shields
  [5.6, 25.4, 2.4, 1.2, 1.4, 'cart'], [-5.6, -25.8, 2.4, 1.2, LOW_H, 'cart'],
  // dalan + south link
  [9.4, 8.6, 1.3, 1.3, 1.3, 'crate'], [-10.4, 13.4, .8, .8, 1.1, 'barrel'],
];

export function bazaarLayout() {
  const props = PROPS.map(([x, z, w, d, h, tag]) => ({ x, z, w, d, h, tag }));
  return {
    blocks: bazaarBlocks(),
    props,
    sites: SITES,
    pickups: [
      { x: -21.4, z: 9.4, type: 'ammo' }, { x: 4.6, z: -3.8, type: 'health' },
      { x: 18.4, z: 9.4, type: 'ammo' }, { x: -12, z: -26, type: 'health' }, { x: 11, z: -26, type: 'ammo' },
    ],
    barrelSpots: [{ x: -16.6, z: 26.4 }, { x: 26.4, z: -14.6 }, { x: -9.2, z: -8.6 }],
    playerSpawn: { x: 0, y: 1.7, z: 28.6 },
    attackerSpawns: [{ x: 0, z: 28.6 }, { x: -6, z: 27 }, { x: 6, z: 29.4 }, { x: -3, z: 24.4 }, { x: 3, z: 24.4 }],
    defenderSpawns: [{ x: 0, z: -27 }, { x: -5, z: -29 }, { x: 5, z: -29 }, { x: -3, z: -24.4 }, { x: 5, z: -24.4 }],
  };
}

/** Every gameplay collider: perimeter walls first, then blocks and cover. */
export function bazaarColliders(layout = bazaarLayout()) {
  const H = BAZAAR_HALF, T = 1, W = BAZAAR_WALL_H;
  const out = [
    box(-H - T / 2, H + T / 2, -H - T / 2, -H + T / 2, W, 0, 'brick'), box(-H - T / 2, H + T / 2, H - T / 2, H + T / 2, W, 0, 'brick'),
    box(-H - T / 2, -H + T / 2, -H - T / 2, H + T / 2, W, 0, 'brick'), box(H - T / 2, H + T / 2, -H - T / 2, H + T / 2, W, 0, 'brick'),
  ];
  out.push(...layout.blocks);
  for (const p of layout.props) out.push(box(p.x - p.w / 2, p.x + p.w / 2, p.z - p.d / 2, p.z + p.d / 2, p.h, 0, p.tag));
  return out;
}

/** Zone name for the radar label ('' outside every area). Smaller areas win. */
const BY_SIZE = AREAS.slice().sort((a, b) => (a[1] - a[0]) * (a[3] - a[2]) - (b[1] - b[0]) * (b[3] - b[2]));
export function bazaarZoneAt(x, z) {
  for (const s of Object.values(SITES)) if (Math.hypot(x - s.x, z - s.z) < s.r) return `سایت ${s.name}`;
  const a = BY_SIZE.find(([a0, a1, b0, b1]) => x >= a0 && x <= a1 && z >= b0 && z <= b1);
  return a ? a[4] : '';
}

/** Footsteps: stone in the bazaar, timcheh and square, asphalt on the long street, dirt elsewhere. */
export function bazaarSurfaceAt(x, z) {
  if (x > 11 && z < 28 && z > -21) return 'stone'; // covered bazaar + timcheh
  if (x < -18 && x > -26 && z > -6) return 'concrete'; // long street (asphalt)
  if (x < -10 && z < -6) return 'stone'; // square
  if (z > 22) return 'gravel'; // caravanserai yard
  return 'stone';
}
