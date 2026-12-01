// Render the player's actual viewmodel to PNG - no GPU needed.
//
// The whole arm investigation so far was argued with numbers computed from geometry (rim facing,
// vertex in frustum, IK error). A tester rightly said that is not the same as looking at the frame.
// This tool rasterises the real thing on the CPU: the operator's own skinned arm mesh (posed by the
// real solver), the real OpenStrike carbine, the real hand targets from the OS-carbine view profile,
// the real viewmodel FOV (62 deg), at a phone aspect and a desktop aspect.
//
// It writes PNGs, and it also counts pixels, which is what "is the cap on screen" really means:
//   caps      - pixels a capping fan covers
//   seeThru   - pixels where the nearest surface is a BACK face, i.e. where the player looks into a
//               hollow shell (the "wedge"). This is the number the hole argument is about.
//
//   node tools/viewmodel-render.mjs                 # the standard sheet
//   node tools/viewmodel-render.mjs --pose ads      # one pose, all configs
import fs from 'node:fs';
import zlib from 'node:zlib';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { SkinViewArms } from '../src/player/SkinViewArms.js';
import { bindViewProfile, resolveViewCalibration } from '../src/player/ViewCalibration.js';
import { VIEWMODEL_FOV } from '../src/player/ViewArms.js';
import * as MeshCaps from '../src/player/MeshCaps.js';

globalThis.self = globalThis; globalThis.window = globalThis;
console.warn = () => {}; console.error = () => {};

const BODY = 'public/assets/characters/soldier/model.glb';
const RIFLE = 'public/openstrike/weapons/carbine.glb';
const OUT = 'docs/images/viewmodel';

// ---------------------------------------------------------------- loaders
async function glb(file) {
  const buf = fs.readFileSync(file);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return new Promise((res, rej) => new GLTFLoader().parse(ab, '', (g) => res(g.scene), rej));
}

// ---------------------------------------------------------------- PNG out
function crc32(buf) {
  let c, table = crc32.table;
  if (!table) {
    table = crc32.table = new Int32Array(256);
    for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c; }
  }
  c = -1;
  for (let i = 0; i < buf.length; i++) c = (c >>> 8) ^ table[(c ^ buf[i]) & 0xff];
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
/** writeRGB(path, width, height, Uint8Array rgb) */
function writePNG(path, w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    Buffer.from(rgb.buffer, rgb.byteOffset + y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  fs.mkdirSync(path.replace(/\/[^/]+$/, ''), { recursive: true });
  fs.writeFileSync(path, Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]));
}

// ---------------------------------------------------------------- 5x7 font (labels)
const FONT = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  J: ['00111', '00010', '00010', '00010', '00010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  2: ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  3: ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  5: ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  6: ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  9: ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  ':': ['00000', '01100', '01100', '00000', '01100', '01100', '00000'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};
function drawText(rgb, w, h, x0, y0, text, scale, color) {
  let x = x0;
  for (const ch of text.toUpperCase()) {
    const g = FONT[ch] || FONT[' '];
    for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) {
      if (g[r][c] !== '1') continue;
      for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
        const px = x + c * scale + dx, py = y0 + r * scale + dy;
        if (px < 0 || py < 0 || px >= w || py >= h) continue;
        const i = (py * w + px) * 3;
        rgb[i] = color[0]; rgb[i + 1] = color[1]; rgb[i + 2] = color[2];
      }
    }
    x += 6 * scale;
  }
}

// ---------------------------------------------------------------- renderer
// points from the subject toward a key light just above and left of the eye (camera looks down -Z)
const LIGHT = new THREE.Vector3(-0.35, 0.5, 0.8).normalize();

function project(p, tanH, tanV, w, h) {
  const z = -p.z;
  const ndcX = p.x / (tanH * z), ndcY = p.y / (tanV * z);
  return [(ndcX * 0.5 + 0.5) * w, (0.5 - ndcY * 0.5) * h, z];
}

function shade(base, n, knee = 0) {          // base is 0..1 per channel
  const d = Math.max(0, n.dot(LIGHT));
  const f = 0.30 + 0.70 * d + knee;
  return [base[0] * f, base[1] * f, base[2] * f].map((v) => Math.max(0, Math.min(255, Math.round(v * 255))));
}

/**
 * Rasterise a list of camera-space triangles.
 * tri: { a,b,c: Vector3, kind: 'arm'|'cap'|'gun' }
 */
function rasterize(w, h, tris, { aspect = 20 / 9, fov = VIEWMODEL_FOV } = {}) {
  const bg = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    const t = y / h;
    const c = [26 + 30 * t, 30 + 34 * t, 38 + 40 * t];
    for (let x = 0; x < w; x++) { const i = (y * w + x) * 3; bg[i] = c[0]; bg[i + 1] = c[1]; bg[i + 2] = c[2]; }
  }
  const rgb = bg.slice();
  const depth = new Float32Array(w * h).fill(Infinity);
  const backDepth = new Float32Array(w * h).fill(Infinity);
  const capMask = new Uint8Array(w * h);
  const insideMask = new Uint8Array(w * h);
  const skirtMask = new Uint8Array(w * h);
  const armMask = new Uint8Array(w * h);
  const gunMask = new Uint8Array(w * h);
  const tanV = Math.tan((fov / 2) * Math.PI / 180), tanH = tanV * aspect;
  const stats = { capPixels: 0, skirtPixels: 0, insidePixels: 0, armPixels: 0, gunPixels: 0, capNearCentre: 0, minZ: Infinity };
  const cx = w / 2, cy = h / 2, centreR = Math.min(w, h) * 0.16;

  // One pass. Front faces get the lit colour. Back faces are drawn too when the material is
  // double sided (the shipped arm material is) - they are the INSIDE of the sleeve, which is exactly
  // what the player sees through a cut, so those pixels are counted separately.
  for (const tri of tris) {
    const { a, b, c } = tri;
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    if (n.lengthSq() < 1e-16) continue;
    n.normalize();
    const centroid = new THREE.Vector3().addVectors(a, b).add(c).divideScalar(3);
    const front = n.dot(centroid) < 0; // camera at the origin looks down -Z
    if (!front && !tri.double) continue;
    if (a.z > -0.01 || b.z > -0.01 || c.z > -0.01) continue; // clipped by the near plane
    const pa = project(a, tanH, tanV, w, h), pb = project(b, tanH, tanV, w, h), pc = project(c, tanH, tanV, w, h);
    const minX = Math.max(0, Math.floor(Math.min(pa[0], pb[0], pc[0])));
    const maxX = Math.min(w - 1, Math.ceil(Math.max(pa[0], pb[0], pc[0])));
    const minY = Math.max(0, Math.floor(Math.min(pa[1], pb[1], pc[1])));
    const maxY = Math.min(h - 1, Math.ceil(Math.max(pa[1], pb[1], pc[1])));
    if (minX > maxX || minY > maxY) continue;
    const area = (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pc[0] - pa[0]) * (pb[1] - pa[1]);
    if (Math.abs(area) < 1e-9) continue;
    const inv = 1 / area;
    let col;
    // diagnostic palette, not the game's textures: outside sleeve tan, inside of the sleeve dark
    // red (this is the "you are looking into your own arm" surface), gun steel blue, cap fans green
    if (tri.kind === 'gun') col = [0.30, 0.36, 0.45];
    else if (tri.kind === 'cap') col = [0.13, 1.0, 0.33];
    else if (tri.kind === 'skirt') col = front ? [0.20, 0.75, 0.95] : [0.10, 0.35, 0.45];
    else col = front ? [0.62, 0.50, 0.36] : [0.55, 0.12, 0.15];
    const rgbCol = shade(col, front ? n : n.clone().negate(), tri.kind === 'cap' ? 0.15 : 0);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5, py = y + 0.5;
        const w0 = ((pb[0] - pa[0]) * (py - pa[1]) - (px - pa[0]) * (pb[1] - pa[1])) * inv;
        const w1 = ((px - pa[0]) * (pc[1] - pa[1]) - (pc[0] - pa[0]) * (py - pa[1])) * inv;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = w0 * pa[2] + w1 * pb[2] + w2 * pc[2];
        const idx = y * w + x;
        if (z >= depth[idx]) continue;
        depth[idx] = z;
        const o = idx * 3;
        rgb[o] = rgbCol[0]; rgb[o + 1] = rgbCol[1]; rgb[o + 2] = rgbCol[2];
        if (tri.kind === 'gun') gunMask[idx] = 1; else armMask[idx] = 1;
        if (tri.kind === 'cap') capMask[idx] = 1;
        else if (tri.kind === 'skirt') skirtMask[idx] = 1;
        else if (tri.kind === 'arm' && !front) insideMask[idx] = 1;
        if (z < stats.minZ) stats.minZ = z;
      }
    }
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const idx = y * w + x;
    if (capMask[idx]) {
      stats.capPixels++;
      if (Math.hypot(x - cx, y - cy) < centreR) stats.capNearCentre++;
    }
    if (insideMask[idx]) stats.insidePixels++;
    if (skirtMask[idx]) stats.skirtPixels++;
    if (armMask[idx]) stats.armPixels++;
    if (gunMask[idx]) stats.gunPixels++;
    if (depth[idx] < Infinity) { if (capMask[idx] || insideMask[idx]) void 0; }
  }
  // crosshair: four ticks + centre dot, so "is the centre clear" is visible
  const tick = (x, y) => { if (x >= 0 && y >= 0 && x < w && y < h) { const o = (y * w + x) * 3; rgb[o] = 235; rgb[o + 1] = 240; rgb[o + 2] = 245; } };
  const len = Math.round(Math.min(w, h) * 0.055), gap = Math.round(Math.min(w, h) * 0.018);
  for (let i = gap; i < gap + len; i++) { tick(Math.round(cx) - i, Math.round(cy)); tick(Math.round(cx) + i, Math.round(cy)); tick(Math.round(cx), Math.round(cy) - i); tick(Math.round(cx), Math.round(cy) + i); }
  return { rgb, stats };
}

// ---------------------------------------------------------------- one frame
const HIP = [0.27, -0.27, -0.55];
const VIEW_OFFSET = {                        // mirrors the view.position part of Weapon.update
  hip: [0, 0, 0],
  ads: [0.0, 0.02, 0.05],
  recoil: [0.006, 0.004, 0.06],
  sprint: [0.05, -0.07, 0],
};

function bakeTriangles(root, cam, kind, double) {
  const out = [];
  const v = new THREE.Vector3();
  root.traverse((o) => {
    if (!o.isMesh || !o.visible || !o.geometry?.index) return;
    const pos = o.geometry.attributes.position, idx = o.geometry.index.array;
    for (let i = 0; i < idx.length; i += 3) {
      const tri = [0, 1, 2].map((k) => {
        const id = idx[i + k];
        v.fromBufferAttribute(pos, id);
        if (o.isSkinnedMesh && o.applyBoneTransform) o.applyBoneTransform(id, v);
        o.localToWorld(v);
        return cam.worldToLocal(v.clone());
      });
      out.push({ a: tri[0], b: tri[1], c: tri[2], kind, double });
    }
  });
  return out;
}

async function bakeArms(arms, cam) {
  const meshes = [];
  const v = new THREE.Vector3();
  arms.model.traverse((o) => {
    if (!o.isSkinnedMesh || !o.visible || !o.geometry?.index) return;
    const pos = o.geometry.attributes.position, idx = o.geometry.index.array;
    const pts = [];
    for (let i = 0; i < idx.length; i++) {
      const id = idx[i];
      if (pts[id]) continue;
      v.fromBufferAttribute(pos, id);
      if (o.applyBoneTransform) o.applyBoneTransform(id, v);
      o.localToWorld(v);
      pts[id] = cam.worldToLocal(v.clone());
    }
    meshes.push({ name: o.name, pts, index: Array.from(idx) });
  });
  return meshes;
}

/**
 * Probe-only "sleeve extension" (the tester's idea, never shipped in this form).
 * Every real cut rim gets a skirt pushed `len` metres along `dir`, so the rim - and the opening -
 * moves. It does not touch the wrist, the hand or the hand targets: only geometry at the cut moves.
 */
function extendRims(meshes, bareLoops, len, dir = 'eye') {
  const { classifyLoops } = MeshCaps;
  let rims = 0, added = 0, endInFrame = 0;
  const ends = [];
  for (const m of meshes) {
    const loops = bareLoops.get(m.name) || [];
    const pos = new Float32Array(m.pts.length * 3);
    const v = new THREE.Vector3();
    m.pts.forEach((p, i) => { if (p) pos.set([p.x, p.y, p.z], i * 3); });
    const attr = new THREE.BufferAttribute(pos, 3);
    const { cuts } = classifyLoops(attr, loops, { index: m.index });
    const idx = m.index.slice();
    for (const loop of cuts) {
      rims++;
      const c = new THREE.Vector3();
      for (const id of loop) c.add(m.pts[id]);
      c.divideScalar(loop.length);
      const d = dir === 'eye'
        ? c.clone().negate().normalize()                 // straight at the eye (worst case)
        : dir === 'in'
          ? c.clone().normalize()                        // into the sleeve, away from the eye (a hem)
          : new THREE.Vector3(0, -1, 0.15).normalize();  // straight down, the way the sleeve runs
      const ext = loop.map((id) => m.pts[id].clone().addScaledVector(d, len));
      const base = m.pts.length;
      for (const p of ext) m.pts.push(p);
      for (let i = 0; i < loop.length; i++) {
        const a = loop[i], b = loop[(i + 1) % loop.length];
        const a2 = base + i, b2 = base + (i + 1) % loop.length;
        idx.push(a, b, b2, a, b2, a2);
        added += 2;
      }
      ends.push(...ext);
    }
    m.index = idx;
  }
  void endInFrame; void ends;
  return { rims, added };
}

function trisOf(meshes, fromCount, kindStatic, kindNew, double = true) {
  const out = [];
  for (const m of meshes) {
    const { pts, index } = m;
    for (let i = 0; i < index.length; i += 3) {
      const kind = i >= fromCount ? kindNew : kindStatic;
      out.push({ a: pts[index[i]], b: pts[index[i + 1]], c: pts[index[i + 2]], kind, double });
    }
  }
  return out;
}

async function frame({ iso = 'arm', caps = true, pose = 'hip', w = 900, h = 405, label = '', gun = true, extend = 0, extendDir = 'eye', isolate = true }) {
  const cam = new THREE.Object3D();
  const view = new THREE.Object3D();
  cam.add(view);

  // the real carbine, placed exactly as Weapon.buildViewModel does for the OS profile
  const rifle = await glb(RIFLE);
  rifle.position.set(...HIP);
  rifle.updateMatrix();
  bindViewProfile(rifle, 'os-carbine-v1');
  const targets = resolveViewCalibration(rifle).targets;
  if (!targets) throw new Error('no hand targets from the OS-carbine profile');
  view.add(rifle);
  view.position.set(...(VIEW_OFFSET[pose] || VIEW_OFFSET.hip));
  view.updateMatrixWorld(true);
  rifle.updateMatrixWorld(true);

  // the operator's own arms, isolated and (optionally) capped, exactly as the game builds them
  const arms = new SkinViewArms(await glb(BODY), { isolateWeights: isolate, capCut: caps, isolation: iso });
  if (!arms.ok) throw new Error('arm solver did not initialise');
  cam.add(arms.group);
  cam.updateMatrixWorld(true);
  for (let i = 0; i < 24; i++) arms.update(rifle, targets, 1 / 60);
  cam.updateMatrixWorld(true); arms.model.updateMatrixWorld(true);
  const meshes = await bakeArms(arms, cam);

  // where the cut rims are, from the uncapped topology of the same mesh
  const bareLoops = new Map(), bareTri = new Map();
  {
    const bare = new SkinViewArms(await glb(BODY), { isolateWeights: isolate, capCut: false, isolation: iso });
    const { boundaryLoops } = MeshCaps;
    bare.model.traverse((o) => {
      if (!o.isSkinnedMesh || !o.geometry?.index) return;
      bareLoops.set(o.name, boundaryLoops(o.geometry.index).loops);
      bareTri.set(o.name, o.geometry.index.count);
    });
  }

  let armTris = [];
  let skirt = { rims: 0, added: 0 };
  if (extend > 0) {
    // extension experiment: no caps, a skirt instead
    for (const m of meshes) m.beforeExt = m.index.length;
    skirt = extendRims(meshes, bareLoops, extend, extendDir);
    for (const m of meshes) armTris.push(...trisOf([m], m.beforeExt, 'arm', 'skirt', true));
  } else {
    const bareLen = (name) => bareTri.get(name) ?? Infinity;
    for (const m of meshes) armTris.push(...trisOf([m], bareLen(m.name), 'arm', 'cap', true));
  }

  const gunTris = gun ? bakeTriangles(rifle, cam, 'gun', false) : [];
  const out = rasterize(w, h, [...gunTris, ...armTris], { aspect: w / h });
  out.stats.capTris = armTris.filter((t) => t.kind === 'cap').length;
  out.stats.skirtTris = armTris.filter((t) => t.kind === 'skirt').length;
  out.stats.tris = armTris.length;
  out.stats.skirt = skirt;
  if (label) drawText(out.rgb, w, h, 12, h - 22, label, 2, [235, 240, 246]);
  return out;
}

// ---------------------------------------------------------------- run
const argv = process.argv.slice(2);
const poseArg = argv.includes('--pose') ? argv[argv.indexOf('--pose') + 1] : null;
fs.mkdirSync(OUT, { recursive: true });

const POSES = poseArg ? [poseArg] : ['hip', 'ads', 'recoil', 'sprint'];
const rows = [];
for (const pose of POSES) {
  for (const iso of ['arm', 'forearm']) {
    for (const caps of [true, false]) {
      const { rgb, stats } = await frame({ iso, caps, pose, w: 900, h: 405, label: `${pose} ${iso} ${caps ? 'caps' : 'shell'}` });
      const file = `${OUT}/${pose}-${iso}-${caps ? 'caps' : 'shell'}-20x9.png`;
      writePNG(file, 900, 405, rgb);
      rows.push({ pose, iso, caps, ...stats, file });
      console.log(`${file}  capPx ${stats.capPixels} (cap tris ${stats.capTris})  insidePx ${stats.insidePixels}  minZ ${stats.minZ.toFixed(3)}`);
    }
  }
}
fs.writeFileSync(`${OUT}/metrics.json`, JSON.stringify(rows, null, 2));
if (argv.includes('--sheet2')) {
  const panels = ['hip', 'ads', 'recoil', 'sprint'].map((pose) => ({ pose, iso: 'forearm', caps: true, label: `${pose.toUpperCase()} FOREARM + CAPS` }));
  const PW = 900, PH = 405, SW = PW * 2, SH = PH * 2;
  const sheet = new Uint8Array(SW * SH * 3);
  for (const [i, p] of panels.entries()) {
    const { rgb } = await frame({ iso: p.iso, caps: p.caps, pose: p.pose, w: PW, h: PH, label: p.label });
    const ox = (i % 2) * PW, oy = Math.floor(i / 2) * PH;
    for (let y = 0; y < PH; y++) sheet.set(rgb.subarray(y * PW * 3, y * PW * 3 + PW * 3), ((oy + y) * SW + ox) * 3);
  }
  writePNG(`${OUT}/sheet-forearm-poses.png`, SW, SH, sheet);
  console.log(`sheet -> ${OUT}/sheet-forearm-poses.png`);
}

if (argv.includes('--all')) {
  const table = [];
  for (const [w, h, tag] of [[900, 405, '20x9'], [960, 540, '16x9']]) {
    for (const iso of ['arm', 'forearm']) {
      for (const pose of ['hip', 'ads', 'recoil', 'sprint']) {
        for (const caps of [true, false]) {
          const { rgb, stats } = await frame({ iso, caps, pose, w, h, label: `${pose} ${iso} ${caps ? 'caps' : 'shell'}` });
          const file = `${OUT}/${tag}-${pose}-${iso}-${caps ? 'caps' : 'shell'}.png`;
          writePNG(file, w, h, rgb);
          const pct = (100 * (stats.capPixels + stats.insidePixels) / (w * h)).toFixed(2);
          table.push({ aspect: tag, pose, iso, caps, capPx: stats.capPixels, insidePx: stats.insidePixels, armPx: stats.armPixels, gunPx: stats.gunPixels, pct: +pct, file });
        }
      }
    }
  }
  fs.writeFileSync(`${OUT}/all.json`, JSON.stringify(table, null, 2));
  const fmt = (r) => `${r.aspect} ${r.pose.padEnd(6)} ${r.iso.padEnd(7)} ${r.caps ? 'caps ' : 'shell'} capPx ${String(r.capPx).padStart(5)} insidePx ${String(r.insidePx).padStart(5)} armPx ${String(r.armPx).padStart(6)} gunPx ${String(r.gunPx).padStart(6)}  ${String(r.pct).padStart(5)}%`;
  for (const r of table) console.log(fmt(r));
}

if (argv.includes('--sheet')) {
  const panels = [
    { pose: 'hip', iso: 'arm', caps: true, label: 'A HIP + CAPS (SHIPPED)' },
    { pose: 'hip', iso: 'arm', caps: false, label: 'B HIP + SHELL (NOCAPS)' },
    { pose: 'ads', iso: 'arm', caps: true, label: 'C ADS + CAPS' },
    { pose: 'hip', iso: 'forearm', caps: true, label: 'D HIP FOREARM + CAPS' },
  ];
  const PW = 900, PH = 405, SW = PW * 2, SH = PH * 2;
  const sheet = new Uint8Array(SW * SH * 3);
  const notes = [];
  for (const [i, p] of panels.entries()) {
    const { rgb, stats } = await frame({ iso: p.iso, caps: p.caps, pose: p.pose, w: PW, h: PH, label: p.label });
    const ox = (i % 2) * PW, oy = Math.floor(i / 2) * PH;
    for (let y = 0; y < PH; y++) {
      const src = y * PW * 3, dst = ((oy + y) * SW + ox) * 3;
      sheet.set(rgb.subarray(src, src + PW * 3), dst);
    }
    notes.push({ ...p, capPx: stats.capPixels, insidePx: stats.insidePixels, pct: +(100 * (stats.capPixels + stats.insidePixels) / (PW * PH)).toFixed(2) });
  }
  // separators + caption strip
  for (let x = 0; x < SW; x++) for (let dy = 0; dy < 2; dy++) {
    const o = ((PH - 1 + dy) * SW + x) * 3; sheet[o] = 90; sheet[o + 1] = 96; sheet[o + 2] = 108;
  }
  for (let y = 0; y < SH; y++) for (let dx = 0; dx < 2; dx++) {
    const o = (y * SW + PW - 1 + dx) * 3; sheet[o] = 90; sheet[o + 1] = 96; sheet[o + 2] = 108;
  }
  writePNG(`${OUT}/sheet-20x9.png`, SW, SH, sheet);
  console.log(`sheet -> ${OUT}/sheet-20x9.png`);
  for (const n of notes) console.log(`${n.label}: capPx ${n.capPx} insidePx ${n.insidePx} (${n.pct}% of frame)`);
}

if (argv.includes('--extend-sweep')) {
  const pose = poseArg || 'hip';
  const sweep = [];
  for (const len of [0.02, 0.04, 0.06, 0.08, 0.10, 0.14]) {
    for (const dir of ['eye', 'in', 'axis']) {
      const { rgb, stats } = await frame({ iso: 'arm', caps: false, pose, w: 900, h: 405, extend: len, extendDir: dir, label: `EXTEND ${Math.round(len * 100)}CM ${dir}` });
      const file = `${OUT}/extend-${Math.round(len * 100)}cm-${dir}-${pose}-20x9.png`;
      writePNG(file, 900, 405, rgb);
      sweep.push({ len, dir, ...stats, file });
      console.log(`extend ${(len * 100).toFixed(0)}cm ${dir}: skirtPx ${stats.skirtPixels} insidePx ${stats.insidePixels} skirtTris ${stats.skirtTris} -> ${file}`);
    }
  }
  fs.writeFileSync(`${OUT}/extend-sweep.json`, JSON.stringify(sweep, null, 2));
}


if (argv.includes('--isolate-check')) {
  for (const isolate of [true, false]) {
    const { stats } = await frame({ iso: 'arm', caps: true, pose: 'hip', isolate });
    console.log(`isolate=${isolate}: insidePx ${stats.insidePixels} capPx ${stats.capPixels} tris ${stats.tris}`);
  }
}
