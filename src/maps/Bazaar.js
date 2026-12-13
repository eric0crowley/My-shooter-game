import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createPickups } from '../world/World.js';
import { FLAT_PBR } from '../render/PBR.js';
import { BoxBatch, tint } from './BoxBatch.js';
import { BAZAAR_HALF, BAZAAR_WALL_H, AREAS, SITES, bazaarLayout, bazaarColliders, bazaarZoneAt } from './BazaarLayout.js';

// v1.3 "Tehran Bazaar" — mud-brick (kahgel) blocks with badgirs, a vaulted
// covered bazaar with stalls, a domed timcheh (site B), a tiled square with a
// fountain (site A), the saqqakhaneh courtyard in the middle. All boxes are
// BoxBatch instances on the shared PBR library; vaults/domes are a few
// instanced half-cylinders and spheres; signs and tiles are canvas textures.

function rng(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }
function canvas2d(w, h) { const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h; return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true }) }; }
function canvasTexture(canvas, repeat = false) {
  const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 2;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  return t;
}
const inArea = (x, z) => AREAS.some(([a, b, c, d]) => x > a && x < b && z > c && z < d);

/** Girih-style tile panel (turquoise / lapis / white), used on portals and the saqqakhaneh. */
function tileCanvas(w = 256, h = 256, title = null) {
  const { canvas, ctx } = canvas2d(w, h);
  ctx.fillStyle = '#16557a'; ctx.fillRect(0, 0, w, h);
  const s = 32;
  for (let y = 0; y < h + s; y += s) for (let x = 0; x < w + s; x += s) {
    ctx.fillStyle = '#2aa3b8'; ctx.beginPath?.();
    ctx.moveTo?.(x, y - s * .42); ctx.lineTo?.(x + s * .42, y); ctx.lineTo?.(x, y + s * .42); ctx.lineTo?.(x - s * .42, y); ctx.closePath?.(); ctx.fill?.();
    ctx.fillStyle = '#f2e6c8'; ctx.beginPath?.(); ctx.arc?.(x, y, s * .13, 0, Math.PI * 2); ctx.fill?.();
    ctx.fillStyle = '#e0b04a'; ctx.fillRect(x + s * .5 - 2, y + s * .5 - 2, 4, 4);
  }
  ctx.strokeStyle = '#f2e6c8'; ctx.lineWidth = 6; ctx.strokeRect?.(6, 6, w - 12, h - 12);
  if (title) {
    ctx.fillStyle = '#0d3550'; ctx.fillRect(14, h * .36, w - 28, h * .3);
    ctx.fillStyle = '#f7efd8'; ctx.textAlign = 'center'; ctx.font = `bold ${Math.round(h * .17)}px sans-serif`; ctx.fillText(title, w / 2, h * .57);
  }
  return canvas;
}
function carpetCanvas(seed) {
  const r = rng(seed), { canvas, ctx } = canvas2d(128, 192);
  const base = ['#8e1f1f', '#1f3f7a', '#7a4a1f', '#5a1f4a'][Math.floor(r() * 4)];
  ctx.fillStyle = base; ctx.fillRect(0, 0, 128, 192);
  ctx.strokeStyle = '#e9d29a'; ctx.lineWidth = 6; ctx.strokeRect?.(8, 8, 112, 176);
  ctx.fillStyle = '#e9d29a'; ctx.beginPath?.(); ctx.moveTo?.(64, 40); ctx.lineTo?.(100, 96); ctx.lineTo?.(64, 152); ctx.lineTo?.(28, 96); ctx.closePath?.(); ctx.fill?.();
  ctx.fillStyle = base; ctx.beginPath?.(); ctx.moveTo?.(64, 62); ctx.lineTo?.(84, 96); ctx.lineTo?.(64, 130); ctx.lineTo?.(44, 96); ctx.closePath?.(); ctx.fill?.();
  return canvas;
}
/** Ground paint for the whole map: square tiles, site letters, kerbs, spawn hatches. */
function groundPaint() {
  const S = 1024, H = BAZAAR_HALF, k = S / (2 * H);
  const { canvas, ctx } = canvas2d(S, S);
  const px = x => (x + H) * k, pz = z => (z + H) * k;
  ctx.clearRect?.(0, 0, S, S);
  // square A: star tile ring around the fountain
  ctx.strokeStyle = 'rgba(40,110,130,.55)'; ctx.lineWidth = .18 * k;
  for (let r = 3; r <= 7; r += 2) { ctx.beginPath?.(); ctx.arc?.(px(SITES.A.x), pz(SITES.A.z), r * k, 0, Math.PI * 2); ctx.stroke?.(); }
  // site circles + letters
  for (const s of Object.values(SITES)) {
    ctx.strokeStyle = 'rgba(230,60,40,.7)'; ctx.lineWidth = .14 * k; ctx.setLineDash?.([.6 * k, .4 * k]);
    ctx.beginPath?.(); ctx.arc?.(px(s.x), pz(s.z), s.r * k, 0, Math.PI * 2); ctx.stroke?.(); ctx.setLineDash?.([]);
    ctx.fillStyle = 'rgba(230,60,40,.75)'; ctx.font = `bold ${Math.round(2.6 * k)}px sans-serif`; ctx.textAlign = 'center';
    ctx.fillText(s.name, px(s.x + (s.name === 'A' ? 3.2 : -3.4)), pz(s.z + 3.2));
  }
  // long street kerbs + centre line
  ctx.fillStyle = 'rgba(235,230,215,.55)';
  for (const x of [-25.7, -18.3]) ctx.fillRect(px(x) - .1 * k, pz(-6), .2 * k, 34 * k);
  ctx.fillStyle = 'rgba(240,200,40,.5)';
  for (let z = -4; z < 27; z += 3) ctx.fillRect(px(-22) - .07 * k, pz(z), .14 * k, 1.6 * k);
  // spawn hatches
  ctx.fillStyle = 'rgba(80,170,240,.35)'; ctx.fillRect(px(-4), pz(30), 8 * k, .5 * k);
  ctx.fillStyle = 'rgba(240,80,80,.35)'; ctx.fillRect(px(-4), pz(-30.5), 8 * k, .5 * k);
  return canvas;
}

export function buildBazaar(scene, { assetUrl, pbr = FLAT_PBR } = {}) {
  void assetUrl;
  const H = BAZAAR_HALF;
  const layout = bazaarLayout();
  const colliders = bazaarColliders(layout);
  const root = new THREE.Group(); root.name = 'bazaar'; root.userData.batchable = true; scene.add(root);
  const r = rng(13);

  // ---------- materials ----------
  const plaster = pbr.material('plaster'), concrete = pbr.material('concrete'), rust = pbr.material('rustmetal');
  const planks = pbr.material('planks', { metres: 1.25 }), corr = pbr.material('corrugated');
  const paint = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .6, metalness: .05 });
  const M = {
    stone: pbr.material('concrete', { color: 0xc2b294 }),
    asphalt: pbr.material('asphalt', { color: 0x8c8c8c }),
    sand: pbr.material('sand', { color: 0xd8c39a }),
    kahgel: tint(plaster, 0xc9a274), kahgelB: tint(plaster, 0xb98f62), brick: tint(plaster, 0xb27850), coping: tint(concrete, 0xa58a68),
    floorStone: tint(concrete, 0xcdbd9e), wood: tint(planks, 0x7a5434), woodDark: tint(planks, 0x4f3523), iron: tint(rust, 0x3a3a3a),
    tin: tint(corr, 0x9ea4a6), crate: tint(planks, 0x9a7448),
    goods: tint(paint, 0xffffff), cloth: tint(paint, 0xffffff), car: tint(paint, 0x2f5f9f),
    window: new THREE.MeshStandardMaterial({ color: 0x1d2228, roughness: .4, metalness: .2 }),
    water: new THREE.MeshStandardMaterial({ color: 0x2c8a9a, roughness: .08, metalness: .2, emissive: 0x06262c }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xfff1cf, emissive: 0xffd88a, emissiveIntensity: 1.6 }),
    turq: new THREE.MeshStandardMaterial({ color: 0x2aa3b8, roughness: .35, metalness: .1 }),
    leaves: new THREE.MeshStandardMaterial({ color: 0x55803a, roughness: .9, flatShading: true }),
  };
  const tileMat = new THREE.MeshStandardMaterial({ map: canvasTexture(tileCanvas(256, 256)), roughness: .35 });

  // ---------- ground ----------
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(220, 220), M.stone);
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; root.add(ground);
  const batch = new BoxBatch();
  batch.add(M.asphalt, -22, .012, 11, 8, .02, 34);
  batch.add(M.sand, 0, .012, 26.5, 20, .02, 9);
  batch.add(M.floorStone, 20, .012, -12, 16, .02, 16);
  const decal = new THREE.Mesh(new THREE.PlaneGeometry(2 * H, 2 * H), new THREE.MeshBasicMaterial({
    map: canvasTexture(groundPaint()), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
  }));
  decal.rotation.x = -Math.PI / 2; decal.position.y = .03; decal.renderOrder = 1; root.add(decal);

  // ---------- perimeter ----------
  for (const b of colliders.slice(0, 4)) {
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ, x = (b.minX + b.maxX) / 2, z = (b.minZ + b.maxZ) / 2;
    batch.add(M.brick, x, BAZAAR_WALL_H / 2, z, w, BAZAAR_WALL_H, d);
    batch.add(M.coping, x, BAZAAR_WALL_H + .08, z, w + .1, .16, d + .1);
  }

  // ---------- building blocks: kahgel facades, windows, doors, badgirs ----------
  const badgirs = []; const domes = [];
  const towerSlots = [];
  for (const b of layout.blocks) {
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ;
    const alongX = w >= d, L = alongX ? w : d, n = Math.max(1, Math.round(L / 6));
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n;
      const sx = alongX ? w / n : w, sz = alongX ? d : d / n;
      const cx = alongX ? b.minX + w * (t0 + t1) / 2 : (b.minX + b.maxX) / 2;
      const cz = alongX ? (b.minZ + b.maxZ) / 2 : b.minZ + d * (t0 + t1) / 2;
      const h = b.maxY + [0, .6, -.3, .9][Math.floor(r() * 4)];
      const mat = r() < .55 ? M.kahgel : M.kahgelB;
      batch.add(mat, cx, h / 2, cz, sx, h, sz, 0, r() < .3 ? 0xd6b08a : null);
      batch.add(M.coping, cx, h + .1, cz, sx + .12, .2, sz + .12);
      // windows + doors on facades that face a walkable area
      for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const faceX = cx + nx * sx / 2, faceZ = cz + nz * sz / 2, span = nx ? sz : sx;
        for (let o = -span / 2 + 1.5; o <= span / 2 - 1.2; o += 3) {
          const wx = nx ? faceX : cx + o, wz = nx ? cz + o : faceZ;
          if (!inArea(wx + nx * .7, wz + nz * .7)) continue;
          const ox = nx * .03, oz = nz * .03, ww = nx ? .06 : .9, wd = nx ? .9 : .06;
          if (h > 4.2) { batch.add(M.window, wx + ox, 3.3, wz + oz, ww, 1.2, wd); batch.add(M.wood, wx + ox * 1.6, 2.68, wz + oz * 1.6, nx ? .1 : 1.1, .1, nx ? 1.1 : .1); }
          if (r() < .28) { batch.add(M.woodDark, wx + ox, 1.05, wz + oz, nx ? .08 : 1.1, 2.1, nx ? 1.1 : .08); batch.add(M.brick, wx + ox * 1.4, 2.25, wz + oz * 1.4, nx ? .12 : 1.4, .3, nx ? 1.4 : .12); }
        }
      }
    }
    // badgir (wind catcher) on larger blocks
    if (w * d > 28 && r() < .6) {
      const bx = b.minX + w * (.3 + r() * .4), bz = b.minZ + d * (.3 + r() * .4), top = b.maxY + 4.6;
      batch.add(M.kahgelB, bx, (b.maxY + top) / 2, bz, 2.1, top - b.maxY, 2.1);
      batch.add(M.coping, bx, top + .12, bz, 2.4, .24, 2.4);
      badgirs.push({ x: bx, z: bz, top });
    } else if (w * d > 20 && r() < .35) domes.push({ x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2, y: b.maxY, s: Math.min(w, d) * .32 });
  }
  // badgir vent slots (dark) on all four faces of the top 2 m
  for (const g of badgirs) for (let k = -1; k <= 1; k++) {
    const y = g.top - 1.15;
    towerSlots.push([g.x + k * .55, y, g.z + 1.06, .22, 1.7, .04], [g.x + k * .55, y, g.z - 1.06, .22, 1.7, .04], [g.x + 1.06, y, g.z + k * .55, .04, 1.7, .22], [g.x - 1.06, y, g.z + k * .55, .04, 1.7, .22]);
  }
  for (const [x, y, z, sx, sy, sz] of towerSlots) batch.add(M.window, x, y, z, sx, sy, sz);

  // ---------- covered bazaar: stalls along both walls, hanging lamps ----------
  const carpets = [];
  for (let z = 26; z > -5; z -= 3) for (const side of [-1, 1]) {
    const wx = side < 0 ? 16 : 20, inward = -side;
    if (inArea(wx + side * .5, z) || inArea(wx + side * .5, z - 1.3) || inArea(wx + side * .5, z + 1.3)) continue; // no wall behind (openings)
    batch.add(M.woodDark, wx + inward * .06, 1.3, z, .12, 2.6, 2.6); // stall frame
    batch.add(M.wood, wx + inward * .3, .9, z, .5, .06, 2.3); // counter shelf
    for (let k = 0; k < 4; k++) batch.add(M.goods, wx + inward * .3, 1.05, z - .9 + k * .6, .4, .24, .45, 0, [0xd9822b, 0xb3261e, 0xe0c341, 0x6e8b3d, 0x8c5a3c][Math.floor(r() * 5)]);
    batch.add(M.cloth, wx + inward * .55, 2.75, z, 1.1, .05, 2.5, 0, [0xa8322a, 0x2b6aa8, 0xc99a2e, 0x2f7d58][Math.floor(r() * 4)]);
    if (r() < .35) carpets.push({ x: wx + inward * .08, z: z + .2, rot: side < 0 ? Math.PI / 2 : -Math.PI / 2 });
  }
  for (let z = 24.5; z > -4; z -= 6) { batch.add(M.iron, 18, 4.5, z, .03, 1, .03); batch.add(M.lamp, 18, 3.95, z, .32, .3, .32); }

  // ---------- timcheh (B): portal, pillar bases, lamps ----------
  batch.add(M.coping, 20, .1, -12, 3.6, .2, 2.6);
  for (const [x, z] of [[15.6, -16.4], [24.4, -16.4], [15.6, -7.6], [24.4, -7.6]]) {
    batch.addPillarTrim(M.kahgelB, x, z, 0, 6.0, .95, { trimMat: M.coping });
  }
  batch.addDoorFrame(M.woodDark, 18, 0, -3.1, 3.8, 3.8, .28, { axis: 'z', trimMat: M.coping, jamb: .22 });
  batch.addConduitRun(M.woodDark, 18, 4.9, 25, 18, -3, { thickness: .12, hangerStep: 6 });
  for (const [x, z] of [[16, -12], [24, -12], [20, -16], [20, -8]]) { batch.add(M.iron, x, 5.4, z, .03, 1.4, .03); batch.add(M.lamp, x, 4.6, z, .36, .34, .36); }

  // ---------- props (cover) ----------
  for (const p of layout.props) {
    const { x, z, w, d, h, tag } = p;
    if (tag === 'truck') { // blue Nissan pickup (bed toward the south)
      batch.add(M.car, x, .75, z - 1.3, w, 1.1, 1.9); batch.add(M.window, x, 1.55, z - 1.1, w - .1, .5, .9); batch.add(M.car, x, 1.55, z - 1.7, w, .55, .8);
      batch.add(M.car, x, .55, z + 1.1, w, .5, 2.4); batch.add(M.car, x - w / 2 + .05, .95, z + 1.1, .1, .5, 2.4); batch.add(M.car, x + w / 2 - .05, .95, z + 1.1, .1, .5, 2.4);
      batch.add(M.crate, x, 1.1, z + 1.3, 1.2, .6, 1.2);
      for (const oz of [-1.5, 1.4]) for (const s of [-1, 1]) batch.add(M.iron, x + s * (w / 2 - .1), .32, z + oz, .24, .64, .64, 0, 0x1a1a1a);
    } else if (tag === 'kiosk') { batch.add(M.car, x, h / 2, z, w, h, d, 0, 0x2f7d58); batch.add(M.tin, x, h + .06, z, w + .5, .1, d + .5); }
    else if (tag === 'planter') { batch.add(M.brick, x, h / 2, z, w, h, d); batch.add(M.sand, x, h + .02, z, w - .15, .04, d - .15, 0, 0x5a4a32); }
    else if (tag === 'elec') batch.add(M.tin, x, h / 2, z, w, h, d, 0, 0x8d9a9e);
    else if (tag === 'basin') { // octagonal-ish fountain: rim + water + spout
      batch.add(M.coping, x, h / 2, z, w, h, d); batch.add(M.coping, x, h / 2, z, w * .72, h, d * 1.12, Math.PI / 4);
      batch.add(M.water, x, h - .05, z, w - .3, .04, d - .3); batch.add(M.turq, x, h + .45, z, .3, .9, .3);
    } else if (tag === 'cart') { batch.add(M.wood, x, .75, z, w, .5, d); for (const s of [-1, 1]) batch.add(M.woodDark, x + s * w * .3, .35, z, .7, .7, d + .1); batch.add(M.goods, x, 1.1, z, w - .3, .25, d - .3, 0, 0xc0392b); }
    else if (tag === 'crate') batch.add(M.crate, x, h / 2, z, w, h, d);
    else if (tag === 'lowwall') { batch.add(M.kahgel, x, h / 2, z, w, h, d); batch.add(M.coping, x, h + .05, z, w + .1, .1, d + .1); }
    else if (tag === 'saqqa') { // saqqakhaneh: green-tiled kiosk with a brass tap and a small dome
      batch.add(M.turq, x, h / 2, z, w, h, d); batch.add(M.coping, x, h + .1, z, w + .2, .2, d + .2);
      batch.add(M.lamp, x, 1.7, z + d / 2 + .02, .6, .5, .04); batch.add(M.iron, x, .9, z + d / 2 + .1, .1, .1, .2, 0, 0xc9a24a);
      domes.push({ x, z, y: h + .2, s: .9, turq: true });
    } else if (tag === 'pool') { batch.add(M.turq, x, h / 2, z, w, h, d); batch.add(M.water, x, h - .04, z, w - .25, .04, d - .25); }
    else if (tag === 'barrel') batch.add(M.iron, x, h / 2, z, w, h, d, 0, 0x2f5a7a);
    else if (tag === 'sacks') { for (let k = 0; k < 3; k++) batch.add(M.goods, x, .35 + Math.floor(k / 2) * .5, z - .6 + (k % 2) * 1.2, w, .7, 1.05, .1 * k, [0xc9a46a, 0xb98f52, 0xd9b77e][k]); }
    else if (tag === 'carpets') { for (let k = 0; k < 4; k++) batch.add(M.cloth, x, .15 + k * .25, z, w - k * .05, .24, d - k * .1, k * .08, [0x8e1f1f, 0x1f3f7a, 0x7a4a1f, 0x5a1f4a][k]); }
    else if (tag === 'platform') { batch.add(M.coping, x, h / 2, z, w, h, d); batch.add(M.floorStone, x, h + .03, z, w + .1, .06, d + .1); }
    else if (tag === 'column') batch.add(M.kahgelB, x, h / 2, z, w, h, d, 0, 0xd9c09a);
    else batch.add(M.crate, x, h / 2, z, w, h, d);
  }

  // ---------- portals (iwan frames) with tile panels ----------
  // bazaar entrance (between the yard and the east exit, facing west) + timcheh portal from the corridor
  // bazaar entrance: two pylons + lintel inside the blocks at x ≥ 10, facing the yard (west)
  for (const z of [21.55, 28.45]) batch.add(M.brick, 10.45, 3.6, z, .9, 7.2, .9);
  batch.add(M.brick, 10.45, 6.3, 25, .9, 1.8, 7.8);
  // timcheh portal at the end of the corridor (lintel above head height)
  for (const x of [15.6, 20.4]) batch.add(M.brick, x, 2.5, -3.55, .8, 5, .9);
  batch.add(M.brick, 18, 4.5, -3.55, 5.6, 1, .9);

  // ---------- trees + wires + outside skyline ----------
  const crowns = [];
  for (const [x, z] of [[-27, -22], [-11.6, -22.4], [-27.2, 2], [-3.2, 29.6], [7.2, -29.4]]) { batch.beam(M.woodDark, [x, 0, z], [x + .1, 3.2, z + .1], .3); crowns.push({ x: x + .1, z: z + .1 }); }
  for (const z of [-4, 10, 24]) batch.beam(M.iron, [-26, 6.2, z], [-18, 5.6, z + 1.5], .03);
  for (let i = 0; i < 16; i++) { // low roofs + badgirs beyond the walls
    const a = i / 16 * Math.PI * 2 + r() * .2, dist = 42 + r() * 12, w = 7 + r() * 7, d = 6 + r() * 5, h = 5 + r() * 4;
    const x = Math.cos(a) * dist, z = Math.sin(a) * dist;
    batch.add(M.kahgel, x, h / 2, z, w, h, d, a, r() < .5 ? 0xd2ad80 : null);
    if (r() < .5) batch.add(M.kahgelB, x, h + 2, z, 2, 4, 2, a);
  }
  // mosque landmark (north-west): drum + minarets (dome below)
  batch.add(M.kahgelB, -22, 6, -46, 12, 12, 12, 0, 0xd9c7a0);
  batch.add(M.turq, -22, 12.6, -46, 9, 1.2, 9);
  for (const s of [-1, 1]) { batch.add(M.kahgelB, -22 + s * 8, 10, -40, 1.6, 20, 1.6, 0, 0xd9c7a0); batch.add(M.turq, -22 + s * 8, 19.4, -40, 2, 1, 2); }
  domes.push({ x: -22, z: -46, y: 13.2, s: 5.6, turq: true });

  const meshes = batch.build(root);
  for (const bm of meshes) {
    if (bm.material !== plaster && bm.material !== planks) bm.castShadow = false;
  }

  // ---------- curved pieces: corridor vaults, timcheh dome, small domes, crowns ----------
  const o = new THREE.Object3D();
  {
    // corridor vaults: open half-cylinders (seen from below) with a skylight gap between bays
    const vg = new THREE.CylinderGeometry(2.05, 2.05, 2.7, 10, 1, true, 0, Math.PI); vg.rotateZ(Math.PI / 2); vg.rotateY(Math.PI / 2);
    const bays = []; for (let z = 26.5; z > -5; z -= 3) bays.push(z);
    const vaultMat = new THREE.MeshStandardMaterial({ color: 0xc49a6c, roughness: .9, side: THREE.DoubleSide });
    const vault = new THREE.InstancedMesh(vg, vaultMat, bays.length);
    bays.forEach((z, i) => { o.position.set(18, 5.1, z); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); o.updateMatrix(); vault.setMatrixAt(i, o.matrix); });
    vault.castShadow = true; vault.receiveShadow = true; vault.computeBoundingSphere(); root.add(vault);
    // timcheh: big dome with an oculus over the hall, on a ring
    const dg = new THREE.SphereGeometry(7.4, 18, 8, 0, Math.PI * 2, .16, Math.PI / 2 - .16);
    const dome = new THREE.Mesh(dg, vaultMat); dome.position.set(20, 6.2, -12); dome.scale.set(1, .62, 1); dome.castShadow = true; root.add(dome);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(8.2, 8.2, .8, 18, 1, true), vaultMat); ring.position.set(20, 5.8, -12); root.add(ring);
    // small domes on roofs (kahgel) and turquoise ones (saqqakhaneh, mosque)
    const sg = new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    for (const turq of [false, true]) {
      const list = domes.filter(d => !!d.turq === turq); if (!list.length) continue;
      const inst = new THREE.InstancedMesh(sg, turq ? M.turq : vaultMat, list.length);
      list.forEach((d, i) => { o.position.set(d.x, d.y, d.z); o.scale.set(d.s, d.s * (turq ? 1.15 : .8), d.s); o.updateMatrix(); inst.setMatrixAt(i, o.matrix); });
      inst.castShadow = false; inst.computeBoundingSphere(); root.add(inst);
    }
    const cg = new THREE.IcosahedronGeometry(1, 0); const ci = new THREE.InstancedMesh(cg, M.leaves, crowns.length);
    crowns.forEach((t, i) => { o.position.set(t.x, 3.9, t.z); o.scale.set(1.7, 1.4, 1.7); o.rotation.set(0, i, 0); o.updateMatrix(); ci.setMatrixAt(i, o.matrix); });
    ci.castShadow = true; ci.computeBoundingSphere(); root.add(ci);
  }

  // ---------- canvas planes: portal tile panels, shop signs, hanging carpets ----------
  const plane = (mat, x, y, z, rotY, w, h) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.position.set(x, y, z); m.rotation.y = rotY; root.add(m); return m; };
  plane(new THREE.MeshStandardMaterial({ map: canvasTexture(tileCanvas(512, 160, 'بازار بزرگ')), roughness: .35 }), 9.97, 6.3, 25, -Math.PI / 2, 7.2, 1.6);
  plane(new THREE.MeshStandardMaterial({ map: canvasTexture(tileCanvas(512, 160, 'تیمچهٔ حاجب‌الدوله')), roughness: .35 }), 18, 4.5, -3.08, 0, 3.8, 1.0);
  plane(tileMat, -1.6, 2.1, -5.48, 0, 4.6, 1.2); // saqqakhaneh front
  const signs = [
    ['عطاری', 'ادویه و گیاهان دارویی', -18.04, 3.0, 20, -Math.PI / 2, '#6b2b1d'],
    ['قنادی', 'شیرینی تر و خشک', -25.96, 3.0, 9, Math.PI / 2, '#1f4f6b'],
    ['فرش فروشی', 'فرش دستباف', -18.04, 3.0, -2, -Math.PI / 2, '#7a1f2b'],
    ['قهوه‌خانه', 'چای و قلیان', -27.96, 3.2, -14, Math.PI / 2, '#2f5a2a'],
    ['خیابان خیام', 'KHAYYAM ST.', -25.96, 4.2, 25.6, Math.PI / 2, '#1d3f73'],
  ];
  {
    const cw = 512, ch = 160, cols = 2, rows = 4;
    const { canvas, ctx } = canvas2d(cw * cols, ch * rows);
    const signGeos = signs.map(([t, sub, x, y, z, rot, bg], idx) => {
      const col = idx % cols, row = Math.floor(idx / cols), ox = col * cw, oy = row * ch;
      ctx.save?.(); ctx.translate?.(ox, oy);
      ctx.fillStyle = bg; ctx.fillRect(0, 0, cw, ch);
      ctx.strokeStyle = '#f6e7c4'; ctx.lineWidth = 5; ctx.strokeRect?.(8, 8, cw - 16, ch - 16);
      ctx.fillStyle = '#f6e7c4'; ctx.textAlign = 'center';
      ctx.font = `bold ${Math.round(ch * .4)}px sans-serif`; ctx.fillText(t, cw / 2, ch * (sub ? .52 : .64));
      if (sub) { ctx.font = `bold ${Math.round(ch * .17)}px sans-serif`; ctx.fillText(sub, cw / 2, ch * .83); }
      ctx.restore?.();
      const g = new THREE.PlaneGeometry(3, .94);
      const uv = g.attributes.uv;
      const u0 = col / cols, u1 = (col + 1) / cols;
      const v1 = 1 - row / rows, v0 = 1 - (row + 1) / rows;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
      g.rotateY(rot); g.translate(x, y, z);
      return g;
    });
    root.add(new THREE.Mesh(mergeGeometries(signGeos), new THREE.MeshBasicMaterial({ map: canvasTexture(canvas) })));
  }
  const carpetMats = [0, 1, 2].map(i => new THREE.MeshStandardMaterial({ map: canvasTexture(carpetCanvas(i * 7 + 3)), roughness: .95, side: THREE.DoubleSide }));
  carpets.forEach((c, i) => plane(carpetMats[i % 3], c.x, 1.55, c.z, c.rot, 1.2, 1.8));

  // ---------- pickups / light: late-afternoon Tehran sun + cool covered-bazaar interior fill ----------
  const pickups = createPickups(scene, layout.pickups);
  scene.add(new THREE.HemisphereLight(0xdbe8f7, 0xab9474, 1.48));
  const sun = new THREE.DirectionalLight(0xffdcb0, 2.7);
  sun.position.set(-30, 40, 16); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -36, right: 36, top: 36, bottom: -36, far: 130 });
  sun.shadow.bias = -.0004; sun.shadow.normalBias = .02; scene.add(sun);
  const bazaarFill = new THREE.PointLight(0xffcc88, 1.4, 24, 1.5);
  bazaarFill.position.set(18, 4.1, 10);
  scene.add(bazaarFill);

  return {
    id: 'bazaar',
    colliders,
    bounds: H,
    pickups,
    barrelSpots: layout.barrelSpots,
    playerSpawn: new THREE.Vector3(layout.playerSpawn.x, layout.playerSpawn.y, layout.playerSpawn.z),
    playerSpawnYaw: 0, // face north, toward the three lanes
    enemySpawns: layout.defenderSpawns.map(s => new THREE.Vector3(s.x, 0, s.z)),
    attackerSpawns: layout.attackerSpawns.map(s => new THREE.Vector3(s.x, 0, s.z)),
    defenderSpawns: layout.defenderSpawns.map(s => new THREE.Vector3(s.x, 0, s.z)),
    sites: SITES,
    zoneAt: bazaarZoneAt,
    atmosphere: { background: 0xc4d2e0, fog: [0xd8c9b0, 50, 160] },
    sky: { horizon: 0xf0d6b4, zenith: 0x4a7fc0, sun: [-30, 40, 16] },
    grading: 'desert',
    decalExtras: [],
    skyline: false,
    mapProps: false,
    ready: pbr.ready.then(() => root),
    stats: { boxes: batch.count, meshes: meshes.length },
    update() {},
  };
}
