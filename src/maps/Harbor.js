import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createGltfLoader } from '../core/GltfLoader.js';
import { createPickups } from '../world/World.js';
import { CONTAINER_SCALE } from '../render/Skyline.js';
import { BoxBatch, tint } from './BoxBatch.js';
import { FLAT_PBR } from '../render/PBR.js';
import {
  HARBOR_HALF, CONTAINER, LOW_COVER_H, CRATE, WAREHOUSE, CRANE,
  harborLayout, harborColliders,
} from './HarborLayout.js';

// v0.8 "Harbor" map. Inspired by container-yard maps (BO2 Cargo, Shipment) and
// real port layouts: numbered container bays, a rubber-tyred gantry (RTG) over
// mid, a warehouse per side, a quay with ship-to-shore cranes and a moored
// container ship. Everything visual is batched: one InstancedMesh per
// material for every box-shaped part, one per Kenney container sub-mesh.
// Kenney "City Kit (Industrial)" containers are CC0.

const KENNEY_DIR = 'third-party/kenney-city-industrial/';
const CONTAINER_IDS = ['shipping-container-a', 'shipping-container-b', 'shipping-container-c'];
// per-instance tints (multiplied with the Kenney colormap) for a varied yard
const CONTAINER_TINTS = [0xffffff, 0xffd2c4, 0xc8dcff, 0xd9f2cf, 0xfff0bf, 0xe6e6e6];


function rng(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }

function canvas2d(w, h) {
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true }) };
}
function canvasTexture(canvas, repeatX = 1, repeatY = 1) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeatX !== 1 || repeatY !== 1) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeatX, repeatY); }
  return t;
}

// ---------- procedural textures (no extra files, works offline) ----------
function waterTexture() {
  const { canvas, ctx } = canvas2d(256, 256);
  ctx.fillStyle = '#2a5b6b'; ctx.fillRect(0, 0, 256, 256);
  const r = rng(11);
  for (let i = 0; i < 260; i++) {
    const x = r() * 256, y = r() * 256, w = 6 + r() * 26;
    ctx.fillStyle = r() < .5 ? 'rgba(170,215,225,.20)' : 'rgba(10,40,55,.30)';
    ctx.fillRect(x, y, w, 1 + r() * 1.5); ctx.fillRect(x - 256, y, w, 2); ctx.fillRect(x, y - 256, w, 2);
  }
  return canvas;
}

/** Floor paint: bay outlines, lane letters, truck lane, quay safety line. */
function floorMarkings(layout, colliders) {
  const S = 1024, H = HARBOR_HALF, k = S / (2 * H);
  const { canvas, ctx } = canvas2d(S, S);
  const px = x => (x + H) * k, pz = z => (z + H) * k;
  ctx.clearRect?.(0, 0, S, S);
  // container bay outlines
  ctx.strokeStyle = 'rgba(242,190,40,.85)'; ctx.lineWidth = 3;
  for (const b of colliders) {
    if (b.maxY < 2 || b.maxY > 5.2 || b.maxX - b.minX > 7 || b.maxZ - b.minZ > 7) continue;
    if (Math.abs(b.maxX - b.minX - .9) < .01) continue; // crane legs
    ctx.strokeRect?.(px(b.minX - .35), pz(b.minZ - .35), (b.maxX - b.minX + .7) * k, (b.maxZ - b.minZ + .7) * k);
  }
  // truck lane through mid (white dashes) and crane rails
  ctx.fillStyle = 'rgba(235,235,225,.55)';
  for (let z = -26; z < 26; z += 4) { ctx.fillRect(px(-.12), pz(z), .24 * k, 2 * k); }
  ctx.fillStyle = 'rgba(40,40,40,.55)';
  for (const x of [-8.2, 8.2]) ctx.fillRect(px(x - .25), pz(-12), .5 * k, 24 * k);
  // quay safety line
  ctx.fillStyle = 'rgba(242,190,40,.9)'; ctx.fillRect(px(-H), pz(-H + 1.2), 2 * H * k, .35 * k);
  // spawn zones (hatched)
  ctx.fillStyle = 'rgba(242,190,40,.35)';
  for (const sz of [1, -1]) for (let i = 0; i < 9; i++) {
    ctx.save?.(); ctx.translate?.(px(-6 + i * 1.6), pz(sz * 28.6)); ctx.rotate?.(Math.PI / 4); ctx.fillRect(-.12 * k, -1.1 * k, .24 * k, 2.2 * k); ctx.restore?.();
  }
  // lane letters, readable from the south (player side) and mirrored for the north
  ctx.textAlign = 'center'; ctx.font = `bold ${Math.round(3.2 * k)}px sans-serif`; ctx.fillStyle = 'rgba(240,240,232,.62)';
  const letters = [['A', -20, 0], ['B', 0, 7], ['C', 20, 0], ['B', 0, -7]];
  for (const [t, x, z] of letters) ctx.fillText(t, px(x), pz(z) + 1.1 * k);
  ctx.font = `bold ${Math.round(1.1 * k)}px sans-serif`; ctx.fillStyle = 'rgba(242,190,40,.8)';
  for (const [t, x, z] of [['BAY 01', -24, 25], ['BAY 02', -17.8, 22.5], ['BAY 03', 24, -25], ['BAY 04', 17.8, -22.5], ['SLOW 10', 0, 23], ['SLOW 10', 0, -21.5]]) ctx.fillText(t, px(x), pz(z));
  return canvas;
}

export function buildHarbor(scene, { assetUrl, pbr = FLAT_PBR, tier = 'medium' } = {}) {
  const H = HARBOR_HALF;
  const layout = harborLayout();
  const colliders = harborColliders(layout);
  const root = new THREE.Group(); root.name = 'harbor'; root.userData.batchable = true; scene.add(root);

  // ---------- materials (shared) ----------
  const painted = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .6, metalness: .25 });
  const M = {
    // v1.0: Poly Haven KTX2 PBR sets, world-projected (see PBR.js)
    concrete: pbr.material('concrete', { color: 0xaeaaa0 }),
    wall: pbr.material('concrete', { color: 0xc4beb0, metres: 2.5 }),
    hazard: tint(painted, 0xe7ad1d),
    dark: pbr.material('rustmetal', { color: 0x34383b }),
    rtg: tint(painted, 0xe9a51c),
    sts: tint(painted, 0xbd3a2f),
    white: tint(painted, 0xe7e5de),
    cable: tint(painted, 0x1b1c1e),
    glass: new THREE.MeshStandardMaterial({ color: 0x5d8da6, roughness: .15, metalness: .5, emissive: 0x0e2430 }),
    hull: new THREE.MeshStandardMaterial({ color: 0x223a57, roughness: .7, metalness: .25 }),
    hullRed: new THREE.MeshStandardMaterial({ color: 0x8c2c22, roughness: .8 }),
    shed: pbr.material('corrugated', { color: 0x8ea2ac }),
    roof: pbr.material('corrugated', { color: 0x687075 }),
    rack: tint(painted, 0xe0632a),
    beam: tint(painted, 0x2f62a8),
    carton: tint(painted, 0xb48a5a),
    lamp: new THREE.MeshStandardMaterial({ color: 0xfff3d6, emissive: 0xfff0c8, emissiveIntensity: 1.6 }),
    crate: pbr.material('planks', { color: 0xa98058, metres: 1.25 }),
  };

  // ---------- ground, apron, water ----------
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(2 * H, 2 * H), pbr.material('asphalt', { color: 0x7c7a73 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; root.add(floor);
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(420, 242), pbr.material('asphalt', { color: 0x75736c, macro: .3 }));
  outer.rotation.x = -Math.PI / 2; outer.position.set(0, -.03, 79); root.add(outer); // z −42 … 200
  const paint = new THREE.Mesh(new THREE.PlaneGeometry(2 * H, 2 * H), new THREE.MeshBasicMaterial({
    map: canvasTexture(floorMarkings(layout, colliders)), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
  }));
  paint.rotation.x = -Math.PI / 2; paint.position.y = .02; paint.renderOrder = 1; root.add(paint);

  const waterTex = canvasTexture(waterTexture(), 40, 26);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(500, 260), new THREE.MeshStandardMaterial({ color: 0x7fb2c0, map: waterTex, roughness: .22, metalness: .25 }));
  water.rotation.x = -Math.PI / 2; water.position.set(0, -1.15, -172); root.add(water); // z −42 … −302

  const batch = new BoxBatch();      // casts shadows
  const farBatch = new BoxBatch();   // big scenery: no shadow casting

  // perimeter: concrete walls with a hazard band; low quay curb on the north
  for (const b of colliders.slice(0, 4)) {
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ, h = b.maxY, x = (b.minX + b.maxX) / 2, z = (b.minZ + b.maxZ) / 2;
    (h < 2 ? farBatch : batch).add(h < 2 ? M.concrete : M.wall, x, h / 2, z, w, h, d);
    if (h < 2) batch.add(M.hazard, x, h + .02, z, w, .04, d * .6);
    else batch.add(M.hazard, x, .35, z, w + .02, .3, d + .02);
  }
  // apron beyond the quay curb (outside play) with crane rails, quay wall and bollards
  farBatch.add(M.concrete, 0, -.06, -36.2, 420, .1, 11.4);
  farBatch.add(M.concrete, 0, -1.4, -42, 420, 2.7, .7);
  for (const z of [-31.6, -40.4]) farBatch.add(M.dark, 0, .02, z, 420, .06, .35);
  for (let x = -27; x <= 27; x += 6) batch.add(M.dark, x, 1.25, -30, .34, .5, .34);
  for (let x = -60; x <= 60; x += 7.5) farBatch.add(M.dark, x, .25, -41.4, .4, .5, .4);

  // ---------- RTG gantry crane over mid (landmark) ----------
  const ch = CRANE.h, legHalf = CRANE.leg / 2;
  for (const [x, z] of CRANE.legs) {
    batch.addPillarTrim(M.rtg, x, z, 0, ch, CRANE.leg, { trimMat: M.dark });
    batch.add(M.dark, x, .45, z, CRANE.leg + .04, .9, CRANE.leg + .04); // wheel bogie
  }
  batch.addConduitRun(M.dark, -18, 4.9, 29.3, 18, 29.3, { thickness: .07, hangerStep: 6, ceilingY: 5.3 });
  farBatch.addCorniceBand(M.concrete, 0, 1.12, -30, 2 * H, .55, .14, .12);
  for (const z of [-3.4, 3.4]) {
    batch.add(M.rtg, 0, ch + .55, z, 17.3, 1.1, .9); // main girders
    batch.add(M.hazard, 0, ch + .02, z, 17.3, .06, .95);
  }
  for (const x of [-8.2, 8.2]) {
    batch.add(M.rtg, x, ch + .55, 0, .9, 1.1, 7.7);
    batch.add(M.rtg, x, 5.6, 0, .5, .5, 6.8); // tie beam (overhead)
    batch.beam(M.rtg, [x, 5.6, -3.4 + legHalf], [x, ch, -.3], .35);
    batch.beam(M.rtg, [x, 5.6, 3.4 - legHalf], [x, ch, .3], .35);
  }
  // trolley, operator cab, cables and the spreader hanging over the centre box
  batch.add(M.rtg, 0, ch + 1.65, 0, 3.2, 1.1, 7.9);
  batch.add(M.white, 0, ch + 2.45, -1.6, 2.4, .6, 2.6);
  batch.add(M.white, 6.6, ch - .7, 3.4, 1.7, 1.7, 1.7);
  farBatch.add(M.glass, 6.6, ch - .65, 2.53, 1.5, 1.0, .04);
  const spreaderY = CONTAINER.h + 1.05;
  for (const [x, z] of [[-1.3, -.9], [1.3, -.9], [-1.3, .9], [1.3, .9]]) batch.beam(M.cable, [x * 1.2, ch + 1.1, z], [x * 2.1, spreaderY + .2, z], .06);
  batch.add(M.hazard, 0, spreaderY, 0, 6.2, .32, 2.5);
  batch.add(M.dark, 0, spreaderY + .26, 0, 3.4, .22, .5);

  // ---------- ship-to-shore cranes on the quay (big landmarks) ----------
  const stsPositions = [-15, 17];
  for (const cx of stsPositions) {
    for (const lx of [cx - 6, cx + 6]) {
      for (const lz of [-31.6, -40.4]) farBatch.add(M.sts, lx, 12, lz, .95, 24, .95);
      farBatch.add(M.sts, lx, 24.6, -36, 1, 1.4, 10.2);
      farBatch.add(M.white, lx, 8, -36, .7, .7, 8.8);
      farBatch.beam(M.white, [lx, 8, -31.6], [lx, 23.8, -36], .45);
      farBatch.beam(M.white, [lx, 8, -40.4], [lx, 23.8, -36], .45);
    }
    for (const lz of [-31.6, -40.4]) farBatch.add(M.white, cx, 8, lz, 12, .7, .7);
    for (const bx of [cx - 2.3, cx + 2.3]) {
      farBatch.add(M.sts, bx, 26.4, -44, .8, 1.6, 48); // boom z −20 … −68
      farBatch.beam(M.white, [bx, 40, -36], [bx, 27.2, -66], .3); // forestay
      farBatch.beam(M.white, [bx, 40, -36], [bx, 27.2, -21], .3); // backstay
      farBatch.beam(M.sts, [cx + Math.sign(bx - cx) * 6, 25.3, -36], [bx, 40, -36], .7); // A-frame
    }
    for (let z = -66; z <= -22; z += 4) farBatch.add(M.white, cx, 25.7, z, 4.6, .35, .35);
    farBatch.add(M.white, cx, 28.6, -31.5, 5.2, 3.4, 6.6); // machinery house
    farBatch.add(M.sts, cx, 40.3, -36, 5.4, .8, .8);
  }

  // ---------- container ship moored at the quay ----------
  const shipZ = -53, shipX = -6;
  const hullShape = new THREE.Shape([[-50, -9], [32, -9], [51, 0], [32, 9], [-50, 9]].map(([x, y]) => new THREE.Vector2(x, y)));
  const hullGeo = new THREE.ExtrudeGeometry(hullShape, { depth: 9.5, bevelEnabled: false }); hullGeo.rotateX(-Math.PI / 2);
  const hull = new THREE.Mesh(hullGeo, M.hull); hull.position.set(shipX, -2, shipZ); root.add(hull);
  const stripeGeo = new THREE.ExtrudeGeometry(hullShape, { depth: 1.6, bevelEnabled: false }); stripeGeo.rotateX(-Math.PI / 2); stripeGeo.scale(1.004, 1, 1.02);
  const stripe = new THREE.Mesh(stripeGeo, M.hullRed); stripe.position.set(shipX, -2.05, shipZ); root.add(stripe);
  // superstructure at the stern
  farBatch.add(M.white, shipX - 44, 14.5, shipZ, 8, 15, 15);
  farBatch.add(M.white, shipX - 42.5, 21.6, shipZ, 4.5, 1.2, 20);
  for (let i = 0; i < 4; i++) farBatch.add(M.glass, shipX - 39.95, 10 + i * 3.1, shipZ, .1, 1.1, 13);
  farBatch.add(tint(painted, 0x8c2c22), shipX - 46, 24.5, shipZ, 3, 5, 3.6);
  farBatch.add(M.dark, shipX - 46, 27.2, shipZ, 3.05, .7, 3.65);

  // ---------- warehouses ----------
  const W = WAREHOUSE;
  for (const b of layout.warehouseWalls) {
    batch.add(M.shed, (b.minX + b.maxX) / 2, b.maxY / 2, (b.minZ + b.maxZ) / 2, b.maxX - b.minX, b.maxY, b.maxZ - b.minZ);
  }
  for (const sgn of [1, -1]) {
    const minX = sgn > 0 ? W.minX : -W.maxX, maxX = sgn > 0 ? W.maxX : -W.minX;
    const minZ = sgn > 0 ? W.minZ : -W.maxZ, maxZ = sgn > 0 ? W.maxZ : -W.minZ;
    const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
    batch.add(M.roof, cx, W.h + .15, cz, maxX - minX + .6, .3, maxZ - minZ + .6);
    // lintels above the door gaps (visual only, out of reach)
    const wx = sgn > 0 ? W.minX + W.wallT / 2 : -(W.minX + W.wallT / 2);
    for (const [a, b] of W.westDoors) {
      const za = sgn * a, zb = sgn * b;
      batch.add(M.shed, wx, 4.95, (za + zb) / 2, W.wallT, 2.1, Math.abs(zb - za));
      for (const zz of [za, zb]) batch.add(M.hazard, wx, 1.9, zz, W.wallT + .06, 3.8, .14);
    }
    const nz = sgn > 0 ? W.minZ + W.wallT / 2 : -(W.minZ + W.wallT / 2);
    const [da, db] = W.northDoor.map(v => sgn * v);
    batch.add(M.shed, (da + db) / 2, 5.05, nz, Math.abs(db - da), 1.9, W.wallT);
    batch.add(M.dark, (da + db) / 2, 4.0, nz, Math.abs(db - da), .25, W.wallT + .1); // rolled-up shutter
    for (let i = 0; i < 3; i++) farBatch.add(M.lamp, cx, W.h - .2, minZ + 4 + i * 5.5, 5, .08, .25);
  }
  for (const b of layout.rackBoxes) {
    const x0 = b.minX, x1 = b.maxX, z0 = b.minZ, z1 = b.maxZ, h = b.maxY;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, d = z1 - z0;
    for (const x of [x0 + .05, x1 - .05]) for (const z of [z0 + .05, cz, z1 - .05]) batch.add(M.rack, x, h / 2, z, .1, h, .1);
    for (const y of [.15, 1.25, h - .05]) for (const x of [x0 + .05, x1 - .05]) batch.add(M.beam, x, y, cz, .08, .12, d);
    const r = rng(Math.round(Math.abs(cx * 31 + cz * 7)) + 3);
    for (const y of [.21, 1.31]) for (let z = z0 + .45; z < z1 - .3; z += .8 + r() * .2) {
      const s = .55 + r() * .35; batch.add(M.carton, cx, y + s * .45, z, .86, s * .9, s);
    }
  }

  // ---------- low cover: jersey barriers (extruded profile, instanced) ----------
  const profile = new THREE.Shape([[-.3, 0], [.3, 0], [.3, .08], [.16, .32], [.11, LOW_COVER_H], [-.11, LOW_COVER_H], [-.16, .32], [-.3, .08]].map(([x, y]) => new THREE.Vector2(x, y)));
  const barrierGeo = new THREE.ExtrudeGeometry(profile, { depth: 2, bevelEnabled: false });
  barrierGeo.translate(0, 0, -1); barrierGeo.rotateY(Math.PI / 2);
  const barriers = new THREE.InstancedMesh(barrierGeo, new THREE.MeshStandardMaterial({ color: 0xc9c7c0, roughness: .92 }), layout.barriers.length);
  const o = new THREE.Object3D();
  layout.barriers.forEach((b, i) => { o.position.set(b.x, 0, b.z); o.rotation.set(0, b.rot, 0); o.scale.set(1, 1, 1); o.updateMatrix(); barriers.setMatrixAt(i, o.matrix); });
  barriers.castShadow = false; barriers.receiveShadow = true; barriers.computeBoundingSphere(); root.add(barriers);
  for (const b of layout.barriers) { // red/white reflector strip
    const along = Math.abs(Math.sin(b.rot)) > .7;
    batch.add(M.hazard, b.x, .62, b.z, along ? .34 : 1.6, .12, along ? 1.6 : .34);
  }

  // ---------- wooden crates ----------
  const crateList = []; const cr = rng(5);
  for (const c of layout.crates) for (let l = 0; l < c.layers; l++) crateList.push([c.x, CRATE.h * (l + .5), c.z, (cr() - .5) * .12]);
  const crates = new THREE.InstancedMesh(new THREE.BoxGeometry(CRATE.s, CRATE.h, CRATE.s), M.crate, crateList.length);
  crateList.forEach(([x, y, z, r], i) => { o.position.set(x, y, z); o.rotation.set(0, r, 0); o.updateMatrix(); crates.setMatrixAt(i, o.matrix); });
  crates.castShadow = false; crates.receiveShadow = true; crates.computeBoundingSphere(); root.add(crates);

  // ---------- floodlight masts just outside the walls ----------
  for (const [x, z] of [[-31.6, 8], [31.6, -8], [-31.6, -18], [31.6, 18], [-12, 31.6], [12, 31.6]]) {
    farBatch.add(M.dark, x, 8, z, .35, 16, .35);
    farBatch.add(M.dark, x, 16.1, z, 2.6, .5, .5);
    farBatch.add(M.lamp, x - Math.sign(x) * .05 * (Math.abs(x) > 31 ? 1 : 0), 15.75, z - Math.sign(z) * (Math.abs(z) > 31 ? .05 : 0), 2.4, .18, .4);
  }

  // a container hanging from the far STS crane spreader (merged into farBatch before build)
  const hang = { x: stsPositions[1], y: 19, z: -50, rot: Math.PI / 2, v: 1, far: true };
  farBatch.add(M.hazard, hang.x, hang.y + CONTAINER.h + .3, hang.z, 6.2, .35, 2.6);
  for (const dx of [-2, 2]) farBatch.beam(M.cable, [hang.x + dx, hang.y + CONTAINER.h + .45, hang.z], [hang.x + dx * .4, 25.6, hang.z], .07);
  farBatch.add(M.white, hang.x, 25.4, hang.z, 4.2, 1.2, 3);

  const batchMeshes = batch.build(root);
  for (const bm of batchMeshes) {
    if (bm.material === painted || bm.material === M.lamp || bm.material === M.glass || bm.count < 6) bm.castShadow = false;
  }
  farBatch.build(root, { castShadow: false, receiveShadow: true });

  // ---------- signs / callouts (single atlas mesh) ----------
  const signs = [
    ['RTG 03', 'BLOCK B  •  میانه', 0, ch + .55, 3.86, 0, 6.4, 1.1, 0],
    ['RTG 03', 'BLOCK B  •  میانه', 0, ch + .55, -3.86, Math.PI, 6.4, 1.1, 0],
    ['WAREHOUSE 07', 'انبار ۷  •  C', 21.2, 5.0, W.minZ - .02, Math.PI, 6.4, 2, 1],
    ['WAREHOUSE 02', 'انبار ۲  •  A', -21.2, 5.0, -W.minZ + .02, 0, 6.4, 2, 2],
    ['QUAY 4', 'اسکله  •  BERTH 4', -1.5, 3.4, 29.45, Math.PI, 5.2, 1.6, 3],
  ];
  {
    const cw = 512, chh = 160;
    const { canvas, ctx } = canvas2d(cw * 2, chh * 2);
    const drawn = new Set();
    for (const [t, sub, , , , , , , cell] of signs) {
      if (drawn.has(cell)) continue;
      drawn.add(cell);
      const col = cell % 2, row = Math.floor(cell / 2), ox = col * cw, oy = row * chh;
      ctx.save?.(); ctx.translate?.(ox, oy);
      ctx.fillStyle = '#1d2a33'; ctx.fillRect(0, 0, cw, chh);
      ctx.fillStyle = '#f2b01e'; ctx.fillRect(0, 0, cw, 12); ctx.fillRect(0, chh - 12, cw, 12);
      ctx.fillStyle = '#f1efe6'; ctx.font = `bold ${Math.round(chh * .38)}px sans-serif`; ctx.textAlign = 'center'; ctx.fillText(t, cw / 2, chh * .56);
      if (sub) { ctx.fillStyle = '#f2b01e'; ctx.font = `bold ${Math.round(chh * .16)}px sans-serif`; ctx.fillText(sub, cw / 2, chh * .82); }
      ctx.restore?.();
    }
    const signGeos = signs.map(([, , x, y, z, rot, w, hgt, cell]) => {
      const g = new THREE.PlaneGeometry(w, hgt);
      const uv = g.attributes.uv;
      const u0 = (cell % 2) * 0.5, u1 = u0 + 0.5;
      const row = Math.floor(cell / 2);
      const v1 = 1 - row * 0.5, v0 = v1 - 0.5;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
      g.rotateY(rot); g.translate(x, y, z);
      return g;
    });
    const signMesh = new THREE.Mesh(mergeGeometries(signGeos), new THREE.MeshBasicMaterial({ map: canvasTexture(canvas) }));
    root.add(signMesh);
  }

  // ---------- Kenney containers (yard stacks + ship deck), async ----------
  const placements = [];
  for (const c of layout.containers) for (let l = 0; l < c.stack; l++) placements.push({ x: c.x, y: l * CONTAINER.h, z: c.z, rot: c.rot, v: (c.variant + l) % 3 });
  const sr = rng(23);
  for (let bay = 0; bay < 11; bay++) {
    const x = shipX - 33 + bay * 6.35; if (bay === 5) continue; // gap = hatch
    for (let row = 0; row < 5; row++) {
      const levels = 1 + Math.floor(sr() * (bay > 8 ? 2 : 4));
      for (let l = 0; l < levels; l++) placements.push({ x, y: 7.5 + l * CONTAINER.h, z: shipZ + (row - 2) * 2.85, rot: Math.PI / 2, v: Math.floor(sr() * 3), far: true });
    }
  }
  placements.push(hang);

  const tintOf = (p, i) => CONTAINER_TINTS[(i * 7 + Math.round(Math.abs(p.x * 3 + p.z))) % CONTAINER_TINTS.length];
  const ready = assetUrl ? Promise.all(CONTAINER_IDS.map(id => createGltfLoader().loadAsync(assetUrl(KENNEY_DIR + id + '.glb')).then(g => g.scene)))
    .then(models => { addContainerInstances(root, models, placements, tintOf, tier); return root; })
    .catch((error) => { console.warn('Harbor containers fallback.', error); addFallbackContainers(root, placements); return root; })
    : Promise.resolve(addFallbackContainers(root, placements));

  // ---------- pickups / lighting ----------
  const pickups = createPickups(scene, layout.pickups);
  scene.add(new THREE.HemisphereLight(0xdfe9f2, 0x5b5649, 1.3));
  const sun = new THREE.DirectionalLight(0xffe8cc, 2.1);
  sun.position.set(20, 40, 10); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, far: 120 });
  sun.shadow.bias = -.0004; scene.add(sun);

  let time = 0;
  return {
    id: 'harbor',
    colliders,
    bounds: H,
    pickups,
    barrelSpots: layout.barrelSpots,
    playerSpawn: new THREE.Vector3(layout.playerSpawn.x, layout.playerSpawn.y, layout.playerSpawn.z),
    enemySpawns: layout.enemySpawns.map(s => new THREE.Vector3(s.x, 0, s.z)),
    atmosphere: { background: 0xa3b7c2, fog: [0xa3b7c2, 62, 185] },
    sky: { horizon: 0xbacbd4, zenith: 0x5c7c92, sun: [20, 40, 10] },
    grading: 'harbor',
    skyline: { skip: [1], seed: 19, minZ: -36 }, // no factories on the water side
    mapProps: false,
    ready,
    update(dt) { time += dt; waterTex.offset.set(time * .006, time * .011); },
  };
}

function addContainerInstances(root, models, placements, tintOf, tier = 'medium') {
  const o = new THREE.Object3D(); const m = new THREE.Matrix4();
  const splitFar = tier !== 'low';
  models.forEach((model, variant) => {
    for (const isFar of (splitFar ? [false, true] : [null])) {
      const list = placements.filter(p => p.v === variant && (!splitFar || !!p.far === isFar));
      if (!list.length) continue;
      model.updateMatrixWorld(true);
      let primIdx = 0;
      model.traverse((mesh) => {
        if (!mesh.isMesh) return;
        const inst = new THREE.InstancedMesh(mesh.geometry, mesh.material, list.length);
        list.forEach((p, i) => {
          o.position.set(p.x, p.y, p.z); o.rotation.set(0, p.rot, 0); o.scale.setScalar(CONTAINER_SCALE); o.updateMatrix();
          m.multiplyMatrices(o.matrix, mesh.matrixWorld); inst.setMatrixAt(i, m);
          inst.setColorAt(i, new THREE.Color(tintOf(p, i)));
        });
        inst.castShadow = splitFar && !isFar && primIdx === 0; inst.receiveShadow = splitFar ? !isFar : false;
        primIdx++;
        inst.computeBoundingSphere(); inst.matrixAutoUpdate = false; inst.updateMatrix();
        root.add(inst);
      });
    }
  });
}

function addFallbackContainers(root, placements) {
  const colors = [0x2f6db3, 0xb5452f, 0x3d8a4a];
  const geo = new THREE.BoxGeometry(CONTAINER.w, CONTAINER.h, CONTAINER.l); geo.translate(0, CONTAINER.h / 2, 0);
  const o = new THREE.Object3D();
  colors.forEach((color, v) => {
    const list = placements.filter(p => p.v === v); if (!list.length) return;
    const inst = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color, roughness: .7, metalness: .3 }), list.length);
    list.forEach((p, i) => { o.position.set(p.x, p.y, p.z); o.rotation.set(0, p.rot, 0); o.updateMatrix(); inst.setMatrixAt(i, o.matrix); });
    inst.castShadow = inst.receiveShadow = true; inst.computeBoundingSphere(); root.add(inst);
  });
  return root;
}
