import * as THREE from 'three';
import { createPickups } from '../world/World.js';
import { FLAT_PBR } from '../render/PBR.js';
import { BoxBatch, finishPlate, FINISH_LIFT } from './BoxBatch.js';
import { loadModelProps } from './ModelProps.js';
import {
  LENJ_HALF, DECK_Y, QUAY_X, HULL, STAIRS, STEP, CABIN, MARKET, SHEDS, SITES, BADGIR,
  lenjLayout, lenjColliders, lenjZoneAt, stepRange,
} from './LenjLayout.js';

// v1.5 "Lenj Dock" (اسکلهٔ لنج) — a Persian Gulf boatyard on a hot afternoon.
// Boxes are BoxBatch instances (one draw per material); the unfinished lenj is
// one lofted hull mesh with a canvas plank texture; boats, cargo, tyres and
// palms are Sketchfab models (CC BY, instanced — see ModelProps.js), with box
// stand-ins when a model is missing (tests / offline).

function rng(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }
function canvas2d(w, h) { const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h; return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true }) }; }
function canvasTexture(canvas, repeat = false) {
  const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 2;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  return t;
}

/** Hull planks: v 0 = gunwale (teal + white bands), teak strakes, lime-white bottom (chunam). */
function hullCanvas() {
  const W = 512, H = 512, { canvas, ctx } = canvas2d(W, H), r = rng(31);
  ctx.fillStyle = '#7a4a26'; ctx.fillRect(0, 0, W, H);
  const strake = 26;
  for (let y = 0; y < H; y += strake) {
    for (let x = -(y * 7 % 180); x < W; x += 150 + Math.floor(r() * 60)) {
      const v = 100 + Math.floor(r() * 40);
      ctx.fillStyle = `rgb(${v + 22},${Math.floor(v * .62)},${Math.floor(v * .34)})`; ctx.fillRect(x + 1, y + 1, 200, strake - 2);
      ctx.fillStyle = 'rgba(30,16,8,.55)'; ctx.fillRect(x, y, 2, strake); // butt joint
    }
    ctx.fillStyle = 'rgba(28,14,6,.6)'; ctx.fillRect(0, y, W, 2); // caulked seam
  }
  ctx.fillStyle = '#1f6f78'; ctx.fillRect(0, 0, W, 38); // teal gunwale band
  ctx.fillStyle = '#efe8d6'; ctx.fillRect(0, 38, W, 10); ctx.fillRect(0, 54, W, 4);
  ctx.fillStyle = '#e9e1cc'; ctx.fillRect(0, H * .74, W, H * .26); // chunam bottom
  for (let i = 0; i < 260; i++) { ctx.fillStyle = `rgba(120,100,70,${.08 + r() * .15})`; ctx.fillRect(r() * W, H * .74 + r() * H * .26, 2 + r() * 10, 1 + r() * 3); }
  ctx.fillStyle = 'rgba(70,40,20,.5)'; ctx.fillRect(0, H * .74 - 3, W, 5);
  return canvas;
}

/** Sea: deep Gulf turquoise with sun glints. */
function waterCanvas() {
  const S = 256, { canvas, ctx } = canvas2d(S, S), r = rng(5);
  ctx.fillStyle = '#2f8a96'; ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 520; i++) {
    const x = r() * S, y = r() * S, l = 6 + r() * 26, a = .05 + r() * .16;
    ctx.fillStyle = r() < .55 ? `rgba(190,240,236,${a})` : `rgba(10,60,80,${a})`; ctx.fillRect(x, y, l, 1.5);
  }
  return canvas;
}

const halfBeam = (x) => {
  if (x < HULL.main.minX) return 2.0 + (x - HULL.stern.minX) / (HULL.main.minX - HULL.stern.minX) * .5;
  if (x <= 5) return 2.5;
  const t = Math.min(1, (x - 5) / 3.6); return Math.max(.04, 2.5 * Math.sqrt(1 - t * t));
};
const keelY = (x) => .55 + (x > 4 ? ((x - 4) / 4.6) ** 2 * 1.5 : 0) + (x < -6 ? ((-6 - x) / 3.2) ** 2 * .9 : 0);
const BOW_TIP = 8.6;

/** Lofted hull from the gunwale (DECK_Y) down to the keel; stern closed by a transom. */
function hullGeometry() {
  const xs = []; for (let x = HULL.stern.minX; x < BOW_TIP - 1e-6; x += .4) xs.push(x); xs.push(BOW_TIP);
  const N = 9, pos = [], uv = [], idx = [];
  const ring = (x, side) => {
    const hb = halfBeam(x), ky = keelY(x), pts = [];
    for (let i = 0; i <= N; i++) { const a = i / N * Math.PI / 2; pts.push([x, DECK_Y - (DECK_Y - ky) * Math.sin(a), side * hb * Math.cos(a) ** .7]); }
    return pts;
  };
  for (const side of [1, -1]) {
    const base = pos.length / 3;
    xs.forEach((x) => {
      let g = 0, prev = null;
      for (const p of ring(x, side)) { if (prev) g += Math.hypot(p[1] - prev[1], p[2] - prev[2]); pos.push(...p); uv.push(x / 3.2, 1 - g / 3.1); prev = p; }
    });
    for (let j = 0; j < xs.length - 1; j++) for (let i = 0; i < N; i++) {
      const a = base + j * (N + 1) + i, b = a + N + 1;
      if (side > 0) idx.push(a, b, a + 1, b, b + 1, a + 1); else idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  // transom: fan from the keel point across both sides of the first ring
  const t0 = pos.length / 3, x0 = xs[0];
  for (const side of [1, -1]) for (const p of ring(x0, side)) { pos.push(...p); uv.push(.5 + p[2] * .1, .3 + (p[1] - 1) * .1); }
  for (let i = 0; i < N; i++) { idx.push(t0 + i, t0 + N + 1 + i, t0 + i + 1); idx.push(t0 + i + 1, t0 + N + 1 + i, t0 + N + 2 + i); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** Bulwark planking above the deck edge (rises toward the prow and the stern). */
function bulwarkGeometry() {
  const xs = []; for (let x = HULL.stern.minX; x < BOW_TIP - 1e-6; x += .4) xs.push(x); xs.push(BOW_TIP);
  const top = x => DECK_Y + .9 + (x > 5 ? ((x - 5) / 3.6) ** 2 * .9 : 0) + (x < -7.6 ? .35 : 0);
  const pos = [], uv = [], idx = [];
  for (const side of [1, -1]) {
    const base = pos.length / 3;
    xs.forEach((x) => { const z = side * halfBeam(x); pos.push(x, DECK_Y - .02, z, x, top(x), z); uv.push(x / 3.2, .99, x / 3.2, .86); });
    for (let j = 0; j < xs.length - 1; j++) { const a = base + j * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  // transom rail
  const x0 = xs[0], hb = halfBeam(x0), b0 = pos.length / 3;
  pos.push(x0, DECK_Y - .02, -hb, x0, top(x0), -hb, x0, DECK_Y - .02, hb, x0, top(x0), hb); uv.push(0, .99, 0, .86, .5, .99, .5, .86);
  idx.push(b0, b0 + 2, b0 + 1, b0 + 1, b0 + 2, b0 + 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

export function buildLenj(scene, { assetUrl, pbr = FLAT_PBR } = {}) {
  const H = LENJ_HALF;
  const layout = lenjLayout();
  const colliders = lenjColliders(layout);
  const root = new THREE.Group(); root.name = 'lenj'; root.userData.batchable = true; scene.add(root);
  const r = rng(1405);

  const flat = (color, roughness = .8, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const M = {
    plaster: pbr.material('plaster', { color: 0xe2d2b2, metres: 3 }),
    stone: pbr.material('plaster', { color: 0xbfa98a, metres: 2 }),
    conc: pbr.material('concrete', { color: 0xc4bcac }),
    planks: pbr.material('planks', { color: 0xb08860, metres: 1.6 }),
    teak: pbr.material('planks', { color: 0x8a5a36, metres: 1.6 }),
    roof: pbr.material('corrugated', { color: 0x6aa6a8 }),
    wood: flat(0x7a5232, .8),
    dark: flat(0x2b2420, .9),
    teal: flat(0x22767e, .6),
    white: flat(0xeee6d4, .7),
    thatch: flat(0x9c8257, 1),
    tarp: flat(0x2f5f9a, .9),
    rust: flat(0x6b4a34, .7, .3),
    fish: flat(0xc9d2d8, .3, .5),
    rubber: flat(0x1c1c1c, .7),
    leaf: flat(0x4f7a32, .9),
    bark: flat(0x7a6a52, 1),
  };
  const batch = new BoxBatch();
  const far = new BoxBatch(); // out-of-bounds dressing (no shadows)
  const fb = new BoxBatch(); // Sketchfab stand-ins (built after the models resolve)

  // ---------- ground, paving, sea, quay ----------
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(2 * H, 2 * H), pbr.material('sand', { color: 0xe0c9a0 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; root.add(ground);
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(320, 400), pbr.material('sand', { color: 0xd6bf96, macro: .3 }));
  outer.rotation.x = -Math.PI / 2; outer.position.set(-129.5, -.03, 0); root.add(outer); // x −290 … 30.5
  for (const [x0, x1, color] of [[-H, -12, 0xd3c2a2], [13, QUAY_X, 0xbdb5a5]]) { // village paving, quay apron
    const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, 2 * H), pbr.material('concrete', { color, metres: 3 }));
    m.rotation.x = -Math.PI / 2; m.position.set((x0 + x1) / 2, .012, 0); m.receiveShadow = true; root.add(m);
  }
  const waterTex = canvasTexture(waterCanvas(), true); waterTex.repeat.set(60, 80);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(380, 500), new THREE.MeshStandardMaterial({ color: 0x9fd6d6, map: waterTex, roughness: .18, metalness: .2 }));
  water.rotation.x = -Math.PI / 2; water.position.set(QUAY_X + 190, -1.05, 0); water.userData.noBatch = true; root.add(water);
  batch.add(M.conc, QUAY_X + .5, -1.3, 0, 1, 2.6, 2 * H + 1, 0, 0xa8a090); // quay wall face
  batch.add(M.conc, (QUAY_X + H + .5) / 2, .12, 0, H + .5 - QUAY_X, .24, 2 * H, 0, 0xd8d0c0); // curb
  for (let z = -H + 3; z < H; z += 6) { batch.add(M.rust, QUAY_X + .45, .45, z, .4, .5, .4); batch.add(M.rust, QUAY_X + .45, .72, z, .55, .08, .55); } // bollards
  for (let z = -H + 1; z < H; z += 3.2) batch.add(M.rubber, QUAY_X + 1.02, -.35, z, .2, .9, .9); // tyre fenders
  // jetty into the sea (out of bounds) with posts; a slipway ramp at the bow
  batch.add(M.planks, 37, -.12, 15, 13, .16, 2.4);
  for (let x = 32; x <= 43; x += 2.2) for (const z of [13.9, 16.1]) batch.add(M.wood, x, -1.1, z, .25, 2, .25);
  batch.add(M.planks, 18.5, .04, 0, 21, .08, 3.4, 0, 0x9a8466); // slipway rails toward the quay
  for (let x = 9.5; x < 29; x += 1.3) batch.add(M.wood, x, .07, 0, .22, .1, 3.8);

  // ---------- perimeter walls (coral stone) ----------
  for (const c of colliders.filter(b => b.tag === 'wall')) {
    const sx = c.maxX - c.minX, sz = c.maxZ - c.minZ;
    batch.add(M.stone, (c.minX + c.maxX) / 2, c.maxY / 2, (c.minZ + c.maxZ) / 2, sx, c.maxY, sz);
    batch.add(M.plaster, (c.minX + c.maxX) / 2, c.maxY + .1, (c.minZ + c.maxZ) / 2, sx + .1, .2, sz + .1, 0, 0xcdbd9c);
  }

  // ---------- houses ----------
  const housePalette = [0xe8dcc2, 0xdcc8a4, 0xefe5d0, 0xd6c09a, 0xe4d4b6];
  layout.houses.forEach((h, i) => {
    const w = h.maxX - h.minX, d = h.maxZ - h.minZ, cx = (h.minX + h.maxX) / 2, cz = (h.minZ + h.maxZ) / 2;
    const isQuay = h.tag !== 'coral';
    batch.add(isQuay ? M.conc : M.plaster, cx, h.h / 2, cz, w, h.h, d, 0, isQuay ? (h.tag === 'office' ? 0xe8e2d4 : 0xc8d0d0) : housePalette[i % housePalette.length]);
    batch.add(M.stone, cx, .45, cz, w + .08, .9, d + .08, 0, 0xa89070); // dado
    batch.add(M.plaster, cx, h.h + .25, cz, w + .1, .5, d + .1, 0, 0xcbb994); // parapet
    // facades facing the play space: windows, doors, palm-beam ends (kandal)
    const faces = [
      { n: [0, 1], x0: h.minX, x1: h.maxX, z: h.maxZ }, { n: [0, -1], x0: h.minX, x1: h.maxX, z: h.minZ },
      { n: [1, 0], z0: h.minZ, z1: h.maxZ, x: h.maxX }, { n: [-1, 0], z0: h.minZ, z1: h.maxZ, x: h.minX },
    ];
    faces.forEach((f, fi) => {
      const along = f.n[0] === 0, a0 = along ? f.x0 : f.z0, a1 = along ? f.x1 : f.z1, c = along ? f.z : f.x;
      if (Math.abs(c) >= H - .6 || (!along && c >= QUAY_X - .1)) return; // against the perimeter
      const L = a1 - a0, put = (a, y, sA, sy, depth, mat, color = null) => {
        const off = c + (along ? f.n[1] : f.n[0]) * depth / 2;
        if (along) batch.add(mat, a, y, off, sA, sy, depth, 0, color); else batch.add(mat, off, y, a, depth, sy, sA, 0, color);
      };
      if (!isQuay) for (let a = a0 + .5; a < a1 - .2; a += .9) put(a, h.h - .75, .14, .14, .7, M.wood); // kandal
      const nWin = Math.max(1, Math.floor(L / 3.4));
      for (let k = 0; k < nWin; k++) {
        const a = a0 + (k + .5) * L / nWin;
        if (fi === 0 && k === Math.floor(nWin / 2) && L > 4) { put(a, 1.15, 1.3, 2.3, .12, M.teak); put(a, 2.4, 1.6, .18, .2, M.white); continue; } // door
        put(a, 2.7, .9, 1.2, .1, M.dark); put(a, 2.7, 1.05, 1.32, .06, isQuay ? M.white : M.teal); // window + shutters frame
        if (h.h > 5.2) { put(a, h.h - 1.9, .7, .9, .1, M.dark); }
      }
    });
    if (isQuay) { // corrugated roof + signage strip
      batch.add(M.roof, cx, h.h + .55, cz, w + .4, .12, d + .4);
      batch.add(h.tag === 'office' ? M.teal : M.white, cx, h.h - .5, h.tag === 'office' ? h.minZ - .03 : h.maxZ + .03, w * .8, .7, .06);
    }
  });
  for (const b of layout.badgirs) { // wind towers: shaft, vertical vents on four sides, cap
    const s = BADGIR.s, top = b.y + BADGIR.h;
    batch.add(M.plaster, b.x, b.y + BADGIR.h / 2, b.z, s, BADGIR.h, s, 0, 0xe6d8bc);
    for (let k = 0; k < 4; k++) {
      const t = -s / 2 + (k + .5) * s / 4;
      batch.add(M.dark, b.x + t, top - 1.2, b.z + s / 2 + .01, .18, 1.6, .04); batch.add(M.dark, b.x + t, top - 1.2, b.z - s / 2 - .01, .18, 1.6, .04);
      batch.add(M.dark, b.x + s / 2 + .01, top - 1.2, b.z + t, .04, 1.6, .18); batch.add(M.dark, b.x - s / 2 - .01, top - 1.2, b.z + t, .04, 1.6, .18);
    }
    batch.add(M.plaster, b.x, top + .12, b.z, s + .3, .24, s + .3, 0, 0xcdbd9c);
    for (const dx of [-.7, .7]) for (const dz of [-.7, .7]) batch.add(M.wood, b.x + dx, top - .3, b.z + dz, .08, .08, s + .5);
  }

  // ---------- the lenj: hull, bulwark, deck, cabin, cradle, scaffold, stairs ----------
  const hullTex = canvasTexture(hullCanvas(), true);
  const hullMat = new THREE.MeshStandardMaterial({ map: hullTex, roughness: .78, side: THREE.DoubleSide });
  const hull = new THREE.Mesh(hullGeometry(), hullMat); hull.castShadow = true; hull.receiveShadow = true; root.add(hull);
  const bulwark = new THREE.Mesh(bulwarkGeometry(), hullMat); bulwark.castShadow = true; root.add(bulwark);
  for (let x = HULL.stern.minX + .1; x < 7.9; x += .5) { // deck planks follow the hull plan
    const hb = Math.min(halfBeam(x), halfBeam(x + .5)) - .05;
    batch.add(M.planks, x + .25, DECK_Y - .05, 0, .5, .1, 2 * hb, 0, 0xc49a6c);
  }
  batch.add(M.teak, 0, DECK_Y + .02, 0, 12, .03, .3); // king plank
  batch.add(M.teak, (CABIN.minX + CABIN.maxX) / 2, DECK_Y + CABIN.h / 2, 0, CABIN.maxX - CABIN.minX, CABIN.h, CABIN.maxZ - CABIN.minZ);
  batch.add(M.white, (CABIN.minX + CABIN.maxX) / 2, DECK_Y + CABIN.h + .08, 0, CABIN.maxX - CABIN.minX + .5, .16, CABIN.maxZ - CABIN.minZ + .6);
  for (const s of [1, -1]) batch.add(M.dark, (CABIN.minX + CABIN.maxX) / 2, DECK_Y + 1.4, s * (CABIN.maxZ + .01), 1, .5, .04);
  batch.add(M.dark, CABIN.maxX + .01, DECK_Y + .95, 0, .04, 1.7, .8); // cabin door
  for (const x of [-6.6, -3.5, -.5, 2.5]) batch.add(M.teak, x, (keelY(x) + .02) / 2, 0, .7, keelY(x), 1.6, 0, 0x6b4a30); // cradle blocks
  for (const x of [-6, -2, 2]) for (const s of [1, -1]) batch.beam(M.wood, [x, 0, s * 3.3], [x, 1.6, s * 2.2], .16); // shores
  for (let x = -8; x <= 4.01; x += 2) for (const s of [1, -1]) { // scaffold poles (not in front of the stairs)
    const st = STAIRS.find(t => t.dir === s && x >= t.minX - .3 && x <= t.maxX + .3); if (st) continue;
    batch.add(M.wood, x, 1.9, s * 2.62, .12, 3.8, .12, 0, 0xa08060);
  }
  for (const s of [1, -1]) for (const y of [1.25, 2.45]) {
    const st = STAIRS.find(t => t.dir === s);
    for (const [a, b] of [[-8.2, st.minX - .1], [st.maxX + .1, 5.2]]) if (b > a) batch.add(M.wood, (a + b) / 2, y, s * 2.68, b - a, .1, .1, 0, 0xa08060);
  }
  for (const s of STAIRS) for (let k = 0; k < STEP.n; k++) { // scaffold stairs: plank treads on timber cribs
    const [z0, z1] = stepRange(s, k), top = DECK_Y - STEP.rise * (k + 1), cx = (s.minX + s.maxX) / 2;
    batch.add(M.wood, cx, top / 2, (z0 + z1) / 2, s.maxX - s.minX - .1, top, z1 - z0, 0, 0x8a6a4c);
    // Lift the visible tread a centimetre above the support top: coplanar faces z-fight.
    batch.add(M.planks, cx, top - .02, (z0 + z1) / 2, s.maxX - s.minX, .06, z1 - z0 + .04, 0, 0xc8a070);
  }
  for (const s of STAIRS) for (const x of [s.minX, s.maxX]) { // hand ropes
    const [zA] = stepRange(s, 0), [, zB] = stepRange(s, STEP.n - 1), zTop = s.dir > 0 ? zA : stepRange(s, 0)[1], zBot = s.dir > 0 ? zB : stepRange(s, STEP.n - 1)[0];
    batch.beam(M.wood, [x, DECK_Y + .95, zTop], [x, 1.0, zBot], .05);
  }

  // ---------- sheds (palm thatch on timber posts), fish market (corrugated roof) ----------
  for (const p of layout.posts) {
    const market = p.x >= MARKET.minX && p.z >= MARKET.minZ && p.z <= MARKET.maxZ;
    batch.add(market ? M.white : M.wood, p.x, (market ? MARKET.roofY : 3.4) / 2, p.z, .5, market ? MARKET.roofY : 3.4, .5);
  }
  for (const s of SHEDS) {
    batch.add(M.thatch, (s.minX + s.maxX) / 2, s.roofY + .14, (s.minZ + s.maxZ) / 2, s.maxX - s.minX + .6, .28, s.maxZ - s.minZ + .6);
    for (let x = s.minX; x <= s.maxX + .01; x += .9) batch.add(M.wood, x, s.roofY - .05 - FINISH_LIFT, (s.minZ + s.maxZ) / 2, .1, .1, s.maxZ - s.minZ + .8); // lattice sits just under the thatch, never in its plane
  }
  { const m = MARKET, cx = (m.minX + m.maxX) / 2, cz = (m.minZ + m.maxZ) / 2;
    batch.add(M.roof, cx, m.roofY + .15, cz, m.maxX - m.minX + .8, .16, m.maxZ - m.minZ + .8);
    batch.add(M.teal, cx, m.roofY - .1, m.minZ, m.maxX - m.minX + .8, .3, .12); batch.add(M.teal, cx, m.roofY - .1, m.maxZ, m.maxX - m.minX + .8, .3, .12);
    for (const x of [m.minX, m.maxX]) batch.add(M.teal, x, m.roofY - .1, cz, .12, .3, m.maxZ - m.minZ + .8);
    for (let x = m.minX + 1; x < m.maxX; x += 2.2) batch.add(M.dark, x, m.roofY - .2, cz, .12, .2, m.maxZ - m.minZ); // purlins
  }

  // ---------- props ----------
  const modelPlacements = { 'crates-tarp': [], 'wooden-boxes': [], tires: [], rowboat: [] };
  for (const p of layout.props) {
    const y = p.y;
    if (p.model) {
      modelPlacements[p.model].push({ x: p.x, y, z: p.z, rotY: p.rotY, w: p.w, d: p.d, h: p.h });
      continue;
    }
    if (p.tag === 'timber') { // logs in three layers along the long side
      const alongX = p.w >= p.d, L = alongX ? p.w : p.d, Wd = alongX ? p.d : p.w, n = 4;
      for (let l = 0; l < 3; l++) for (let k = 0; k < n - (l === 2 ? 1 : 0); k++) {
        const t = -Wd / 2 + (k + .5 + (l === 2 ? .5 : 0)) * Wd / n, yy = y + .18 + l * .36;
        if (alongX) batch.add(M.wood, p.x, yy, p.z + t, L, .32, Wd / n - .03, 0, 0x8a6440 + (k % 2) * 0x0a0806); else batch.add(M.wood, p.x + t, yy, p.z, Wd / n - .03, .32, L, 0, 0x8a6440 + (k % 2) * 0x0a0806);
      }
    } else if (p.tag === 'bench') {
      batch.add(M.planks, p.x, y + p.h - .05, p.z, p.w, .1, p.d); for (const s of [-1, 1]) batch.add(M.wood, p.x + s * (p.w / 2 - .2), y + (p.h - .1) / 2, p.z, .14, p.h - .1, p.d - .1);
      batch.add(M.dark, p.x - .5, y + p.h + .08, p.z, .5, .16, .2); batch.add(M.wood, p.x + .6, y + p.h + .1, p.z, 1.2, .2, .25); // tools, a plank
    } else if (p.tag === 'stall') {
      batch.add(M.wood, p.x, y + .42, p.z, p.w, .84, p.d, 0, 0x8a6a50); batch.add(M.white, p.x, y + .87, p.z, p.w + .1, .06, p.d + .1);
      for (let k = 0; k < 9; k++) batch.add(M.fish, p.x - .35 + (k % 3) * .35, y + .95, p.z - 1.4 + Math.floor(k / 3) * 1.4 + r() * .3, .12, .06, .45, r() * .6 - .3);
      batch.add(M.tarp, p.x, 2.6, p.z, p.w + .8, .05, p.d + .4); // sun tarp
    } else if (p.tag === 'icebox') {
      batch.add(M.white, p.x, y + p.h / 2, p.z, p.w, p.h, p.d); batch.add(M.teal, p.x, y + p.h + .03, p.z, p.w + .04, .06, p.d + .04);
    } else if (p.tag === 'cistern') { // ab-anbar: square base + dome (below), two little wind catchers
      batch.add(M.plaster, p.x, y + p.h / 2, p.z, p.w, p.h, p.d, 0, 0xe2d6bc);
      for (const s of [-1, 1]) batch.add(M.plaster, p.x + s * 1.1, y + p.h + 1.5, p.z + s * 1.1, .6, 1.8, .6, 0, 0xd8c8a8);
      batch.add(M.teak, p.x - p.w / 2 - .01, y + .9, p.z, .04, 1.6, .9); // door
    } else if (p.tag === 'lowwall') {
      batch.add(M.plaster, p.x, y + p.h / 2, p.z, p.w, p.h, p.d, 0, 0xd8c8a6);
      const wallCap = finishPlate(y + p.h, .1); // cap plate, never in the wall's top plane
      batch.add(M.stone, p.x, wallCap.centerY, p.z, p.w + .1, .1, p.d + .1);
    } else if (p.tag === 'well') {
      batch.add(M.stone, p.x, y + p.h / 2, p.z, p.w, p.h, p.d);
      const wellCap = finishPlate(y + p.h, .02); // lid plate, never in the rim's top plane
      batch.add(M.dark, p.x, wellCap.centerY, p.z, p.w - .4, .02, p.d - .4);
      for (const s of [-1, 1]) batch.add(M.wood, p.x + s * .6, y + 1.5, p.z, .12, 1.4, .12); batch.add(M.wood, p.x, y + 2.2, p.z, 1.4, .12, .12);
    } else batch.add(M.wood, p.x, y + p.h / 2, p.z, p.w, p.h, p.d);
  }
  // cistern dome (one small mesh)
  const cistern = layout.props.find(p => p.tag === 'cistern');
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1.55, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), M.plaster);
  dome.position.set(cistern.x, cistern.h, cistern.z); dome.castShadow = true; root.add(dome);
  // site letters painted on the ground
  for (const s of [SITES.A, SITES.B]) { batch.add(M.white, s.x, .03, s.z, 2.6, .012, .14, 0, 0xffd34a); batch.add(M.white, s.x, .03, s.z, .14, .012, 2.6, 0, 0xffd34a); }
  // fishing nets heaped on the quay + coiled ropes (flat boxes)
  for (const [x, z] of [[27.5, 4], [16, -21], [28, -9]]) { batch.add(M.leaf, x, .12, z, 1.6, .24, 1.2, r(), 0x3c6d72); batch.add(M.tarp, x + .3, .26, z, .8, .12, .7, r(), 0xd06a2a); }

  // ---------- out of bounds: rooftops past the walls, far headland ----------
  for (let k = 0; k < 18; k++) {
    const side = k % 3, t = -26 + (k / 3 | 0) * 10 + r() * 4, hh = 4 + r() * 3.5, w = 5 + r() * 5;
    const [x, z] = side === 0 ? [-H - 4 - r() * 8, t] : side === 1 ? [t - 4, -H - 4 - r() * 8] : [t - 4, H + 4 + r() * 8];
    far.add(M.plaster, x, hh / 2, z, w, hh, w * .8, 0, housePalette[k % housePalette.length]);
    if (k % 4 === 0) far.add(M.plaster, x + 1, hh + 1.6, z, 1.8, 3.2, 1.8, 0, 0xe6d8bc);
  }
  for (const [x, z, w, hh] of [[230, -120, 160, 26], [260, 40, 220, 34], [210, 170, 140, 20]]) far.add(M.stone, x, hh / 2 - 2, z, 60, hh, w, 0, 0xc8a27a); // Qeshm cliffs across the strait

  // ---------- Sketchfab models (instanced) + stand-ins ----------
  const placementsFor = key => modelPlacements[key].map(({ x, y, z, rotY }) => ({ x, y, z, rotY }));
  const fbBox = (key, mat, color) => () => { for (const p of modelPlacements[key]) { const sw = Math.abs(Math.sin(p.rotY)) > .7; fb.add(mat, p.x, p.y + p.h / 2, p.z, sw ? p.d : p.w, p.h, sw ? p.w : p.d, 0, color); } };
  const palms = layout.palms.map((p, i) => ({ x: p.x, y: 0, z: p.z, rotY: i * 1.7, scale: .85 + (i % 3) * .12 }));
  const moored = [{ x: 39, y: -1.75, z: 20.5, rotY: Math.PI / 2 }, { x: 41, y: -1.75, z: -4, rotY: Math.PI / 2 + .25 }, { x: 54, y: -1.75, z: 8, rotY: 2.3 }];
  const fishing = [{ x: 38, y: -1.35, z: -19, rotY: 0 }];
  const ready = loadModelProps(root, assetUrl, {
    'crates-tarp': { file: 'crates-tarp.glb', fit: ['z', 4.5], placements: placementsFor('crates-tarp'), fallback: fbBox('crates-tarp', M.tarp) },
    'wooden-boxes': { file: 'wooden-boxes.glb', fit: ['x', 1.8], placements: placementsFor('wooden-boxes'), fallback: fbBox('wooden-boxes', M.planks) },
    tires: { file: 'tires.glb', fit: ['z', 2.1], placements: placementsFor('tires'), fallback: fbBox('tires', M.rubber) },
    rowboat: { file: 'rowboat.glb', fit: ['z', 5.2], placements: placementsFor('rowboat'), fallback: fbBox('rowboat', M.teak) },
    palm: { file: 'palm.glb', fit: ['y', 7.5], placements: palms, fallback: () => {
      for (const p of palms) {
        for (let k = 0; k < 6; k++) fb.add(M.bark, p.x + k * .05, .6 + k * 1.2, p.z, .34 - k * .02, 1.25, .34 - k * .02, k * .3);
        for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3, q = new THREE.Quaternion().setFromEuler(new THREE.Euler(.9, a, 0, 'YXZ')); fb.addRotated(M.leaf, p.x + .3 + Math.sin(a) * 1.1, 7.3, p.z + Math.cos(a) * 1.1, .5, .06, 2.6, q); }
      }
    } },
    dhow: { file: 'dhow.glb', fit: ['y', 15], placements: moored, castShadow: false, fallback: () => {
      for (const p of moored) { fb.add(M.teak, p.x, p.y + 1.6, p.z, 4.6, 2.2, 17, p.rotY); fb.add(M.wood, p.x, p.y + 8, p.z, .3, 12, .3, p.rotY); }
    } },
    'fishing-boat': { file: 'fishing-boat.glb', fit: ['max', 13], placements: fishing, castShadow: false, fallback: () => {
      for (const p of fishing) { fb.add(M.white, p.x, p.y + 1.5, p.z, 3.6, 2.4, 13, p.rotY); fb.add(M.white, p.x, p.y + 3.8, p.z + 1, 2.6, 2.2, 3.4, p.rotY); }
    } },
  }).then((loaded) => { if (fb.count) fb.build(root, { castShadow: true }); return loaded; });

  const meshes = batch.build(root);
  far.build(root, { castShadow: false, receiveShadow: false });

  // ---------- light: hot Gulf afternoon, sun low in the west ----------
  const pickups = createPickups(scene, layout.pickups);
  scene.add(new THREE.HemisphereLight(0xfff0d8, 0xb59a74, 1.35));
  const sun = new THREE.DirectionalLight(0xffdcae, 2.35);
  sun.position.set(-28, 34, 16); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 120 });
  sun.shadow.bias = -.0004; sun.shadow.normalBias = .02; scene.add(sun);

  let time = 0;
  return {
    id: 'lenj',
    colliders,
    bounds: H,
    pickups,
    barrelSpots: layout.barrelSpots,
    playerSpawn: new THREE.Vector3(layout.playerSpawn.x, layout.playerSpawn.y, layout.playerSpawn.z),
    playerSpawnYaw: 0, // face north, toward the lenj
    enemySpawns: layout.defenderSpawns.map(s => new THREE.Vector3(s.x, 0, s.z)),
    attackerSpawns: layout.attackerSpawns.map(s => new THREE.Vector3(s.x, 0, s.z)),
    defenderSpawns: layout.defenderSpawns.map(s => new THREE.Vector3(s.x, 0, s.z)),
    sites: SITES,
    zoneAt: lenjZoneAt,
    atmosphere: { background: 0xdcc9a8, fog: [0xdcc9a8, 70, 240] },
    sky: { horizon: 0xe9d7b6, zenith: 0x6fa6d2, sun: [-28, 34, 16] },
    grading: 'lenj',
    decalExtras: [],
    skyline: false,
    mapProps: false,
    ready: Promise.all([pbr.ready, ready]).then(() => root),
    stats: { boxes: batch.count + far.count, meshes: meshes.length + 6 },
    update(dt) { time += dt; waterTex.offset.set(time * .01, time * .004); },
  };
}
