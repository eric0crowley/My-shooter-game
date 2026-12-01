// Diagnostic render of the explosion effect without a browser or a GPU.
//
// The real effect is GPU point-sprites in the game; this tool draws the very same particle model from
// src/combat/Blast.js with a tiny software splatter, so the *shape and colour over time* can be checked
// (and shown to the owner) on a machine that has no WebGL. It is not a pixel-accurate preview: the
// sprite texture, blending order with the world and the real camera framing are not reproduced.
//
//   node tools/blast-sheet.mjs            # writes docs/images/explosion-vfx/frame-*.png
//   node tools/blast-sheet.mjs --sheet    # also montages them into sheet.png (needs ImageMagick)
import { writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { blastPlan, particleState, particleLook, ringRadius, blastLight } from '../src/combat/Blast.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'docs/images/explosion-vfx');

const W = 360, H = 240;
const RADIUS = 6;

// --- minimal PNG writer (RGBA, filter 0) -------------------------------------------------------
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function png(rgb, width, height) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    for (let x = 0; x < width; x++) {
      const s = (y * width + x) * 3, d = y * (width * 4 + 1) + 1 + x * 4;
      raw[d] = rgb[s]; raw[d + 1] = rgb[s + 1]; raw[d + 2] = rgb[s + 2]; raw[d + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

// --- simple pinhole camera ---------------------------------------------------------------
const CAM = { x: 0.6, y: 3.4, z: 12.5 };
const TARGET = { x: 0, y: 1.6, z: 0 };
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const norm = (v) => { const l = Math.hypot(v.x, v.y, v.z) || 1; return { x: v.x / l, y: v.y / l, z: v.z / l }; };
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const FORWARD = norm(sub(TARGET, CAM));
const RIGHT = norm(cross(FORWARD, { x: 0, y: 1, z: 0 }));
const UP = cross(RIGHT, FORWARD);
const FOCAL = W / (2 * Math.tan((62 * Math.PI) / 360));
function project(p) {
  const rel = sub(p, CAM);
  const depth = dot(rel, FORWARD);
  if (depth <= 0.1) return null;
  return {
    x: W / 2 + (dot(rel, RIGHT) / depth) * FOCAL,
    y: H / 2 - (dot(rel, UP) / depth) * FOCAL,
    depth,
  };
}

// --- background -------------------------------------------------------------------------
function background() {
  const rgb = new Float32Array(W * H * 3);
  for (let y = 0; y < H; y++) {
    const k = y / H;
    const top = [0.055, 0.07, 0.105], bottom = [0.10, 0.10, 0.115];
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3;
      rgb[i] = top[0] + (bottom[0] - top[0]) * k;
      rgb[i + 1] = top[1] + (bottom[1] - top[1]) * k;
      rgb[i + 2] = top[2] + (bottom[2] - top[2]) * k;
    }
  }
  // ground: project a grid so the viewer can see the scale
  for (let x = -30; x <= 30; x += 2) {
    const a = project({ x, y: 0, z: -18 }), b = project({ x, y: 0, z: 18 });
    if (a && b) line(rgb, a, b, [0.16, 0.17, 0.19]);
  }
  for (let z = -18; z <= 18; z += 2) {
    const a = project({ x: -30, y: 0, z }), b = project({ x: 30, y: 0, z });
    if (a && b) line(rgb, a, b, [0.16, 0.17, 0.19]);
  }
  return rgb;
}
function line(rgb, a, b, color) {
  const steps = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y), 1);
  for (let i = 0; i <= steps; i++) {
    const x = Math.round(a.x + ((b.x - a.x) * i) / steps);
    const y = Math.round(a.y + ((b.y - a.y) * i) / steps);
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    const idx = (y * W + x) * 3;
    for (let c = 0; c < 3; c++) rgb[idx + c] = Math.max(rgb[idx + c], color[c]);
  }
}

// --- splatting --------------------------------------------------------------------------
function splat(rgb, x, y, radius, color, alpha, mode) {
  const r = Math.max(1.2, radius);
  const x0 = Math.max(0, Math.floor(x - r)), x1 = Math.min(W - 1, Math.ceil(x + r));
  const y0 = Math.max(0, Math.floor(y - r)), y1 = Math.min(H - 1, Math.ceil(y + r));
  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const d = Math.hypot(px - x, py - y) / r;
      if (d > 1) continue;
      const w = Math.exp(-2.4 * d * d) * alpha;
      const i = (py * W + px) * 3;
      if (mode === 'add') {
        rgb[i] += color[0] * w; rgb[i + 1] += color[1] * w; rgb[i + 2] += color[2] * w;
      } else {
        const a = Math.min(1, w);
        rgb[i] += (color[0] - rgb[i]) * a;
        rgb[i + 1] += (color[1] - rgb[i + 1]) * a;
        rgb[i + 2] += (color[2] - rgb[i + 2]) * a;
      }
    }
  }
}

function renderFrame(t) {
  const plan = blastPlan({ radius: RADIUS, tier: 'high', seed: 1337 });
  const rgb = background();
  const origin = { x: 0, y: 0.9, z: 0 };

  // dust ring on the ground
  const rk = t / plan.ring.duration;
  if (rk < 1) {
    const r = ringRadius(t, plan.ring.radius, plan.ring.duration);
    for (let a = 0; a < Math.PI * 2; a += 0.05) {
      const p = project({ x: origin.x + Math.cos(a) * r, y: 0.05, z: origin.z + Math.sin(a) * r });
      if (p) splat(rgb, p.x, p.y, 5, [0.72, 0.66, 0.55], 0.22 * (1 - rk), 'add');
    }
  }

  const drawKind = (kind, mode) => {
    for (const p of plan[kind]) {
      const st = particleState(p, t);
      if (!st) continue;
      const k = (t - (p.delay || 0)) / p.life;
      const look = particleLook(kind, p, k);
      const world = { x: origin.x + st.x, y: Math.max(0.05, origin.y + st.y), z: origin.z + st.z };
      const s = project(world);
      if (!s) continue;
      const radius = (look.size * FOCAL) / s.depth * 0.5;
      splat(rgb, s.x, s.y, radius, look.color, look.alpha * (kind === 'smoke' ? 0.75 : 0.55), mode);
    }
  };
  drawKind('smoke', 'blend');
  drawKind('fire', 'add');
  drawKind('sparks', 'add');

  // flash, drawn as a bright bloom over the source
  const flashK = t / plan.flash.duration;
  if (flashK < 1) {
    const s = project({ x: origin.x, y: origin.y + 0.4, z: origin.z });
    if (s) splat(rgb, s.x, s.y, 90 * (0.4 + flashK), [1, 0.95, 0.8], 0.55 * (1 - flashK) ** 2, 'add');
  }
  // light contribution to the ground
  const lk = blastLight(t, plan.light.duration);
  if (lk > 0) {
    const s = project({ x: origin.x, y: 0.02, z: origin.z });
    if (s) splat(rgb, s.x, s.y, 140, [1, 0.62, 0.28], 0.35 * lk, 'add');
  }

  // tone map + write
  const out = Buffer.alloc(W * H * 3);
  for (let i = 0; i < W * H * 3; i++) {
    const v = rgb[i];
    out[i] = Math.round(255 * Math.min(1, Math.pow(v < 0 ? 0 : v, 1 / 1.05)));
  }
  return png(out, W, H);
}

mkdirSync(outDir, { recursive: true });
const times = [0.03, 0.1, 0.25, 0.45, 0.8, 1.4];
const files = [];
for (const t of times) {
  const file = join(outDir, `frame-${String(Math.round(t * 100)).padStart(3, '0')}.png`);
  writeFileSync(file, renderFrame(t));
  files.push({ file, t });
  console.log(`wrote ${file} (t = ${t}s)`);
}

if (process.argv.includes('--sheet')) {
  const args = ['-background', '#0a0c11', '-fill', '#c8d4e4', '-font', 'DejaVu-Sans', '-pointsize', '14'];
  for (const { file, t } of files) args.push('-label', `t = ${t}s`, file);
  args.push('-tile', '3x2', '-geometry', '+4+4', '-border', '8');
  const sheet = join(outDir, 'sheet.png');
  try {
    execFileSync('montage', [...args, sheet]);
    console.log(`wrote ${sheet}`);
  } catch (error) {
    console.warn('montage skipped (ImageMagick not available):', error.message);
  }
}
