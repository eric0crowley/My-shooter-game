import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createPickups } from '../world/World.js';
import { FLAT_PBR } from '../render/PBR.js';
import { BoxBatch, tint } from './BoxBatch.js';
import { PERSEPOLIS_HALF, PARAPET_H, SITES, persepolisLayout, persepolisColliders, persepolisZoneAt } from './PersepolisLayout.js';

// v1.4 "Persepolis" (تخت‌جمشید) — the ruined terrace in the morning sun.
// Every box is a BoxBatch instance on the shared PBR library (stone / mud
// brick / earth = 3 draws); columns, bases and fallen drums are two
// InstancedMeshes; lamassu, reliefs, the faravahar and the royal tomb are
// canvas textures on merged planes (one draw per texture). No external assets.

function rng(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }
function canvas2d(w, h) { const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h; return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true }) }; }
function canvasTexture(canvas, repeat = false) {
  const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 2;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  return t;
}
const STONE = '#c9bba3', STONE_D = '#8f826e', STONE_L = '#e2d6bf';
// carved-relief helpers: a light edge (top-left) and a dark edge (bottom-right) around each shape
function carve(ctx, path, { fill = STONE, dx = 2 } = {}) {
  ctx.save(); ctx.translate?.(dx, dx); ctx.fillStyle = STONE_D; path(); ctx.fill?.(); ctx.restore?.();
  ctx.save(); ctx.translate?.(-dx * .5, -dx * .5); ctx.fillStyle = STONE_L; path(); ctx.fill?.(); ctx.restore?.();
  ctx.fillStyle = fill; path(); ctx.fill?.();
}
const poly = (ctx, pts) => () => { ctx.beginPath?.(); pts.forEach(([x, y], i) => (i ? ctx.lineTo?.(x, y) : ctx.moveTo?.(x, y))); ctx.closePath?.(); };
const disc = (ctx, x, y, r) => () => { ctx.beginPath?.(); ctx.arc?.(x, y, r, 0, Math.PI * 2); };

/** Procession of Immortals with spears and shields, cypress trees between groups (Apadana stairs). */
function reliefCanvas() {
  const W = 1024, H = 160, { canvas, ctx } = canvas2d(W, H);
  ctx.fillStyle = STONE; ctx.fillRect(0, 0, W, H);
  // rosette band on top
  ctx.fillStyle = STONE_D; ctx.fillRect(0, 18, W, 3);
  for (let x = 12; x < W; x += 24) carve(ctx, disc(ctx, x, 10, 6), { dx: 1 });
  for (let g = 0; g < 4; g++) {
    const gx = g * 256;
    // cypress
    carve(ctx, poly(ctx, [[gx + 22, 150], [gx + 10, 120], [gx + 14, 70], [gx + 22, 34], [gx + 30, 70], [gx + 34, 120]]));
    for (let k = 0; k < 4; k++) {
      const x = gx + 62 + k * 50;
      carve(ctx, poly(ctx, [[x - 14, 150], [x - 10, 82], [x + 10, 82], [x + 16, 150]])); // robe
      carve(ctx, poly(ctx, [[x - 9, 84], [x - 7, 58], [x + 7, 58], [x + 9, 84]])); // torso
      carve(ctx, disc(ctx, x, 50, 8)); // head
      carve(ctx, poly(ctx, [[x - 8, 44], [x - 6, 34], [x + 6, 34], [x + 8, 44]])); // fluted hat
      carve(ctx, poly(ctx, [[x + 2, 56], [x + 9, 56], [x + 7, 70], [x + 2, 70]])); // beard
      ctx.fillStyle = STONE_D; ctx.fillRect(x + 15, 26, 3, 126); // spear
      carve(ctx, poly(ctx, [[x - 20, 78], [x - 8, 78], [x - 8, 112], [x - 20, 112]])); // shield
      ctx.fillStyle = STONE_D; ctx.fillRect(x - 6, 120, 2, 30); ctx.fillRect(x + 4, 120, 2, 30); // robe folds
    }
  }
  ctx.fillStyle = 'rgba(70,58,44,.25)'; ctx.fillRect(0, H - 6, W, 6);
  return canvas;
}

/** Lamassu, front view: crowned bearded head, wings to both sides, two forelegs. */
function lamassuFrontCanvas() {
  const W = 256, H = 384, { canvas, ctx } = canvas2d(W, H);
  ctx.fillStyle = STONE; ctx.fillRect(0, 0, W, H);
  carve(ctx, poly(ctx, [[20, 200], [40, 120], [100, 150], [100, 230]]), { dx: 3 }); // left wing
  carve(ctx, poly(ctx, [[236, 200], [216, 120], [156, 150], [156, 230]]), { dx: 3 }); // right wing
  ctx.fillStyle = STONE_D; for (let k = 0; k < 6; k++) { ctx.fillRect(30 + k * 11, 150 + k * 8, 2, 46); ctx.fillRect(224 - k * 11, 150 + k * 8, 2, 46); }
  carve(ctx, poly(ctx, [[88, 380], [86, 230], [170, 230], [168, 380]]), { dx: 4 }); // chest + legs
  ctx.fillStyle = STONE_D; ctx.fillRect(126, 270, 4, 110); // between the forelegs
  carve(ctx, poly(ctx, [[96, 380], [94, 360], [124, 360], [124, 380]])); carve(ctx, poly(ctx, [[132, 380], [132, 360], [162, 360], [160, 380]])); // hooves
  carve(ctx, poly(ctx, [[96, 58], [100, 18], [156, 18], [160, 58]]), { dx: 3 }); // crown (polos)
  ctx.fillStyle = STONE_D; for (let k = 0; k < 5; k++) ctx.fillRect(104 + k * 11, 22, 3, 32);
  carve(ctx, disc(ctx, 128, 92, 34), { dx: 3 }); // face
  carve(ctx, poly(ctx, [[98, 104], [158, 104], [150, 212], [106, 212]]), { dx: 3 }); // beard
  ctx.fillStyle = STONE_D; for (let y = 116; y < 206; y += 10) ctx.fillRect(108, y, 40, 2);
  ctx.fillRect(112, 84, 10, 4); ctx.fillRect(134, 84, 10, 4); // eyes
  return canvas;
}
/** Lamassu, side profile: bull body, feathered wing, bearded head at the front. */
function lamassuSideCanvas() {
  const W = 512, H = 320, { canvas, ctx } = canvas2d(W, H);
  ctx.fillStyle = STONE; ctx.fillRect(0, 0, W, H);
  carve(ctx, poly(ctx, [[110, 230], [120, 150], [430, 150], [450, 230]]), { dx: 3 }); // body
  for (const x of [130, 175, 380, 420]) carve(ctx, poly(ctx, [[x, 316], [x, 225], [x + 26, 225], [x + 28, 316]])); // legs
  carve(ctx, poly(ctx, [[150, 160], [440, 40], [470, 70], [250, 175]]), { dx: 3 }); // wing
  ctx.fillStyle = STONE_D; for (let k = 0; k < 10; k++) ctx.fillRect(200 + k * 24, 132 - k * 9, 3, 40);
  carve(ctx, disc(ctx, 82, 112, 30), { dx: 3 }); // head
  carve(ctx, poly(ctx, [[58, 80], [62, 30], [108, 30], [110, 82]])); // crown
  carve(ctx, poly(ctx, [[54, 124], [100, 124], [96, 196], [62, 196]])); // beard
  ctx.fillStyle = STONE_D; for (let y = 134; y < 192; y += 9) ctx.fillRect(60, y, 34, 2);
  carve(ctx, poly(ctx, [[448, 170], [480, 190], [474, 240], [462, 196]])); // tail
  return canvas;
}
/** Faravahar: winged disc with the figure, layered wings and tail. */
function faravaharCanvas() {
  const W = 512, H = 256, { canvas, ctx } = canvas2d(W, H);
  ctx.fillStyle = STONE; ctx.fillRect(0, 0, W, H);
  for (let k = 0; k < 3; k++) {
    const y = 104 + k * 22, s = 1 - k * .14;
    carve(ctx, poly(ctx, [[256, y], [256 - 230 * s, y - 34 + k * 8], [256 - 220 * s, y + 6], [256, y + 22]]));
    carve(ctx, poly(ctx, [[256, y], [256 + 230 * s, y - 34 + k * 8], [256 + 220 * s, y + 6], [256, y + 22]]));
  }
  carve(ctx, poly(ctx, [[226, 180], [286, 180], [300, 246], [212, 246]])); // tail
  carve(ctx, disc(ctx, 256, 132, 26), { dx: 3 }); // ring
  ctx.fillStyle = STONE; ctx.beginPath?.(); ctx.arc?.(256, 132, 16, 0, Math.PI * 2); ctx.fill?.();
  carve(ctx, poly(ctx, [[240, 120], [244, 64], [268, 64], [272, 120]])); // figure
  carve(ctx, disc(ctx, 256, 52, 14));
  return canvas;
}
/** Rock-cut royal tomb (cross shape) for the mountain. */
function tombCanvas() {
  const W = 256, H = 384, { canvas, ctx } = canvas2d(W, H);
  ctx.fillStyle = '#9c8b77'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#b8a68e'; ctx.fillRect(70, 0, 116, H); ctx.fillRect(0, 130, W, 120);
  ctx.fillStyle = '#7a6b59'; ctx.fillRect(74, 20, 108, 96); // throne-bearers panel
  for (let k = 0; k < 4; k++) { ctx.fillStyle = '#b8a68e'; ctx.fillRect(84 + k * 26, 40, 10, 60); }
  for (let k = 0; k < 4; k++) { ctx.fillStyle = '#d0c0a6'; ctx.fillRect(18 + k * 62, 140, 14, 100); } // facade columns
  ctx.fillStyle = '#3a3026'; ctx.fillRect(108, 186, 40, 58); // door
  ctx.fillStyle = '#7a6b59'; ctx.fillRect(0, 132, W, 8);
  return canvas;
}
function signCanvas() {
  const { canvas, ctx } = canvas2d(512, 160);
  ctx.fillStyle = '#16557a'; ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = '#f2e6c8'; ctx.lineWidth = 6; ctx.strokeRect?.(8, 8, 496, 144);
  ctx.fillStyle = '#f7efd8'; ctx.textAlign = 'center';
  ctx.font = 'bold 60px sans-serif'; ctx.fillText('تخت جمشید', 256, 86);
  ctx.font = 'bold 24px sans-serif'; ctx.fillText('PERSEPOLIS · پارسه', 256, 128);
  return canvas;
}
function groundPaint() {
  const S = 1024, H = PERSEPOLIS_HALF, k = S / (2 * H);
  const { canvas, ctx } = canvas2d(S, S);
  const px = x => (x + H) * k, pz = z => (z + H) * k;
  ctx.clearRect?.(0, 0, S, S);
  // flagstone joints in the court and the gate
  ctx.strokeStyle = 'rgba(90,76,58,.28)'; ctx.lineWidth = .06 * k;
  for (let x = -9; x <= 9; x += 1.5) { ctx.beginPath?.(); ctx.moveTo?.(px(x), pz(-12)); ctx.lineTo?.(px(x), pz(20)); ctx.stroke?.(); }
  for (let z = -12; z <= 20; z += 1.5) { ctx.beginPath?.(); ctx.moveTo?.(px(-9), pz(z)); ctx.lineTo?.(px(9), pz(z)); ctx.stroke?.(); }
  for (const s of Object.values(SITES)) {
    ctx.strokeStyle = 'rgba(230,60,40,.7)'; ctx.lineWidth = .14 * k; ctx.setLineDash?.([.6 * k, .4 * k]);
    ctx.beginPath?.(); ctx.arc?.(px(s.x), pz(s.z), s.r * k, 0, Math.PI * 2); ctx.stroke?.(); ctx.setLineDash?.([]);
    ctx.fillStyle = 'rgba(230,60,40,.75)'; ctx.font = `bold ${Math.round(2.6 * k)}px sans-serif`; ctx.textAlign = 'center';
    ctx.fillText(s.name, px(s.x), pz(s.z + 4.2));
  }
  ctx.fillStyle = 'rgba(80,170,240,.35)'; ctx.fillRect(px(-4), pz(30.6), 8 * k, .5 * k);
  ctx.fillStyle = 'rgba(240,80,80,.35)'; ctx.fillRect(px(-4), pz(-30.6), 8 * k, .5 * k);
  return canvas;
}

/** One draw per texture: planes [x, y, z, rotY, w, h, uRepeat] merged into one mesh. */
function planeGroup(material, list) {
  const geos = list.map(([x, y, z, rotY, w, h, rep = 1]) => {
    const g = new THREE.PlaneGeometry(w, h);
    if (rep !== 1) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * rep); }
    g.rotateY(rotY); g.translate(x, y, z); return g;
  });
  const mesh = new THREE.Mesh(mergeGeometries(geos), material); mesh.receiveShadow = true;
  return mesh;
}

export function buildPersepolis(scene, { assetUrl, pbr = FLAT_PBR } = {}) {
  void assetUrl;
  const H = PERSEPOLIS_HALF;
  const layout = persepolisLayout();
  const colliders = persepolisColliders(layout);
  const root = new THREE.Group(); root.name = 'persepolis'; root.userData.batchable = true; scene.add(root);
  const r = rng(29);

  // ---------- materials ----------
  const concrete = pbr.material('concrete'), plaster = pbr.material('plaster');
  const M = {
    stone: tint(concrete, 0xd6c8ae), stoneL: tint(concrete, 0xe4d8c2), dark: tint(concrete, 0x6e675e), paving: tint(concrete, 0xc9bb9f),
    coping: tint(concrete, 0xbfae92), mud: tint(plaster, 0xb88f63), mudD: tint(plaster, 0xa57d55),
    earth: pbr.material('sand', { color: 0xc9ad84 }),
  };
  const columnMat = new THREE.MeshStandardMaterial({ color: 0xd9ccb3, roughness: .88 });
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x9a8670, roughness: .95, flatShading: true });

  // ---------- ground: paved terrace, earth patches, the plain far below ----------
  const batch = new BoxBatch();
  batch.add(M.paving, 0, -.05, 0, 2 * H, .1, 2 * H);
  batch.add(M.earth, -22, .006, 10, 18, .02, 22); batch.add(M.earth, 22, .006, 10, 18, .02, 22);
  const plain = new THREE.Mesh(new THREE.PlaneGeometry(420, 420), pbr.material('sand', { color: 0xb59a72 }));
  plain.rotation.x = -Math.PI / 2; plain.position.y = -13; plain.receiveShadow = true; root.add(plain);
  const decal = new THREE.Mesh(new THREE.PlaneGeometry(2 * H, 2 * H), new THREE.MeshBasicMaterial({
    map: canvasTexture(groundPaint()), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
  }));
  decal.rotation.x = -Math.PI / 2; decal.position.y = .03; decal.renderOrder = 1; root.add(decal);

  // ---------- terrace: retaining walls down to the plain, parapet, Grand Stairway ----------
  const TW = 13;
  for (const [x, z, w, d] of [[0, -H - 1, 2 * H + 4, 2], [0, H + 1, 2 * H + 4, 2], [-H - 1, 0, 2, 2 * H], [H + 1, 0, 2, 2 * H]]) {
    batch.add(M.stone, x, -TW / 2, z, w, TW, d);
    for (let k = -2 * H; k < 2 * H; k += 2.2) { // big ashlar joints
      if (w > d) batch.add(M.dark, x + k / 2 * (w / (2 * H)), -TW / 2, z + Math.sign(z) * 1.01, .06, TW, .02);
      else batch.add(M.dark, x + Math.sign(x) * 1.01, -TW / 2, z + k / 2, .02, TW, .06);
    }
  }
  for (const b of colliders.slice(0, 4)) {
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ, x = (b.minX + b.maxX) / 2, z = (b.minZ + b.maxZ) / 2;
    batch.add(M.stone, x, PARAPET_H / 2, z, w, PARAPET_H, d);
    batch.add(M.coping, x, PARAPET_H + .1, z, w + .14, .2, d + .14);
  }
  for (let s = 0; s < 13; s++) { // the Grand Stairway: shallow steps from the spawn landing down to the plain
    const top = -s * 1.0, z = H + 2.5 + s * .95;
    batch.add(M.stoneL, 0, (top - TW) / 2, z, 14, TW + top, .95);
    for (const side of [-1, 1]) batch.add(M.stone, side * 7.5, (top + .9 - TW) / 2, z, 1, TW + top + .9, .95); // balustrades
  }

  // ---------- walls ----------
  for (const w of layout.walls) {
    const sx = w.maxX - w.minX, sz = w.maxZ - w.minZ, cx = (w.minX + w.maxX) / 2, cz = (w.minZ + w.maxZ) / 2;
    if (w.tag === 'gate') {
      batch.add(M.stone, cx, w.h / 2, cz, sx, w.h, sz);
      batch.add(M.coping, cx, w.h + .2, cz, sx + .3, .4, sz + .3);
      for (let y = 1.6; y < w.h; y += 1.6) batch.add(M.dark, cx, y, cz, sx + .02, .05, sz + .02); // ashlar courses
    } else if (w.tag === 'mud' || w.tag === 'hall' || w.tag === 'wall') {
      // ruined mud brick: a stone footing and a jagged top
      batch.add(M.coping, cx, .3, cz, sx + .12, .6, sz + .12);
      batch.add(M.mud, cx, w.h / 2, cz, sx, w.h, sz);
      const long = Math.max(sx, sz), n = Math.max(1, Math.round(long / 1.6));
      for (let i = 0; i < n; i++) {
        const t = (i + .5) / n - .5, bh = .2 + r() * .9;
        const bx = sx >= sz ? cx + t * sx : cx, bz = sx >= sz ? cz : cz + t * sz;
        if (r() < .7) batch.add(r() < .5 ? M.mud : M.mudD, bx, w.h + bh / 2, bz, sx >= sz ? long / n * .9 : sx * .92, bh, sx >= sz ? sz * .92 : long / n * .9);
      }
    } else if (w.tag === 'relief') {
      batch.add(M.stone, cx, w.h / 2, cz, sx, w.h, sz);
      batch.add(M.dark, cx, w.h + .12, cz, sx + .1, .24, sz + .2);
      for (let x = w.minX + .5; x < w.maxX; x += 1.4) batch.add(M.stone, x, w.h + .45, cz, .5, .5, .5); // merlons
    } else if (w.tag === 'tripylon') {
      batch.add(M.stone, cx, w.h / 2, cz, sx, w.h, sz);
      batch.add(M.dark, cx, w.h + .2, cz, sx + .3, .4, sz + .3);
      for (const x of [-3.2, 0, 3.2]) batch.add(M.dark, x, 1.7, w.maxZ + .06, 1.6, 3.4, .12); // carved door panels
    } else if (w.tag === 'platform') {
      batch.add(M.stoneL, cx, w.h / 2, cz, sx, w.h, sz); batch.add(M.dark, cx, w.h + .06, cz, sx + .2, .12, sz + .2);
    } else batch.add(M.stone, cx, w.h / 2, cz, sx, w.h, sz);
  }
  // stone door frames of the hall (dark limestone jambs + lintel) and the Gate lintels
  const frame = (x0, x1, z, alongX, h = 5.6, depth = 1.4) => {
    const mid = (x0 + x1) / 2;
    if (alongX) {
      batch.add(M.dark, x0 - .4, h / 2, z, .8, h, depth); batch.add(M.dark, x1 + .4, h / 2, z, .8, h, depth);
      batch.add(M.dark, mid, h + .35, z, x1 - x0 + 2, .7, depth); batch.add(M.dark, mid, h + .85, z, x1 - x0 + 2.6, .3, depth + .2);
    } else {
      batch.add(M.dark, z, h / 2, x0 - .4, depth, h, .8); batch.add(M.dark, z, h / 2, x1 + .4, depth, h, .8);
      batch.add(M.dark, z, h + .35, mid, depth, .7, x1 - x0 + 2); batch.add(M.dark, z, h + .85, mid, depth + .2, .3, x1 - x0 + 2.6);
    }
  };
  frame(17, 21, -2.5, true); frame(17, 21, -22.5, true); frame(-15, -11, 9.5, false);
  // gate lintels close the top of both doors (the faravahar is carved on them)
  for (const z of [9, 19]) batch.add(M.dark, 0, 8.1, z, 4.4, 1.8, 2.2);

  // ---------- columns: shafts, bell bases, double-bull capitals ----------
  const shaftGeo = new THREE.CylinderGeometry(.5, .55, 1, 14);
  const baseGeo = new THREE.CylinderGeometry(.48, .78, .6, 14);
  const o = new THREE.Object3D();
  const shafts = [], bases = [];
  for (const c of layout.columns) {
    const sh = Math.max(.15, c.h - .6);
    bases.push([c.x, .3, c.z]);
    shafts.push({ x: c.x, y: .6 + sh / 2, z: c.z, sy: sh, s: 1, rx: 0, rz: c.tall ? 0 : (r() - .5) * .06 });
    if (c.tall) { // double-bull capital: block, beam, two bull fronts
      batch.add(M.stoneL, c.x, c.h + .45, c.z, 1.1, .9, 1.1);
      const ry = c.hall === 'gate' ? 0 : (c.x + c.z) % 4 === 0 ? 0 : Math.PI / 2;
      batch.add(M.stone, c.x, c.h + 1.25, c.z, 3.2, .8, 1.0, ry);
      const ax = Math.cos(ry) * 1.3, az = -Math.sin(ry) * 1.3;
      for (const s of [-1, 1]) batch.add(M.dark, c.x + s * ax, c.h + 1.55, c.z + s * az, .8, .9, .8, ry);
    }
  }
  // fallen drums: horizontal shafts
  for (const p of layout.props.filter(q => q.tag === 'drum')) {
    const alongX = p.w > p.d;
    shafts.push({ x: p.x, y: p.h / 2, z: p.z, sy: Math.max(p.w, p.d), s: p.h / 1.06, rx: alongX ? 0 : Math.PI / 2, rz: alongX ? Math.PI / 2 : 0 });
  }
  const shaftMesh = new THREE.InstancedMesh(shaftGeo, columnMat, shafts.length);
  shafts.forEach((s, i) => { o.position.set(s.x, s.y, s.z); o.rotation.set(s.rx, 0, s.rz); o.scale.set(s.s, s.sy, s.s); o.updateMatrix(); shaftMesh.setMatrixAt(i, o.matrix); });
  shaftMesh.castShadow = shaftMesh.receiveShadow = true; shaftMesh.computeBoundingSphere(); root.add(shaftMesh);
  const baseMesh = new THREE.InstancedMesh(baseGeo, columnMat, bases.length);
  o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1);
  bases.forEach(([x, y, z], i) => { o.position.set(x, y, z); o.updateMatrix(); baseMesh.setMatrixAt(i, o.matrix); });
  baseMesh.castShadow = baseMesh.receiveShadow = true; baseMesh.computeBoundingSphere(); root.add(baseMesh);

  // ---------- props: stone blocks and rocks (drums are shafts above) ----------
  const rocks = [];
  for (const p of layout.props) {
    if (p.tag === 'ashlar') { batch.add(M.stone, p.x, p.h / 2, p.z, p.w, p.h, p.d, 0, r() < .4 ? 0xcdbd9f : null); batch.add(M.dark, p.x, p.h + .03, p.z, p.w * .7, .06, p.d * .7); }
    else if (p.tag === 'rock') rocks.push({ x: p.x, y: p.h * .45, z: p.z, sx: p.w * .62, sy: p.h * .62, sz: p.d * .62 });
  }
  // Kuh-e Rahmat behind the east parapet + a ridge to the north
  for (let i = 0; i < 14; i++) {
    const z = -70 + i * 11 + r() * 5, x = 52 + r() * 18, s = 14 + r() * 16;
    rocks.push({ x, y: -13 + s * .45, z, sx: s, sy: s * (.9 + r() * .7), sz: s });
  }
  for (let i = 0; i < 8; i++) rocks.push({ x: -50 + i * 14 + r() * 4, y: -10, z: -70 - r() * 12, sx: 14, sy: 12 + r() * 10, sz: 12 });
  const rockGeo = new THREE.IcosahedronGeometry(1, 1);
  const rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, rocks.length);
  rocks.forEach((k, i) => { o.position.set(k.x, k.y, k.z); o.rotation.set(0, i * 1.7, 0); o.scale.set(k.sx, k.sy, k.sz); o.updateMatrix(); rockMesh.setMatrixAt(i, o.matrix); });
  rockMesh.castShadow = true; rockMesh.receiveShadow = true; rockMesh.computeBoundingSphere(); root.add(rockMesh);
  // cypress rows on the plain (west + south)
  const cyp = []; for (let i = 0; i < 22; i++) cyp.push(i < 12 ? [-46 - (i % 2) * 6, -40 + i * 8] : [-36 + (i - 12) * 8, 54 + (i % 2) * 5]);
  const cypMesh = new THREE.InstancedMesh(new THREE.ConeGeometry(1.3, 9, 7), new THREE.MeshStandardMaterial({ color: 0x2f4a2a, roughness: .95, flatShading: true }), cyp.length);
  cyp.forEach(([x, z], i) => { o.position.set(x, -13 + 4.5, z); o.rotation.set(0, i, 0); o.scale.set(1, .8 + (i % 3) * .15, 1); o.updateMatrix(); cypMesh.setMatrixAt(i, o.matrix); });
  cypMesh.computeBoundingSphere(); root.add(cypMesh);

  const meshes = batch.build(root);

  // ---------- carved planes ----------
  const relief = layout.walls.filter(w => w.tag === 'relief');
  const reliefMat = new THREE.MeshStandardMaterial({ map: canvasTexture(reliefCanvas(), true), roughness: .9 });
  root.add(planeGroup(reliefMat, relief.flatMap(w => {
    const len = w.maxX - w.minX, cx = (w.minX + w.maxX) / 2, rep = Math.max(1, Math.round(len / 6.4));
    return [[cx, w.h / 2, w.maxZ + .015, 0, len, w.h, rep], [cx, w.h / 2, w.minZ - .015, Math.PI, len, w.h, rep]];
  })));
  // the Tripylon carries the same procession on both long faces
  const tri = layout.walls.find(w => w.tag === 'tripylon');
  root.add(planeGroup(reliefMat, [[0, 4.3, tri.maxZ + .02, 0, 10, 1.4, 2], [0, 4.3, tri.minZ - .02, Math.PI, 10, 1.4, 2]]));
  // lamassu: front views on the outer faces beside both gate doors, side profiles along the passages
  const lamF = new THREE.MeshStandardMaterial({ map: canvasTexture(lamassuFrontCanvas()), roughness: .85 });
  const lamS = new THREE.MeshStandardMaterial({ map: canvasTexture(lamassuSideCanvas()), roughness: .85 });
  root.add(planeGroup(lamF, [
    [-3.1, 2.9, 20.02, 0, 2, 3.4], [3.1, 2.9, 20.02, 0, 2, 3.4], // south door (toward the stairway)
    [-3.1, 2.9, 7.98, Math.PI, 2, 3.4], [3.1, 2.9, 7.98, Math.PI, 2, 3.4],
  ]));
  root.add(planeGroup(lamS, [
    [-1.98, 2.4, 19, Math.PI / 2, 2, 2.6], [1.98, 2.4, 19, -Math.PI / 2, 2, 2.6],
    [-1.98, 2.4, 9, Math.PI / 2, 2, 2.6], [1.98, 2.4, 9, -Math.PI / 2, 2, 2.6],
  ]));
  const farMat = new THREE.MeshStandardMaterial({ map: canvasTexture(faravaharCanvas()), roughness: .85 });
  root.add(planeGroup(farMat, [[0, 8.1, 20.12, 0, 3.6, 1.8], [0, 8.1, 7.88, Math.PI, 3.6, 1.8], [0, 2.4, tri.minZ - .03, Math.PI, 3.2, 1.6]]));
  const tomb = new THREE.Mesh(new THREE.PlaneGeometry(14, 21), new THREE.MeshStandardMaterial({ map: canvasTexture(tombCanvas()), roughness: .95 }));
  tomb.position.set(46, 4, -12); tomb.rotation.y = -Math.PI / 2; root.add(tomb);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1), new THREE.MeshBasicMaterial({ map: canvasTexture(signCanvas()) }));
  sign.position.set(-10, 2.6, 22.03); root.add(sign);

  // ---------- pickups / light: morning sun over Kuh-e Rahmat ----------
  const pickups = createPickups(scene, layout.pickups);
  scene.add(new THREE.HemisphereLight(0xe6ecf5, 0xa08a6a, 1.35));
  const sun = new THREE.DirectionalLight(0xffe2bc, 2.8);
  sun.position.set(34, 38, -14); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -36, right: 36, top: 36, bottom: -36, far: 130 });
  sun.shadow.bias = -.0004; sun.shadow.normalBias = .02; scene.add(sun);

  return {
    id: 'persepolis',
    colliders,
    bounds: H,
    pickups,
    barrelSpots: layout.barrelSpots,
    playerSpawn: new THREE.Vector3(layout.playerSpawn.x, layout.playerSpawn.y, layout.playerSpawn.z),
    playerSpawnYaw: 0, // face north, into the Gate of All Nations
    enemySpawns: layout.defenderSpawns.map(s => new THREE.Vector3(s.x, 0, s.z)),
    attackerSpawns: layout.attackerSpawns.map(s => new THREE.Vector3(s.x, 0, s.z)),
    defenderSpawns: layout.defenderSpawns.map(s => new THREE.Vector3(s.x, 0, s.z)),
    sites: SITES,
    flagSpots: layout.flagSpots,
    zoneAt: persepolisZoneAt,
    atmosphere: { background: 0xc9d6e4, fog: [0xd9ccb6, 55, 190] },
    sky: { horizon: 0xf2dcc0, zenith: 0x4f86c6, sun: [34, 38, -14] },
    grading: 'desert',
    decalExtras: [],
    skyline: false,
    mapProps: false,
    ready: pbr.ready.then(() => root),
    stats: { boxes: batch.count, meshes: meshes.length },
    update() {},
  };
}
