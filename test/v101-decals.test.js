import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { decalPlan, addDecals, cellRect, CELLS, isMultiplyCell, MAX_DECALS, DECAL_THEMES } from '../src/render/Decals.js';
import { GRADES, gradeGLSL, installGrading, applyVignette } from '../src/render/Grading.js';
import { rangeColliders, rangeLayout } from '../src/maps/RangeLayout.js';
import { harborColliders, harborLayout } from '../src/maps/HarborLayout.js';
import { YARD_COVER } from '../src/world/World.js';

function withCanvasMock(fn) {
  const originalDocument = globalThis.document;
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  try { return fn(); } finally { globalThis.document = originalDocument; }
}
const all = p => [...p.multiply, ...p.lit, ...p.grass];
const yardColliders = () => [
  { minX: -30.5, maxX: 30.5, minZ: -30.5, maxZ: -29.5, maxY: 6 }, { minX: -30.5, maxX: 30.5, minZ: 29.5, maxZ: 30.5, maxY: 6 },
  { minX: -30.5, maxX: -29.5, minZ: -30.5, maxZ: 30.5, maxY: 6 }, { minX: 29.5, maxX: 30.5, minZ: -30.5, maxZ: 30.5, maxY: 6 },
  ...YARD_COVER.map(([x, z, w, d, h]) => ({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, maxY: h })),
];
const maps = () => [
  ['desert', rangeColliders(), rangeLayout()], ['harbor', harborColliders(), harborLayout()], ['yard', yardColliders(), null],
];

test('decalPlan: deterministic, inside the map, within budget, for every map theme', () => {
  for (const [theme, colliders, layout] of maps()) {
    const keepClear = layout ? [layout.playerSpawn, ...layout.enemySpawns] : [];
    const a = decalPlan(colliders, { theme, seed: 3, keepClear }), b = decalPlan(colliders, { theme, seed: 3, keepClear });
    assert.deepEqual(a, b, `${theme} deterministic`);
    const list = all(a);
    assert.ok(list.length > 80 && list.length <= MAX_DECALS, `${theme}: ${list.length} decals`);
    for (const d of list) {
      assert.ok(Math.abs(d.x) <= 31 && Math.abs(d.z) <= 31 && d.w > 0 && d.h > 0, `${theme} decal in bounds`);
      assert.ok(['up', 'x+', 'x-', 'z+', 'z-'].includes(d.face));
    }
    assert.ok(a.multiply.every(d => isMultiplyCell(d.cell)) && a.lit.every(d => !isMultiplyCell(d.cell)));
    // loose ground decals keep spawns readable
    for (const d of list.filter(d => [CELLS.oil, CELLS.crack, CELLS.puddle, CELLS.debris].includes(d.cell)))
      for (const p of keepClear) assert.ok(Math.hypot(p.x - d.x, p.z - d.z) >= 1.4);
    assert.notDeepEqual(decalPlan(colliders, { theme, seed: 4 }), a, 'seed changes the layout');
  }
});

test('decalPlan: contact AO under every free-standing object, container labels only on containers', () => {
  const colliders = harborColliders();
  const plan = decalPlan(colliders, { theme: 'harbor', seed: 1 });
  const ao = plan.multiply.filter(d => d.cell === CELLS.ao && d.face === 'up');
  const objects = colliders.filter(b => (b.maxX - b.minX) < 48 && (b.maxZ - b.minZ) < 48 && (b.minY || 0) <= .3);
  for (const b of objects) {
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    const hit = ao.find(d => Math.abs(d.x - cx) < 1e-6 && Math.abs(d.z - cz) < 1e-6);
    assert.ok(hit && hit.w > b.maxX - b.minX && hit.h > b.maxZ - b.minZ, 'AO larger than the footprint');
  }
  const labels = plan.lit.filter(d => d.cell === CELLS.label || d.cell === CELLS.labelB);
  assert.ok(labels.length >= 6, `labels ${labels.length}`);
  assert.ok(labels.every(l => l.face !== 'up' && l.y > 1.5));
  assert.equal(decalPlan(yardColliders(), { theme: 'yard' }).lit.filter(d => d.cell === CELLS.label).length, 0);
  assert.ok(DECAL_THEMES.desert.grass > DECAL_THEMES.harbor.grass);
});

test('cellRect stays inside its atlas cell (no bleeding)', () => {
  for (let c = 0; c < 16; c++) {
    const [u, v, w, h] = cellRect(c);
    const cx = c % 4, cy = Math.floor(c / 4);
    assert.ok(u > cx / 4 && u + w < (cx + 1) / 4);
    assert.ok(v > 1 - (cy + 1) / 4 && v + h < 1 - cy / 4);
  }
});

test('addDecals: three instanced draws with per-instance atlas rects; grass as crossed cards', () => {
  const scene = new THREE.Scene();
  const plan = decalPlan(rangeColliders(), { theme: 'desert', seed: 2 });
  const { group, counts } = withCanvasMock(() => addDecals(scene, plan));
  const meshes = group.children;
  assert.equal(meshes.length, 3); assert.ok(meshes.every(m => m.isInstancedMesh));
  const byName = Object.fromEntries(meshes.map(m => [m.name, m]));
  assert.equal(byName['decals-multiply'].count, counts.multiply);
  assert.equal(byName['decals-grass'].count, counts.grass * 2);
  const mm = byName['decals-multiply'].material;
  assert.equal(mm.blending, THREE.NormalBlending); assert.equal(mm.customProgramCacheKey(), 'rof-decal-darken');
  const sh = { vertexShader: THREE.ShaderLib.basic.vertexShader, fragmentShader: THREE.ShaderLib.basic.fragmentShader, uniforms: {} };
  mm.onBeforeCompile(sh); assert.match(sh.fragmentShader, /1\.0 - decalLum/); assert.match(sh.fragmentShader, /vec4\( 0\.0, 0\.0, 0\.0,/, 'darken pass must never brighten'); assert.doesNotMatch(sh.fragmentShader, /sqrt\( max\( dot\( decalTexel/); assert.match(sh.vertexShader, /uvRect\.zw/);
  assert.equal(byName['decals-multiply'].material.toneMapped, false, 'multiply decals must not be tone mapped (white = no change)');
  assert.notEqual(byName['decals-multiply'].material.map, byName['decals-lit'].material.map, 'separate atlases (no mip bleeding)');
  const rect = byName['decals-lit'].geometry.attributes.uvRect;
  assert.equal(rect.count, counts.lit); assert.ok(rect.isInstancedBufferAttribute);
  // empty plan → nothing added
  const empty = withCanvasMock(() => addDecals(new THREE.Scene(), { multiply: [], lit: [], grass: [] }));
  assert.equal(empty.group.children.length, 0);
});

test('grading: GLSL is baked per map, install is idempotent and reversible', () => {
  const chunks = { tonemapping_pars_fragment: 'PARS', tonemapping_fragment: 'FRAG' };
  const glsl = gradeGLSL(GRADES.desert);
  assert.match(glsl, /vec3 rofGrade\(vec3 c\)/); assert.match(glsl, /1\.1\)/); assert.ok(!/NaN|undefined/.test(glsl));
  installGrading('desert', { chunks }); installGrading('desert', { chunks });
  assert.equal(chunks.tonemapping_pars_fragment.split('rofGrade(vec3').length - 1, 1, 'grade defined once');
  assert.match(chunks.tonemapping_fragment, /TONE_MAPPING[\s\S]*rofGrade/);
  installGrading('harbor', { chunks });
  assert.match(chunks.tonemapping_pars_fragment, /0\.9\)/);
  installGrading('neutral', { chunks });
  assert.equal(chunks.tonemapping_pars_fragment, 'PARS'); assert.equal(chunks.tonemapping_fragment, 'FRAG');
  for (const g of Object.values(GRADES)) { assert.ok(g.exposure > .9 && g.exposure < 1.3); assert.ok(g.saturation > .7 && g.saturation < 1.3); }
  const el = { style: {} }; applyVignette(el, .2); assert.match(el.style.background, /radial-gradient/); applyVignette(el, 0); assert.equal(el.style.background, 'none');
});

test('grading GLSL keeps black black and white white (no clipping shift at the ends)', () => {
  // CPU mirror of rofGrade for sanity of the parameter sets
  const grade = (c, g) => {
    let x = c.map(Math.sqrt);
    x = x.map((v, i) => v * g.gain[i] + g.lift[i] * (1 - v));
    x = x.map(v => Math.pow(Math.max(v, 0), g.gamma));
    const l = .2126 * x[0] + .7152 * x[1] + .0722 * x[2];
    x = x.map(v => l + (v - l) * g.saturation).map(v => (v - .5) * g.contrast + .5).map(v => Math.min(1, Math.max(0, v)));
    return x.map(v => v * v);
  };
  for (const [name, g] of Object.entries(GRADES)) {
    const black = grade([0, 0, 0], g), white = grade([1, 1, 1], g), grey = grade([.18, .18, .18], g);
    assert.ok(Math.max(...black) < .01, `${name} black ${black}`);
    assert.ok(Math.min(...white) > .8, `${name} white ${white}`);
    assert.ok(grey.every(v => v > .1 && v < .3), `${name} mid grey ${grey}`);
  }
});
