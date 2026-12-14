import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createPickups } from '../world/World.js';
import { FLAT_PBR, applyWorldProjection } from '../render/PBR.js';
import { BoxBatch, finishPlate, tint } from './BoxBatch.js';
import { markSelectiveGlow } from '../render/SelectiveGlow.js';
import {
  METRO_HALF, HALL_X, CONC_Y, PLAT_Y, CEIL_Y, HALL_Z, STEP, TRACKS, PLATFORMS, STAIRS_X, TRAIN, SIGN_BEAM, SITES,
  metroLayout, metroColliders, metroZoneAt,
} from './MetroLayout.js';

// v1.5 "Tehran Metro" (مترو تهران) — Darvazeh Dowlat station, under the city.
// Two levels: ticket halls (spawns) above, the platform hall below. Every box
// is a BoxBatch instance (one draw per material); signs and posters share one
// canvas atlas (one draw). Light: fluorescent strips (unlit) + a hemisphere
// fill + one shadowed top light, so the pillars and the train ground the scene.
// No external assets.

function rng(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }
function canvas2d(w, h) { const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h; return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true }) }; }
function canvasTexture(canvas, repeat = false) {
  const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 2;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  return t;
}
const FONT = 'Vazirmatn, Tahoma, "Noto Naskh Arabic", sans-serif';

/** Glazed subway tiles (2 × 2 m repeat), cream with soft grout. */
function wallTileCanvas() {
  const S = 512, { canvas, ctx } = canvas2d(S, S), r = rng(7);
  ctx.fillStyle = '#9d9a90'; ctx.fillRect(0, 0, S, S);
  const tw = 64, th = 32; // 25 × 12.5 cm
  for (let y = 0; y < S; y += th) for (let x = (y / th) % 2 ? -tw / 2 : 0; x < S; x += tw) {
    const v = 226 + Math.floor(r() * 18);
    ctx.fillStyle = `rgb(${v},${v - 4},${v - 14})`; ctx.fillRect(x + 2, y + 2, tw - 3, th - 3);
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(x + 3, y + 3, tw - 6, 3); // glaze highlight
  }
  return canvas;
}

/** Polished granite floor tiles (60 cm) in two greys. */
function floorTileCanvas() {
  const S = 512, { canvas, ctx } = canvas2d(S, S), r = rng(11);
  ctx.fillStyle = '#4a4a48'; ctx.fillRect(0, 0, S, S);
  const n = 4, t = S / n;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const base = (i + j) % 2 ? 142 : 126;
    ctx.fillStyle = `rgb(${base},${base},${base - 4})`; ctx.fillRect(i * t + 2, j * t + 2, t - 3, t - 3);
    for (let k = 0; k < 90; k++) { const g = base + (r() - .5) * 70; ctx.fillStyle = `rgba(${g},${g},${g},.55)`; ctx.fillRect(i * t + 2 + r() * (t - 6), j * t + 2 + r() * (t - 6), 2 + r() * 3, 2 + r() * 3); }
  }
  return canvas;
}

// atlas cells (u0, v0, u1, v1 in 0..1, v from the top)
const ATLAS = {
  name: [0, 0, 1, .25], toTajrish: [0, .25, .5, .375], toKahrizak: [.5, .25, 1, .375],
  exit: [0, .375, .5, .5], line: [.5, .375, 1, .5], adGulf: [0, .5, .5, 1], adTea: [.5, .5, 1, 1],
};
function signAtlasCanvas() {
  const W = 1024, { canvas, ctx } = canvas2d(W, W);
  const cell = (k) => { const [u0, v0, u1, v1] = ATLAS[k]; return [u0 * W, v0 * W, (u1 - u0) * W, (v1 - v0) * W]; };
  const text = (s, x, y, size, color = '#fff', align = 'center', weight = '900') => {
    ctx.font = `${weight} ${size}px ${FONT}`; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillText?.(s, x, y);
  };
  // station name: blue enamel panel, the metro roundel on both ends
  { const [x, y, w, h] = cell('name');
    ctx.fillStyle = '#123d7a'; ctx.fillRect(x, y, w, h); ctx.fillStyle = '#e8e8e8'; ctx.fillRect(x + 6, y + 6, w - 12, 6); ctx.fillRect(x + 6, y + h - 12, w - 12, 6);
    for (const cx of [x + 120, x + w - 120]) { ctx.fillStyle = '#d42a2a'; ctx.beginPath?.(); ctx.arc?.(cx, y + h / 2, 70, 0, Math.PI * 2); ctx.fill?.(); text('M', cx, y + h / 2 + 4, 92); }
    text('ایستگاه دروازه دولت', x + w / 2, y + 100, 74); text('DARVAZEH DOWLAT', x + w / 2, y + 190, 46, '#dfe7f2', 'center', '700'); }
  // direction signs
  for (const [k, fa, en, arrow] of [['toTajrish', 'به سوی تجریش', 'TO TAJRISH', '↑'], ['toKahrizak', 'به سوی کهریزک', 'TO KAHRIZAK', '↓']]) {
    const [x, y, w, h] = cell(k); ctx.fillStyle = '#151a22'; ctx.fillRect(x, y, w, h); ctx.fillStyle = '#d42a2a'; ctx.fillRect(x, y, 18, h);
    text(fa, x + w - 30, y + 48, 44, '#fff', 'right'); text(en, x + w - 30, y + 98, 28, '#ffd34a', 'right', '700'); text(arrow, x + 70, y + h / 2, 84, '#ffd34a');
  }
  { const [x, y, w, h] = cell('exit'); ctx.fillStyle = '#16794a'; ctx.fillRect(x, y, w, h); text('خروج  EXIT', x + w / 2, y + h / 2, 56); }
  { const [x, y, w, h] = cell('line'); ctx.fillStyle = '#eeeeee'; ctx.fillRect(x, y, w, h); ctx.fillStyle = '#d42a2a'; ctx.fillRect(x + 20, y + h / 2 - 8, w - 40, 16);
    for (let i = 0; i < 6; i++) { const cx = x + 50 + i * 82; ctx.fillStyle = i === 3 ? '#123d7a' : '#fff'; ctx.beginPath?.(); ctx.arc?.(cx, y + h / 2, 16, 0, Math.PI * 2); ctx.fill?.(); ctx.strokeStyle = '#d42a2a'; ctx.lineWidth = 6; ctx.stroke?.(); }
    text('خط ۱', x + w - 60, y + 30, 30, '#d42a2a'); }
  // posters: Persian Gulf sunset (lenj), tea
  { const [x, y, w, h] = cell('adGulf'); const g = ctx.createLinearGradient?.(0, y, 0, y + h);
    if (g) { g.addColorStop(0, '#f6b25a'); g.addColorStop(.55, '#e2563a'); g.addColorStop(.56, '#1f4f7a'); g.addColorStop(1, '#0e2a44'); ctx.fillStyle = g; } else ctx.fillStyle = '#e2763a';
    ctx.fillRect(x, y, w, h); ctx.fillStyle = '#ffe0a0'; ctx.beginPath?.(); ctx.arc?.(x + w * .66, y + h * .5, 54, Math.PI, 0); ctx.fill?.();
    ctx.fillStyle = '#3a2416'; ctx.beginPath?.(); ctx.moveTo?.(x + 90, y + 330); ctx.lineTo?.(x + 400, y + 330); ctx.lineTo?.(x + 360, y + 372); ctx.lineTo?.(x + 130, y + 372); ctx.closePath?.(); ctx.fill?.();
    ctx.fillRect(x + 240, y + 190, 8, 140); ctx.fillStyle = '#f2ead8'; ctx.beginPath?.(); ctx.moveTo?.(x + 250, y + 196); ctx.lineTo?.(x + 360, y + 316); ctx.lineTo?.(x + 250, y + 316); ctx.closePath?.(); ctx.fill?.();
    text('خلیج همیشه فارس', x + w / 2, y + 430, 46); text('سفر به جزیرهٔ قشم', x + w / 2, y + 482, 30, '#ffd9a8', 'center', '700'); }
  { const [x, y, w, h] = cell('adTea'); ctx.fillStyle = '#6d1a1a'; ctx.fillRect(x, y, w, h); ctx.fillStyle = '#f4e6c8'; ctx.fillRect(x + 20, y + 20, w - 40, h - 40); ctx.fillStyle = '#6d1a1a'; ctx.fillRect(x + 30, y + 30, w - 60, h - 60);
    ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(x + 196, y + 150, 120, 150); ctx.fillStyle = '#b5401c'; ctx.fillRect(x + 204, y + 176, 104, 116); // tea glass
    ctx.fillStyle = '#e7c35a'; ctx.fillRect(x + 176, y + 298, 160, 14);
    text('چای لاهیجان', x + w / 2, y + 380, 56, '#f4e6c8'); text('طعم خانه', x + w / 2, y + 440, 34, '#e7c35a', 'center', '700'); }
  return canvas;
}

/** Merged textured planes; uvRect = atlas cell. Entries: [x, y, z, rotY, w, h, cell]. */
function atlasPlanes(material, list) {
  const geos = list.map(([x, y, z, rotY, w, h, cell]) => {
    const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv, [u0, v0, u1, v1] = ATLAS[cell];
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), 1 - v1 + uv.getY(i) * (v1 - v0));
    g.rotateY(rotY); g.translate(x, y, z); return g;
  });
  const mesh = new THREE.Mesh(mergeGeometries(geos), material); mesh.receiveShadow = true;
  return mesh;
}

export function buildMetro(scene, { assetUrl, pbr = FLAT_PBR } = {}) {
  void assetUrl;
  const H = METRO_HALF, X = HALL_X;
  const layout = metroLayout();
  const colliders = metroColliders(layout);
  const root = new THREE.Group(); root.name = 'metro'; root.userData.batchable = true; scene.add(root);
  const r = rng(1405);

  const worldTex = (canvas, metres, opts = {}) => {
    const m = new THREE.MeshStandardMaterial({ map: canvasTexture(canvas, true), roughness: opts.roughness ?? .55, metalness: 0, color: opts.color ?? 0xffffff });
    return applyWorldProjection(m, { metres, macro: opts.macro ?? .05, mean: [1, 1, 1] });
  };
  const flat = (color, roughness = .7, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const matteBase = flat(0xffffff, .68, .05);
  const metalBase = flat(0xffffff, .40, .55);
  const M = {
    tile: worldTex(wallTileCanvas(), 2),
    floor: worldTex(floorTileCanvas(), 2.4, { roughness: .35 }),
    conc: pbr.material('concrete', { color: 0x9a9890 }),
    ballast: pbr.material('asphalt', { color: 0x8a7c6c, macro: .25, metres: 2 }),
    steel: tint(metalBase, 0xa9b0b8),
    dark: tint(matteBase, 0x26282c),
    rubber: tint(matteBase, 0x111214),
    yellow: new THREE.MeshStandardMaterial({ color: 0xd8ae1e, roughness: .52, emissive: 0x5c4708, emissiveIntensity: .24 }),
    red: tint(matteBase, 0xb8222c),
    body: tint(metalBase, 0xd6d9dc),
    glass: flat(0x1b2733, .12, .3),
    wood: tint(matteBase, 0x8a5a33),
  };
  const lamp = new THREE.MeshBasicMaterial({ color: 0xfff7e6 });
  // the ceiling faces away from every light: a soft emissive term stands in for the bounce off the floor
  const ceilMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x4a4944, roughness: .9 });
  const ceilTint = tint(ceilMat, 0x77756f);
  const beamMat = tint(ceilMat, 0x484d56);

  const batch = new BoxBatch();
  const ceil = new BoxBatch(); // no shadows from the ceiling (the top light would black out the station)

  // ---------- track beds, rails, sleepers ----------
  for (const [a, b] of TRACKS) {
    batch.add(M.ballast, (a + b) / 2, -.05, 0, b - a, .1, 2 * HALL_Z);
    const c = (a + b) / 2;
    for (let z = -HALL_Z + .4; z < HALL_Z; z += .7) batch.add(M.conc, c, .06, z, 2.5, .12, .26, 0, 0x7a766e);
    for (const s of [-.72, .72]) { batch.add(M.steel, c + s, .2, 0, .08, .16, 2 * HALL_Z); batch.add(M.dark, c + s, .1, 0, .16, .04, 2 * HALL_Z); }
    batch.add(M.dark, c, .02, 0, .5, .03, 2 * HALL_Z); // drain channel
  }
  // ---------- platforms ----------
  for (const [a, b] of PLATFORMS) {
    const w = b - a, c = (a + b) / 2;
    batch.add(M.conc, c, PLAT_Y / 2, 0, w, PLAT_Y - .02, 2 * HALL_Z, 0, 0x6e6c66);
    const platformFloor = finishPlate(PLAT_Y, .02);
    batch.add(M.floor, c, platformFloor.centerY, 0, w, .02, 2 * HALL_Z);
    for (const edge of [a, b]) {
      if (Math.abs(edge) >= X - .01) continue;
      const inward = edge === a ? 1 : -1;
      batch.add(M.yellow, edge + inward * .45, PLAT_Y + .006, 0, .4, .02, 2 * HALL_Z); // tactile strip
      batch.add(M.steel, edge + inward * .03, PLAT_Y - .04, 0, .1, .08, 2 * HALL_Z); // nosing
      batch.add(M.dark, edge - inward * .05, .45, 0, .1, .7, 2 * HALL_Z); // shadow recess under the edge
    }
  }
  // ---------- ticket halls (upper level) ----------
  for (const s of [1, -1]) {
    const zc = s * (HALL_Z + H) / 2, d = H - HALL_Z;
    batch.add(M.tile, 0, CONC_Y / 2, zc, 2 * X, CONC_Y - .02, d);
    const hallFloor = finishPlate(CONC_Y, .02);
    batch.add(M.floor, 0, hallFloor.centerY, zc, 2 * X, .02, d);
    // the face toward the platforms below the front wall: concrete with a red line band
    batch.add(M.red, 0, 2.6, s * (HALL_Z - .01), 2 * X, .3, .04);
  }
  // ---------- stairs (side flights) and escalators (middle) ----------
  for (const c of colliders.filter(b => b.tag === 'step')) {
    const sx = c.maxX - c.minX, sz = c.maxZ - c.minZ, cx = (c.minX + c.maxX) / 2, cz = (c.minZ + c.maxZ) / 2;
    const escalator = Math.abs(cx) < 3 && sx > 4;
    if (sx < 1) { batch.add(M.yellow, cx, c.maxY / 2, cz, sx, c.maxY, sz); continue; } // service steps
    batch.add(escalator ? M.dark : M.conc, cx, c.maxY / 2, cz, sx, c.maxY, sz, 0, escalator ? null : 0x8a8780);
    const tread = finishPlate(c.maxY, .02);
    batch.add(escalator ? M.steel : M.floor, cx, tread.centerY, cz, sx, .02, sz);
    if (!escalator) batch.add(M.yellow, cx, c.maxY + .006, cz + Math.sign(cz) * (sz / 2 - .06) * -1, sx, .012, .08); // nosing
    else for (let i = 0; i < 4; i++) batch.add(M.yellow, cx + (i - 1.5) * 1.15, c.maxY + .006, cz, .04, .012, sz * .9); // escalator comb lines
  }
  for (const s of [1, -1]) for (const [a, b] of STAIRS_X) {
    const z0 = s * (HALL_Z - STEP.run * 9), z1 = s * HALL_Z, zm = (z0 + z1) / 2, len = Math.hypot(STEP.run * 9, CONC_Y - PLAT_Y);
    const escalator = Math.abs(a + b) < 1;
    for (const x of escalator ? [a + .1, -.05, .05, b - .1] : [a < -X + .1 ? null : a + .06, b > X - .1 ? null : b - .06].filter(v => v !== null)) {
      batch.beam(escalator ? M.rubber : M.steel, [x, PLAT_Y + 1, z0], [x, CONC_Y + 1, z1], escalator ? .1 : .06); // handrails
      if (escalator) batch.beam(M.glass, [x, PLAT_Y + .55, z0], [x, CONC_Y + .55, z1], .04);
    }
    if (!escalator) for (const x of [a, b]) if (Math.abs(x) < X - .1) batch.add(M.tile, x, (CONC_Y + PLAT_Y) / 2 - .4, zm, .14, CONC_Y - PLAT_Y, Math.abs(z1 - z0)); // side walls
    void len;
  }
  // ---------- walls, front walls with door frames, the signage beam ----------
  for (const x of [-X, X]) batch.add(M.tile, x + Math.sign(x) * .5, CEIL_Y / 2, 0, 1, CEIL_Y, 2 * H);
  for (const z of [-H, H]) batch.add(M.tile, 0, CEIL_Y / 2, z + Math.sign(z) * .5, 2 * X + 2, CEIL_Y, 1);
  for (const x of [-X + .06, X - .06]) for (const y of [1.6, 2.1]) batch.add(M.red, x, y, 0, .04, .12, 2 * HALL_Z); // line-1 bands along the platforms
  for (const z of [-H + .06, H - .06]) batch.add(M.red, 0, CONC_Y + 1.4, z, 2 * X, .14, .04);
  for (const c of colliders.filter(b => b.tag === 'front')) {
    const sx = c.maxX - c.minX, cx = (c.minX + c.maxX) / 2, cz = (c.minZ + c.maxZ) / 2;
    batch.add(M.tile, cx, (c.minY + c.maxY) / 2, cz, sx, c.maxY - c.minY, c.maxZ - c.minZ);
    batch.add(M.red, cx, CONC_Y + 3.1, cz, sx, .25, c.maxZ - c.minZ + .06);
  }
  for (const s of [1, -1]) for (const [a, b] of STAIRS_X) { // steel door frames
    const z = s * (HALL_Z + .2), top = CONC_Y + 2.8;
    batch.add(M.steel, (a + b) / 2, top + .1, z, b - a, .2, .5);
    for (const x of [a, b]) if (Math.abs(x) < X - .1) batch.add(M.steel, x, (CONC_Y + top) / 2, z, .16, top - CONC_Y, .5);
    batch.add(M.tile, (a + b) / 2, (top + .2 + CEIL_Y) / 2, z, b - a, CEIL_Y - top - .2, .4); // lintel wall
  }
  batch.add(beamMat, 0, (SIGN_BEAM.minY + SIGN_BEAM.maxY) / 2, 0, 2 * X, SIGN_BEAM.maxY - SIGN_BEAM.minY, SIGN_BEAM.maxZ - SIGN_BEAM.minZ);
  for (const x of [-16, 0, 16]) batch.add(M.steel, x, (SIGN_BEAM.maxY + CEIL_Y) / 2, 0, .12, CEIL_Y - SIGN_BEAM.maxY, .12); // hangers

  // ---------- ceiling: vault, beams, fluorescent strips + cable trays ----------
  ceil.add(ceilTint, 0, CEIL_Y + .2, 0, 2 * X + 2, .4, 2 * H + 2);
  for (let z = -H + 3; z < H; z += 6) ceil.add(ceilMat, 0, CEIL_Y - .25, z, 2 * X, .5, .5, 0, 0xc8c8c8);
  for (const cx of [-13, 13]) ceil.addConduitRun(beamMat, cx, CEIL_Y - .72, -HALL_Z + 2, cx, HALL_Z - 2, { thickness: .11, hangerStep: 6, ceilingY: CEIL_Y });
  for (const x of [-16.5, -8, 0, 8, 16.5]) for (let z = -HALL_Z + 2; z < HALL_Z - 1; z += 4) ceil.add(lamp, x, CEIL_Y - .56, z, .22, .06, 2.6);
  for (const x of [-15, -5, 5, 15]) for (const s of [1, -1]) for (let k = 0; k < 3; k++) ceil.add(lamp, x, CEIL_Y - .56, s * (HALL_Z + 3 + k * 4), 1.6, .06, 1.6);

  // ---------- pillars ----------
  for (const p of layout.pillars) {
    const y0 = colliders.find(b => b.tag === 'pillar' && b.minX === p.x - .5 && b.minZ === p.z - .5)?.minY ?? 0;
    batch.add(M.tile, p.x, (y0 + CEIL_Y) / 2, p.z, 1, CEIL_Y - y0, 1);
    batch.add(M.steel, p.x, y0 + .15, p.z, 1.08, .3, 1.08);
    batch.add(M.red, p.x, y0 + 2.2, p.z, 1.04, .18, 1.04);
  }

  // ---------- train on the east track: two cars ----------
  { const cx = (TRAIN.minX + TRAIN.maxX) / 2, w = TRAIN.maxX - TRAIN.minX, len = TRAIN.maxZ - TRAIN.minZ, gap = .5, carL = (len - gap) / 2;
    for (let k = 0; k < 2; k++) {
      const z0 = TRAIN.minZ + k * (carL + gap), zc = z0 + carL / 2;
      batch.add(M.dark, cx, .5, zc, w - .5, .6, carL - 1.2); // underframe
      for (const zb of [z0 + 2.2, z0 + carL - 2.2]) { batch.add(M.rubber, cx, .4, zb, w - .2, .55, 2.2); for (const s of [-1, 1]) batch.add(M.steel, cx + s * (w / 2 - .25), .38, zb, .12, .5, 1.6); } // bogies
      batch.add(M.body, cx, 2.25, zc, w, 2.7, carL);
      batch.add(M.body, cx, 3.6, zc, w - .5, .2, carL - .4, 0, 0xb8bcc0); // roof
      batch.add(M.red, cx, 1.55, zc, w + .02, .22, carL - .1); // line stripe
      for (const s of [-1, 1]) {
        const x = cx + s * (w / 2 + .005);
        batch.add(M.glass, x, 2.45, zc, .02, .9, carL - .8); // window band
        for (let d = 0; d < 3; d++) { // doors break the window band
          const zd = z0 + 2.4 + d * (carL - 4.8) / 2;
          batch.add(M.steel, x + s * .01, 2.0, zd, .02, 2.0, 1.4); batch.add(M.glass, x + s * .02, 2.4, zd - .35, .02, .8, .5); batch.add(M.glass, x + s * .02, 2.4, zd + .35, .02, .8, .5);
        }
      }
      for (const end of k === 0 ? [z0] : [z0 + carL]) { // cab ends: windscreen + headlights
        const sz = Math.sign(end - zc);
        batch.add(M.glass, cx, 2.6, end + sz * .005, w - .6, 1.0, .02);
        for (const s of [-1, 1]) batch.add(lamp, cx + s * (w / 2 - .45), 1.2, end + sz * .01, .3, .14, .02);
      }
    }
    batch.add(M.rubber, cx, 2.2, TRAIN.minZ + carL + gap / 2, w - .6, 2.4, gap); // gangway
  }

  // ---------- props ----------
  for (const p of layout.props) {
    const y = p.y;
    if (p.tag === 'turnstile') {
      const n = Math.max(2, Math.round(p.w / 1)); for (let i = 0; i < n; i++) {
        const x = p.x - p.w / 2 + (i + .5) * p.w / n; batch.add(M.steel, x, y + .5, p.z, .26, 1.0, .7); batch.add(M.dark, x, y + 1.02, p.z, .3, .04, .74);
        if (i < n - 1) batch.add(M.glass, x + p.w / n / 2, y + .75, p.z, .5, .5, .04); // paddles
      }
    } else if (p.tag === 'booth') {
      batch.add(M.steel, p.x, y + .5, p.z, p.w, 1, p.d); batch.add(M.glass, p.x, y + 1.6, p.z, p.w - .1, 1.2, p.d - .1); batch.add(M.body, p.x, y + 2.4, p.z, p.w + .2, .4, p.d + .2);
    } else if (p.tag === 'bench') {
      const along = p.d > p.w; batch.add(M.wood, p.x, y + .45, p.z, p.w, .08, p.d);
      for (const t of [-.4, .4]) batch.add(M.steel, along ? p.x : p.x + t * p.w, y + .22, along ? p.z + t * p.d : p.z, along ? p.w * .8 : .08, .44, along ? .08 : p.d * .8);
    } else if (p.tag === 'vending') {
      batch.add(M.red, p.x, y + p.h / 2, p.z, p.w, p.h, p.d); batch.add(M.glass, p.x - Math.sign(p.x) * (p.w / 2 + .005), y + 1.2, p.z, .02, 1.1, p.d * .7);
      batch.add(lamp, p.x - Math.sign(p.x) * (p.w / 2 + .01), y + 1.85, p.z, .02, .16, p.d * .8);
    } else if (p.tag === 'bin') batch.add(M.steel, p.x, y + p.h / 2, p.z, p.w, p.h, p.d);
    else if (p.tag === 'kiosk') {
      batch.add(M.red, p.x, y + .55, p.z, p.w, 1.1, p.d); batch.add(M.glass, p.x, y + 1.6, p.z, p.w - .1, 1, p.d - .1); batch.add(M.body, p.x, y + 2.25, p.z, p.w + .3, .3, p.d + .3);
    } else if (p.tag === 'mcart') {
      batch.add(M.yellow, p.x, y + .85, p.z, p.w, .9, p.d); batch.add(M.dark, p.x, y + .25, p.z, p.w - .3, .4, p.d - .4); batch.add(M.steel, p.x, y + 1.33, p.z - p.d / 2 + .3, p.w, .06, .06);
    } else if (p.tag === 'buffer') {
      batch.add(M.red, p.x, y + p.h / 2, p.z, p.w, p.h, p.d); for (const s of [-1, 1]) batch.add(M.yellow, p.x + s * .72, y + .7, p.z - Math.sign(p.z) * (p.d / 2 + .12), .3, .3, .24);
    } else batch.add(M.conc, p.x, y + p.h / 2, p.z, p.w, p.h, p.d);
  }
  // site letters painted on the floor (A on the west platform, B in the north hall)
  for (const s of [SITES.A, SITES.B]) {
    const y = s === SITES.A ? PLAT_Y : CONC_Y;
    batch.add(M.yellow, s.x, y + .008, s.z, 2.6, .012, .12); batch.add(M.yellow, s.x, y + .008, s.z, .12, .012, 2.6);
  }

  // ---------- signs + posters (one atlas, one draw) ----------
  const atlasMat = new THREE.MeshStandardMaterial({ map: canvasTexture(signAtlasCanvas()), roughness: .5, emissive: 0xffffff, emissiveIntensity: .18 });
  atlasMat.emissiveMap = atlasMat.map; // back-lit panels
  const planes = [];
  for (const x of [-X + .02, X - .02]) for (const z of [-9, 9]) planes.push([x, 3.1, z, x < 0 ? Math.PI / 2 : -Math.PI / 2, 6, 1.5, 'name']);
  for (const x of [-X + .02, X - .02]) for (const z of [-2, 15]) planes.push([x, 2.9, z, x < 0 ? Math.PI / 2 : -Math.PI / 2, 2.2, 2.8, z > 0 ? 'adGulf' : 'adTea']);
  for (const x of [-X + .02, X - .02]) planes.push([x, 2.2, -15, x < 0 ? Math.PI / 2 : -Math.PI / 2, 2.6, .66, 'line']);
  for (const s of [1, -1]) {
    planes.push([-8, 5.5, s * (SIGN_BEAM.maxZ + .01) * 1, s > 0 ? 0 : Math.PI, 3.2, .8, s > 0 ? 'toTajrish' : 'toKahrizak']);
    planes.push([8, 5.5, s * (SIGN_BEAM.maxZ + .01), s > 0 ? 0 : Math.PI, 3.2, .8, s > 0 ? 'toKahrizak' : 'toTajrish']);
    for (const [a, b] of STAIRS_X) planes.push([(a + b) / 2, CONC_Y + 3.3, s * (HALL_Z - .02), s > 0 ? Math.PI : 0, 2.2, .55, 'exit']);
    planes.push([0, CONC_Y + 2.8, s * (H - .02), s > 0 ? Math.PI : 0, 7, 1.75, 'name']);
    for (const x of [-12, 12]) planes.push([x, CONC_Y + 2.6, s * (H - .02), s > 0 ? Math.PI : 0, 2.2, 2.8, x < 0 ? 'adTea' : 'adGulf']);
  }
  root.add(atlasPlanes(atlasMat, planes));

  const meshes = batch.build(root);
  for (const bm of meshes) {
    const keepShadow = bm.count >= 40
      && bm.material?.isMeshStandardMaterial
      && bm.material !== M.floor
      && bm.material !== M.ballast
      && bm.material !== M.tile;
    if (!keepShadow) bm.castShadow = false;
  }
  const ceilMeshes = ceil.build(root, { castShadow: false, receiveShadow: true });
  for (const cm of ceilMeshes) if (cm.material === lamp) markSelectiveGlow(cm);

  // ---------- light: cool fluorescent station ceiling vs warm floor bounce ----------
  const pickups = createPickups(scene, layout.pickups);
  scene.add(new THREE.HemisphereLight(0xd9ecff, 0x766654, 1.65));
  const top = new THREE.DirectionalLight(0xeef6ff, 1.45);
  top.position.set(6, 30, 9); top.castShadow = true; top.shadow.mapSize.set(1024, 1024);
  Object.assign(top.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 1, far: 60 });
  top.shadow.bias = -.0005; top.shadow.normalBias = .02; scene.add(top);
  const ticketFill = new THREE.PointLight(0xffdfb0, 1.25, 28, 1.4);
  ticketFill.position.set(0, CONC_Y + 2.8, 0);
  scene.add(ticketFill);
  void r;

  return {
    id: 'metro',
    colliders,
    bounds: H,
    pickups,
    barrelSpots: layout.barrelSpots,
    playerSpawn: new THREE.Vector3(layout.playerSpawn.x, layout.playerSpawn.y, layout.playerSpawn.z),
    playerSpawnYaw: 0, // face north, toward the stairs
    enemySpawns: layout.defenderSpawns.map(s => new THREE.Vector3(s.x, 0, s.z)),
    attackerSpawns: layout.attackerSpawns.map(s => new THREE.Vector3(s.x, 0, s.z)),
    defenderSpawns: layout.defenderSpawns.map(s => new THREE.Vector3(s.x, 0, s.z)),
    sites: SITES,
    zoneAt: metroZoneAt,
    indoor: .85, // the whole station echoes
    atmosphere: { background: 0x15171b, fog: [0x2b2e33, 34, 95] },
    sky: { horizon: 0x2b2e33, zenith: 0x15171b, sun: [6, 30, 9] },
    grading: 'metro',
    decalExtras: [],
    skyline: false,
    mapProps: false,
    ready: pbr.ready.then(() => root),
    stats: { boxes: batch.count + ceil.count, meshes: meshes.length + ceilMeshes.length + 1 },
    update() {},
  };
}
