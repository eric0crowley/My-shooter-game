// v1.0 "Desert Range" (میدان تمرین صحرایی) — pure layout data (unit-testable).
//
// Style reference: CODM "Firing Range" + the user's CODM training screenshots
// (yellow metal platforms, stacked tyres with yellow tape, red/white targets,
// a blue tank container, white plaster buildings, block walls with a red
// stripe, palms, a metal roof on yellow pillars with floodlights).
// Layout rules from roadmap §4 (Dust II / Raid / Firing Range lessons):
//  • three lanes between the spawns — WEST: plaster house (close quarters),
//    MID: open sand around a central watchtower with LOW cover (tyres /
//    sandbags, head-glitch height), EAST: container stacks + firing shed;
//  • point symmetry (x,z) → (−x,−z): the north half mirrors the south half;
//  • the watchtower is the landmark and breaks the spawn-to-spawn sightline;
//  • low cover 1.15 m: standing (eye 1.7) shoots over it, crouched (1.12) hides.

export const RANGE_HALF = 30;
export const RANGE_WALL_H = 3.2;
export const LOW_H = 1.15;
export const CONTAINER = { w: 2.748, h: 2.564, l: 6.063 };
export const TOWER = { x: 0, z: 0, base: 3.4, h: 2.6, top: 7.4 };
export const R0 = 0, R90 = Math.PI / 2;

// ---- south half (player side); mirrored into the north half ----
// containers [x, z, rotY, stack, kind]  kind: 'box' | 'tank' | 'platform'
const HALF_CONTAINERS = [
  [21.2, 20.6, R0, 2, 'box'], // tall east stack
  [14.6, 12.8, R0, 1, 'box'],
  [24.2, 9.4, R90, 1, 'platform'], // yellow platform with stairs on top
  [18.4, 25.6, R90, 1, 'tank'], // blue tank container near the spawn
  [-0.6, 21.6, R90, 1, 'box'], // spawn shield (north of the player spawn)
];
// tyre walls [x, z, rotY, length]
const HALF_TYRES = [[0, 15.2, R0, 3.2], [-8.2, 10.4, R0, 3.2], [7.8, 5.6, R90, 3.2], [-3.8, 4.6, R0, 2.4]];
// sandbag walls [x, z, rotY, length]
const HALF_SANDBAGS = [[-6.6, 21.2, R0, 3], [4.2, 18.2, R0, 2.6], [-12.2, 2.2, R90, 3], [11.6, 18.8, R0, 2.4]];
// crate stacks [x, z, layers]
const HALF_CRATES = [[-7.4, 18.4, 2], [3.4, 10.4, 1], [-15.2, 6.4, 1], [-9.2, 26.2, 1]];
// plaster house (south-west), mirrored into the north-east
export const HOUSE = {
  minX: -24.5, maxX: -15.5, minZ: 10, maxZ: 17.5, wallT: .3, h: 3.4,
  eastDoor: [12.4, 15.0], // z gap on the x = maxX wall
  northDoor: [-21.6, -19.0], // x gap on the z = minZ wall
  southDoor: [-19.6, -17.0], // x gap on the z = maxZ wall
  table: [-21.6, 15.4, 1.8, .8, .9],
};
// firing shed (east): metal roof on yellow pillars
export const SHED = { minX: 19.5, maxX: 27.8, minZ: -1.2, maxZ: 4.4, h: 3.6, pillar: .3,
  table: [22.2, 2.6, 2.4, .9, .92], weaponCrate: [25.8, 2.4, 1.1, .6, .55] };
// palms [x, z] (trunk collider .5 m)
const HALF_PALMS = [[-26.8, 24.4], [-12.8, 25.8], [27.2, -10.6]];

const HALF_PICKUPS = [
  { x: -11.4, z: 7.4, type: 'health' },
  { x: 4.6, z: 2.8, type: 'ammo' },
  { x: -27.2, z: 13.6, type: 'ammo' }, // west alley behind the house
  { x: -18.2, z: 12.4, type: 'health' }, // inside the house
];
const HALF_BARRELS = [[-11.6, 20.2], [10.8, 10.8]];

// decorative (non-colliding): range targets with distance boards
export const TARGET_LANE = { x: -27.6, fromZ: 22, distances: [10, 25, 50] };

const round = v => Math.round(v * 1000) / 1000;
export function box(minX, maxX, minZ, maxZ, h, minY = 0, tag = null) {
  const b = { minX: round(minX), maxX: round(maxX), minZ: round(minZ), maxZ: round(maxZ), minY, maxY: h };
  if (tag) b.tag = tag;
  return b;
}
const flip = b => box(-b.maxX, -b.minX, -b.maxZ, -b.minZ, b.maxY, b.minY, b.tag);
const mirrorAll = list => [...list, ...list.map(flip)];

export function containerBox(c) {
  const along = Math.abs(Math.sin(c.rot)) > .7;
  const hx = (along ? CONTAINER.l : CONTAINER.w) / 2, hz = (along ? CONTAINER.w : CONTAINER.l) / 2;
  return box(c.x - hx, c.x + hx, c.z - hz, c.z + hz, CONTAINER.h * c.stack, 0, 'container');
}
export function wallBox(w, h = LOW_H, depth = .75, tag = null) {
  const along = Math.abs(Math.sin(w.rot)) > .7;
  const hx = (along ? depth : w.len) / 2, hz = (along ? w.len : depth) / 2;
  return box(w.x - hx, w.x + hx, w.z - hz, w.z + hz, h, 0, tag);
}
export function crateBox(c) { return box(c.x - .65, c.x + .65, c.z - .65, c.z + .65, 1.25 * c.layers, 0, 'crate'); }

function houseWalls() {
  const H = HOUSE, t = H.wallT, out = [];
  // west wall (solid)
  out.push(box(H.minX, H.minX + t, H.minZ, H.maxZ, H.h, 0, 'brick'));
  // east wall with door
  out.push(box(H.maxX - t, H.maxX, H.minZ, H.eastDoor[0], H.h, 0, 'brick'), box(H.maxX - t, H.maxX, H.eastDoor[1], H.maxZ, H.h, 0, 'brick'));
  // north wall with door
  out.push(box(H.minX + t, H.northDoor[0], H.minZ, H.minZ + t, H.h, 0, 'brick'), box(H.northDoor[1], H.maxX - t, H.minZ, H.minZ + t, H.h, 0, 'brick'));
  // south wall with door
  out.push(box(H.minX + t, H.southDoor[0], H.maxZ - t, H.maxZ, H.h, 0, 'brick'), box(H.southDoor[1], H.maxX - t, H.maxZ - t, H.maxZ, H.h, 0, 'brick'));
  const [tx, tz, tw, td, th] = H.table;
  out.push(box(tx - tw / 2, tx + tw / 2, tz - td / 2, tz + td / 2, th, 0, 'wood'));
  return out;
}

function shedBoxes() {
  const S = SHED, p = S.pillar / 2, out = [];
  for (const x of [S.minX, S.maxX]) for (const z of [S.minZ, S.maxZ]) out.push(box(x - p, x + p, z - p, z + p, S.h, 0, 'steel'));
  out.push(box(S.table[0] - S.table[2] / 2, S.table[0] + S.table[2] / 2, S.table[1] - S.table[3] / 2, S.table[1] + S.table[3] / 2, S.table[4], 0, 'wood'));
  out.push(box(S.weaponCrate[0] - S.weaponCrate[2] / 2, S.weaponCrate[0] + S.weaponCrate[2] / 2, S.weaponCrate[1] - S.weaponCrate[3] / 2, S.weaponCrate[1] + S.weaponCrate[3] / 2, S.weaponCrate[4], 0, 'crate'));
  return out;
}

export function rangeLayout() {
  const containers = [];
  for (const [x, z, rot, stack, kind] of HALF_CONTAINERS) {
    containers.push({ x, z, rot, stack, kind, v: 0 });
    containers.push({ x: -x, z: -z, rot, stack, kind, v: 1 });
  }
  const mirror = (list, f) => list.flatMap(a => [f(a, 1), f(a, -1)]);
  const tyres = mirror(HALF_TYRES, ([x, z, rot, len], s) => ({ x: s * x, z: s * z, rot, len }));
  const sandbags = mirror(HALF_SANDBAGS, ([x, z, rot, len], s) => ({ x: s * x, z: s * z, rot, len }));
  const crates = mirror(HALF_CRATES, ([x, z, layers], s) => ({ x: s * x, z: s * z, layers }));
  const palms = mirror(HALF_PALMS, ([x, z], s) => ({ x: s * x, z: s * z }));
  const pickups = [];
  for (const p of HALF_PICKUPS) pickups.push({ ...p }, { x: -p.x, z: -p.z, type: p.type === 'health' ? 'ammo' : 'health' });
  const barrelSpots = HALF_BARRELS.flatMap(([x, z]) => [{ x, z }, { x: -x, z: -z }]);
  return {
    containers, tyres, sandbags, crates, palms, pickups, barrelSpots,
    houseWalls: mirrorAll(houseWalls()),
    shed: mirrorAll(shedBoxes()),
    tower: box(TOWER.x - TOWER.base / 2, TOWER.x + TOWER.base / 2, TOWER.z - TOWER.base / 2, TOWER.z + TOWER.base / 2, TOWER.top, 0, 'steel'),
    playerSpawn: { x: -1.6, y: 1.7, z: 25.8 },
    enemySpawns: [
      { x: 1.6, z: -25.8 }, { x: -10.4, z: -26.6 }, { x: 12.2, z: -27 }, { x: 25.6, z: -27.2 },
      { x: -17.6, z: -2.6 }, { x: 26.4, z: -14.6 }, { x: -4.2, z: -13.2 },
    ],
  };
}

/** Every gameplay collider: perimeter walls first, then cover. */
export function rangeColliders(layout = rangeLayout()) {
  const H = RANGE_HALF, T = 1, W = RANGE_WALL_H;
  const out = [
    box(-H - T / 2, H + T / 2, -H - T / 2, -H + T / 2, W, 0, 'concrete'),
    box(-H - T / 2, H + T / 2, H - T / 2, H + T / 2, W, 0, 'concrete'),
    box(-H - T / 2, -H + T / 2, -H - T / 2, H + T / 2, W, 0, 'concrete'),
    box(H - T / 2, H + T / 2, -H - T / 2, H + T / 2, W, 0, 'concrete'),
  ];
  out.push(layout.tower);
  for (const c of layout.containers) out.push(containerBox(c));
  for (const t of layout.tyres) out.push(wallBox(t, LOW_H, .78, 'tires'));
  for (const s of layout.sandbags) out.push(wallBox(s, LOW_H, .7, 'sandbag'));
  for (const c of layout.crates) out.push(crateBox(c));
  for (const p of layout.palms) out.push(box(p.x - .25, p.x + .25, p.z - .25, p.z + .25, 6, 0, 'tree'));
  out.push(...layout.houseWalls, ...layout.shed);
  return out;
}
