import * as THREE from 'three';
import { createPickups } from '../world/World.js';
import { FLAT_PBR } from '../render/PBR.js';
import { applyCanopyWind } from '../render/CanopyWind.js';
import { buildLandmarkShadows } from '../render/LandmarkShadows.js';
import { BoxBatch, finishPlate, tint } from './BoxBatch.js';
import {
  QAYEN_HALF,
  QAYEN_POIS,
  FLAG_SPOTS,
  qayenLayout,
  qayenColliders,
  qayenZoneAt,
} from './QayenLayout.js';

// Roadmap 1.4a: "Qaen City" (شهر قاین) 240×240 m BR map.
// Combines the procedural South-Khorasan building/road/qanat shaders and
// hi/lo chunked LOD from prototype `09 قاین v0.2` with exact AABB colliders,
// 5 distinct neighborhoods, 3-tier BR POIs, and merged street geometry.

const PARAPET_H = 0.65;

function hash01(i, salt = 0) {
  let n = Math.imul(i | 0, 374761393) + Math.imul(salt | 0, 668265263) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

class CityGeomBuilder {
  constructor() {
    this.pos = [];
    this.nrm = [];
    this.w = [];
    this.i = [];
  }
  quad(a, b, c, d, n, wa, wb, wc, wd, info) {
    for (const [p, uv] of [[a, wa], [b, wb], [c, wc], [a, wa], [c, wc], [d, wd]]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nrm.push(n[0], n[1], n[2]);
      this.w.push(uv[0], uv[1], uv[2]);
      this.i.push(info[0], info[1], info[2]);
    }
  }
  box(x, y, z, sx, sy, sz, kind, info) {
    const hx = sx / 2, hz = sz / 2;
    this.quad([x - hx, y, z + hz], [x + hx, y, z + hz], [x + hx, y + sy, z + hz], [x - hx, y + sy, z + hz], [0, 0, 1], [0, 0, kind], [sx, 0, kind], [sx, sy, kind], [0, sy, kind], info);
    this.quad([x + hx, y, z - hz], [x - hx, y, z - hz], [x - hx, y + sy, z - hz], [x + hx, y + sy, z - hz], [0, 0, -1], [0, 0, kind], [sx, 0, kind], [sx, sy, kind], [0, sy, kind], info);
    this.quad([x + hx, y, z + hz], [x + hx, y, z - hz], [x + hx, y + sy, z - hz], [x + hx, y + sy, z + hz], [1, 0, 0], [0, 0, kind], [sz, 0, kind], [sz, sy, kind], [0, sy, kind], info);
    this.quad([x - hx, y, z - hz], [x - hx, y, z + hz], [x - hx, y + sy, z + hz], [x - hx, y + sy, z - hz], [-1, 0, 0], [0, 0, kind], [sz, 0, kind], [sz, sy, kind], [0, sy, kind], info);
    this.quad([x - hx, y + sy, z + hz], [x + hx, y + sy, z + hz], [x + hx, y + sy, z - hz], [x - hx, y + sy, z - hz], [0, 1, 0], [0, 0, kind], [1, 0, kind], [1, 1, kind], [0, 1, kind], info);
  }
  build() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    geo.setAttribute('aW', new THREE.Float32BufferAttribute(this.w, 3));
    geo.setAttribute('aI', new THREE.Float32BufferAttribute(this.i, 3));
    geo.computeBoundingSphere();
    return geo;
  }
}

function addBuildingToBuilder(builder, b, index, lowLod) {
  const h = Math.max(2.6, b.h);
  const top = b.tower || b.landmark === 'minaret' ? h : h + PARAPET_H;
  const info = [(index * 1.37) % 1000, b.fam ?? 1, h];
  const hx = b.w / 2, hz = b.d / 2;
  const x0 = b.x - hx, x1 = b.x + hx, z0 = b.z - hz, z1 = b.z + hz;
  const sides = [
    [[x0, 0, z1], [x1, 0, z1], [x1, top, z1], [x0, top, z1], [0, 0, 1], b.w],
    [[x1, 0, z0], [x0, 0, z0], [x0, top, z0], [x1, top, z0], [0, 0, -1], b.w],
    [[x1, 0, z1], [x1, 0, z0], [x1, top, z0], [x1, top, z1], [1, 0, 0], b.d],
    [[x0, 0, z0], [x0, 0, z1], [x0, top, z1], [x0, top, z0], [-1, 0, 0], b.d],
  ];
  for (const [p0, p1, p2, p3, n, span] of sides) {
    builder.quad(p0, p1, p2, p3, n, [0, 0, 0], [span, 0, 0], [span, top, 0], [0, top, 0], info);
    if (!lowLod && top > h + 0.05) {
      builder.quad(p1, p0, [p0[0], h, p0[2]], [p1[0], h, p1[2]], [-n[0], 0, -n[2]], [0, h, 2], [span, h, 2], [span, top, 2], [0, top, 2], info);
    }
  }
  // Roof
  builder.quad([x0, h, z1], [x1, h, z1], [x1, h, z0], [x0, h, z0], [0, 1, 0], [x0, z1, 1], [x1, z1, 1], [x1, z0, 1], [x0, z0, 1], info);

  if (lowLod || b.landmark || b.w < 3 || b.d < 3) return;
  // Rooftop evaporative cooler (کولر آبی) + water tank on residential/commercial roofs
  const r = hash01(index, 7);
  if (r < 0.72) {
    builder.box(b.x + (hash01(index, 3) - 0.5) * Math.min(2.5, b.w * 0.35), h, b.z + (hash01(index, 4) - 0.5) * Math.min(2.5, b.d * 0.35), 1.1, 0.95, 1.1, 3, info);
  }
  if (r > 0.45 && b.w * b.d >= 64) {
    builder.box(b.x + (hash01(index, 9) - 0.5) * Math.min(3.5, b.w * 0.35), h, b.z + (hash01(index, 11) - 0.5) * Math.min(3.5, b.d * 0.35), 0.9, 1.25, 0.9, 4, info);
  }
}

function createBuildingMaterial() {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aW; attribute vec3 aI; varying vec3 vW; varying vec3 vI; varying vec3 vWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = aW; vI = aI; vWP = (modelMatrix * vec4(position, 1.)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vW; varying vec3 vI; varying vec3 vWP;
float qh1(float n){ return fract(sin(n*127.1)*43758.5453); }
float qh2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)))*43758.5453); }
float qvn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3. - 2.*f); return mix(mix(qh2(i), qh2(i + vec2(1, 0)), f.x), mix(qh2(i + vec2(0, 1)), qh2(i + vec2(1, 1)), f.x), f.y); }
float qbox(vec2 p, vec2 c, vec2 s){ vec2 d = abs(p - c) - s; return max(d.x, d.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  float kind = vW.z, seed = vI.x, fam = vI.y, H = vI.z; vec2 uv = vW.xy;
  float ar = length(fwidth(uv));
  vec3 c0 = vec3(.62, .40, .27), c1 = vec3(.80, .73, .60), c2 = vec3(.66, .64, .60), c3 = vec3(.74, .58, .40), c4 = vec3(.84, .81, .74);
  vec3 base = fam < .5 ? c0 : fam < 1.5 ? c1 : fam < 2.5 ? c2 : fam < 3.5 ? c3 : c4;
  base *= .9 + .2*qh1(seed*7.3);
  vec3 col = base;
  if (kind < .5 || (kind > 1.5 && kind < 2.5)) {
    bool brick = fam < .5 || (fam > 2.5 && fam < 3.5);
    if (brick && ar < .06) {
      float row = floor(uv.y/.075), x = uv.x/.23 + .5*mod(row, 2.); vec2 f = vec2(fract(x), fract(uv.y/.075));
      float mortar = step(f.y, .14) + step(f.x, .05);
      col *= mix(1., .82 + .25*qh2(vec2(floor(x), row)), 1. - smoothstep(.03, .06, ar));
      col = mix(col, vec3(.78, .74, .66), clamp(mortar, 0., 1.)*.55*(1. - smoothstep(.03, .06, ar)));
    } else {
      col *= .92 + .14*qvn(uv*vec2(.7, 2.5) + seed);
    }
    col *= mix(.78, 1., smoothstep(0., 1.6, uv.y));
    if (uv.y < .55) col = mix(col, vec3(.52, .49, .45)*(.9 + .2*qvn(uv*3.)), .85);
    if (kind < .5 && uv.y > H - .02) {
      col = mix(col, base*.86, .7);
      if (uv.y > H + ${PARAPET_H.toFixed(2)} - .1) col = vec3(.70, .69, .66);
    }
    if (kind < .5 && H > 3.2) {
      float floors = max(1., floor(H/3.0 + .2)), fl = floor(uv.y/3.0), bay = floor(uv.x/3.4), bx = fract(uv.x/3.4)*3.4;
      float hb = qh1(seed + bay*13.7 + fl*3.1);
      float doorBay = floor(qh1(seed*3.1)*4.);
      if (fl < .5 && abs(bay - doorBay) < .1 && uv.x > 1.) {
        float d = qbox(vec2(bx, uv.y), vec2(1.7, 1.12), vec2(.6, 1.12));
        if (d < 0.) {
          float dc = qh1(seed*5.7);
          vec3 dcol = dc < .3 ? vec3(.18, .36, .38) : dc < .55 ? vec3(.20, .26, .40) : dc < .8 ? vec3(.36, .24, .16) : vec3(.42, .43, .44);
          col = dcol*(.85 + .15*step(.5, fract(uv.y*6.)));
          if (d > -.06) col = vec3(.15);
        }
      } else if (fl < floors && hb > .28 && uv.y < H - .3) {
        vec2 wc = vec2(1.7, fl*3.0 + 1.65), ws = vec2(.62 + .2*qh1(seed*9.1), .62);
        float d = qbox(vec2(bx, uv.y), wc, ws);
        if (d < 0.) {
          float lit = step(.82, hb);
          vec3 g = mix(vec3(.10, .13, .16), vec3(.32, .40, .46), smoothstep(-.6, .6, uv.y - wc.y));
          col = g + lit*vec3(.15, .12, .06);
          if (abs(bx - wc.x) < .025 || abs(uv.y - wc.y - .15) < .025) col = vec3(.85, .85, .82);
          if (fl < .5 && fract(bx*7.) < .18) col = mix(col, vec3(.12), .8*(1. - smoothstep(.008, .025, ar)));
          if (d > -.05) col = vec3(.80, .78, .72);
        } else if (abs(d) < .07 && uv.y < wc.y - ws.y) col *= .7;
      }
    }
  } else if (kind < 1.5) {
    float sv = qvn(vWP.xz*.35);
    col = mix(vec3(.38, .38, .37), vec3(.72, .72, .70), step(.45, qh1(seed*2.3)))*(.85 + .25*sv);
  } else if (kind < 3.5) {
    col = vec3(.70, .71, .70)*(.85 + .15*step(.5, fract(uv.y*9.)));
  } else {
    col = vec3(.80, .80, .78);
  }
  diffuseColor.rgb = col;
}`);
  };
  mat.customProgramCacheKey = () => 'qaen-bld-v2';
  return mat;
}

function createRoadMaterial() {
  const mat = new THREE.MeshStandardMaterial({
    color: 0x55555a, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(position, 1.)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWP;
float rh(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)))*43758.5453); }
float rn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3. - 2.*f); return mix(mix(rh(i), rh(i + vec2(1, 0)), f.x), mix(rh(i + vec2(0, 1)), rh(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{ vec2 p = vWP.xz; float n = rn(p*.08)*.5 + rn(p*.5)*.3 + rn(p*3.)*.2;
  diffuseColor.rgb = vec3(.30, .30, .31)*(.8 + .4*n);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.44, .41, .37), smoothstep(.62, .8, rn(p*.03 + 9.))*.55); }`);
  };
  mat.customProgramCacheKey = () => 'qaen-road-v2';
  return mat;
}

/** Merge non-overlapping street quads & lane dashes into 2 draw calls total. */
function buildRoadMeshes(root, roads) {
  const pos = [], nrm = [];
  const pushQuad = (x, z, w, d, y) => {
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
    const pts = [[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z1], [x1, y, z0], [x0, y, z0]];
    for (const p of pts) { pos.push(p[0], p[1], p[2]); nrm.push(0, 1, 0); }
  };
  // Split east-west roads around the central north-south & secondary avenues so no triangles overlap
  const yRoad = finishPlate(0.025, 0.01).top;
  for (const r of roads) {
    if (r.axis === 'z') {
      pushQuad(r.x, r.z, r.w, r.d, yRoad);
    } else {
      // Carve gaps across the N-S boulevards (-62..-52, -7..7, 52..62)
      const spans = [
        [r.x - r.w / 2, -62], [-52, -7], [7, 52], [62, r.x + r.w / 2],
      ];
      for (const [a, b] of spans) if (b > a + 0.1) pushQuad((a + b) / 2, r.z, b - a, r.d, yRoad);
    }
  }
  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  roadGeo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  roadGeo.computeBoundingSphere();
  const roadMesh = new THREE.Mesh(roadGeo, createRoadMaterial());
  roadMesh.receiveShadow = true;
  roadMesh.matrixAutoUpdate = false;
  root.add(roadMesh);

  // Dashed center lines (1 draw call)
  const pPos = [], pNrm = [];
  const yPaint = finishPlate(0.038, 0.01).top;
  const pushPaint = (x, z, w, d) => {
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
    const pts = [[x0, yPaint, z1], [x1, yPaint, z1], [x1, yPaint, z0], [x0, yPaint, z1], [x1, yPaint, z0], [x0, yPaint, z0]];
    for (const p of pts) { pPos.push(p[0], p[1], p[2]); pNrm.push(0, 1, 0); }
  };
  for (let z = -110; z <= 110; z += 8) {
    if (Math.abs(z) < 25 || Math.abs(z + 53) < 6 || Math.abs(z - 53) < 6) continue;
    pushPaint(0, z, 0.22, 3.6);
  }
  for (let x = -110; x <= 110; x += 8) {
    if (Math.abs(x) < 25 || Math.abs(x + 57) < 6 || Math.abs(x - 57) < 6) continue;
    pushPaint(x, 0, 3.6, 0.22);
  }
  const paintGeo = new THREE.BufferGeometry();
  paintGeo.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));
  paintGeo.setAttribute('normal', new THREE.Float32BufferAttribute(pNrm, 3));
  paintGeo.computeBoundingSphere();
  const paintMesh = new THREE.Mesh(paintGeo, new THREE.MeshStandardMaterial({
    color: 0xe6c86e, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  paintMesh.matrixAutoUpdate = false;
  root.add(paintMesh);
}

function tilePanelMaterial() {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 256;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#145a7d';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    for (let x = 0; x < 256; x += 32) {
      ctx.fillStyle = '#28a9bf';
      ctx.fillRect(x + 6, y + 6, 20, 20);
      ctx.fillStyle = '#f2e4c2';
      ctx.fillRect(x + 13, y + 13, 6, 6);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35 });
}

function buildMountains(root) {
  const pos = [], col = [], idx = [];
  const rings = 8, segs = 96;
  const n2 = (x, z) => {
    const ix = Math.floor(x), iz = Math.floor(z);
    const fx = x - ix, fz = z - iz;
    const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
    const h = (a, b) => hash01(a * 73 + b * 179, 5);
    return (h(ix, iz) * (1 - sx) + h(ix + 1, iz) * sx) * (1 - sz) + (h(ix, iz + 1) * (1 - sx) + h(ix + 1, iz + 1) * sx) * sz;
  };
  for (let r = 0; r <= rings; r++) {
    const u = r / rings;
    const rad = 210 + u * 260;
    for (let s = 0; s <= segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
      const ridge = n2(x * 0.015 + 11, z * 0.015 + 7) * 0.65 + n2(x * 0.035, z * 0.035) * 0.35;
      const y = Math.max(-2, Math.pow(u, 1.35) * (ridge - 0.25) * 95 + u * 10);
      pos.push(x, y, z);
      const t = Math.min(1, y / 65);
      col.push(0.56 + t * 0.08, 0.48 + t * 0.05, 0.39 + t * 0.04);
    }
  }
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const k = r * (segs + 1) + s;
      idx.push(k, k + 1, k + segs + 1, k + 1, k + segs + 2, k + segs + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 1, flatShading: true, fog: false,
  }));
  mesh.frustumCulled = false;
  root.add(mesh);
}

const SUN_POS = [35, 30, -20];
const SHADOW_HALF = 34;

export function buildQayen(scene, { pbr = FLAT_PBR, tier = 'medium' } = {}) {
  const H = QAYEN_HALF;
  const layout = qayenLayout();
  const colliders = qayenColliders(layout);
  const root = new THREE.Group();
  root.name = 'qayen';
  root.userData.batchable = true;
  scene.add(root);

  const concrete = pbr.material('concrete');
  const plaster = pbr.material('plaster');
  const planks = pbr.material('planks', { metres: 1.25 });
  const M = {
    earth: tint(plaster, 0xb8a381),
    plaza: tint(concrete, 0xd4c7ad),
    qanatBed: tint(concrete, 0x867c6e),
    qanatCurb: tint(concrete, 0xbdb9af),
    jersey: tint(concrete, 0xb2ae9f),
    mudWall: tint(plaster, 0xb88f62),
    crate: tint(planks, 0x997345),
    wellStone: tint(concrete, 0x9a9183),
    wood: tint(planks, 0x6b472a),
    turq: new THREE.MeshStandardMaterial({ color: 0x2299b0, roughness: 0.32, metalness: 0.1 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xd9b04a, roughness: 0.35, metalness: 0.4 }),
    fuelSign: new THREE.MeshStandardMaterial({ color: 0xc93b2b, roughness: 0.5 }),
    canopyLamp: new THREE.MeshStandardMaterial({ color: 0xfff1cc, emissive: 0xffd788, emissiveIntensity: 1.35, roughness: 0.35 }),
    trunk: new THREE.MeshStandardMaterial({ color: 0x5c412c, roughness: 1 }),
    leaves: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }),
  };

  // ---------- Ground + Mosque Plaza + Dry Qanat Channel ----------
  const groundMat = M.earth.material.clone(); groundMat.color.setHex(M.earth.color);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(540, 540), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  root.add(ground);

  const groundBatch = new BoxBatch();
  const batch = new BoxBatch();
  // Perimeter mud-brick walls
  const wallT = 1.2, wallH = 4.5;
  batch.add(M.mudWall, 0, wallH / 2, -H, H * 2 + wallT, wallH, wallT);
  batch.add(M.mudWall, 0, wallH / 2, H, H * 2 + wallT, wallH, wallT);
  batch.add(M.mudWall, -H, wallH / 2, 0, wallT, wallH, H * 2);
  batch.add(M.mudWall, H, wallH / 2, 0, wallT, wallH, H * 2);

  // Central Mosque paved stone square (lifted 1 mm above earth, below asphalt)
  const plazaPlate = finishPlate(0.014, 0.01);
  groundBatch.add(M.plaza, 0, plazaPlate.centerY, 0, 48, 0.01, 48);

  // Dry Qanat channel bed along z = 72
  const qPlate = finishPlate(0.018, 0.012);
  groundBatch.add(M.qanatBed, 0, qPlate.centerY, 72, 228, 0.012, 5.4);
  const cPlate = finishPlate(0.03, 0.015);
  groundBatch.add(M.qanatCurb, 0, cPlate.centerY, 69.1, 228, 0.015, 0.45);
  groundBatch.add(M.qanatCurb, 0, cPlate.centerY, 74.9, 228, 0.015, 0.45);

  // Roads (merged into 2 meshes)
  buildRoadMeshes(root, layout.roads);

  // ---------- Chunked Building Meshes (3×3 LOD chunks, 80×80 m) ----------
  const bldMat = createBuildingMaterial();
  const chunksMap = new Map();
  const chunkFor = (x, z) => {
    const cx = Math.floor((x + H) / 80), cz = Math.floor((z + H) / 80);
    const key = `${cx},${cz}`;
    if (!chunksMap.has(key)) {
      chunksMap.set(key, {
        cx: -H + (cx + 0.5) * 80,
        cz: -H + (cz + 0.5) * 80,
        hi: new CityGeomBuilder(),
        lo: new CityGeomBuilder(),
      });
    }
    return chunksMap.get(key);
  };

  layout.buildings.forEach((b, idx) => {
    const ch = chunkFor(b.x, b.z);
    addBuildingToBuilder(ch.hi, b, idx, false);
    addBuildingToBuilder(ch.lo, b, idx, true);
    if (b.parapet) {
      // Citadel battlements (کنگرهٔ ارگ)
      const count = Math.max(2, Math.floor(Math.max(b.w, b.d) / 2.2));
      for (let k = 0; k < count; k++) {
        const t = -0.5 + (k + 0.5) / count;
        const bx = b.w >= b.d ? b.x + t * b.w : b.x;
        const bz = b.w >= b.d ? b.z : b.z + t * b.d;
        batch.add(M.mudWall, bx, b.h + 0.55, bz, 0.7, 0.55, 0.7);
      }
    }
  });

  const chunks = [];
  let buildingTris = 0;
  for (const ch of chunksMap.values()) {
    if (!ch.hi.pos.length) continue;
    const hiMesh = new THREE.Mesh(ch.hi.build(), bldMat);
    const loMesh = new THREE.Mesh(ch.lo.build(), bldMat);
    hiMesh.castShadow = hiMesh.receiveShadow = true;
    loMesh.castShadow = loMesh.receiveShadow = false;
    hiMesh.matrixAutoUpdate = loMesh.matrixAutoUpdate = false;
    hiMesh.userData.noBatch = loMesh.userData.noBatch = true;
    loMesh.visible = false;
    root.add(hiMesh, loMesh);
    buildingTris += ch.hi.pos.length / 9;
    chunks.push({ cx: ch.cx, cz: ch.cz, hi: hiMesh, lo: loMesh });
  }

  // ---------- Landmarks: Mosque Dome, Tiled Portals, Fuel Canopy ----------
  const tileMat = tilePanelMaterial();
  batch.add(tileMat, -13.95, 3.2, 0, 0.14, 5.6, 8);
  batch.add(tileMat, 13.95, 3.2, 0, 0.14, 5.6, 8);
  batch.add(M.gold, -15, 14.3, -10.5, 1.4, 1.6, 1.4);
  batch.add(M.gold, -15, 14.3, 10.5, 1.4, 1.6, 1.4);
  // Mosque turquoise dome + minaret finial tips (1 draw for dome, gold spires in batch)
  const dome = new THREE.Mesh(new THREE.SphereGeometry(3.4, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), M.turq);
  dome.position.set(-17, 6.7, 0);
  dome.castShadow = true;
  dome.receiveShadow = true;
  root.add(dome);
  batch.add(M.gold, -17, 10.35, 0, 0.35, 0.9, 0.35);
  // Fuel station overhead canopy + under-canopy bay light strips at 22 Bahman
  batch.add(M.plaza, 88, 5.1, -28, 14.5, 0.65, 10.5);
  batch.add(M.fuelSign, 88, 5.1, -22.65, 14.2, 0.55, 0.18);
  batch.add(M.canopyLamp, 88, 4.74, -25.6, 11.4, 0.08, 0.32);
  batch.add(M.canopyLamp, 88, 4.74, -30.4, 11.4, 0.08, 0.32);

  // ---------- Lighting (zero shadow-pass cost on low/medium; selective local shadows on high) ----------
  scene.add(new THREE.HemisphereLight(0xe6ecf5, 0xb0936c, 1.3));
  const sun = new THREE.DirectionalLight(0xffe6c0, 2.2);
  sun.position.set(...SUN_POS);
  sun.castShadow = tier === 'high';
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {
    left: -SHADOW_HALF, right: SHADOW_HALF, top: SHADOW_HALF, bottom: -SHADOW_HALF, near: 2, far: 140,
  });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.025;
  root.add(sun.target);
  scene.add(sun);

  // ---------- Tactical Covers (exact match to QayenLayout colliders) ----------
  for (const c of layout.covers) {
    const mat = c.kind === 'jersey' ? M.jersey
      : c.kind === 'lowwall' ? M.mudWall
        : c.kind === 'well' ? M.wellStone
          : M.crate;
    batch.add(mat, c.x, c.h / 2, c.z, c.w, c.h, c.d);
    if (c.kind === 'well') {
      batch.add(M.wood, c.x, c.h + 0.12, c.z, c.w * 0.85, 0.12, 0.22);
    }
  }
  groundBatch.build(root, { castShadow: false, receiveShadow: true });
  batch.build(root, { castShadow: true, receiveShadow: true });

  // ---------- Orchard & Street Trees (2 InstancedMesh draws) ----------
  const treeCount = layout.trees.length;
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.18, 0.28, 3.0, 6).translate(0, 1.5, 0), M.trunk, treeCount);
  const canopies = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1.7, 0), M.leaves, treeCount);
  trunks.castShadow = true;
  const dummy = new THREE.Object3D();
  const tintCol = new THREE.Color();
  layout.trees.forEach(([tx, tz, sc], idx) => {
    const k = sc || 1;
    dummy.position.set(tx, 0, tz);
    dummy.rotation.set(0, hash01(idx, 2) * Math.PI * 2, 0);
    dummy.scale.set(k, k, k);
    dummy.updateMatrix();
    trunks.setMatrixAt(idx, dummy.matrix);
    dummy.position.set(tx, 3.6 * k, tz);
    dummy.scale.set(k * 1.25, k * 0.95, k * 1.25);
    dummy.updateMatrix();
    canopies.setMatrixAt(idx, dummy.matrix);
    const v = hash01(idx, 5);
    tintCol.setRGB(0.24 + v * 0.08, 0.38 + v * 0.1, 0.14 + v * 0.04);
    canopies.setColorAt(idx, tintCol);
  });
  trunks.matrixAutoUpdate = canopies.matrixAutoUpdate = false;
  root.add(trunks, canopies);
  const canopyWind = applyCanopyWind(M.leaves, { windStrength: 0.065 });

  // Selective 1-draw directional ground shadows for key BR landmarks & trees on low/medium tiers.
  const shadowEntries = [
    ...layout.buildings.map((b) => ({
      x: b.x, z: b.z, w: b.w, d: b.d, h: b.h,
      directional: !!(b.tower || b.landmark === 'minaret'),
      maxShift: b.landmark === 'minaret' ? 10 : 7,
    })),
    { x: 88, z: -28, w: 14.5, d: 10.5, h: 5.4, pad: 1.4 }, // 22 Bahman fuel canopy
    ...layout.trees.map(([tx, tz, sc]) => {
      const k = sc || 1;
      return { x: tx, z: tz, w: 3.1 * k, d: 3.1 * k, h: 4.5 * k, directional: true, pad: 0.5, maxShift: 4.5 };
    }),
  ];
  const landmarkShadows = buildLandmarkShadows(root, shadowEntries, { sun: SUN_POS, opacity: 0.32 });
  landmarkShadows.visible = !sun.castShadow;

  // ---------- Distant Mountains & Pickups ----------
  buildMountains(root);
  const pickups = createPickups(scene, layout.pickups);

  const setTier = (nextTier) => {
    const high = nextTier === 'high';
    sun.castShadow = high;
    landmarkShadows.visible = !high;
    if (!high) {
      sun.target.position.set(0, 0, 0);
      sun.position.set(...SUN_POS);
      sun.target.updateMatrixWorld();
    }
  };

  const update = (dt, pos = null) => {
    canopyWind?.update(dt);
    const px = pos?.x || 0, pz = pos?.z || 0;
    if (sun.castShadow) {
      const texel = (SHADOW_HALF * 2) / (sun.shadow.mapSize.x || 2048);
      const sx = Math.round(px / texel) * texel;
      const sz = Math.round(pz / texel) * texel;
      sun.target.position.set(sx, 0, sz);
      sun.position.set(sx + SUN_POS[0], SUN_POS[1], sz + SUN_POS[2]);
      sun.target.updateMatrixWorld();
    }
    for (const ch of chunks) {
      const dx = px - ch.cx, dz = pz - ch.cz;
      const near = (dx * dx + dz * dz) < 25921; // (56 + 105)^2
      ch.hi.visible = near;
      ch.lo.visible = !near;
    }
  };

  return {
    id: 'qayen',
    bounds: H,
    cameraFar: 600,
    colliders,
    pickups,
    barrelSpots: layout.barrelSpots,
    playerSpawn: layout.playerSpawn,
    attackerSpawns: layout.attackerSpawns,
    defenderSpawns: layout.defenderSpawns,
    enemySpawns: layout.enemySpawns,
    flagSpots: FLAG_SPOTS,
    brPois: QAYEN_POIS,
    zoneAt: qayenZoneAt,
    mapProps: false,
    skyline: false,
    grading: 'qayen',
    sky: { zenith: 0x3b6ca8, horizon: 0xdbcbb0, sun: SUN_POS },
    atmosphere: { background: 0xd9cbb2, fog: [0xd9cbb2, 130, 380] },
    stats: { buildings: layout.buildings.length, buildingTris, chunks: chunks.length },
    canopyWind,
    landmarkShadows,
    setTier,
    ready: pbr.ready,
    update,
  };
}
