// v0.8 "Harbor" (بندر) — pure layout data, no three.js, so it is unit-testable.
//
// Design notes (from public map-design write-ups: Treyarch three-lane maps,
// "every lane needs a purpose", Shipment/Cargo container yards):
//  • Three lanes between the spawns: WEST = tight container alleys (shotgun /
//    SMG range), MID = open quay with LOW cover under a gantry crane (rifle /
//    sniper sightline, broken up so it is not a free-for-all), EAST = a
//    warehouse interior with racks (close quarters).
//  • Cross connectors at z≈±4 and z≈±15 let players rotate between lanes.
//  • Low cover is 1.15 m: standing (eye 1.7 m) you can peek and shoot over it,
//    crouched (eye 1.12 m) you are fully hidden — bots now use 3D line of sight.
//  • Point symmetry (x,z) → (−x,−z): both halves offer the same routes, so the
//    north (enemy) and south (player) sides are equally fair.
//  • Landmarks for orientation: red gantry crane in the middle, the warehouse,
//    the quay + water + ship-to-shore cranes on the north edge.

export const HARBOR_HALF = 30;
// 20 ft container (Kenney model proportions scaled to a 6.06 m length)
// = Kenney model (.373 × .348 × .823 m incl. node scale) × CONTAINER_SCALE 7.367
export const CONTAINER = { w: 2.748, h: 2.564, l: 6.063 };
export const LOW_COVER_H = 1.15;
export const CRATE = { s: 1.3, h: 1.25 };

const R0 = 0, R90 = Math.PI / 2;

// ---- south half (player side); mirrored into the north half ----
// containers: [x, z, rotY, stack, variant]
const HALF_CONTAINERS = [
  [-28.1, 17, R0, 2, 0], // tall wall along the west perimeter
  [-21, 20.6, R0, 1, 1],
  [-21, 9.8, R0, 2, 2],
  [-14.8, 15, R0, 1, 0],
  [-24.2, 3.4, R90, 1, 1], // lying across, closes the alley mouth partially
  [-7.5, 25.6, R90, 1, 2], // spawn shield (west of player spawn)
  [-1, 15.5, R90, 1, 1], // mid-lane block: breaks the spawn-to-spawn sightline
];
// low cover: jersey barriers [x, z, rotY]  (2.0 × 0.6 × 1.15 m)
const HALF_BARRIERS = [
  [-6, 14, R0], [5, 18.5, R0], [8.6, 8.4, R90], [-6, 0, R90], [-11.2, 21.5, R90], [10.5, 23.2, R0],
];
// crate stacks [x, z, layers]
const HALF_CRATES = [
  [-3, 21.2, 1], [-4.6, 17.55, 2], [-9.6, 8.6, 2], [2.6, 11.2, 1], [3.9, 11.2, 1], [-17.6, 4.2, 1],
];
// warehouse in the south-east corner (mirrored into the north-west corner)
export const WAREHOUSE = {
  minX: 14, maxX: 29.5, minZ: 10, maxZ: 29.5, wallT: .4, h: 6,
  // door gaps
  westDoors: [[14, 17.6], [22.6, 26.2]], // z ranges on the x=minX wall
  northDoor: [19, 23.4], // x range on the z=minZ wall
  // racks inside: [x, z, w, d, h]
  racks: [[20.6, 16.4, 1, 5.6, 2.4], [25.4, 21.4, 1, 6, 2.4]],
  crates: [[17.4, 23, 1], [27.6, 13.4, 2]],
};
// crane legs [x, z] (both halves via symmetry — listed fully here)
export const CRANE = { legs: [[-8.2, -3.4], [-8.2, 3.4], [8.2, -3.4], [8.2, 3.4]], leg: .9, h: 9.5 };
// centre piece (self-symmetric, not mirrored)
const CENTER_CONTAINERS = [[0, 0, R90, 1, 0]];

const HALF_PICKUPS = [
  { x: -11.6, z: 4.8, type: 'health' },
  { x: 4.6, z: 6.4, type: 'ammo' },
  { x: -24.6, z: 13.6, type: 'ammo' },
  { x: 23, z: 13.6, type: 'health' }, // inside the warehouse
];
const HALF_BARRELS = [[-12.6, 18.6], [11.1, 13.2]];

const mirror = (x, z) => [-x, -z];
const round = v => Math.round(v * 1000) / 1000;

export function harborLayout() {
  const containers = [];
  for (const [x, z, r, s, v] of HALF_CONTAINERS) {
    containers.push({ x, z, rot: r, stack: s, variant: v });
    const [mx, mz] = mirror(x, z);
    containers.push({ x: mx, z: mz, rot: r, stack: s, variant: (v + 1) % 3 });
  }
  for (const [x, z, r, s, v] of CENTER_CONTAINERS) containers.push({ x, z, rot: r, stack: s, variant: v });

  const barriers = [];
  for (const [x, z, r] of HALF_BARRIERS) { barriers.push({ x, z, rot: r }); const [mx, mz] = mirror(x, z); barriers.push({ x: mx, z: mz, rot: r }); }
  const crates = [];
  for (const [x, z, n] of HALF_CRATES) { crates.push({ x, z, layers: n }); const [mx, mz] = mirror(x, z); crates.push({ x: mx, z: mz, layers: n }); }

  // warehouse walls as boxes (south-east) + mirrored copy (north-west)
  const W = WAREHOUSE, t = W.wallT;
  const halfWalls = [];
  // west wall split by door gaps
  let z0 = W.minZ;
  for (const [a, b] of W.westDoors) { if (a > z0) halfWalls.push(box(W.minX, W.minX + t, z0, a, W.h, 0, 'concrete')); z0 = b; }
  if (z0 < W.maxZ) halfWalls.push(box(W.minX, W.minX + t, z0, W.maxZ, W.h, 0, 'concrete'));
  // north wall split by the roller door
  halfWalls.push(box(W.minX + t, W.northDoor[0], W.minZ, W.minZ + t, W.h, 0, 'concrete'));
  halfWalls.push(box(W.northDoor[1], W.maxX, W.minZ, W.minZ + t, W.h, 0, 'concrete'));
  const racks = W.racks.map(([x, z, w, d, h]) => box(x - w / 2, x + w / 2, z - d / 2, z + d / 2, h, 0, 'steel'));
  for (const [x, z, n] of W.crates) crates.push({ x, z, layers: n }), crates.push({ x: -x, z: -z, layers: n });
  const flip = b => box(-b.maxX, -b.minX, -b.maxZ, -b.minZ, b.maxY, b.minY, b.tag);
  const warehouseWalls = [...halfWalls, ...halfWalls.map(flip)];
  const rackBoxes = [...racks, ...racks.map(flip)];

  const legs = CRANE.legs.map(([x, z]) => box(x - CRANE.leg / 2, x + CRANE.leg / 2, z - CRANE.leg / 2, z + CRANE.leg / 2, CRANE.h, 0, 'steel'));

  const pickups = [];
  for (const p of HALF_PICKUPS) { pickups.push({ ...p }); pickups.push({ x: -p.x, z: -p.z, type: p.type === 'health' ? 'ammo' : 'health' }); }
  const barrelSpots = [];
  for (const [x, z] of HALF_BARRELS) barrelSpots.push({ x, z }, { x: -x, z: -z });

  return {
    containers, barriers, crates, warehouseWalls, rackBoxes, legs, pickups, barrelSpots,
    playerSpawn: { x: -2, y: 1.7, z: 25.6 },
    enemySpawns: [
      { x: 2, z: -25.6 }, { x: -9.5, z: -27 }, { x: 12, z: -26.4 }, { x: 24.4, z: -27.4 },
      { x: -16, z: -6.5 }, { x: 25.4, z: -7.6 }, { x: -3.6, z: -14.6 },
    ],
  };
}

function box(minX, maxX, minZ, maxZ, h, minY = 0, tag = null) {
  const b = { minX: round(minX), maxX: round(maxX), minZ: round(minZ), maxZ: round(maxZ), minY, maxY: h };
  if (tag) b.tag = tag;
  return b;
}

export function containerBox(c, level = c.stack - 1) {
  const along = Math.abs(Math.sin(c.rot)) > .7; // rotated 90° → long side on X
  const hx = (along ? CONTAINER.l : CONTAINER.w) / 2, hz = (along ? CONTAINER.w : CONTAINER.l) / 2;
  return box(c.x - hx, c.x + hx, c.z - hz, c.z + hz, CONTAINER.h * (level + 1), 0, 'container');
}
export function barrierBox(b) {
  const along = Math.abs(Math.sin(b.rot)) > .7;
  const hx = along ? .3 : 1, hz = along ? 1 : .3;
  return box(b.x - hx, b.x + hx, b.z - hz, b.z + hz, LOW_COVER_H, 0, 'jersey');
}
export function crateBox(c) {
  const h = CRATE.s / 2;
  return box(c.x - h, c.x + h, c.z - h, c.z + h, CRATE.h * c.layers, 0, 'crate');
}

/** All gameplay colliders (perimeter included). Quay edge on the north is low for bullets. */
export function harborColliders(layout = harborLayout()) {
  const H = HARBOR_HALF, T = 1;
  const out = [
    box(-H - T / 2, H + T / 2, -H - T / 2, -H + T / 2, 1.0, 0, 'concrete'), // north quay edge (water beyond)
    box(-H - T / 2, H + T / 2, H - T / 2, H + T / 2, 5, 0, 'concrete'), // south wall
    box(-H - T / 2, -H + T / 2, -H - T / 2, H + T / 2, 5, 0, 'concrete'), // west wall
    box(H - T / 2, H + T / 2, -H - T / 2, H + T / 2, 5, 0, 'concrete'), // east wall
  ];
  for (const c of layout.containers) out.push(containerBox(c));
  for (const b of layout.barriers) out.push(barrierBox(b));
  for (const c of layout.crates) out.push(crateBox(c));
  out.push(...layout.warehouseWalls, ...layout.rackBoxes, ...layout.legs);
  return out;
}
