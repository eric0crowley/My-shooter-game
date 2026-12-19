import { islandStone } from '../render/IslandStone.js';
import { pineCrown } from '../render/PineCrown.js';
import { applyIslandGround } from '../render/IslandGround.js';
import * as THREE from 'three';
import { createPickups } from '../world/World.js';
import { FLAT_PBR } from '../render/PBR.js';
import { applyCanopyWind } from '../render/CanopyWind.js';
import { createPatinaBank } from '../render/PatinaShader.js';
import { buildLandmarkShadows } from '../render/LandmarkShadows.js';
import { createGltfLoader } from '../core/GltfLoader.js';
import { distanceBatch } from './PropDistance.js';
import { instanceAtlasModel } from './ModelProps.js';
import { BoxBatch, finishPlate, tint } from './BoxBatch.js';
import {
  ISLAND_HALF,
  ISLAND_POIS,
  FLAG_SPOTS,
  islandLayout,
  islandColliders,
  islandZoneAt,
} from './IslandLayout.js';

// Roadmap 1.4b + P1 2.2: "Open Island" (جزیرهٔ جهان‌باز) 280×280 m Battle Royale & tactical map.
// Combines instant (<30 ms) procedural terrain + 3×3 hi/lo LOD building chunks + AABB colliders
// with Alcatraz-grade PBR textures and instanced CC0/CC-BY 3D GLB assets (palms, fishing boats,
// shipping containers, water tower, fuel tanks, generators, Jersey barriers, crates & barrels).

function loadMapTex(assetUrl, relPath, { repeat = 1, srgb = true } = {}) {
  if (!assetUrl || typeof THREE.TextureLoader !== 'function') return null;
  const loader = new THREE.TextureLoader();
  const tex = loader.load(assetUrl(relPath));
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return tex;
}

function makePropInstance(parent, model, placements, targetSize, opts = {}) {
  if (!model || !placements.length) return [];
  return instanceAtlasModel(parent, model, placements, {
    fit: targetSize,
    castShadow: !!opts.castShadow,
    receiveShadow: opts.receiveShadow !== false,
    tint: opts.tint || null,
    name: opts.name || 'island-prop',
  });
}

function hash01(i, salt = 0) {
  let n = Math.imul(i | 0, 374761393) + Math.imul(salt | 0, 668265263) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

class IslandGeomBuilder {
  constructor() {
    this.pos = [];
    this.nrm = [];
    this.uv = [];
    this.w = [];
    this.i = [];
  }
  tri(a, b, c, n, wa, wb, wc, info) {
    for (const [p, uv] of [[a, wa], [b, wb], [c, wc]]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nrm.push(n[0], n[1], n[2]);
      this.uv.push(uv[0] * 0.25, uv[1] * 0.25);
      this.w.push(uv[0], uv[1], uv[2]);
      this.i.push(info[0], info[1], info[2]);
    }
  }
  quad(a, b, c, d, n, wa, wb, wc, wd, info) {
    for (const [p, uv] of [[a, wa], [b, wb], [c, wc], [a, wa], [c, wc], [d, wd]]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nrm.push(n[0], n[1], n[2]);
      this.uv.push(uv[0] * 0.25, uv[1] * 0.25);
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
  gable(x, y, z, w, d, rise, overhang, info) {
    const hx = w / 2 + overhang, hz = d / 2 + overhang;
    const x0 = x - hx, x1 = x + hx, z0 = z - hz, z1 = z + hz;
    const len = Math.hypot(hz, rise) || 1;
    const ny = hz / len, nz = rise / len;
    // South & North pitched slopes (ridge along X)
    this.quad([x0, y, z1], [x1, y, z1], [x1, y + rise, z], [x0, y + rise, z], [0, ny, nz], [0, 0, 1], [w, 0, 1], [w, len, 1], [0, len, 1], info);
    this.quad([x1, y, z0], [x0, y, z0], [x0, y + rise, z], [x1, y + rise, z], [0, ny, -nz], [0, 0, 1], [w, 0, 1], [w, len, 1], [0, len, 1], info);
    // East & West gable end walls
    this.tri([x1, y, z1], [x1, y, z0], [x1, y + rise, z], [1, 0, 0], [0, 0, 0], [d, 0, 0], [d * 0.5, rise, 0], info);
    this.tri([x0, y, z0], [x0, y, z1], [x0, y + rise, z], [-1, 0, 0], [0, 0, 0], [d, 0, 0], [d * 0.5, rise, 0], info);
  }
  build() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geo.setAttribute('aW', new THREE.Float32BufferAttribute(this.w, 3));
    geo.setAttribute('aI', new THREE.Float32BufferAttribute(this.i, 3));
    geo.computeBoundingSphere();
    return geo;
  }
}

// Face-local coordinates keep the trim on the same side as its window.
function cabinFront(builder, sides, height, info, lowLod) {
  for (const [origin,,,, normal, span] of sides) {
    const [nx,,nz] = normal;
    const part = (u,y,w,h,depth,kind) => {
      // Flush inserts need just a front face. Map U along the wall, not
      // along world X (the generic box reverses U on two facades).
      if (kind >= 5 || lowLod) {
        const point = (du,dy) => [origin[0]+nz*(u+du)+nx*depth, origin[1]+y+dy,
          origin[2]-nx*(u+du)+nz*depth];
        builder.quad(point(-w/2,0),point(w/2,0),point(w/2,h),point(-w/2,h),normal,
          [0,0,kind],[w,0,kind],[w,h,kind],[0,h,kind],info);
        return;
      }
      const offset = depth/2 - .004;
      builder.box(origin[0]+nz*u+nx*offset, origin[1]+y, origin[2]-nx*u+nz*offset,
        nx ? depth : w, h, nx ? w : depth, kind, info);
    };
    const bays = Math.max(2, Math.floor(span/2.55));
    for (let i=0;i<bays;i++) {
      const u = span*(i+.5)/bays;
      if (!lowLod) part(u,1.23,1.42,1.55,.055,4);
      part(u,1.33,1.22,1.34,.075,5);
      if (lowLod) continue;
      part(u,1.18,1.62,.12,.18,4);
      part(u,2.77,1.57,.11,.14,4);
      for (const sign of [-1,1]) part(u+sign*.91,1.31,.34,1.38,.085,6);
    }
    if (lowLod) continue;
    for (const u of [.075,span-.075]) part(u,0,.15,height,.075,4);
    part(span/2,.08,span,.26,.09,4);
  }
}

function addBuildingToBuilder(builder, b, index, lowLod) {
  const y0 = b.baseY || 0;
  const h = Math.max(2.6, b.h - y0);
  const top = y0 + h + (b.landmark ? 0 : 0.35);
  const info = [(index * 1.73) % 1000, b.fam ?? 0, h];
  const hx = b.w / 2, hz = b.d / 2;
  const x0 = b.x - hx, x1 = b.x + hx, z0 = b.z - hz, z1 = b.z + hz;
  const sides = [
    [[x0, y0, z1], [x1, y0, z1], [x1, top, z1], [x0, top, z1], [0, 0, 1], b.w],
    [[x1, y0, z0], [x0, y0, z0], [x0, top, z0], [x1, top, z0], [0, 0, -1], b.w],
    [[x1, y0, z1], [x1, y0, z0], [x1, top, z0], [x1, top, z1], [1, 0, 0], b.d],
    [[x0, y0, z0], [x0, y0, z1], [x0, top, z1], [x0, top, z0], [-1, 0, 0], b.d],
  ];
  for (const [p0, p1, p2, p3, n, span] of sides) {
    builder.quad(p0, p1, p2, p3, n, [0, 0, 0], [span, 0, 0], [span, h, 0], [0, h, 0], info);
  }
  // Roof slab
  builder.quad([x0, top, z1], [x1, top, z1], [x1, top, z0], [x0, top, z0], [0, 1, 0], [x0, z1, 1], [x1, z1, 1], [x1, z0, 1], [x0, z0, 1], info);

  // Keep the roof silhouette and closed soffit through the chunk LOD swap.
  if (b.fam === 1 && b.w >= 6 && b.d >= 5) {
    builder.gable(b.x, top, b.z, b.w, b.d, 1.45, .38, info);
    builder.box(b.x, top-.19, b.z, b.w+.76, .19, b.d+.76, 4, info);
    const ex = hx+.38, ez = hz+.38, sy = top-.19;
    builder.quad([b.x-ex,sy,b.z-ez],[b.x+ex,sy,b.z-ez],[b.x+ex,sy,b.z+ez],[b.x-ex,sy,b.z+ez],
      [0,-1,0],[0,0,4],[b.w,0,4],[b.w,b.d,4],[0,b.d,4],info);
    cabinFront(builder,sides,top-y0,info,lowLod);
    return;
  }
  if (lowLod) return;

  if (b.landmark === 'radio-tower') {
    builder.box(b.x, y0 + 5.5, b.z, b.w + 1.2, 0.35, b.d + 1.2, 3, info);
    builder.box(b.x, y0 + 10.8, b.z, b.w + 0.85, 0.35, b.d + 0.85, 3, info);
    builder.box(b.x, y0 + h, b.z, b.w * 1.15, 0.55, b.d * 1.15, 3, info);
    return;
  }
  if (b.landmark === 'hangar') {
    builder.box(b.x, top, b.z, b.w * 0.94, 0.85, b.d * 0.72, 1, info);
    builder.box(b.x, top + 0.85, b.z, b.w * 0.88, 0.65, b.d * 0.44, 1, info);
    builder.box(b.x, y0 + h * 0.72, z1 + 0.55, b.w * 0.76, 0.25, 1.1, 3, info);
    return;
  }
  if (b.landmark === 'radar-mast') {
    builder.box(b.x, y0 + h, b.z, b.w * 1.4, 0.45, b.d * 1.4, 3, info);
    builder.box(b.x, y0 + h + 0.45, b.z, 0.7, 1.6, 2.8, 3, info);
    return;
  }

  // Architectural roof & facade profiles per building family
  if (b.fam === 2 && b.w >= 6 && b.d >= 5) {
    // Metal hangars: stepped barrel truss roof
    builder.box(b.x, top, b.z, b.w * 0.96, 0.65, b.d * 0.72, 1, info);
    builder.box(b.x, top + 0.65, b.z, b.w * 0.92, 0.45, b.d * 0.42, 1, info);
  } else if (b.fam === 3 && b.w >= 4 && b.d >= 4) {
    // Limestone ruins: broken crenellations & stone cornice
    builder.box(b.x - b.w * 0.34, top, b.z - b.d * 0.34, 1.4, 0.85, 1.4, 0, info);
    builder.box(b.x + b.w * 0.34, top, b.z + b.d * 0.34, 1.5, 1.1, 1.3, 0, info);
    builder.box(b.x, top - 0.12, b.z, b.w + 0.22, 0.22, b.d + 0.22, 0, info);
  } else if (b.fam === 0 && b.w >= 6 && b.d >= 5) {
    // Concrete bunkers: overhanging roof lip & reinforced parapet piers
    builder.box(b.x, top - 0.14, b.z, b.w + 0.28, 0.24, b.d + 0.28, 1, info);
    builder.box(b.x, top + 0.1, b.z, b.w * 0.42, 0.55, b.d * 0.42, 3, info);
  }

  if (b.landmark || b.w < 4 || b.d < 4 || b.fam === 1) return;
  // Rooftop AC unit / solar panel / skylight detail
  const r = hash01(index, 11);
  if (r < 0.72) {
    builder.box(
      b.x + (hash01(index, 3) - 0.5) * Math.min(2.4, b.w * 0.32),
      top + (b.fam === 2 ? 1.1 : 0),
      b.z + (hash01(index, 5) - 0.5) * Math.min(2.4, b.d * 0.32),
      1.2, 0.75, 1.2, 3, info,
    );
  }
}

function createIslandBuildingMaterial() {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0.06 });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aW; attribute vec3 aI; varying vec3 vW; varying vec3 vI; varying vec3 vWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = aW; vI = aI; vWP = (modelMatrix * vec4(position, 1.)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vW; varying vec3 vI; varying vec3 vWP;
float ih1(float n){ return fract(sin(n*127.1)*43758.5453); }
float ih2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)))*43758.5453); }
float ivn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3. - 2.*f); return mix(mix(ih2(i), ih2(i + vec2(1,0)), f.x), mix(ih2(i + vec2(0,1)), ih2(i + vec2(1,1)), f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  float kind = vW.z, seed = vI.x, fam = vI.y; vec2 uv = vW.xy;
  vec3 c0 = vec3(.69, .67, .62); // weathered concrete
  vec3 c1 = vec3(.58, .40, .25); // coastal timber cabin
  vec3 c2 = vec3(.44, .50, .54); // corrugated hangar steel
  vec3 c3 = vec3(.72, .67, .55); // limestone ruins
  vec3 c4 = vec3(.22, .42, .56); // maritime steel container
  vec3 base = fam < .5 ? c0 : fam < 1.5 ? c1 : fam < 2.5 ? c2 : fam < 3.5 ? c3 : c4;
  base *= .88 + .24*ih1(seed*5.7);
  vec3 col = base;
  if (kind < .5) {
    if (fam > .5 && fam < 1.5) {
      // horizontal timber planks
      float plank = smoothstep(.04, .12, fract(uv.y * 3.8));
      col *= .84 + .16 * plank;
    } else if ((fam > 1.5 && fam < 2.5) || fam > 3.5) {
      // corrugated metal ribs
      col *= .86 + .14 * sin(uv.x * 16.0);
    } else if (fam > 2.5 && fam < 3.5) {
      // limestone ashlar courses
      float row = floor(uv.y / .55);
      vec2 f = vec2(fract(uv.x / 1.1 + .5 * mod(row, 2.)), fract(uv.y / .55));
      float seam = step(f.y, .08) + step(f.x, .04);
      col = mix(col, vec3(.48, .44, .36), clamp(seam, 0., 1.) * .4);
    }
    // subtle window slits on cabins/concrete
    if (fam < .5 && uv.y > 1.0 && uv.y < vI.z - .6) {
      vec2 wuv = vec2(fract(uv.x / 2.6), fract((uv.y - 1.0) / 2.4));
      if (wuv.x > .28 && wuv.x < .72 && wuv.y > .22 && wuv.y < .68) {
        col = mix(col, vec3(.14, .22, .26), .75);
      }
    }
    // coastal damp / moss near ground
    float damp = 1.0 - smoothstep(0., 1.1, uv.y);
    col = mix(col, vec3(.25, .32, .20), damp * .28);
  } else if (kind > 5.5) {
    col = mix(vec3(.045,.20,.18),vec3(.12,.23,.31),ih1(seed));
    col *= .60 + .40*smoothstep(.03,.23,fract(uv.y*10.));
  } else if (kind > 4.5) {
    col = mix(vec3(.025,.045,.055),vec3(.17,.29,.34),smoothstep(.2,1.35,uv.y));
    vec2 bar = abs(uv-vec2(.61,.78));
    if (min(bar.x,bar.y)<.034) col = vec3(.52,.47,.35);
  } else if (kind > 3.5) {
    col = vec3(.19,.105,.055);
  } else if (kind > 2.5) {
    col = vec3(.34, .37, .40);
  } else {
    // roof patina
    col = base * .78;
    if (fam > .5 && fam < 1.5) col = mix(vec3(.15,.21,.22),vec3(.39,.14,.065),ih1(seed*3.));
  }
  col *= .88 + .24 * ivn(vWP.xz * .22);
  #ifdef USE_MAP
    // Use the existing concrete sample as luminance variation, not a flat replacement.
    if (fam < .5 && kind < 1.5) col *= clamp(.68 + diffuseColor.g, .72, 1.18);
  #endif
  diffuseColor.rgb = col;
}`);
  };
  return mat;
}

function buildTerrainMesh(root, assetUrl, gravel, sand) {
  const H = ISLAND_HALF;
  const segs = 60;
  const size = H * 2 + 20; // exact 5 m vertex grid: vertices inside [-140, 140] stay flat at y = 0
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const edge = Math.max(Math.abs(x), Math.abs(z));
    const onTrail = Math.abs(x) <= 6 || Math.abs(z) <= 6 || (Math.abs(x) <= 48 && (Math.abs(z + 84) <= 5 || Math.abs(z - 84) <= 5));
    const onHighland = Math.abs(x) <= 32 && Math.abs(z) <= 26;
    const onCoveWater = Math.abs(x) <= 5.5 && z >= 96 && z <= 126;
    const n = hash01(Math.round(x * 3) * 73 + Math.round(z * 3), 17) - 0.5;

    if (onCoveWater) {
      c.setRGB(0.10, 0.56, 0.64);
    } else if (edge > 143) {
      pos.setY(i, -0.35);
      c.setRGB(0.76, 0.72, 0.54);
    } else if (edge > 106) {
      c.setRGB(0.84 + n * 0.05, 0.78 + n * 0.05, 0.58 + n * 0.04);
    } else if (onTrail) {
      c.setRGB(0.64 + n * 0.05, 0.56 + n * 0.04, 0.41 + n * 0.03);
    } else if (onHighland) {
      c.setRGB(0.45 + n * 0.06, 0.49 + n * 0.06, 0.36 + n * 0.04);
    } else {
      const grassMix = hash01(Math.round(x) * 31 + Math.round(z), 5);
      c.setRGB(0.20 + grassMix * 0.11, 0.48 + grassMix * 0.13, 0.19 + grassMix * 0.06);
    }
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const grassMap = loadMapTex(assetUrl, 'assets/alcatraz/leafy_grass-cool.jpg', { repeat: 38, srgb: true });
  const grassNormal = loadMapTex(assetUrl, 'assets/alcatraz/leafy_grass-normal-512.jpg', { repeat: 38, srgb: false });
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    ...(grassMap ? { map: grassMap } : {}),
    ...(grassNormal ? { normalMap: grassNormal, normalScale: new THREE.Vector2(0.55, 0.55) } : {}),
    roughness: 0.92,
    metalness: 0.02,
  });
  applyIslandGround(mat, gravel, sand);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  root.add(mesh);
}

function buildOceanAndArchipelago(root, assetUrl = null) {
  // Large ocean disc around the island (sits at y = -0.32 m, visible inside the southern cove too)
  const oceanGeo = new THREE.RingGeometry(0.1, 560, 48, 3);
  oceanGeo.rotateX(-Math.PI / 2);
  const pos = oceanGeo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const r = Math.hypot(pos.getX(i), pos.getZ(i));
    const t = Math.min(1, Math.max(0, (r - 125) / 260));
    cols[i * 3] = 0.06 + (1 - t) * 0.08;
    cols[i * 3 + 1] = 0.30 + (1 - t) * 0.34;
    cols[i * 3 + 2] = 0.48 + (1 - t) * 0.24;
  }
  oceanGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const waterMap = loadMapTex(assetUrl, 'assets/alcatraz/water-generated.jpg', { repeat: 30, srgb: true });
  const oceanMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: waterMap,
    roughness: 0.24,
    metalness: 0.18,
  });
  const ocean = new THREE.Mesh(oceanGeo, oceanMat);
  ocean.position.y = -0.32;
  ocean.matrixAutoUpdate = false;
  ocean.updateMatrix();
  root.add(ocean);

  // Shoreline white surf foam collar hugging the ±142 beach edge (1 draw call)
  const surfGeo = new THREE.RingGeometry(193, 201, 48, 1);
  surfGeo.rotateX(-Math.PI / 2);
  const sPos = surfGeo.attributes.position;
  for (let i = 0; i < sPos.count; i++) {
    const sx = sPos.getX(i), sz = sPos.getZ(i);
    const ang = Math.atan2(sz, sx);
    const maxC = Math.max(Math.abs(Math.cos(ang)), Math.abs(Math.sin(ang))) || 1;
    const isOuter = Math.hypot(sx, sz) > 197;
    const rSquare = (isOuter ? 147.2 : 141.4) / maxC;
    sPos.setX(i, Math.cos(ang) * rSquare);
    sPos.setZ(i, Math.sin(ang) * rSquare);
  }
  const surf = new THREE.Mesh(surfGeo, new THREE.MeshStandardMaterial({
    color: 0xdff4f7, roughness: 0.45, metalness: 0.05, transparent: true, opacity: 0.52,
  }));
  surf.position.y = -0.25;
  surf.matrixAutoUpdate = false;
  surf.updateMatrix();
  root.add(surf);

  // Distant archipelago silhouettes (1 draw call)
  const archPos = [], archNrm = [];
  const islands = [
    [-260, -240, 74, 28],
    [290, -210, 82, 34],
    [280, 260, 68, 25],
    [-290, 230, 86, 30],
    [0, -340, 96, 38],
  ];
  for (const [ix, iz, rad, h] of islands) {
    const segs = 10;
    for (let s = 0; s < segs; s++) {
      const a0 = (s / segs) * Math.PI * 2;
      const a1 = ((s + 1) / segs) * Math.PI * 2;
      const x0 = ix + Math.cos(a0) * rad, z0 = iz + Math.sin(a0) * rad;
      const x1 = ix + Math.cos(a1) * rad, z1 = iz + Math.sin(a1) * rad;
      archPos.push(ix, h, iz, x0, -0.5, z0, x1, -0.5, z1);
      const nx = Math.cos((a0 + a1) * 0.5) * 0.7;
      const nz = Math.sin((a0 + a1) * 0.5) * 0.7;
      archNrm.push(nx, 0.7, nz, nx, 0.7, nz, nx, 0.7, nz);
    }
  }
  const archGeo = new THREE.BufferGeometry();
  archGeo.setAttribute('position', new THREE.Float32BufferAttribute(archPos, 3));
  archGeo.setAttribute('normal', new THREE.Float32BufferAttribute(archNrm, 3));
  const archMat = new THREE.MeshStandardMaterial({ color: 0x45695b, roughness: 0.96, metalness: 0 });
  const arch = new THREE.Mesh(archGeo, archMat);
  arch.matrixAutoUpdate = false;
  root.add(arch);

  return { oceanMat, waterMap };
}

const SUN_POS = [30, 45, 20];
const SHADOW_HALF = 34;

export function buildIsland(scene, options = {}) {
  const pbr = options.pbr || FLAT_PBR;
  const tier = options.tier || 'medium';
  const assetUrl = options.assetUrl || null;
  const layout = islandLayout();
  const colliders = islandColliders(layout);
  const root = new THREE.Group();
  root.name = 'island';
  root.userData.batchable = true;
  scene.add(root);

  const H = ISLAND_HALF;
  const concrete = pbr.material('concrete');
  const plaster = pbr.material('plaster');
  const planks = pbr.material('planks', { metres: 1.25 });
  const patina = createPatinaBank();
  const texRock = loadMapTex(assetUrl, 'assets/alcatraz/rock_boulder_dry.jpg', { repeat: 2, srgb: true });
  const texBrick = loadMapTex(assetUrl, 'assets/alcatraz/white_bricks-muted.jpg', { repeat: 2, srgb: true });
  const texBrickN = loadMapTex(assetUrl, 'assets/alcatraz/white_bricks-normal-512.jpg', { repeat: 2, srgb: false });
  const texWood = loadMapTex(assetUrl, 'assets/alcatraz/old_wood_floor.jpg', { repeat: 2, srgb: true });
  const texConcrete = loadMapTex(assetUrl, 'assets/alcatraz/concrete_wall_008.jpg', { repeat: 2, srgb: true });
  const texConcreteN = loadMapTex(assetUrl, 'assets/alcatraz/concrete_wall_008-normal-512.jpg', { repeat: 2, srgb: false });
  const texGravel = loadMapTex(assetUrl, 'assets/alcatraz/gravel_concrete_03.jpg', { repeat: 2, srgb: true });
  const texGravelN = loadMapTex(assetUrl, 'assets/alcatraz/gravel_concrete_03-normal-512.jpg', { repeat: 2, srgb: false });
  const texRust = loadMapTex(assetUrl, 'assets/alcatraz/rusty_metal_05.jpg', { repeat: 2, srgb: true });
  const texSand = loadMapTex(assetUrl, 'assets/alcatraz/aerial_beach_01.jpg', { repeat: 2, srgb: true });
  const makeRealMat = (fallback, colorHex, map, normalMap = null, opts = {}) => {
    if (!map) return tint(fallback, colorHex);
    return {
      color: colorHex, isTint: true,
      roughness: opts.roughness ?? 0.88,
      metalness: opts.metalness ?? 0.04,
      material: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map,
        ...(normalMap ? { normalMap, normalScale: new THREE.Vector2(0.7, 0.7) } : {}),
        roughness: opts.roughness ?? 0.88,
        metalness: opts.metalness ?? 0.04,
      }),
    };
  };
  const M = {
    rock: makeRealMat(concrete, 0xc9c6bc, texRock, texGravelN, { roughness: 0.94 }),
    stone: makeRealMat(plaster, 0xd8d0be, texBrick, texBrickN, { roughness: 0.90 }),
    wood: makeRealMat(planks, 0xba9872, texWood, null, { roughness: 0.85 }),
    pier: makeRealMat(planks, 0xb08b64, texWood, null, { roughness: 0.86 }),
    concrete: makeRealMat(concrete, 0xc8cbc8, texConcrete, texConcreteN, { roughness: 0.88 }),
    jersey: makeRealMat(concrete, 0xc4c0b6, texGravel, texGravelN, { roughness: 0.90 }),
    sandbag: makeRealMat(plaster, 0xc7b892, texSand, null, { roughness: 0.92 }),
    crate: makeRealMat(planks, 0xb89262, texWood, null, { roughness: 0.84 }),
    barrel: makeRealMat(concrete, 0xa84b3c, texRust, null, { roughness: 0.65, metalness: 0.35 }),
    metal: makeRealMat(concrete, 0x86929b, texRust, null, { roughness: 0.55, metalness: 0.45 }),
    helipad: new THREE.MeshStandardMaterial({ color: 0xd9c94a, roughness: 0.78 }),
    trunk: texWood
      ? new THREE.MeshStandardMaterial({ color: 0x8e6b4a, map: texWood, roughness: 0.92 })
      : new THREE.MeshStandardMaterial({ color: 0x664930, roughness: 0.92 }),
    foliage: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88 }),
    beacon: new THREE.MeshStandardMaterial({ color: 0xff3b2f, emissive: 0xff2211, emissiveIntensity: 1.4 }),
  };

  patina.apply(M.rock.material, { mode: 'stone', strength: 0.48, wetFloor: true });
  patina.apply(M.stone.material, { mode: 'stone', strength: 0.50 });
  patina.apply(M.concrete.material, { mode: 'stone', strength: 0.48, wetFloor: true });
  patina.apply(M.jersey.material, { mode: 'stone', strength: 0.45 });
  patina.apply(M.metal.material, { mode: 'metal', strength: 0.62 });
  patina.apply(M.barrel.material, { mode: 'metal', strength: 0.58 });

  buildTerrainMesh(root, assetUrl, texGravel, texSand);
  const { oceanMat, waterMap } = buildOceanAndArchipelago(root, assetUrl);

  const groundBatch = new BoxBatch();
  const batch = new BoxBatch();

  // Sculpted jagged coastal cliffs & sea-stacks along ±140.5..±145 (batched separately, open cove at southern pier)
  const cliffs = new BoxBatch(islandStone(true));
  const boulders = new BoxBatch(islandStone());
  let rockIdx = 0;
  const addCliffSide = (fixedSign, alongZ) => {
    for (let t = -H; t <= H; t += 7.5) {
      rockIdx += 1;
      // Leave scenic harbor opening at southern fishing pier (z = +H, |x| <= 12)
      if (!alongZ && fixedSign > 0 && Math.abs(t) <= 12) {
        if (Math.abs(t) >= 8.5) {
          const rx = t, rz = fixedSign * (H + 0.6);
          cliffs.add(M.rock, rx, 0.55, rz, 3.8, 1.5, 3.2);
        }
        continue;
      }
      const n1 = hash01(rockIdx, 19);
      const n2 = hash01(rockIdx, 31);
      const h = 2.4 + n1 * 3.1;
      const span = 7.8 + n2 * 2.6;
      const thick = 2.6 + n1 * 2.4;
      const off = (n2 - 0.35) * 1.4;
      const rx = alongZ ? fixedSign * (H + 0.9 + off) : t;
      const rz = alongZ ? t : fixedSign * (H + 0.9 + off);
      cliffs.add(M.rock, rx, h * 0.42 - 0.3, rz, alongZ ? thick : span, h, alongZ ? span : thick, n1 > .5 ? Math.PI : 0);
      if (n1 > 0.45) {
        const sH = h + 0.8 + n2 * 1.4;
        cliffs.add(M.rock, rx + (alongZ ? fixedSign * 0.9 : 1.1), sH * 0.4 - 0.3, rz + (alongZ ? 1.1 : fixedSign * 0.9), alongZ ? thick * 0.72 : span * 0.55, sH, alongZ ? span * 0.55 : thick * 0.72, n1 > .5 ? 0 : Math.PI);
      }
    }
  };
  addCliffSide(-1, false);
  addCliffSide(1, false);
  addCliffSide(-1, true);
  addCliffSide(1, true);

  // Walkable stepped platforms (terrace, pier, eastern ruins)
  for (const p of layout.platforms) {
    const w = p.maxX - p.minX, d = p.maxZ - p.minZ, h = p.maxY - p.minY;
    const mat = p.kind === 'pier' ? M.pier : p.kind === 'ruin' ? M.stone : M.rock;
    batch.add(mat, (p.minX + p.maxX) / 2, p.minY + h / 2, (p.minZ + p.maxZ) / 2, w, h, d);
  }
  // Pier support pilings, mooring bollards & south pier beacon light pole (outside walkable lane & raycast probes)
  for (const pz of [98, 108, 118, 125]) {
    batch.add(M.wood, -4.8, -0.3, pz, 0.36, 1.1, 0.36);
    batch.add(M.wood, 4.8, -0.3, pz, 0.36, 1.1, 0.36);
    batch.add(M.wood, -5.2, 0.72, pz, 0.24, 0.45, 0.24);
    batch.add(M.wood, 5.2, 0.72, pz, 0.24, 0.45, 0.24);
  }
  batch.add(M.metal, -5.6, 1.8, 125.5, 0.22, 3.6, 0.22);
  batch.add(M.beacon, -5.6, 3.75, 125.5, 0.36, 0.36, 0.36);

  // Helipad concrete apron, H markings & safety border bars in the Northern Radar Base
  const apron = finishPlate(0.015, 0.015);
  groundBatch.add(M.concrete, 0, apron.centerY, -94, 16, 0.015, 16);
  const mark = finishPlate(0.03, 0.01);
  groundBatch.add(M.helipad, -2.5, mark.centerY, -94, 0.8, 0.01, 6.2);
  groundBatch.add(M.helipad, 2.5, mark.centerY, -94, 0.8, 0.01, 6.2);
  groundBatch.add(M.helipad, 0, mark.centerY, -94, 5.0, 0.01, 0.8);
  for (const s of [-1, 1]) {
    groundBatch.add(M.helipad, 0, mark.centerY, -94 + s * 6.8, 13.6, 0.01, 0.45);
    groundBatch.add(M.helipad, s * 6.8, mark.centerY, -94, 0.45, 0.01, 13.6);
  }

  // ---------- Chunked Building Meshes (3×3 LOD chunks, 93.3×93.3 m) ----------
  const bldMat = createIslandBuildingMaterial();
  if (texConcrete) {
    bldMat.map = texConcrete;
    bldMat.normalMap = texConcreteN;
    bldMat.normalScale = new THREE.Vector2(0.45, 0.45);
  }
  const chunkSpan = (H * 2) / 3;
  const chunksMap = new Map();
  const chunkFor = (x, z) => {
    const cx = Math.min(2, Math.max(0, Math.floor((x + H) / chunkSpan)));
    const cz = Math.min(2, Math.max(0, Math.floor((z + H) / chunkSpan)));
    const key = `${cx},${cz}`;
    if (!chunksMap.has(key)) {
      chunksMap.set(key, {
        cx: -H + (cx + 0.5) * chunkSpan,
        cz: -H + (cz + 0.5) * chunkSpan,
        hi: new IslandGeomBuilder(),
        lo: new IslandGeomBuilder(),
      });
    }
    return chunksMap.get(key);
  };

  const containerFallbackBatch = new BoxBatch();
  const containerBuildings = [];
  layout.buildings.forEach((b, idx) => {
    if (b.fam === 4) {
      containerBuildings.push(b);
      containerFallbackBatch.add(M.metal, b.x, (b.baseY || 0) + (b.h - (b.baseY || 0)) / 2, b.z, b.w, b.h - (b.baseY || 0), b.d);
      return;
    }
    const ch = chunkFor(b.x, b.z);
    addBuildingToBuilder(ch.hi, b, idx, false);
    addBuildingToBuilder(ch.lo, b, idx, true);
  });
  const containerFallbackGroup = new THREE.Group();
  containerFallbackGroup.name = 'island-container-fallback';
  root.add(containerFallbackGroup);
  containerFallbackBatch.build(containerFallbackGroup, { castShadow: true, receiveShadow: true });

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

  // ---------- Landmarks: Radio Tower Mast & Rotating Radar Dish ----------
  batch.add(M.metal, -31, 16.4, -12, 1.4, 0.8, 1.4);
  batch.add(M.beacon, -31, 17.1, -12, 0.55, 0.55, 0.55);

  const radarPivot = new THREE.Group();
  radarPivot.position.set(16, 11.4, -94);
  const dishMat = M.metal.material.clone(); dishMat.color.setHex(M.metal.color);
  const dish = new THREE.Mesh(new THREE.SphereGeometry(2.6, 12, 8, 0, Math.PI, 0, Math.PI * 0.55), dishMat);
  dish.rotation.x = Math.PI * 0.35;
  dish.castShadow = true;
  dish.userData.noBatch = true;
  radarPivot.add(dish);
  root.add(radarPivot);

  // ---------- Tactical Covers (exact match to IslandLayout colliders) ----------
  const coverFallbackGroup = new THREE.Group();
  coverFallbackGroup.name = 'island-cover-fallback';
  root.add(coverFallbackGroup);
  const proxies = {jersey:new BoxBatch(),crate:new BoxBatch(),barrel:new BoxBatch()};
  const propUpdates = [];
  let propRadius = tier === 'low' ? 26 : tier === 'high' ? 65 : 42;
  const jerseyCovers = [];
  const crateCovers = [];
  const barrelCovers = [];
  for (const c of layout.covers) {
    if (c.kind === 'jersey') {
      jerseyCovers.push(c);
      proxies[c.kind].add(M.jersey, c.x, c.baseY + c.h / 2, c.z, c.w, c.h, c.d);
    } else if (c.kind === 'crate') {
      crateCovers.push(c);
      proxies[c.kind].add(M.crate, c.x, c.baseY + c.h / 2, c.z, c.w, c.h, c.d);
    } else if (c.kind === 'barrel') {
      barrelCovers.push(c);
      proxies[c.kind].add(M.barrel, c.x, c.baseY + c.h / 2, c.z, c.w, c.h, c.d);
    } else {
      const mat = c.kind === 'sandbag' ? M.sandbag : M.rock;
      (c.kind === "rock" ? boulders : batch).add(mat, c.x, c.baseY + c.h / 2, c.z, c.w, c.h, c.d);
    }
  }
  cliffs.build(root);
  boulders.build(root);
  groundBatch.build(root, { castShadow: false, receiveShadow: true });
  batch.build(root, { castShadow: true, receiveShadow: true });
  for (const kind of Object.keys(proxies)) {
    proxies[kind] = proxies[kind].build(coverFallbackGroup);
  }

  // ---------- Instanced Palm & Pine Forest (split so palm.glb cleanly replaces palm cylinders) ----------
  const pines = layout.trees.filter((t) => t[3] === 0);
  const palms = layout.trees.filter((t) => t[3] === 1);
  const pineTrunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.28, 3.8, 6).translate(0, 1.9, 0), M.trunk, Math.max(1, pines.length));
  const palmTrunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.14, 0.24, 3.8, 6).translate(0, 1.9, 0), M.trunk, Math.max(1, palms.length));
  M.foliage.vertexColors = true;
  const pineCans = new THREE.InstancedMesh(pineCrown(tier === 'low'), M.foliage, Math.max(1, pines.length));
  const palmCans = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1.85, 0), M.foliage, Math.max(1, palms.length));
  pineCans.castShadow = pineTrunks.castShadow = true;
  palmTrunks.castShadow = true;
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  let pineIdx = 0, palmIdx = 0;
  layout.trees.forEach(([tx, tz, sc, kind], idx) => {
    const k = sc || 1;
    const v = hash01(idx, 7);
    if (kind === 0) {
      dummy.position.set(tx, 0, tz);
      dummy.rotation.set(0, hash01(idx, 2) * Math.PI * 2, 0);
      dummy.scale.set(k, k, k);
      dummy.updateMatrix();
      pineTrunks.setMatrixAt(pineIdx, dummy.matrix);
      dummy.position.set(tx, 4.4 * k, tz);
      dummy.scale.set(k, k * 1.15, k);
      dummy.updateMatrix();
      pineCans.setMatrixAt(pineIdx, dummy.matrix);
      col.setRGB(0.11 + v * 0.06, 0.36 + v * 0.11, 0.16 + v * 0.05);
      pineCans.setColorAt(pineIdx, col);
      pineIdx++;
    } else {
      dummy.position.set(tx, 0, tz);
      dummy.rotation.set(0, hash01(idx, 2) * Math.PI * 2, 0.08);
      dummy.scale.set(k, k, k);
      dummy.updateMatrix();
      palmTrunks.setMatrixAt(palmIdx, dummy.matrix);
      dummy.position.set(tx, 3.9 * k, tz);
      dummy.scale.set(k * 1.35, k * 0.58, k * 1.35);
      dummy.updateMatrix();
      palmCans.setMatrixAt(palmIdx, dummy.matrix);
      col.setRGB(0.20 + v * 0.08, 0.49 + v * 0.12, 0.15 + v * 0.06);
      palmCans.setColorAt(palmIdx, col);
      palmIdx++;
    }
  });
  pineTrunks.matrixAutoUpdate = palmTrunks.matrixAutoUpdate = pineCans.matrixAutoUpdate = palmCans.matrixAutoUpdate = false;
  if (pines.length) root.add(pineTrunks, pineCans);
  if (palms.length) root.add(palmTrunks, palmCans);
  const canopyWind = applyCanopyWind(M.foliage, { windStrength: 0.085 });

  // ---------- Real 3D GLB Props & Coastal Architecture (loaded when assetUrl is provided) ----------
  const propsGroup = new THREE.Group();
  propsGroup.name = 'island-real-props';
  propsGroup.userData.noBatch = true;
  root.add(propsGroup);
  const lowTierOptionalGroup = new THREE.Group();
  lowTierOptionalGroup.name = 'island-low-tier-optional';
  lowTierOptionalGroup.visible = tier !== 'low';
  propsGroup.add(lowTierOptionalGroup);

  const bobbingBoats = [];
  const assetStats = { glbsLoaded: 0 };
  let realAssetsPromise = Promise.resolve();
  if (assetUrl) {
    const loader = createGltfLoader();
    const loadGlb = (rel) => loader.loadAsync(assetUrl(rel)).then((g) => { assetStats.glbsLoaded++; return g.scene; }).catch(() => null);
    realAssetsPromise = Promise.all([
      loadGlb('third-party/sketchfab/palm.glb'),
      loadGlb('third-party/sketchfab/fishing-boat.glb'),
      loadGlb('third-party/sketchfab/rowboat.glb'),
      loadGlb('third-party/kenney-city-industrial/shipping-container-a.glb'),
      loadGlb('third-party/kenney-city-industrial/shipping-container-b.glb'),
      loadGlb('third-party/kenney-city-industrial/water-tower.glb'),
      loadGlb('third-party/kenney-city-industrial/detail-tank-large.glb'),
      loadGlb('third-party/polyhaven/concrete_road_barrier.glb'),
      loadGlb('assets/alcatraz/old_military_crate_lod.glb'),
      loadGlb('assets/alcatraz/barrel_03.glb'),
      loadGlb('assets/alcatraz/portable_generator_mobile.glb'),
      loadGlb('third-party/polyhaven/exterior_aircon_unit.glb'),
      loadGlb('assets/alcatraz/modular_chainlink_fence.glb'),
    ]).then(([
      palmModel, fishingBoatModel, rowboatModel, containerA, containerB,
      waterTowerModel, fuelTankModel, barrierModel, crateModel, barrelModel,
      generatorModel, airconModel, fenceModel,
    ]) => {
      if (palmModel && palms.length) {
        const palmPlacements = palms.map(([tx, tz, sc], idx) => ({
          x: tx, y: 0, z: tz, rotY: hash01(idx, 3) * Math.PI * 2, scale: (sc || 1),
        }));
        makePropInstance(propsGroup, palmModel, palmPlacements, ['y', 5.2], { castShadow: true, name: 'island-palm' });
        palmTrunks.visible = false;
        palmCans.visible = false;
      }

      if (containerA && containerB && containerBuildings.length) {
        const halfA = [];
        const halfB = [];
        for (const b of containerBuildings) {
          const base = b.baseY || 0;
          const levels = b.h-base >= 3.8 ? 2 : 1;
          const height = (b.h-base)/levels;
          // Authored long axis is Z. Two rows and alternating colours per tier.
          for (let level=0; level<levels; level++) {
            for (let row=0; row<2; row++) {
              const bucket = (level+row)%2 === 0 ? halfA : halfB;
              bucket.push({x:b.x, y:base+level*height, z:b.z+(row-.5)*b.d/2,
                rotY:Math.PI/2, dimensions:[b.d/2,height,b.w]});
            }
          }
        }
        const a = instanceAtlasModel(propsGroup, containerA, halfA, {name:'island-container-a'});
        const b = instanceAtlasModel(propsGroup, containerB, halfB, {name:'island-container-b'});
        containerFallbackGroup.visible = !(a.length && b.length);
      }

      // Each cover type retains its own proxy when its asset is unavailable.
      if (crateModel) {
        for (const child of [...crateModel.children]) if (child.name.endsWith('_b')) crateModel.remove(child);
      }
      for (const [model, covers, name] of [
        [barrierModel, jerseyCovers, 'island-barrier'],
        [crateModel, crateCovers, 'island-crate'],
        [barrelModel, barrelCovers, 'island-barrel'],
      ]) {
        if (!model || !covers.length) continue;
        const placements = covers.map(c => ({x:c.x, y:c.baseY, z:c.z, dimensions:[c.w,c.h,c.d]}));
        const meshes = instanceAtlasModel(propsGroup, model, placements, {name,castShadow:model===crateModel});
        if (!meshes.length) continue;
        const refresh = distanceBatch(placements, meshes, proxies[covers[0].kind]);
        refresh(0,0,propRadius);
        propUpdates.push(refresh);
      }

      if (waterTowerModel) {
        makePropInstance(propsGroup, waterTowerModel, [
          { x: -27, y: 0, z: -96, rotY: 0.4, scale: 1 },
        ], ['y', 9.5], { castShadow: true, name: 'island-water-tower' });
      }

      if (fuelTankModel) {
        makePropInstance(propsGroup, fuelTankModel, [
          { x: 42, y: 0, z: -72, rotY: 0, scale: 1 },
          { x: 49, y: 0, z: -80, rotY: Math.PI * 0.5, scale: 1 },
        ], ['y', 4.6], { castShadow: true, name: 'island-fuel-tank' });
      }

      if (generatorModel) {
        makePropInstance(lowTierOptionalGroup, generatorModel, [
          { x: -26, y: 0, z: -15, rotY: 0.5, scale: 1 },
          { x: 23, y: 0, z: -91, rotY: -0.7, scale: 1 },
          { x: -12, y: 0, z: 95, rotY: 0.2, scale: 1 },
        ], ['y', 1.7], { castShadow: false, name: 'island-generator' });
      }

      if (airconModel) {
        makePropInstance(lowTierOptionalGroup, airconModel, [
          { x: 2.5, y: 4.4, z: 0, rotY: 0, scale: 1 },
          { x: 13.5, y: 5.0, z: -92, rotY: Math.PI * 0.5, scale: 1 },
          { x: -16, y: 5.2, z: -19, rotY: Math.PI, scale: 1 },
        ], ['y', 0.95], { castShadow: false, name: 'island-aircon' });
      }

      if (fenceModel) {
        const fenceSpots = [-20, -14, 14, 20].map((fx) => ({ x: fx, y: 0, z: -105, rotY: 0, scale: 1 }));
        makePropInstance(lowTierOptionalGroup, fenceModel, fenceSpots, ['x', 5.4], { castShadow: false, name: 'island-fence' });
      }

      if (fishingBoatModel) {
        const boatGroupA = fishingBoatModel.clone();
        boatGroupA.position.set(-7, -0.25, H + 22);
        boatGroupA.rotation.y = 0.35;
        boatGroupA.scale.setScalar(1.35);
        propsGroup.add(boatGroupA);
        bobbingBoats.push({ obj: boatGroupA, baseY: -0.25, phase: 0.4 });

        const boatGroupB = fishingBoatModel.clone();
        boatGroupB.position.set(10, -0.25, H + 32);
        boatGroupB.rotation.y = -0.52;
        boatGroupB.scale.setScalar(1.25);
        lowTierOptionalGroup.add(boatGroupB);
        bobbingBoats.push({ obj: boatGroupB, baseY: -0.25, phase: 2.2 });
      }

      if (rowboatModel) {
        makePropInstance(lowTierOptionalGroup, rowboatModel, [
          { x: -3, y: -0.42, z: H + 13, rotY: 0.85, scale: 1 },
          { x: 4, y: -0.42, z: H + 15, rotY: -0.65, scale: 1 },
        ], ['z', 3.4], { castShadow: false, name: 'island-rowboat' });
      }
    });
  }

  // ---------- Lighting (zero shadow-pass cost on low/medium; selective local shadows on high) ----------
  scene.add(new THREE.HemisphereLight(0xd9effc, 0x6c7d55, 1.35));
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.35);
  sun.position.set(...SUN_POS);
  sun.castShadow = tier === 'high';
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {
    left: -SHADOW_HALF, right: SHADOW_HALF, top: SHADOW_HALF, bottom: -SHADOW_HALF, near: 2, far: 160,
  });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.025;
  root.add(sun.target);
  scene.add(sun);

  // Selective 1-draw directional ground shadows for key BR landmarks & trees on low/medium tiers.
  const shadowEntries = [
    ...layout.covers.map(c => ({ ...c, pad: .75, reach: .55 })),
    ...layout.buildings.map((b) => ({
      x: b.x, z: b.z, w: b.w, d: b.d, h: Math.max(2.6, b.h - (b.baseY || 0)), baseY: b.baseY || 0,
      directional: b.landmark === 'radio-tower' || b.landmark === 'radar-mast' || b.landmark === 'ruin-obelisk',
      maxShift: b.landmark === 'radio-tower' ? 9.5 : 6.5,
    })),
    ...layout.trees.map(([tx, tz, sc]) => {
      const k = sc || 1;
      return { x: tx, z: tz, w: 3.0 * k, d: 3.0 * k, h: 4.8 * k, directional: true, pad: 0.5, maxShift: 4.2 };
    }),
  ];
  const landmarkShadows = buildLandmarkShadows(root, shadowEntries, { sun: SUN_POS, opacity: 0.30 });
  landmarkShadows.visible = !sun.castShadow;

  const pickups = createPickups(scene, layout.pickups);

  const setTier = (nextTier) => {
    const high = nextTier === 'high';
    propRadius = nextTier === 'low' ? 26 : high ? 65 : 42;
    sun.castShadow = high;
    landmarkShadows.visible = !high;
    lowTierOptionalGroup.visible = nextTier !== 'low';
    if (!high) {
      sun.target.position.set(0, 0, 0);
      sun.position.set(...SUN_POS);
      sun.target.updateMatrixWorld();
    }
  };

  let clock = 0;
  const update = (dt, pos = null) => {
    clock += dt || 0;
    patina.update(dt);
    canopyWind?.update(dt);
    radarPivot.rotation.y = clock * 0.7;
    oceanMat.roughness = 0.22 + Math.sin(clock * 1.4) * 0.04;
    if (waterMap) {
      waterMap.offset.x = (clock * 0.014) % 1;
      waterMap.offset.y = (clock * 0.009) % 1;
    }
    for (let i = 0; i < bobbingBoats.length; i++) {
      const b = bobbingBoats[i];
      b.obj.position.y = b.baseY + Math.sin(clock * 1.5 + b.phase) * 0.09;
      b.obj.rotation.z = Math.sin(clock * 1.1 + b.phase) * 0.035;
    }
    const px = pos?.x || 0, pz = pos?.z || 0;
    for (const refresh of propUpdates) refresh(px,pz,propRadius);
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
      const near = (dx * dx + dz * dz) < 32761; // (66 + 115)^2
      ch.hi.visible = near;
      ch.lo.visible = !near;
    }
  };

  return {
    id: 'island',
    bounds: H,
    cameraFar: 680,
    colliders,
    pickups,
    barrelSpots: layout.barrelSpots,
    playerSpawn: layout.playerSpawn,
    attackerSpawns: layout.attackerSpawns,
    defenderSpawns: layout.defenderSpawns,
    enemySpawns: layout.enemySpawns,
    flagSpots: FLAG_SPOTS,
    brPois: ISLAND_POIS,
    zoneAt: islandZoneAt,
    mapProps: false,
    skyline: false,
    grading: 'island',
    sky: { zenith: 0x2665a8, horizon: 0xaedcf2, sun: SUN_POS },
    atmosphere: { background: 0x9bd2ec, fog: [0xaedcf2, 140, 440] },
    stats: { buildings: layout.buildings.length, buildingTris, chunks: chunks.length, assets: assetStats },
    canopyWind,
    landmarkShadows,
    patina,
    setTier,
    ready: Promise.all([pbr.ready, realAssetsPromise]),
    update,
  };
}
