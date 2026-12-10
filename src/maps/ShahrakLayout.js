// v1.2 "Shahrak" (شهرک سازمانی) — small, fast map. Pure layout data (unit-tested).
//
// Style: a 1970s Iranian staff housing estate (شهرک سازمانی): two single-storey
// houses face each other across an asphalt street, flat roofs with parapets,
// evaporative coolers and water tanks, iron window grilles, tiled yards, a
// red city bus parked in the middle and two Paykans. Map lessons (roadmap §4):
// Nuketown (two facing houses + vehicles in the middle, chaos and speed) and
// Shipment (tiny, for Gun Game / FFA).
//  • point symmetry (x,z) → (−x,−z): the north half mirrors the south half;
//  • the bus is the landmark and breaks the spawn-to-spawn sightline;
//  • three lanes: WEST yard/construction pile (close), MID street (vehicles),
//    EAST shop + dumpster lane;
//  • cover heights: 1.15 m fences/pallets (stand to shoot over), 1.45 m car
//    (crouch to hide), 3 m+ bus/houses/shop (full cover);
//  • houses have doors and grilled windows you can shoot through.

export const SHAHRAK_HALF = 22;
export const SHAHRAK_WALL_H = 3.4;
export const FENCE_H = 1.15;
export const CAR = { l: 4.3, w: 1.7, h: 1.45 };
export const BUS = { x: 0, z: 0, l: 10.4, w: 2.6, h: 3.1 };

const round = v => Math.round(v * 1000) / 1000;
export function box(minX, maxX, minZ, maxZ, h, minY = 0, tag = null) {
  const b = { minX: round(minX), maxX: round(maxX), minZ: round(minZ), maxZ: round(maxZ), minY, maxY: h };
  if (tag) b.tag = tag;
  return b;
}
const flip = b => box(-b.maxX, -b.minX, -b.maxZ, -b.minZ, b.maxY, b.minY, b.tag);
const mirrorAll = list => [...list, ...list.map(flip)];

// ---- south house (player side), mirrored into the north ----
export const HOUSE = {
  minX: -10, maxX: 2, minZ: 10, maxZ: 17, wallT: .3, h: 3.2,
  frontDoor: [-3.4, -2.0], // x gap on the street-facing wall (z = minZ)
  frontWindow: [-8.2, -6.0], // grilled window on the front wall
  backDoor: [-8.6, -7.2], // x gap on the back wall (z = maxZ)
  sideWindow: [12.4, 14.6], // z gap on the east wall (x = maxX)
  partition: { x: -5, from: 10, to: 13.8 }, // interior wall, doorway between the rooms
  counter: [-8.6, 12.0, .7, 2.6, .92], // kitchen counter [x, z, w, d, h]
  sill: 1.0, lintel: 2.15,
};
// front-yard fence [x0, x1, z] with a gate gap
export const FENCE = { z: 8.4, from: -12.5, to: 4.2, gate: [-3.9, -1.5] };
// corner shop (east lane) [minX, maxX, minZ, maxZ, h]
export const SHOP = { minX: 14, maxX: 19.6, minZ: 11.2, maxZ: 17.2, h: 3.2 };
// small items [x, z, w, d, h, tag]
const HALF_PROPS = [
  [16.6, 7.8, 1.9, 1.05, 1.3, 'dumpster'],
  [-16.2, 8.8, 2.4, 1.1, FENCE_H, 'pallet'], // brick pallets (construction pile)
  [-18.6, 13.6, 1.1, 2.4, FENCE_H, 'pallet'],
  [13.6, 2.2, .8, 2.6, FENCE_H, 'jersey'], // jersey barrier on the east lane
  [-7.6, 19.2, 1.4, .9, 1.1, 'cooler-box'], // spare cooler in the back yard
];
// Paykans [x, z, rotY] (rot 0 = along x)
const HALF_CARS = [[-9.2, 3.5, 0]];
// trees [x, z]
const HALF_TREES = [[6.6, 9.6], [-14.4, 18.6], [19.6, 4.8]];
// street lamps (decorative, collider .25 m) [x, z]
const HALF_LAMPS = [[-14, 6.6], [10, 6.6]];

const HALF_PICKUPS = [
  { x: -7.4, z: 15.6, type: 'health' }, // inside the house (back room)
  { x: 12.2, z: 9.4, type: 'ammo' }, // east lane
  { x: -18.8, z: 4.4, type: 'ammo' }, // west lane
];
const HALF_BARRELS = [[-13.2, 4.4]];

function houseWalls() {
  const H = HOUSE, t = H.wallT, out = [];
  const tagged = (b) => { b.tag = 'house'; return b; };
  // front wall (street side) with door + grilled window
  const [d0, d1] = H.frontDoor, [w0, w1] = H.frontWindow;
  out.push(box(H.minX, w0, H.minZ, H.minZ + t, H.h), box(w1, d0, H.minZ, H.minZ + t, H.h), box(d1, H.maxX, H.minZ, H.minZ + t, H.h));
  out.push(box(w0, w1, H.minZ, H.minZ + t, H.sill), box(w0, w1, H.minZ, H.minZ + t, H.h, H.lintel));
  // back wall with door
  out.push(box(H.minX, H.backDoor[0], H.maxZ - t, H.maxZ, H.h), box(H.backDoor[1], H.maxX, H.maxZ - t, H.maxZ, H.h));
  // west wall (solid)
  out.push(box(H.minX, H.minX + t, H.minZ + t, H.maxZ - t, H.h));
  // east wall with grilled window
  const [s0, s1] = H.sideWindow;
  out.push(box(H.maxX - t, H.maxX, H.minZ + t, s0, H.h), box(H.maxX - t, H.maxX, s1, H.maxZ - t, H.h));
  out.push(box(H.maxX - t, H.maxX, s0, s1, H.sill), box(H.maxX - t, H.maxX, s0, s1, H.h, H.lintel));
  // interior partition + counter
  out.push(box(H.partition.x - .1, H.partition.x + .1, H.minZ + t, H.partition.to, H.h));
  const [cx, cz, cw, cd, ch] = H.counter;
  out.push(box(cx - cw / 2, cx + cw / 2, cz - cd / 2, cz + cd / 2, ch));
  return out.map(tagged);
}

function fenceBoxes() {
  const F = FENCE, t = .22;
  return [box(F.from, F.gate[0], F.z - t / 2, F.z + t / 2, FENCE_H, 0, 'fence'), box(F.gate[1], F.to, F.z - t / 2, F.z + t / 2, FENCE_H, 0, 'fence')];
}

export function carBox(c) {
  const along = Math.abs(Math.sin(c.rot)) < .7;
  const hx = (along ? CAR.l : CAR.w) / 2, hz = (along ? CAR.w : CAR.l) / 2;
  return box(c.x - hx, c.x + hx, c.z - hz, c.z + hz, CAR.h, 0, 'car');
}
export const busBox = () => box(BUS.x - BUS.l / 2, BUS.x + BUS.l / 2, BUS.z - BUS.w / 2, BUS.z + BUS.w / 2, BUS.h, 0, 'bus');

export function shahrakLayout() {
  const mirror = (list, f) => list.flatMap(a => [f(a, 1), f(a, -1)]);
  const cars = mirror(HALF_CARS, ([x, z, rot], s) => ({ x: s * x, z: s * z, rot, v: s > 0 ? 0 : 1 }));
  const props = mirror(HALF_PROPS, ([x, z, w, d, h, tag], s) => ({ x: s * x, z: s * z, w, d, h, tag }));
  const trees = mirror(HALF_TREES, ([x, z], s) => ({ x: s * x, z: s * z }));
  const lamps = mirror(HALF_LAMPS, ([x, z], s) => ({ x: s * x, z: s * z }));
  const pickups = [];
  for (const p of HALF_PICKUPS) pickups.push({ ...p }, { x: -p.x, z: -p.z, type: p.type === 'health' ? 'ammo' : 'health' });
  const barrelSpots = HALF_BARRELS.flatMap(([x, z]) => [{ x, z }, { x: -x, z: -z }]);
  return {
    cars, props, trees, lamps, pickups, barrelSpots,
    houseWalls: mirrorAll(houseWalls()),
    fences: mirrorAll(fenceBoxes()),
    shop: mirrorAll([box(SHOP.minX, SHOP.maxX, SHOP.minZ, SHOP.maxZ, SHOP.h, 0, 'shop')]),
    bus: busBox(),
    // nav cells are 2 m: keep spawns in the cell row centred at |z| = 19
    playerSpawn: { x: -3.2, y: 1.7, z: 19.3 },
    enemySpawns: [
      { x: 3.2, z: -19.3 }, { x: -6.8, z: -19.3 }, { x: 11.6, z: -19.3 },
      { x: 17.2, z: -19.3 }, { x: -18.6, z: -19.0 }, { x: 6.6, z: -14.6 },
    ],
  };
}

/** Every gameplay collider: perimeter walls first, then cover. */
export function shahrakColliders(layout = shahrakLayout()) {
  const H = SHAHRAK_HALF, T = 1, W = SHAHRAK_WALL_H;
  const out = [
    box(-H - T / 2, H + T / 2, -H - T / 2, -H + T / 2, W, 0, 'concrete'),
    box(-H - T / 2, H + T / 2, H - T / 2, H + T / 2, W, 0, 'concrete'),
    box(-H - T / 2, -H + T / 2, -H - T / 2, H + T / 2, W, 0, 'concrete'),
    box(H - T / 2, H + T / 2, -H - T / 2, H + T / 2, W, 0, 'concrete'),
  ];
  out.push(layout.bus);
  for (const c of layout.cars) out.push(carBox(c));
  for (const p of layout.props) out.push(box(p.x - p.w / 2, p.x + p.w / 2, p.z - p.d / 2, p.z + p.d / 2, p.h, 0, p.tag));
  for (const t of layout.trees) out.push(box(t.x - .22, t.x + .22, t.z - .22, t.z + .22, 4.5, 0, 'tree'));
  for (const l of layout.lamps) out.push(box(l.x - .12, l.x + .12, l.z - .12, l.z + .12, 5, 0, 'lamp'));
  out.push(...layout.houseWalls, ...layout.fences, ...layout.shop);
  return out;
}

/** Footstep surface by position (v1.2): street asphalt, tiled yards, wooden floors indoors. */
export function shahrakSurfaceAt(x, z) {
  const ax = Math.abs(x), az = Math.abs(z);
  const inHouse = (px, pz) => px > HOUSE.minX && px < HOUSE.maxX && pz > HOUSE.minZ && pz < HOUSE.maxZ;
  if (inHouse(x, z) || inHouse(-x, -z)) return 'wood';
  if (az < 7.4) return 'concrete';
  if (ax > 12.6 && az > 9 && az < SHAHRAK_HALF) return 'gravel';
  return 'stone';
}
