import * as THREE from 'three';

// v1.0.1 decals & ground detail (roadmap §5.2). Everything comes from ONE
// procedural 4×4 atlas (512 px canvas, no download) and renders in THREE
// instanced draw calls:
//   • multiply  — unlit, dst × src: contact AO under every object, oil stains,
//                 cracks, rust streaks, damp wall bases, scorch marks, tyre marks
//   • lit       — alpha-blended, lit: sand drifts, ISO container labels,
//                 shell casings, debris/leaves, painted marks
//   • grass     — alpha-tested crossed cards: dry grass tufts at wall bases
// Placement is a pure, seeded function of the colliders (decalPlan) so it is
// deterministic, unit-tested and needs no hand-placed data per map.

export const ATLAS_GRID = 4;
export const CELLS = {
  ao: 0, oil: 1, crack: 2, rustStreak: 3,
  damp: 4, scorch: 5, tyre: 6, puddle: 7,
  sand: 8, label: 9, labelB: 10, casings: 11,
  debris: 12, arrow: 13, grass: 14, grate: 15,
};
const MULTIPLY = new Set([CELLS.ao, CELLS.oil, CELLS.crack, CELLS.rustStreak, CELLS.damp, CELLS.scorch, CELLS.tyre, CELLS.puddle, CELLS.grate]);
export const isMultiplyCell = cell => MULTIPLY.has(cell);

export const DECAL_THEMES = {
  desert: { stains: 10, cracks: 10, puddles: 0, tyres: 4, sand: 26, debris: 14, wallRust: 10, damp: 14, grass: 70, grates: 0, labels: true },
  harbor: { stains: 22, cracks: 16, puddles: 8, tyres: 6, sand: 4, debris: 10, wallRust: 18, damp: 10, grass: 26, grates: 4, labels: true },
  yard: { stains: 8, cracks: 12, puddles: 3, tyres: 2, sand: 6, debris: 8, wallRust: 6, damp: 12, grass: 30, grates: 0, labels: false },
};
export const MAX_DECALS = 900;

function rng(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }

/** Is this collider a shipping container (single or stacked)? */
function isContainer(b) {
  const w = b.maxX - b.minX, d = b.maxZ - b.minZ, h = b.maxY;
  const short = Math.min(w, d), long = Math.max(w, d);
  return short > 2.3 && short < 3.1 && long > 5.6 && long < 6.6 && h > 2.3 && h < 5.4 && (b.minY || 0) === 0;
}

/**
 * Pure placement. colliders: [{minX..maxZ,maxY}]; returns
 * { multiply:[], lit:[], grass:[] } of { x, y, z, w, h, rot, face, cell }.
 * face: 'up' (ground) or 'x+','x-','z+','z-' (vertical, facing that axis).
 */
export function decalPlan(colliders, { half = 30, theme = 'desert', seed = 1, keepClear = [], extras = [] } = {}) {
  const T = DECAL_THEMES[theme] || DECAL_THEMES.desert;
  const r = rng(seed * 7919 + 13);
  const out = { multiply: [], lit: [], grass: [] };
  const push = (d) => { (d.cell === CELLS.grass ? out.grass : isMultiplyCell(d.cell) ? out.multiply : out.lit).push(d); };
  const inside = (x, z, m = 0) => colliders.some(b => x > b.minX - m && x < b.maxX + m && z > b.minZ - m && z < b.maxZ + m && (b.minY || 0) < .5);
  const nearClear = (x, z, rad) => keepClear.some(p => Math.hypot(p.x - x, p.z - z) < rad);
  const open = (rad = .5) => {
    for (let i = 0; i < 40; i++) {
      const x = (r() * 2 - 1) * (half - 1.5), z = (r() * 2 - 1) * (half - 1.5);
      if (!inside(x, z, rad) && !nearClear(x, z, 1.4)) return { x, z };
    }
    return null;
  };
  const perimeter = colliders.filter(b => b.maxX - b.minX > half * 1.6 || b.maxZ - b.minZ > half * 1.6);

  // 1) contact AO under every ground object (skip the perimeter walls: own strip)
  for (const b of colliders) {
    if ((b.minY || 0) > .3) continue;
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ;
    if (perimeter.includes(b)) continue;
    const m = Math.min(1.2, .35 + Math.min(b.maxY, 4) * .18);
    push({ x: (b.minX + b.maxX) / 2, y: .012, z: (b.minZ + b.maxZ) / 2, w: w + 2 * m, h: d + 2 * m, rot: 0, face: 'up', cell: CELLS.ao });
  }
  // perimeter: AO strip + damp band on the inner face + sand drift + grass
  for (const b of perimeter) {
    const horizontal = b.maxX - b.minX > b.maxZ - b.minZ;
    const len = horizontal ? b.maxX - b.minX : b.maxZ - b.minZ;
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    const inward = horizontal ? (cz < 0 ? 1 : -1) : (cx < 0 ? 1 : -1);
    const faceX = horizontal ? cx : (inward > 0 ? b.maxX : b.minX), faceZ = horizontal ? (inward > 0 ? b.maxZ : b.minZ) : cz;
    const face = horizontal ? (inward > 0 ? 'z+' : 'z-') : (inward > 0 ? 'x+' : 'x-');
    const stripW = 1.6;
    push({ x: faceX + (horizontal ? 0 : inward * stripW / 2), y: .011, z: faceZ + (horizontal ? inward * stripW / 2 : 0), w: horizontal ? len : stripW, h: horizontal ? stripW : len, rot: 0, face: 'up', cell: CELLS.ao });
    // damp / dirt band segments on the wall
    const segs = Math.max(1, Math.round(T.damp / 4));
    for (let i = 0; i < segs; i++) {
      const t = (r() - .5) * (len - 6), sw = 3 + r() * 5;
      push({ x: horizontal ? cx + t : faceX + inward * .012, y: .55, z: horizontal ? faceZ + inward * .012 : cz + t, w: sw, h: 1.1, rot: 0, face, cell: CELLS.damp });
    }
    const drifts = Math.round(T.sand / 4);
    for (let i = 0; i < drifts; i++) {
      const t = (r() - .5) * (len - 4), sw = 2.5 + r() * 4, depth = .9 + r() * .9;
      push({ x: horizontal ? cx + t : faceX + inward * depth / 2, y: .016, z: horizontal ? faceZ + inward * depth / 2 : cz + t, w: horizontal ? sw : depth, h: horizontal ? depth : sw, rot: 0, face: 'up', cell: CELLS.sand });
    }
    const tufts = Math.round(T.grass / 4);
    for (let i = 0; i < tufts; i++) {
      const t = (r() - .5) * (len - 2), off = .25 + r() * .6;
      const x = horizontal ? cx + t : faceX + inward * off, z = horizontal ? faceZ + inward * off : cz + t;
      if (inside(x, z, .1)) continue;
      const s = .45 + r() * .5;
      push({ x, y: 0, z, w: s * 1.3, h: s, rot: r() * Math.PI, face: 'up', cell: CELLS.grass });
    }
  }
  // 2) loose ground decals in open spots
  const scatter = (n, cell, size, opts = {}) => {
    for (let i = 0; i < n; i++) {
      const p = open(opts.clear ?? .2); if (!p) continue;
      const s = size[0] + r() * (size[1] - size[0]);
      push({ x: p.x, y: .013 + (i % 3) * .001, z: p.z, w: s * (opts.aspect || 1), h: s, rot: r() * Math.PI * 2, face: 'up', cell });
    }
  };
  scatter(T.stains, CELLS.oil, [.9, 2.4]);
  scatter(T.cracks, CELLS.crack, [1.2, 3.2]);
  scatter(T.puddles, CELLS.puddle, [1.4, 3.2], { aspect: 1.5 });
  scatter(T.tyres, CELLS.tyre, [5, 9], { aspect: .35 });
  scatter(T.sand, CELLS.sand, [1.5, 3.5], { aspect: 1.6 });
  scatter(T.debris, CELLS.debris, [.5, 1.1]);
  scatter(T.grates, CELLS.grate, [.8, .8]);
  // grass also around cover bases (desert/harbor weeds)
  const covers = colliders.filter(b => !perimeter.includes(b) && (b.minY || 0) < .3 && b.maxY > .8);
  for (let i = 0; i < Math.round(T.grass / 3); i++) {
    const b = covers[Math.floor(r() * covers.length)]; if (!b) break;
    const side = Math.floor(r() * 4), t = r();
    const x = side < 2 ? b.minX + t * (b.maxX - b.minX) : (side === 2 ? b.minX - .2 : b.maxX + .2);
    const z = side >= 2 ? b.minZ + t * (b.maxZ - b.minZ) : (side === 0 ? b.minZ - .2 : b.maxZ + .2);
    if (inside(x, z, .05) || nearClear(x, z, 1.2) || Math.abs(x) > half - .6 || Math.abs(z) > half - .6) continue;
    const s = .35 + r() * .45;
    push({ x, y: 0, z, w: s * 1.3, h: s, rot: r() * Math.PI, face: 'up', cell: CELLS.grass });
  }
  // 3) vertical decals: rust streaks + labels on containers, rust on tall cover
  const tall = colliders.filter(b => !perimeter.includes(b) && b.maxY > 2 && (b.minY || 0) < .3);
  let rustLeft = T.wallRust;
  for (const b of tall) {
    const container = isContainer(b);
    const faces = [['z+', (b.minX + b.maxX) / 2, b.maxZ, b.maxX - b.minX], ['z-', (b.minX + b.maxX) / 2, b.minZ, b.maxX - b.minX], ['x+', b.maxX, (b.minZ + b.maxZ) / 2, b.maxZ - b.minZ], ['x-', b.minX, (b.minZ + b.maxZ) / 2, b.maxZ - b.minZ]];
    for (const [face, fx, fz, len] of faces) {
      const nx = face === 'x+' ? 1 : face === 'x-' ? -1 : 0, nz = face === 'z+' ? 1 : face === 'z-' ? -1 : 0;
      if (Math.abs(fx + nx * .5) > half || Math.abs(fz + nz * .5) > half) continue; // faces the perimeter wall
      const along = nx !== 0 ? 'z' : 'x';
      if (container && T.labels && len > 5) {
        const levels = Math.max(1, Math.round(b.maxY / 2.56));
        for (let l = 0; l < levels; l++) {
          const t = (r() < .5 ? -1 : 1) * (len / 2 - 1.1);
          push({ x: fx + nx * .03 + (along === 'x' ? t : 0), y: l * 2.564 + 2.0, z: fz + nz * .03 + (along === 'z' ? t : 0), w: 1.5, h: .55, rot: 0, face, cell: r() < .5 ? CELLS.label : CELLS.labelB });
        }
      }
      if (rustLeft > 0 && r() < (container ? .55 : .3)) {
        rustLeft--;
        const t = (r() - .5) * (len - 1), hgt = Math.min(b.maxY - .2, 1.2 + r() * 1.4);
        push({ x: fx + nx * .025 + (along === 'x' ? t : 0), y: b.maxY - hgt / 2 - .05, z: fz + nz * .025 + (along === 'z' ? t : 0), w: .5 + r() * .7, h: hgt, rot: 0, face, cell: CELLS.rustStreak });
      }
    }
  }
  for (const e of extras) push({ y: .013, rot: 0, face: 'up', ...e });
  return out;
}

// ---------- atlas ----------
function drawAtlas(ctx, S, multiply) {
  const want = c => isMultiplyCell(c) === multiply;
  const C = S / ATLAS_GRID;
  const r = rng(99);
  const cell = (i) => [(i % ATLAS_GRID) * C, Math.floor(i / ATLAS_GRID) * C];
  const radial = (x, y, r0, r1, inner, outer) => {
    const g = ctx.createRadialGradient?.(x, y, r0, x, y, r1);
    if (!g) return inner;
    g.addColorStop(0, inner); g.addColorStop(1, outer); return g;
  };
  ctx.clearRect?.(0, 0, S, S);
  // the multiply atlas is white everywhere (white = no effect), so mipmaps never bleed dark seams
  if (multiply) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, S, S); return drawMultiply(); }
  return drawLit();
  function drawMultiply() {
  // ao: soft rounded rectangle, darkest under the object
  if (want(CELLS.ao)) { const [x, y] = cell(CELLS.ao); const steps = 24;
    for (let s = 0; s <= steps; s++) { const k = s / steps * .3; const t = Math.min(1, k / .24); const e = t * t * (3 - 2 * t);
      const v = Math.round(255 - 125 * e); ctx.fillStyle = `rgb(${v},${v},${v})`;
      const inset = C * .015 + k * C; ctx.fillRect(x + inset, y + inset, C - 2 * inset, C - 2 * inset); } }
  // oil stain
  if (want(CELLS.oil)) { const [x, y] = cell(CELLS.oil);
    for (let i = 0; i < 9; i++) { const cx = x + C * (.3 + r() * .4), cy = y + C * (.3 + r() * .4), rr = C * (.08 + r() * .2);
      ctx.fillStyle = radial(cx, cy, 0, rr, 'rgba(55,50,46,.7)', 'rgba(255,255,255,0)'); ctx.beginPath?.(); ctx.arc?.(cx, cy, rr, 0, Math.PI * 2); ctx.fill?.(); } }
  // crack: branching dark lines
  if (want(CELLS.crack)) { const [x, y] = cell(CELLS.crack); ctx.strokeStyle = 'rgba(35,32,30,.95)';
    const branch = (px, py, a, len, w) => { if (len < 4 || w < .4) return; const nx = px + Math.cos(a) * len, ny = py + Math.sin(a) * len;
      ctx.lineWidth = w; ctx.beginPath?.(); ctx.moveTo?.(px, py); ctx.lineTo?.(nx, ny); ctx.stroke?.();
      branch(nx, ny, a + (r() - .5) * .9, len * .8, w * .8); if (r() < .45) branch(nx, ny, a + (r() < .5 ? 1 : -1) * (.6 + r() * .6), len * .55, w * .6); };
    branch(x + C * .12, y + C * .5, -.1, C * .14, 2.4); }
  // rust streak: vertical drips from the top
  if (want(CELLS.rustStreak)) { const [x, y] = cell(CELLS.rustStreak);
    for (let i = 0; i < 16; i++) { const sx = x + C * (.15 + r() * .7), len = C * (.3 + r() * .65), w = 2 + r() * 6;
      const g = ctx.createLinearGradient?.(sx, y, sx, y + len); if (g) { g.addColorStop(0, 'rgba(150,80,40,.75)'); g.addColorStop(1, 'rgba(255,255,255,0)'); }
      ctx.fillStyle = g || 'rgba(150,80,40,.5)'; ctx.fillRect(sx, y, w, len); } }
  // damp: dark band fading upwards (wall base dirt)
  if (want(CELLS.damp)) { const [x, y] = cell(CELLS.damp); const g = ctx.createLinearGradient?.(x, y + C, x, y);
    if (g) { g.addColorStop(0, 'rgba(110,100,85,.8)'); g.addColorStop(.55, 'rgba(180,170,155,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)'); }
    ctx.fillStyle = g || 'rgb(200,195,185)'; ctx.fillRect(x, y, C, C);
    for (let i = 0; i < 10; i++) { const sx = x + r() * (C - 6), sy = C * (.35 + r() * .3); ctx.fillStyle = 'rgba(120,110,95,.25)'; ctx.fillRect(sx, y + sy, 2 + r() * 4, C - sy - 1); } }
  // scorch
  if (want(CELLS.scorch)) { const [x, y] = cell(CELLS.scorch); ctx.fillStyle = radial(x + C / 2, y + C / 2, 0, C * .48, 'rgba(25,22,20,.95)', 'rgba(255,255,255,0)'); ctx.fillRect(x, y, C, C); }
  // tyre marks: two treads
  if (want(CELLS.tyre)) { const [x, y] = cell(CELLS.tyre);
    for (const ox of [.3, .62]) for (let ty = 0; ty < C; ty += 6) { ctx.fillStyle = `rgba(80,72,64,${.35 + r() * .2})`; ctx.fillRect(x + C * ox, y + ty, C * .1, 4); } }
  // puddle (darker, slightly blue)
  if (want(CELLS.puddle)) { const [x, y] = cell(CELLS.puddle); ctx.fillStyle = radial(x + C / 2, y + C / 2, C * .15, C * .48, 'rgba(120,128,140,.9)', 'rgba(255,255,255,0)'); ctx.fillRect(x, y, C, C); }
  // grate
  if (want(CELLS.grate)) { const [x, y] = cell(CELLS.grate); ctx.fillStyle = 'rgb(90,90,90)'; ctx.fillRect(x + C * .08, y + C * .08, C * .84, C * .84);
    ctx.fillStyle = 'rgb(40,40,40)'; for (let i = 0; i < 7; i++) ctx.fillRect(x + C * (.14 + i * .11), y + C * .14, C * .06, C * .72); }

  }
  function drawLit() {
  // ----- lit cells (transparent background) -----
  // sand drift
  if (want(CELLS.sand)) { const [x, y] = cell(CELLS.sand);
    for (let i = 0; i < 26; i++) { const cx = x + C * (.2 + r() * .6), cy = y + C * (.3 + r() * .4), rr = C * (.06 + r() * .16);
      ctx.fillStyle = radial(cx, cy, 0, rr, 'rgba(232,214,178,.28)', 'rgba(232,214,178,0)'); ctx.fillRect(cx - rr, cy - rr, rr * 2, rr * 2); } }
  // container labels (ISO owner code, size/type, logo bar)
  const label = (i, code, sub, bar) => { const [x, y] = cell(i);
    const W = C * .9;
    ctx.fillStyle = 'rgba(245,245,240,.95)'; ctx.font = `bold ${Math.round(C * .16)}px sans-serif`; ctx.textAlign = 'left';
    ctx.fillText(code, x + C * .05, y + C * .3, W); ctx.font = `bold ${Math.round(C * .1)}px sans-serif`; ctx.fillText(sub, x + C * .05, y + C * .52, W);
    ctx.fillStyle = bar; ctx.fillRect(x + C * .05, y + C * .64, C * .9, C * .14);
    ctx.fillStyle = 'rgba(245,245,240,.95)'; ctx.font = `bold ${Math.round(C * .085)}px sans-serif`; ctx.fillText('MAX.GROSS 30480 KG', x + C * .05, y + C * .93, W); };
  if (want(CELLS.label)) label(CELLS.label, 'ROFU 204518 3', '22G1  •  PERSIA LINE', 'rgba(232,170,30,.95)');
  if (want(CELLS.labelB)) label(CELLS.labelB, 'KHZU 771045 0', '45G1  •  KHALIJ SHIPPING', 'rgba(200,60,45,.95)');
  // shell casings
  if (want(CELLS.casings)) { const [x, y] = cell(CELLS.casings);
    for (let i = 0; i < 22; i++) { const cx = x + C * (.15 + r() * .7), cy = y + C * (.15 + r() * .7), a = r() * Math.PI;
      ctx.save?.(); ctx.translate?.(cx, cy); ctx.rotate?.(a); ctx.fillStyle = '#c9a24a'; ctx.fillRect(-5, -1.6, 10, 3.2); ctx.fillStyle = '#8a6a2a'; ctx.fillRect(3.5, -1.6, 1.5, 3.2); ctx.restore?.(); } }
  // debris: small stones / leaves / paper
  if (want(CELLS.debris)) { const [x, y] = cell(CELLS.debris);
    for (let i = 0; i < 30; i++) { const cx = x + C * (.1 + r() * .8), cy = y + C * (.1 + r() * .8), s = 2 + r() * 6;
      ctx.fillStyle = ['rgba(120,105,85,.9)', 'rgba(160,140,110,.9)', 'rgba(110,95,60,.85)', 'rgba(230,225,215,.8)'][i % 4]; ctx.fillRect(cx, cy, s, s * (.5 + r())); } }
  // painted arrow
  if (want(CELLS.arrow)) { const [x, y] = cell(CELLS.arrow); ctx.fillStyle = 'rgba(240,236,224,.8)'; ctx.beginPath?.();
    ctx.moveTo?.(x + C * .5, y + C * .08); ctx.lineTo?.(x + C * .85, y + C * .45); ctx.lineTo?.(x + C * .62, y + C * .45); ctx.lineTo?.(x + C * .62, y + C * .92);
    ctx.lineTo?.(x + C * .38, y + C * .92); ctx.lineTo?.(x + C * .38, y + C * .45); ctx.lineTo?.(x + C * .15, y + C * .45); ctx.fill?.(); }
  // dry grass tuft (alpha-tested)
  if (want(CELLS.grass)) { const [x, y] = cell(CELLS.grass);
    for (let i = 0; i < 34; i++) { const bx = x + C * (.2 + r() * .6), h = C * (.35 + r() * .6), lean = (r() - .5) * C * .35;
      ctx.strokeStyle = ['#b89a5a', '#a88a4c', '#c9ae70', '#8f7a45'][i % 4]; ctx.lineWidth = 2 + r() * 2;
      ctx.beginPath?.(); ctx.moveTo?.(bx, y + C - 1); ctx.quadraticCurveTo?.(bx + lean * .3, y + C - h * .6, bx + lean, y + C - h); ctx.stroke?.(); } }
  }
}

const atlasCache = {};
export function decalAtlas(multiply = false) {
  const key = multiply ? 'm' : 'l';
  if (atlasCache[key]) return atlasCache[key];
  const S = 512; const canvas = document.createElement('canvas'); canvas.width = canvas.height = S;
  drawAtlas(canvas.getContext('2d', { willReadFrequently: true }), S, multiply);
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 2;
  tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
  atlasCache[key] = tex; return tex;
}

/** Atlas UV rect (with a half-texel inset so neighbours never bleed). */
export function cellRect(cell) {
  const n = ATLAS_GRID, pad = 1.5 / 512;
  const cx = cell % n, cy = Math.floor(cell / n);
  // canvas y grows downwards; texture v grows upwards (flipY)
  return [cx / n + pad, 1 - (cy + 1) / n + pad, 1 / n - 2 * pad, 1 / n - 2 * pad];
}

function atlasMaterial(material, { darken = false } = {}) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 uvRect;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\n vMapUv = uv * uvRect.zw + uvRect.xy;\n#endif');
    if (darken) {
      // "multiply" cells (white = no change) as plain alpha blending, which every
      // GPU/driver handles: alpha = darkness, colour = a dark tint of the cell.
      // dst·(1−a) + tint·a  ≈  dst × cell   (exact for grey cells).
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
      #ifdef USE_MAP
        vec4 decalTexel = texture2D( map, vMapUv );
        // Linear multiply as an alpha blend: dst * (1 - a) == dst * lum when rgb = 0.
        // Never brightens (unlike tinted rgb on dark asphalt); 0.85 keeps contact AO from going black.
        float decalLum = max( dot( decalTexel.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ), 0.0 );
        diffuseColor = vec4( 0.0, 0.0, 0.0, clamp( 1.0 - decalLum, 0.0, 1.0 ) * 0.85 * opacity );
      #endif`);
    }
  };
  material.customProgramCacheKey = () => (darken ? 'rof-decal-darken' : 'rof-decal-atlas');
  return material;
}

const QUAD = new THREE.PlaneGeometry(1, 1);
const FACE_ROT = { up: [-Math.PI / 2, 0], 'z+': [0, 0], 'z-': [0, Math.PI], 'x+': [0, Math.PI / 2], 'x-': [0, -Math.PI / 2] };

function instanced(list, material, { grass = false } = {}) {
  const geo = QUAD.clone();
  if (grass) geo.translate(0, .5, 0);
  const n = grass ? list.length * 2 : list.length;
  const rect = new Float32Array(n * 4);
  const mesh = new THREE.InstancedMesh(geo, material, n);
  const o = new THREE.Object3D();
  let i = 0;
  for (const d of list) {
    const reps = grass ? [d.rot, d.rot + Math.PI / 2] : [d.rot];
    for (const yaw of reps) {
      o.position.set(d.x, d.y, d.z);
      if (grass) o.rotation.set(0, yaw, 0, 'YXZ');
      else { const [rx, ry] = FACE_ROT[d.face] || FACE_ROT.up; o.rotation.set(rx, ry, 0, 'YXZ'); if (d.face === 'up') o.rotation.set(-Math.PI / 2, 0, d.rot, 'XYZ'); }
      o.scale.set(d.w, d.h, 1); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix);
      rect.set(cellRect(d.cell), i * 4); i++;
    }
  }
  geo.setAttribute('uvRect', new THREE.InstancedBufferAttribute(rect, 4));
  mesh.computeBoundingSphere(); mesh.matrixAutoUpdate = false; mesh.updateMatrix();
  return mesh;
}

/** Build the three decal draws for a plan. Returns { group, counts }. */
export function addDecals(scene, plan, { debug = false } = {}) {
  const group = new THREE.Group(); group.name = 'decals';
  const counts = { multiply: plan.multiply.length, lit: plan.lit.length, grass: plan.grass.length };
  if (plan.multiply.length) {
    const m = atlasMaterial(new THREE.MeshBasicMaterial({
      map: decalAtlas(true), transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false, fog: false,
    }), { darken: !debug });
    const mesh = instanced(plan.multiply, m); mesh.renderOrder = 2; mesh.name = 'decals-multiply'; group.add(mesh);
  }
  if (plan.lit.length) {
    const m = atlasMaterial(new THREE.MeshLambertMaterial({ map: decalAtlas(false), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    const mesh = instanced(plan.lit, m); mesh.renderOrder = 3; mesh.name = 'decals-lit'; group.add(mesh);
  }
  if (plan.grass.length) {
    const m = atlasMaterial(new THREE.MeshLambertMaterial({ map: decalAtlas(false), alphaTest: .5, side: THREE.DoubleSide }));
    const mesh = instanced(plan.grass, m, { grass: true }); mesh.name = 'decals-grass'; group.add(mesh);
  }
  scene.add(group);
  return { group, counts };
}
