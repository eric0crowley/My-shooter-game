import { openYaw } from '../modes/GunGame.js';
import * as THREE from 'three';
import { createPickups } from '../world/World.js';
import { FLAT_PBR } from '../render/PBR.js';
import { BoxBatch, tint } from './BoxBatch.js';
import {
  RANGE_HALF, RANGE_WALL_H, LOW_H, CONTAINER, TOWER, HOUSE, SHED,
  rangeLayout, rangeColliders,
} from './RangeLayout.js';

// v1.0 "Desert Range" (roadmap §5.5): a CODM-style sunny training range.
// Every surface uses the KTX2 PBR library with world-projected UVs, so one
// material serves all the boxes of its kind → one InstancedMesh per material.
// Budget (medium tier): ≈ 30 draw calls and < 45k triangles for the map.

function rng(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }
function canvas2d(w, h) {
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true }) };
}
function canvasTexture(canvas, { srgb = true } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 2; return t;
}

// ---------- small procedural textures (no files) ----------
function frondTexture() {
  const { canvas, ctx } = canvas2d(64, 256);
  ctx.clearRect?.(0, 0, 64, 256);
  ctx.strokeStyle = '#4b6b2a'; ctx.lineWidth = 4;
  ctx.beginPath?.(); ctx.moveTo?.(32, 256); ctx.lineTo?.(32, 4); ctx.stroke?.();
  for (let y = 250; y > 10; y -= 9) {
    const len = 28 * Math.sin(Math.PI * (y / 256)) + 4;
    ctx.fillStyle = y % 18 ? '#5f8a33' : '#4e7a2b';
    for (const s of [-1, 1]) {
      ctx.beginPath?.(); ctx.moveTo?.(32, y); ctx.lineTo?.(32 + s * len, y - 14); ctx.lineTo?.(32 + s * len * .9, y - 18); ctx.lineTo?.(32, y - 5); ctx.fill?.();
    }
  }
  return canvas;
}
function targetTexture() {
  const { canvas, ctx } = canvas2d(128, 128);
  ctx.fillStyle = '#f2efe6'; ctx.fillRect(0, 0, 128, 128);
  const rings = ['#d23a2a', '#f2efe6', '#d23a2a', '#f2efe6', '#d23a2a'];
  rings.forEach((c, i) => { ctx.fillStyle = c; ctx.beginPath?.(); ctx.arc?.(64, 64, 60 - i * 12, 0, Math.PI * 2); ctx.fill?.(); });
  ctx.fillStyle = '#1b1b1b'; ctx.fillRect(62, 4, 4, 120); ctx.fillRect(4, 62, 120, 4);
  return canvas;
}
function signTexture(title, sub, { bg = '#f2b01e', fg = '#1a1a1a', w = 512, h = 160 } = {}) {
  const { canvas, ctx } = canvas2d(w, h);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = fg; ctx.fillRect(0, 0, w, 10); ctx.fillRect(0, h - 10, w, 10);
  ctx.fillStyle = fg; ctx.font = `bold ${Math.round(h * .4)}px sans-serif`; ctx.textAlign = 'center'; ctx.fillText(title, w / 2, h * .55);
  if (sub) { ctx.font = `bold ${Math.round(h * .17)}px sans-serif`; ctx.fillText(sub, w / 2, h * .82); }
  return canvas;
}

/** Floor paint: firing-lane lines and 10/25/50 m distance marks, spawn hatches. */
function floorPaint() {
  const S = 1024, H = RANGE_HALF, k = S / (2 * H);
  const { canvas, ctx } = canvas2d(S, S);
  const px = x => (x + H) * k, pz = z => (z + H) * k;
  ctx.clearRect?.(0, 0, S, S);
  ctx.textAlign = 'center';
  // distance lines from the south firing line (z = 26) towards the north targets
  for (const [d, z] of [[10, 16], [25, 1], [50, -24]]) {
    ctx.fillStyle = 'rgba(245,242,230,.55)'; ctx.fillRect(px(-27), pz(z) - .1 * k, 6 * k, .2 * k); ctx.fillRect(px(21), pz(z) - .1 * k, 6 * k, .2 * k);
    ctx.font = `bold ${Math.round(1.4 * k)}px sans-serif`; ctx.fillStyle = 'rgba(210,58,42,.75)';
    ctx.fillText(d + ' m', px(-24), pz(z) + 1.6 * k); ctx.fillText(d + ' m', px(24), pz(z) + 1.6 * k);
  }
  // spawn zones (yellow hatch) on both ends
  ctx.fillStyle = 'rgba(242,176,30,.45)';
  for (const sz of [1, -1]) for (let i = 0; i < 9; i++) {
    ctx.save?.(); ctx.translate?.(px(-7 + i * 1.75), pz(sz * 28.4)); ctx.rotate?.(Math.PI / 4); ctx.fillRect(-.14 * k, -1.2 * k, .28 * k, 2.4 * k); ctx.restore?.();
  }
  // tyre tracks crossing mid
  ctx.strokeStyle = 'rgba(90,70,45,.18)'; ctx.lineWidth = .35 * k;
  for (const off of [-.9, .9]) { ctx.beginPath?.(); ctx.moveTo?.(px(-30), pz(8 + off)); ctx.bezierCurveTo?.(px(-10), pz(14 + off), px(10), pz(-14 + off), px(30), pz(-8 + off)); ctx.stroke?.(); }
  return canvas;
}

/** Distant mountain ring (one draw, vertex colours, never casts shadows). */
export function mountainGeometry({ radius = 104, segments = 72, seed = 7 } = {}) {
  const r = rng(seed); const peaks = [];
  for (let i = 0; i <= segments; i++) peaks.push(i === segments ? peaks[0] : 9 + r() * 14 + (r() < .2 ? 10 : 0));
  // smooth a little
  const h = peaks.map((v, i) => (v + (peaks[(i + 1) % segments] || v) + (peaks[(i - 1 + segments) % segments] || v)) / 3);
  h[segments] = h[0];
  const pos = [], col = [], idx = [];
  const base = new THREE.Color(0x9a8468), top = new THREE.Color(0xc2b296), far = new THREE.Color(0xa9a59a);
  for (let i = 0; i <= segments; i++) {
    const a = i / segments * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    const rr = radius + (i % 3) * 3;
    pos.push(c * rr, -1, s * rr); pos.push(c * rr, h[i], s * rr); pos.push(c * (rr + 12), h[i] * .55, s * (rr + 12));
    col.push(base.r, base.g, base.b); col.push(top.r, top.g, top.b); col.push(far.r, far.g, far.b);
    if (i < segments) {
      const o = i * 3;
      idx.push(o, o + 3, o + 1, o + 1, o + 3, o + 4, o + 1, o + 4, o + 2, o + 2, o + 4, o + 5);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** Low-poly tyre (lathe), 8 segments → 128 triangles. */
function tyreGeometry() {
  const p = [[.2, .03], [.25, 0], [.35, 0], [.38, .06], [.38, .2], [.35, .26], [.25, .26], [.2, .23], [.2, .03]]
    .map(([x, y]) => new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(p, 8);
}

export function buildRange(scene, { assetUrl, pbr = FLAT_PBR } = {}) {
  void assetUrl;
  const H = RANGE_HALF;
  const layout = rangeLayout();
  const colliders = rangeColliders(layout);
  const root = new THREE.Group(); root.name = 'desert-range'; root.userData.batchable = true; scene.add(root);

  // ---------- materials ----------
  // Few real materials; colour variants are per-instance tints (one draw each).
  const plaster = pbr.material('plaster'), concrete = pbr.material('concrete'), plate = pbr.material('plate');
  const rust = pbr.material('rustmetal'), corr = pbr.material('corrugated'), planks = pbr.material('planks', { metres: 1.25 });
  const paintMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .7 });
  const M = {
    sand: pbr.material('sand', { color: 0xd9bb8e }),
    wall: tint(plaster, 0xddd0b8), house: tint(plaster, 0xefe8dc),
    concrete: tint(concrete, 0xb9b2a4),
    yellow: tint(plate, 0xe3a91c), tank: tint(plate, 0x2f6fb8),
    corrugated: tint(corr, 0xd8d8d8), roof: tint(corr, 0x8f9396),
    dark: tint(rust, 0x4c4f52), tankBody: tint(rust, 0xd0d3d3),
    planks: tint(planks, 0xa98260), trunk: tint(planks, 0x7c6047), pole: tint(planks, 0x5f4c3b),
    bags: pbr.material('sand', { color: 0xb59d78, metres: 1.2, macro: .3 }),
    red: tint(paintMat, 0xb8352a), tape: tint(paintMat, 0xf2c21b), shutter: tint(paintMat, 0x3b7fa6),
    glass: new THREE.MeshStandardMaterial({ color: 0x3f6178, roughness: .2, metalness: .4, emissive: 0x0b1a24 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xfff4d8, emissive: 0xfff0c8, emissiveIntensity: 1.4 }),
    cable: new THREE.MeshStandardMaterial({ color: 0x222222, roughness: .6 }),
  };

  // ---------- ground ----------
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), M.sand); // play area + desert beyond the walls
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; root.add(floor);
  const paint = new THREE.Mesh(new THREE.PlaneGeometry(2 * H, 2 * H), new THREE.MeshBasicMaterial({
    map: canvasTexture(floorPaint()), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
  }));
  paint.rotation.x = -Math.PI / 2; paint.position.y = .02; paint.renderOrder = 1; root.add(paint);

  const batch = new BoxBatch();
  const farBatch = batch; // v1.0: one batch → one draw per material (scenery included)
  const tankCylinders = [], tankRoof = [];

  // ---------- perimeter: block wall with a red stripe and concrete coping ----------
  for (const b of colliders.slice(0, 4)) {
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ, x = (b.minX + b.maxX) / 2, z = (b.minZ + b.maxZ) / 2;
    batch.add(M.wall, x, RANGE_WALL_H / 2, z, w, RANGE_WALL_H, d);
    batch.add(M.red, x, 1.05, z, w + .02, .32, d + .02);
    batch.add(M.concrete, x, RANGE_WALL_H + .06, z, w + .14, .12, d + .14);
    batch.add(M.concrete, x, .2, z, w + .06, .4, d + .06);
  }
  // wall pilasters every 6 m with architectural plinth & cornice capitals
  for (let t = -H + 3; t < H; t += 6) {
    for (const [x, z] of [[t, -H], [t, H], [-H, t], [H, t]]) {
      batch.addPillarTrim(M.wall, x, z, 0, RANGE_WALL_H + .1, 1.15, { trimMat: M.concrete });
    }
  }

  // ---------- central watchtower (landmark) ----------
  {
    const { x, z, base, h, top } = TOWER, half = base / 2;
    batch.add(M.concrete, x, h / 2, z, base, h, base);
    batch.addCorniceBand(M.concrete, x, h + .08, z, base, base, .24, .16);
    batch.addDoorFrame(M.dark, x, 0, z + half + .04, 1.35, 2.2, .16, { axis: 'z', trimMat: M.concrete });
    batch.add(M.red, x, h - .2, z, base + .02, .18, base + .02);
    // yellow steel legs + braces
    const legTop = top - 1.9;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) batch.add(M.yellow, x + sx * (half - .12), (h + legTop) / 2, z + sz * (half - .12), .22, legTop - h, .22);
    for (const s of [-1, 1]) {
      batch.beam(M.yellow, [x - half + .12, h, z + s * (half - .12)], [x + half - .12, legTop, z + s * (half - .12)], .1);
      batch.beam(M.yellow, [x + s * (half - .12), h, z - half + .12], [x + s * (half - .12), legTop, z + half - .12], .1);
    }
    batch.add(M.tankBody, x, (h + legTop) / 2, z, base - .7, legTop - h - .2, base - .7); // inner tank fills the collider
    // cabin: floor, half walls, roof
    batch.add(M.yellow, x, legTop + .08, z, base + .5, .16, base + .5);
    for (const [dx, dz, w, d] of [[0, half + .2, base + .5, .08], [0, -half - .2, base + .5, .08], [half + .2, 0, .08, base + .5], [-half - .2, 0, .08, base + .5]]) {
      batch.add(M.corrugated, x + dx, legTop + .65, z + dz, w, 1, d, 0, 0xe2b13c);
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) batch.add(M.yellow, x + sx * (half + .2), legTop + 1.1, z + sz * (half + .2), .12, 1.9, .12);
    batch.add(M.roof, x, top + .05, z, base + 1.1, .12, base + 1.1);
    batch.add(M.lamp, x, top - .1, z, .5, .1, .5);
    // ladder on the south face (decorative, flush)
    for (const sx of [-.32, .32]) batch.add(M.yellow, x + sx, (h + legTop + 1) / 2, z + half + .05, .06, legTop + 1 - h, .06);
    for (let y = h + .3; y < legTop + .9; y += .35) batch.add(M.yellow, x, y, z + half + .05, .62, .04, .04);
  }

  // ---------- containers ----------
  const containerColors = [0x2f6db3, 0xb5452f, 0x3d8a4a, 0xd9c7a0, 0xc06a2c, 0x7b8c94];
  let ci = 0;
  for (const c of layout.containers) {
    const along = Math.abs(Math.sin(c.rot)) > .7;
    const sx = along ? CONTAINER.l : CONTAINER.w, sz = along ? CONTAINER.w : CONTAINER.l;
    if (c.kind === 'tank') {
      // ISO tank container: blue frame + white cylinder
      const y = CONTAINER.h / 2;
      for (const ex of [-1, 1]) for (const ez of [-1, 1]) batch.add(M.tank, c.x + ex * (sx / 2 - .1), y, c.z + ez * (sz / 2 - .1), .2, CONTAINER.h, .2);
      for (const yy of [.1, CONTAINER.h - .1]) {
        batch.add(M.tank, c.x, yy, c.z + sz / 2 - .1, sx, .2, .2); batch.add(M.tank, c.x, yy, c.z - sz / 2 + .1, sx, .2, .2);
        batch.add(M.tank, c.x + sx / 2 - .1, yy, c.z, .2, .2, sz); batch.add(M.tank, c.x - sx / 2 + .1, yy, c.z, .2, .2, sz);
      }
      tankCylinders.push(c);
      continue;
    }
    for (let l = 0; l < c.stack; l++) {
      const y = l * CONTAINER.h + CONTAINER.h / 2;
      const color = c.kind === 'platform' ? 0xe3a91c : containerColors[(ci++ * 5 + (c.v ? 3 : 0)) % containerColors.length];
      batch.add(M.corrugated, c.x, y, c.z, sx, CONTAINER.h - .02, sz, 0, color);
      for (const ex of [-1, 1]) for (const ez of [-1, 1]) batch.add(M.dark, c.x + ex * (sx / 2 - .06), y, c.z + ez * (sz / 2 - .06), .14, CONTAINER.h, .14);
      // door end: locking bars
      const endX = along ? c.x + (sx / 2 + .02) * (c.v ? -1 : 1) : c.x, endZ = along ? c.z : c.z + (sz / 2 + .02) * (c.v ? -1 : 1);
      for (const o of [-.6, -.25, .25, .6]) batch.add(M.dark, endX + (along ? 0 : o), y, endZ + (along ? o : 0), along ? .04 : .05, CONTAINER.h - .3, along ? .05 : .04);
    }
    if (c.kind === 'platform') {
      // yellow railing on top
      const yTop = CONTAINER.h;
      for (const s of [-1, 1]) {
        batch.add(M.yellow, c.x, yTop + 1, c.z + s * (sz / 2 - .05), sx, .06, .06);
        batch.add(M.yellow, c.x + s * (sx / 2 - .05), yTop + 1, c.z, .06, .06, sz);
      }
      for (let i = 0; i <= 4; i++) for (const s of [-1, 1]) batch.add(M.yellow, c.x - sx / 2 + .05 + i * (sx - .1) / 4, yTop + .5, c.z + s * (sz / 2 - .05), .06, 1, .06);
    }
  }

  // ---------- tyre walls with yellow tape ----------
  const tyres = [];
  const tr = rng(31);
  for (const t of layout.tyres) {
    const along = Math.abs(Math.sin(t.rot)) > .7;
    const cols = Math.max(1, Math.round(t.len / .76));
    for (let i = 0; i < cols; i++) {
      const o = -t.len / 2 + (i + .5) * t.len / cols;
      for (let l = 0; l < 4; l++) {
        tyres.push({ x: t.x + (along ? 0 : o) + (tr() - .5) * .05, y: l * .27, z: t.z + (along ? o : 0) + (tr() - .5) * .05, painted: tr() < .18 });
      }
    }
    const w = along ? .82 : t.len + .04, d = along ? t.len + .04 : .82;
    batch.add(M.tape, t.x, .82, t.z, w, .09, d);
    batch.add(M.tape, t.x, .3, t.z, w, .07, d);
  }

  // ---------- sandbags ----------
  const sr = rng(41);
  for (const s of layout.sandbags) {
    const along = Math.abs(Math.sin(s.rot)) > .7;
    const cols = Math.max(1, Math.round(s.len / .56));
    for (let row = 0; row < 4; row++) for (let i = 0; i < cols; i++) for (const dd of [-.17, .17]) {
      const o = -s.len / 2 + (i + .5 + (row % 2 ? .5 : 0)) * s.len / cols;
      if (o > s.len / 2) continue;
      const bx = s.x + (along ? dd : o), bz = s.z + (along ? o : dd);
      batch.add(M.bags, bx, .14 + row * .27, bz, along ? .34 : .56, .26, along ? .56 : .34, (sr() - .5) * .14, sr() < .5 ? 0xffffff : 0xe6dccb);
    }
    batch.add(M.bags, s.x, LOW_H - .05, s.z, along ? .62 : s.len, .12, along ? s.len : .62);
  }

  // ---------- crates ----------
  for (const c of layout.crates) for (let l = 0; l < c.layers; l++) {
    const rot = (c.x * 7 + l) % 3 * .08;
    batch.add(M.planks, c.x, .625 + l * 1.25, c.z, 1.28, 1.24, 1.28, rot);
    batch.add(M.dark, c.x, .625 + l * 1.25, c.z, 1.32, .1, 1.32, rot);
  }

  // ---------- plaster houses (west & mirrored east) ----------
  for (const b of layout.houseWalls) {
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ, h = b.maxY, x = (b.minX + b.maxX) / 2, z = (b.minZ + b.maxZ) / 2;
    if (h < 1.5) { batch.add(M.planks, x, h - .04, z, w, .08, d); for (const sx of [-1, 1]) batch.add(M.dark, x + sx * (w / 2 - .08), h / 2, z, .08, h, d - .1); continue; }
    batch.add(M.house, x, h / 2, z, w, h, d);
    batch.add(M.concrete, x, .25, z, w + .04, .5, d + .04);
  }
  for (const s of [1, -1]) {
    const minX = s > 0 ? HOUSE.minX : -HOUSE.maxX, maxX = s > 0 ? HOUSE.maxX : -HOUSE.minX;
    const minZ = s > 0 ? HOUSE.minZ : -HOUSE.maxZ, maxZ = s > 0 ? HOUSE.maxZ : -HOUSE.minZ;
    const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
    batch.add(M.concrete, cx, HOUSE.h + .12, cz, maxX - minX + .3, .24, maxZ - minZ + .3);
    // parapet
    batch.add(M.house, cx, HOUSE.h + .45, minZ - .1, maxX - minX + .3, .45, .15); batch.add(M.house, cx, HOUSE.h + .45, maxZ + .1, maxX - minX + .3, .45, .15);
    batch.add(M.house, minX - .1, HOUSE.h + .45, cz, .15, .45, maxZ - minZ + .3); batch.add(M.house, maxX + .1, HOUSE.h + .45, cz, .15, .45, maxZ - minZ + .3);
    // door lintels (south/north/east gaps)
    const lintel = (x, z, w, d) => batch.add(M.house, x, HOUSE.h - .5, z, w, 1, d);
    const sd = HOUSE.southDoor, nd = HOUSE.northDoor, ed = HOUSE.eastDoor;
    lintel(s * (sd[0] + sd[1]) / 2, s * (HOUSE.maxZ - .15), Math.abs(sd[1] - sd[0]), .3);
    lintel(s * (nd[0] + nd[1]) / 2, s * (HOUSE.minZ + .15), Math.abs(nd[1] - nd[0]), .3);
    lintel(s * (HOUSE.maxX - .15), s * (ed[0] + ed[1]) / 2, .3, Math.abs(ed[1] - ed[0]));
    // blue shutters + dark window on the outer west face and a water tank on the roof
    const wx = s > 0 ? minX - .03 : maxX + .03;
    for (const wz of [cz - 2, cz + 2]) { batch.add(M.glass, wx, 1.9, wz, .04, 1, .9); batch.add(M.shutter, wx, 1.9, wz - .65 * s, .05, 1.05, .4); batch.add(M.shutter, wx, 1.9, wz + .65 * s, .05, 1.05, .4); }
    tankRoof.push({ x: cx - s * 2.2, z: cz - s * 1.5 });
    // AC unit
    batch.add(M.tankBody, cx + s * 2.4, HOUSE.h + .55, cz + s * 1.6, .9, .6, .7);
  }

  // ---------- firing sheds ----------
  for (const s of [1, -1]) {
    const minX = s > 0 ? SHED.minX : -SHED.maxX, maxX = s > 0 ? SHED.maxX : -SHED.minX;
    const minZ = s > 0 ? SHED.minZ : -SHED.maxZ, maxZ = s > 0 ? SHED.maxZ : -SHED.minZ;
    const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
    for (const x of [minX, maxX]) for (const z of [minZ, maxZ]) batch.add(M.yellow, x, SHED.h / 2, z, SHED.pillar, SHED.h, SHED.pillar);
    for (const z of [minZ, maxZ]) batch.add(M.yellow, cx, SHED.h - .1, z, maxX - minX + .3, .2, .2);
    batch.add(M.roof, cx, SHED.h + .1, cz, maxX - minX + 1.2, .1, maxZ - minZ + 1.4);
    for (const x of [cx - 2.4, cx, cx + 2.4]) batch.add(M.lamp, x, SHED.h - .06, cz, .7, .06, .25);
    batch.add(M.concrete, cx, .04, cz, maxX - minX + .4, .08, maxZ - minZ + .4);
    for (const [x, z, w, d, h] of [SHED.table, SHED.weaponCrate]) {
      const tx = s * x, tz = s * z;
      if (h > .8) { batch.add(M.planks, tx, h - .04, tz, w, .08, d); for (const ex of [-1, 1]) batch.add(M.dark, tx + ex * (w / 2 - .06), (h - .08) / 2, tz, .08, h - .08, d - .1); }
      else batch.add(M.tank, tx, h / 2, tz, w, h, d);
    }
  }

  // ---------- palms (in play) ----------
  const fronds = [];
  const palmAt = (x, z, h, seed, target = batch) => {
    const r = rng(seed); let px = x, pz = z; const lean = r() * Math.PI * 2, bend = .25 + r() * .25;
    for (let i = 0; i < 5; i++) {
      const y0 = i * h / 5, y1 = (i + 1) * h / 5;
      const nx = x + Math.cos(lean) * bend * ((i + 1) / 5) ** 2, nz = z + Math.sin(lean) * bend * ((i + 1) / 5) ** 2;
      target.beam(M.trunk, [px, y0, pz], [nx, y1, nz], .32 - i * .03);
      px = nx; pz = nz;
    }
    for (let i = 0; i < 9; i++) fronds.push({ x: px, y: h, z: pz, yaw: i / 9 * Math.PI * 2 + r() * .3, pitch: .35 + r() * .45, len: 2.4 + r() * .8 });
  };
  layout.palms.forEach((p, i) => palmAt(p.x, p.z, 6.2 + (i % 3) * .5, 100 + i));

  // ---------- outside the walls: palms, low houses, power line ----------
  const or = rng(77);
  for (let i = 0; i < 14; i++) {
    const a = or() * Math.PI * 2, d = 36 + or() * 22;
    palmAt(Math.cos(a) * d, Math.sin(a) * d, 6 + or() * 3, 300 + i, farBatch);
  }
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2 + or() * .3, d = 44 + or() * 25, w = 5 + or() * 6, dd = 4 + or() * 5, h = 3 + or() * 3.5;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    farBatch.add(M.house, x, h / 2, z, w, h, dd, a, or() < .3 ? 0xe9d6b4 : 0xffffff);
    farBatch.add(M.concrete, x, h + .15, z, w + .3, .3, dd + .3, a);
  }
  const poles = [];
  for (let z = -90; z <= 90; z += 22) poles.push([41, z]);
  for (const [x, z] of poles) {
    farBatch.add(M.pole, x, 4.5, z, .26, 9, .26);
    farBatch.add(M.pole, x, 8.4, z, 2.4, .16, .16);
  }
  for (let i = 0; i < poles.length - 1; i++) for (const dx of [-1.05, 0, 1.05]) {
    const [x0, z0] = poles[i], [, z1] = poles[i + 1], zm = (z0 + z1) / 2;
    farBatch.beam(M.cable, [x0 + dx, 8.5, z0], [x0 + dx, 7.7, zm], .03);
    farBatch.beam(M.cable, [x0 + dx, 7.7, zm], [x0 + dx, 8.5, z1], .03);
  }

  // ---------- build the batches ----------

  // tyres (instanced lathe)
  {
    const inst = new THREE.InstancedMesh(tyreGeometry(), new THREE.MeshStandardMaterial({ color: 0x2b2b2b, roughness: .92 }), tyres.length);
    const o = new THREE.Object3D(); const c = new THREE.Color();
    tyres.forEach((t, i) => { o.position.set(t.x, t.y, t.z); o.rotation.set(0, t.x * 3 + t.z, 0); o.updateMatrix(); inst.setMatrixAt(i, o.matrix); inst.setColorAt(i, c.set(t.painted ? 0xe9c23a : 0xffffff)); });
    inst.castShadow = inst.receiveShadow = true; inst.computeBoundingSphere(); root.add(inst);
  }
  // cylinders: ISO tank bodies and rooftop water tanks
  {
    const geo = new THREE.CylinderGeometry(1, 1, 1, 14, 1); const o = new THREE.Object3D();
    const list = [];
    for (const c of tankCylinders) {
      const along = Math.abs(Math.sin(c.rot)) > .7;
      list.push({ x: c.x, y: CONTAINER.h / 2, z: c.z, r: 1.08, len: CONTAINER.l - .5, rx: along ? 0 : Math.PI / 2, rz: along ? Math.PI / 2 : 0 });
    }
    for (const t of tankRoof) list.push({ x: t.x, y: HOUSE.h + .95, z: t.z, r: .55, len: 1.1, rx: 0, rz: 0 });
    const inst = new THREE.InstancedMesh(geo, rust, list.length); const c = new THREE.Color(0xd0d3d3);
    list.forEach((p, i) => { o.position.set(p.x, p.y, p.z); o.rotation.set(p.rx, 0, p.rz); o.scale.set(p.r, p.len, p.r); o.updateMatrix(); inst.setMatrixAt(i, o.matrix); inst.setColorAt(i, c); });
    inst.castShadow = inst.receiveShadow = true; inst.computeBoundingSphere(); root.add(inst);
  }
  // palm fronds (alpha-tested planes, both sides)
  {
    const geo = new THREE.PlaneGeometry(.9, 1); geo.translate(0, .5, 0); geo.rotateX(-Math.PI / 2); // extends along −z
    const mat = new THREE.MeshStandardMaterial({ map: canvasTexture(frondTexture()), alphaTest: .45, side: THREE.DoubleSide, roughness: .85 });
    const inst = new THREE.InstancedMesh(geo, mat, fronds.length); const o = new THREE.Object3D();
    fronds.forEach((f, i) => { o.position.set(f.x, f.y, f.z); o.rotation.set(-f.pitch, f.yaw, 0, 'YXZ'); o.scale.set(1, 1, f.len); o.updateMatrix(); inst.setMatrixAt(i, o.matrix); });
    inst.castShadow = true; inst.computeBoundingSphere(); root.add(inst);
  }
  // targets on the end walls (bullets hit the wall right behind them)
  {
    const geo = new THREE.CircleGeometry(.45, 20);
    const mat = new THREE.MeshStandardMaterial({ map: canvasTexture(targetTexture()), roughness: .8 });
    const spots = [];
    for (const x of [-18, -14, -10, 10, 14, 18]) { spots.push({ x, y: 1.6, z: -H + .52, ry: 0 }); spots.push({ x: -x, y: 1.6, z: H - .52, ry: Math.PI }); }
    for (const z of [20, 4]) { spots.push({ x: -H + .52, y: 1.5, z, ry: Math.PI / 2 }); spots.push({ x: H - .52, y: 1.5, z: -z, ry: -Math.PI / 2 }); }
    const inst = new THREE.InstancedMesh(geo, mat, spots.length); const o = new THREE.Object3D();
    spots.forEach((p, i) => { o.position.set(p.x, p.y, p.z); o.rotation.set(0, p.ry, 0); o.scale.setScalar(1); o.updateMatrix(); inst.setMatrixAt(i, o.matrix); });
    inst.computeBoundingSphere(); root.add(inst);
    // backing boards
    for (const p of spots) batch.add(M.planks, p.x - Math.sin(p.ry) * .02, p.y - .15, p.z - Math.cos(p.ry) * .02, 1.1, 1.5, .04, p.ry);
  }
  const meshes = batch.build(root);
  // mountains
  {
    const mount = new THREE.Mesh(mountainGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }));
    mount.frustumCulled = false; mount.name = 'mountains'; root.add(mount);
  }
  // signs
  const signs = [
    ['RANGE 01', 'میدان تیر  •  FIRING LINE', 23.6, 3.0, SHED.minZ - .7, Math.PI, 4.4, 1.1],
    ['RANGE 02', 'میدان تیر  •  FIRING LINE', -23.6, 3.0, -SHED.minZ + .7, 0, 4.4, 1.1],
    ['TOWER', 'برج دیده‌بانی', 0, 2.1, TOWER.base / 2 + .03, 0, 2.4, .7],
    ['TOWER', 'برج دیده‌بانی', 0, 2.1, -TOWER.base / 2 - .03, Math.PI, 2.4, .7],
  ];
  for (const [t, sub, x, y, z, rot, w, hgt] of signs) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, hgt), new THREE.MeshBasicMaterial({ map: canvasTexture(signTexture(t, sub, { w: 512, h: Math.round(512 * hgt / w) })) }));
    m.position.set(x, y, z); m.rotation.y = rot; root.add(m);
  }

  // ---------- pickups / lighting ----------
  const pickups = createPickups(scene, layout.pickups);
  scene.add(new THREE.HemisphereLight(0xd6e8f7, 0xb69a70, 1.35));
  const sun = new THREE.DirectionalLight(0xfff0d2, 2.7);
  sun.position.set(24, 44, 16); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -36, right: 36, top: 36, bottom: -36, far: 120 });
  sun.shadow.bias = -.0004; sun.shadow.normalBias = .02; scene.add(sun);

  return {
    id: 'range',
    colliders,
    bounds: H,
    pickups,
    barrelSpots: layout.barrelSpots,
    playerSpawnYaw: openYaw(layout.playerSpawn, colliders),
    playerSpawn: new THREE.Vector3(layout.playerSpawn.x, layout.playerSpawn.y, layout.playerSpawn.z),
    enemySpawns: layout.enemySpawns.map(s => new THREE.Vector3(s.x, 0, s.z)),
    atmosphere: { background: 0xa9cbe8, fog: [0xd8d6cc, 70, 200] },
    sky: { horizon: 0xd9e4ea, zenith: 0x3f86d6, sun: [24, 44, 16] },
    grading: 'desert',
    // shell casings on the firing tables and on the ground under the sheds
    decalExtras: [1, -1].flatMap(sg => [
      { x: sg * SHED.table[0], y: SHED.table[4] + .006, z: sg * SHED.table[1], w: 1.6, h: .6, cell: 11 },
      { x: sg * (SHED.table[0] - .2), z: sg * (SHED.table[1] - 1.1), w: 1.4, h: 1.4, rot: .7, cell: 11 },
      { x: sg * (SHED.table[0] + 1.6), z: sg * (SHED.table[1] - .9), w: 1.1, h: 1.1, rot: 2.1, cell: 11 },
    ]),
    skyline: false,
    mapProps: false,
    ready: pbr.ready.then(() => root),
    stats: { boxes: batch.count, tyres: tyres.length, fronds: fronds.length, meshes: meshes.length },
    update() {},
  };
}
