import * as THREE from 'three';
import { createPickups } from '../world/World.js';
import { FLAT_PBR } from '../render/PBR.js';
import { BoxBatch, tint } from './BoxBatch.js';
import {
  SHAHRAK_HALF, SHAHRAK_WALL_H, FENCE_H, CAR, BUS, HOUSE, FENCE, SHOP,
  shahrakLayout, shahrakColliders,
} from './ShahrakLayout.js';

// v1.2 "Shahrak" — small staff-housing estate (Nuketown-style lessons, original
// Iranian setting). Everything is BoxBatch instanced boxes on the shared KTX2
// PBR library plus a few canvas textures (street paint, signs, bus livery).
// Budget (medium tier): ≈ 30 draw calls and < 40k triangles.

function rng(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }
function canvas2d(w, h) {
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true }) };
}
function canvasTexture(canvas) {
  const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 2; return t;
}

/** Street paint: centre dashes, kerb lines, zebra crossing, spawn hatches. */
function streetPaint() {
  const S = 1024, H = SHAHRAK_HALF, k = S / (2 * H);
  const { canvas, ctx } = canvas2d(S, S);
  const px = x => (x + H) * k, pz = z => (z + H) * k;
  ctx.clearRect?.(0, 0, S, S);
  ctx.fillStyle = 'rgba(240,236,220,.7)';
  for (let x = -H + 1; x < H; x += 3) if (Math.abs(x) > BUS.l / 2 + .5) ctx.fillRect(px(x), pz(0) - .07 * k, 1.6 * k, .14 * k);
  ctx.fillStyle = 'rgba(240,200,40,.6)';
  for (const z of [-7.25, 7.25]) ctx.fillRect(px(-H), pz(z) - .06 * k, 2 * H * k, .12 * k);
  // zebra crossings near the house gates
  ctx.fillStyle = 'rgba(245,242,232,.65)';
  for (const s of [1, -1]) for (let i = 0; i < 7; i++) ctx.fillRect(px(s * (-4.6 + i * .7)) - .2 * k, pz(s * 5.2) - 1.6 * k, .4 * k, 3.2 * k);
  ctx.fillStyle = 'rgba(242,176,30,.4)';
  for (const sz of [1, -1]) for (let i = 0; i < 7; i++) {
    ctx.save?.(); ctx.translate?.(px(-6.4 + i * 1.6), pz(sz * 20.6)); ctx.rotate?.(Math.PI / 4); ctx.fillRect(-.12 * k, -1 * k, .24 * k, 2 * k); ctx.restore?.();
  }
  return canvas;
}
function signTexture(title, sub, { bg = '#1f6f4a', fg = '#ffffff', w = 512, h = 160 } = {}) {
  const { canvas, ctx } = canvas2d(w, h);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = fg; ctx.lineWidth = 6; ctx.strokeRect?.(8, 8, w - 16, h - 16);
  ctx.fillStyle = fg; ctx.textAlign = 'center';
  ctx.font = `bold ${Math.round(h * .38)}px sans-serif`; ctx.fillText(title, w / 2, h * .52);
  if (sub) { ctx.font = `bold ${Math.round(h * .18)}px sans-serif`; ctx.fillText(sub, w / 2, h * .82); }
  return canvas;
}

export function buildShahrak(scene, { assetUrl, pbr = FLAT_PBR } = {}) {
  void assetUrl;
  const H = SHAHRAK_HALF;
  const layout = shahrakLayout();
  const colliders = shahrakColliders(layout);
  const root = new THREE.Group(); root.name = 'shahrak'; root.userData.batchable = true; scene.add(root);

  // ---------- materials ----------
  const plaster = pbr.material('plaster'), concrete = pbr.material('concrete'), plate = pbr.material('plate');
  const rust = pbr.material('rustmetal'), corr = pbr.material('corrugated'), planks = pbr.material('planks', { metres: 1.25 });
  const paint = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .55, metalness: .1 });
  const M = {
    asphalt: pbr.material('asphalt', { color: 0x9a9a9a }),
    tiles: tint(concrete, 0xc9b9a2), kerb: tint(concrete, 0xd8d4c8), concrete: tint(concrete, 0xb3ada0),
    wall: tint(plaster, 0xd9c7a6), house: tint(plaster, 0xf1e6cf), houseB: tint(plaster, 0xe7d4b3), shop: tint(plaster, 0xe9e2d6),
    brick: tint(plaster, 0xb4643f), floor: tint(planks, 0xa07a55), planks: tint(planks, 0x8d6a49), trunk: tint(planks, 0x6b5240),
    iron: tint(rust, 0x3a3d40), grille: tint(rust, 0x2e5d4b), dumpster: tint(plate, 0x3f6e3a), jersey: tint(concrete, 0xd9d4c4),
    cooler: tint(corr, 0xd6d6d0), tank: tint(rust, 0xc9cdd0), shutter: tint(corr, 0x8d9499), roof: tint(concrete, 0x9f988b),
    busRed: tint(paint, 0xc8352b), busWhite: tint(paint, 0xeeeeea), car0: tint(paint, 0xe9e4d6), car1: tint(paint, 0x2f5f8f),
    tyre: tint(rust, 0x1f1f1f), leaves: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .84 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x35505f, roughness: .15, metalness: .5, emissive: 0x0a141a }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xfff4d8, emissive: 0xfff0c8, emissiveIntensity: 1.3 }),
    cable: new THREE.MeshStandardMaterial({ color: 0x202020, roughness: .6 }),
  };

  // ---------- ground: asphalt street, tiled yards ----------
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), M.asphalt);
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; root.add(ground);
  const decal = new THREE.Mesh(new THREE.PlaneGeometry(2 * H, 2 * H), new THREE.MeshBasicMaterial({
    map: canvasTexture(streetPaint()), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
  }));
  decal.rotation.x = -Math.PI / 2; decal.position.y = .02; decal.renderOrder = 1; root.add(decal);

  const batch = new BoxBatch();
  const trees = [];
  // pavements/yards (thin slabs, players walk on y=0 so keep them 3 cm)
  for (const s of [1, -1]) {
    batch.add(M.tiles, 0, .015, s * 14.7, 2 * H, .03, 14.6);
    batch.add(M.kerb, 0, .06, s * 7.45, 2 * H, .12, .3);
  }

  // ---------- perimeter: brick estate wall with plaster coping ----------
  for (const b of colliders.slice(0, 4)) {
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ, x = (b.minX + b.maxX) / 2, z = (b.minZ + b.maxZ) / 2;
    batch.add(M.brick, x, SHAHRAK_WALL_H / 2, z, w, SHAHRAK_WALL_H, d);
    batch.add(M.kerb, x, SHAHRAK_WALL_H + .06, z, w + .12, .12, d + .12);
  }
  for (let t = -H + 2.75; t < H; t += 5.5) for (const [x, z] of [[t, -H], [t, H], [-H, t], [H, t]]) batch.add(M.wall, x, SHAHRAK_WALL_H / 2 + .1, z, .9, SHAHRAK_WALL_H + .2, .9);

  // ---------- houses (walls come straight from the colliders) ----------
  for (const b of layout.houseWalls) {
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ, h = b.maxY - b.minY;
    const north = b.minZ < 0;
    batch.add(h < 1.2 && b.minY === 0 && w < 1.5 && d < 3 ? M.planks : (north ? M.houseB : M.house), (b.minX + b.maxX) / 2, b.minY + h / 2, (b.minZ + b.maxZ) / 2, w, h, d);
  }
  for (const s of [1, -1]) {
    const minX = s > 0 ? HOUSE.minX : -HOUSE.maxX, maxX = s > 0 ? HOUSE.maxX : -HOUSE.minX;
    const minZ = s > 0 ? HOUSE.minZ : -HOUSE.maxZ, maxZ = s > 0 ? HOUSE.maxZ : -HOUSE.minZ;
    const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2, w = maxX - minX, d = maxZ - minZ;
    batch.add(M.floor, cx, .035, cz, w - .4, .04, d - .4); // wooden floor
    batch.add(M.roof, cx, HOUSE.h + .09, cz, w + .5, .18, d + .5); // flat roof slab
    // parapet
    batch.add(M.house, cx, HOUSE.h + .38, minZ - .2, w + .5, .4, .14); batch.add(M.house, cx, HOUSE.h + .38, maxZ + .2, w + .5, .4, .14);
    batch.add(M.house, minX - .2, HOUSE.h + .38, cz, .14, .4, d + .5); batch.add(M.house, maxX + .2, HOUSE.h + .38, cz, .14, .4, d + .5);
    // door lintels over the gaps
    const fz = s > 0 ? minZ + .15 : maxZ - .15, bz = s > 0 ? maxZ - .15 : minZ + .15;
    const fd = HOUSE.frontDoor.map(v => s * v), bd = HOUSE.backDoor.map(v => s * v);
    batch.add(M.house, (fd[0] + fd[1]) / 2, HOUSE.h - .5, fz, Math.abs(fd[1] - fd[0]), 1, .3);
    batch.add(M.house, (bd[0] + bd[1]) / 2, HOUSE.h - .5, bz, Math.abs(bd[1] - bd[0]), 1, .3);
    // green iron window grilles (bullets pass the gaps: collider only below the sill)
    const fw = HOUSE.frontWindow.map(v => s * v), fwx = (fw[0] + fw[1]) / 2, fww = Math.abs(fw[1] - fw[0]);
    for (let i = 0; i <= 5; i++) batch.add(M.grille, fw[0] + (fw[1] - fw[0]) * i / 5, (HOUSE.sill + HOUSE.lintel) / 2, fz - s * .2, .04, HOUSE.lintel - HOUSE.sill, .04);
    batch.add(M.grille, fwx, HOUSE.sill + .02, fz - s * .2, fww, .05, .05); batch.add(M.grille, fwx, HOUSE.lintel - .02, fz - s * .2, fww, .05, .05);
    const sw = HOUSE.sideWindow.map(v => s * v), sx = s > 0 ? maxX - .15 : minX + .15;
    for (let i = 0; i <= 5; i++) batch.add(M.grille, sx + s * .2, (HOUSE.sill + HOUSE.lintel) / 2, sw[0] + (sw[1] - sw[0]) * i / 5, .04, HOUSE.lintel - HOUSE.sill, .04);
    // roof: evaporative cooler + water tanks + TV antenna
    batch.add(M.cooler, cx + s * 2.6, HOUSE.h + .75, cz + s * .8, 1.1, 1.1, 1.1);
    batch.add(M.iron, cx + s * 2.6, HOUSE.h + .3, cz + s * .8, 1.2, .14, 1.2);
    batch.add(M.cooler, cx + s * 2.6, HOUSE.h + .5, cz - s * 1.1, .4, .4, 2.4); // duct
    batch.add(M.iron, cx - s * 3.4, HOUSE.h + 1.6, cz + s * 1.6, .05, 2.4, .05);
    batch.add(M.iron, cx - s * 3.4, HOUSE.h + 2.5, cz + s * 1.6, 1.2, .04, .04);
    trees.push({ cyl: true, x: cx - s * 1.2, z: cz - s * 1.8 }, { cyl: true, x: cx - s * .1, z: cz - s * 1.8 });
    // interior: carpet, sofa (decorative, low), kitchen cupboards along the counter
    batch.add(M.busRed, cx + s * 2.2, .06, cz + s * .6, 3.2, .02, 2.2, 0, 0x8a2a2a);
    batch.add(M.car1, cx + s * 4.4, .3, cz + s * 2.6, 2.2, .6, .7, 0, 0x5b3a2a);
  }

  // ---------- front-yard fences: brick base + iron railing ----------
  for (const b of layout.fences) {
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ, x = (b.minX + b.maxX) / 2, z = (b.minZ + b.maxZ) / 2;
    batch.add(M.brick, x, .3, z, w, .6, d + .06);
    batch.add(M.kerb, x, .63, z, w + .04, .06, d + .1);
    batch.add(M.grille, x, FENCE_H - .03, z, w, .05, .05);
    for (let t = b.minX + .15; t < b.maxX; t += .32) batch.add(M.grille, t, .9, z, .03, .52, .03);
    for (const ex of [b.minX, b.maxX]) batch.add(M.brick, ex, (FENCE_H + .2) / 2, z, .34, FENCE_H + .2, .34);
  }
  void FENCE;

  // ---------- corner shops (east lane) ----------
  for (const b of layout.shop) {
    const s = b.minZ > 0 ? 1 : -1;
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ, x = (b.minX + b.maxX) / 2, z = (b.minZ + b.maxZ) / 2;
    batch.add(M.shop, x, SHOP.h / 2, z, w, SHOP.h, d);
    batch.add(M.roof, x, SHOP.h + .08, z, w + .3, .16, d + .3);
    // rolling shutter + awning facing the street
    const fz = s > 0 ? b.minZ - .03 : b.maxZ + .03;
    batch.add(M.shutter, x, 1.25, fz, w - 1.2, 2.5, .05);
    batch.add(M.busRed, x, 2.85, fz - s * .55, w - .6, .06, 1.2, 0, s > 0 ? 0xc8352b : 0x2a6aa6);
  }

  // ---------- city bus (landmark) ----------
  {
    const { x, z, l, w, h } = BUS;
    batch.add(M.busWhite, x, .55 + (h - .55) / 2, z, l, h - .55, w);
    batch.add(M.busRed, x, .95, z, l + .02, .9, w + .02);
    batch.add(M.busRed, x, h - .1, z, l + .02, .2, w + .02);
    for (const s of [-1, 1]) {
      batch.add(M.glass, x - .4, 2.15, z + s * (w / 2 + .01), l - 2.2, .9, .02);
      batch.add(M.glass, x + s * (l / 2 + .01), 2.05, z, .02, 1.1, w - .4);
      for (const ax of [-3.4, 3.2]) batch.add(M.tyre, x + ax, .5, z + s * (w / 2 - .25), 1, 1, .4);
    }
    batch.add(M.iron, x, .3, z, l - 1, .5, w - .3);
    batch.add(M.lamp, x + l / 2 + .02, .9, z - .8, .02, .25, .35); batch.add(M.lamp, x + l / 2 + .02, .9, z + .8, .02, .25, .35);
    batch.add(M.cooler, x - 1.5, h + .2, z, 2.4, .4, 1.4);
  }

  // ---------- Paykans ----------
  for (const c of layout.cars) {
    const along = Math.abs(Math.sin(c.rot)) < .7, dir = c.v ? -1 : 1;
    const L = CAR.l, W = CAR.w, body = c.v ? M.car1 : M.car0;
    const put = (m, ox, y, oz, sx, sy, sz) => along ? batch.add(m, c.x + ox * dir, y, c.z + oz * dir, sx, sy, sz) : batch.add(m, c.x + oz * dir, y, c.z + ox * dir, sz, sy, sx);
    put(body, 0, .55, 0, L, .5, W);
    put(body, -.25, 1.12, 0, L * .5, .62, W - .12);
    put(M.glass, -.25, 1.12, 0, L * .5 + .02, .48, W - .1);
    put(M.iron, L / 2, .42, 0, .08, .16, W + .04); put(M.iron, -L / 2, .42, 0, .08, .16, W + .04);
    for (const ox of [-1.35, 1.3]) for (const oz of [-1, 1]) put(M.tyre, ox, .3, oz * (W / 2 - .12), .6, .6, .22);
    put(M.lamp, L / 2 + .01, .62, -.55, .02, .14, .24); put(M.lamp, L / 2 + .01, .62, .55, .02, .14, .24);
  }

  // ---------- props ----------
  for (const p of layout.props) {
    if (p.tag === 'dumpster') { batch.add(M.dumpster, p.x, p.h / 2, p.z, p.w, p.h, p.d); batch.add(M.iron, p.x, p.h + .03, p.z, p.w + .08, .06, p.d + .08); }
    else if (p.tag === 'pallet') {
      batch.add(M.planks, p.x, .07, p.z, p.w, .14, p.d);
      batch.add(M.brick, p.x, (p.h + .14) / 2, p.z, p.w - .08, p.h - .14, p.d - .08);
    } else if (p.tag === 'jersey') { batch.add(M.jersey, p.x, .35, p.z, p.w, .7, p.d); batch.add(M.jersey, p.x, (p.h + .7) / 2, p.z, p.w * .45, p.h - .7, p.d); }
    else { batch.add(M.cooler, p.x, p.h / 2, p.z, p.w, p.h, p.d); }
  }
  // trees: trunk + two leaf blobs (instanced icosahedra)
  for (const t of layout.trees) {
    batch.beam(M.trunk, [t.x, 0, t.z], [t.x + .1, 3, t.z + .05], .32);
    trees.push({ x: t.x + .1, z: t.z + .05 });
  }
  // street lamps (+ cable between them on the same side)
  for (const l of layout.lamps) {
    batch.add(M.iron, l.x, 2.5, l.z, .14, 5, .14);
    const toward = l.z > 0 ? -1 : 1;
    batch.add(M.iron, l.x, 4.95, l.z + toward * .6, .08, .08, 1.3);
    batch.add(M.lamp, l.x, 4.86, l.z + toward * 1.15, .3, .08, .5);
  }
  // power cables across the street
  for (const x of [-20.6, 20.6]) batch.beam(M.cable, [x, 6, -H], [x, 5.3, H], .03);

  // ---------- outside: apartment blocks behind the estate walls ----------
  const or = rng(5);
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2 + or() * .2, d = 34 + or() * 14;
    const w = 8 + or() * 8, dd = 6 + or() * 4, h = 6 + Math.floor(or() * 4) * 3;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    batch.add(M.house, x, h / 2, z, w, h, dd, a, or() < .4 ? 0xe2cfb0 : 0xffffff);
    batch.add(M.concrete, x, h + .15, z, w + .3, .3, dd + .3, a);
    for (let f = 1; f < h / 3; f++) batch.add(M.glass, x, f * 3, z, w + .04, .9, dd + .04, a);
  }

  // instanced round things: organic multi-cluster tree crowns + rooftop water tanks
  {
    const crowns = trees.filter(t => !t.cyl);
    const geo = new THREE.IcosahedronGeometry(1, 1); const o = new THREE.Object3D();
    const posAttr = geo.attributes.position;
    for (let vi = 0; vi < posAttr.count; vi++) {
      const vx = posAttr.getX(vi), vy = posAttr.getY(vi), vz = posAttr.getZ(vi);
      const bump = 1 + 0.14 * Math.sin(vx * 3.7 + vy * 2.3) * Math.cos(vz * 3.1 - vy * 1.9);
      posAttr.setXYZ(vi, vx * bump, vy * bump, vz * bump);
    }
    geo.computeVertexNormals();
    const clusters = [
      [0.0, 3.55, 0.0, 1.68, 1.24, 1.62, 0x4b7832],
      [0.52, 4.35, -0.32, 1.26, 1.05, 1.22, 0x5d8b3e],
      [-0.56, 3.92, 0.38, 1.18, 0.96, 1.15, 0x3f692a],
      [0.12, 4.88, 0.16, 0.88, 0.82, 0.86, 0x6b9947],
    ];
    const inst = new THREE.InstancedMesh(geo, M.leaves, crowns.length * clusters.length);
    const col = new THREE.Color();
    crowns.forEach((t, i) => {
      const rot = (i * 1.37) % (Math.PI * 2), c = Math.cos(rot), s = Math.sin(rot);
      clusters.forEach(([ox, y, oz, sx, sy, sz, hex], k) => {
        const idx = i * clusters.length + k;
        o.position.set(t.x + ox * c - oz * s, y, t.z + ox * s + oz * c);
        o.scale.set(sx, sy, sz);
        o.rotation.set(k * 0.2, rot + k * 0.8, 0);
        o.updateMatrix();
        inst.setMatrixAt(idx, o.matrix);
        col.setHex(hex);
        inst.setColorAt(idx, col);
      });
    });
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.castShadow = true; inst.receiveShadow = true; inst.computeBoundingSphere(); root.add(inst);
    const tanks = trees.filter(t => t.cyl);
    const tg = new THREE.CylinderGeometry(.42, .42, .95, 12);
    const tankMat = M.tank.material.clone(); tankMat.color.setHex(M.tank.color);
    const ti = new THREE.InstancedMesh(tg, tankMat, tanks.length);
    tanks.forEach((t, i) => { o.position.set(t.x, HOUSE.h + .66, t.z); o.scale.set(1, 1, 1); o.rotation.set(0, 0, 0); o.updateMatrix(); ti.setMatrixAt(i, o.matrix); });
    ti.castShadow = true; ti.computeBoundingSphere(); root.add(ti);
  }
  const meshes = batch.build(root);

  // signs: shop names and the estate name over the bus
  const signs = [
    ['سوپر مارکت', 'SUPER MARKET', (SHOP.minX + SHOP.maxX) / 2, 3.45, SHOP.minZ - .05, Math.PI, 4.2, 1.0, '#c8352b'],
    ['نانوایی', 'BAKERY', -(SHOP.minX + SHOP.maxX) / 2, 3.45, -SHOP.minZ + .05, 0, 4.2, 1.0, '#2a6aa6'],
    ['شهرک', 'خط ۱۲  •  LINE 12', BUS.x + BUS.l / 2 + .04, 2.55, BUS.z, Math.PI / 2, 2.2, .6, '#1f6f4a'],
    ['شهرک', 'خط ۱۲  •  LINE 12', BUS.x - BUS.l / 2 - .04, 2.55, BUS.z, -Math.PI / 2, 2.2, .6, '#1f6f4a'],
  ];
  for (const [t, sub, x, y, z, rot, w, hgt, bg] of signs) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, hgt), new THREE.MeshBasicMaterial({ map: canvasTexture(signTexture(t, sub, { bg, w: 512, h: Math.round(512 * hgt / w) })) }));
    m.position.set(x, y, z); m.rotation.y = rot; root.add(m);
  }

  // ---------- pickups / lighting (late-afternoon sun) ----------
  const pickups = createPickups(scene, layout.pickups);
  scene.add(new THREE.HemisphereLight(0xe4eef8, 0xa8967c, 1.38));
  const sun = new THREE.DirectionalLight(0xffe2bc, 2.6);
  sun.position.set(-26, 34, 18); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -27, right: 27, top: 27, bottom: -27, far: 110 });
  sun.shadow.bias = -.0004; sun.shadow.normalBias = .02; scene.add(sun);

  return {
    id: 'shahrak',
    colliders,
    bounds: H,
    pickups,
    barrelSpots: layout.barrelSpots,
    playerSpawn: new THREE.Vector3(layout.playerSpawn.x, layout.playerSpawn.y, layout.playerSpawn.z),
    playerSpawnYaw: -Math.PI / 2, // back yard: face east, down the yard towards the alley
    enemySpawns: layout.enemySpawns.map(s => new THREE.Vector3(s.x, 0, s.z)),
    atmosphere: { background: 0xb7cde0, fog: [0xd9cdb8, 45, 150] },
    sky: { horizon: 0xf0d9bc, zenith: 0x4a86c8, sun: [-26, 34, 18] },
    grading: 'desert',
    decalExtras: [],
    skyline: false,
    mapProps: false,
    ready: pbr.ready.then(() => root),
    stats: { boxes: batch.count, meshes: meshes.length },
    update() {},
  };
}
