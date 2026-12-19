import { distanceBatch } from './PropDistance.js';
import * as THREE from 'three';
import { createPickups } from '../world/World.js';
import { FLAT_PBR } from '../render/PBR.js';
import { applyCanopyWind } from '../render/CanopyWind.js';
import { createPatinaBank } from '../render/PatinaShader.js';
import { buildLandmarkShadows } from '../render/LandmarkShadows.js';
import { createGltfLoader } from '../core/GltfLoader.js';
import { instanceModel, instanceAtlasModel } from './ModelProps.js';
import { BoxBatch, finishPlate, tint } from './BoxBatch.js';
import {
  QAYEN_HALF,
  QAYEN_POIS,
  FLAG_SPOTS,
  roadSections,
  qayenLayout,
  qayenColliders,
  qayenZoneAt,
} from './QayenLayout.js';

function loadMapTex(loader, url, repeatX = 1, repeatY = 1, isSrgb = true) {
  const tex = loader.load(url);
  tex.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  return tex;
}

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
      builder.quad([p1[0], h, p1[2]], [p0[0], h, p0[2]], p3, p2, [-n[0], 0, -n[2]], [0, h, 2], [span, h, 2], [span, top, 2], [0, top, 2], info);
    }
  }
  // Roof
  builder.quad([x0, h, z1], [x1, h, z1], [x1, h, z0], [x0, h, z0], [0, 1, 0], [x0, z1, 1], [x1, z1, 1], [x1, z0, 1], [x0, z0, 1], info);

  if (lowLod) return;

  // Minaret stepped balconies & mosque Pishtaq (iwan crown)
  if (b.landmark === 'minaret') {
    builder.box(b.x, 8.2, b.z, b.w + 0.85, 0.55, b.d + 0.85, 2, info);
    builder.box(b.x, 11.4, b.z, b.w + 0.65, 0.45, b.d + 0.65, 2, info);
    builder.box(b.x, h, b.z, b.w * 0.72, 0.85, b.d * 0.72, 2, info);
    return;
  }
  if (b.landmark === 'mosque-west' || b.landmark === 'mosque-east') {
    const inwardX = b.landmark === 'mosque-west' ? b.x + hx - 0.65 : b.x - hx + 0.65;
    builder.box(inwardX, h, b.z, 1.3, 2.3, 8.4, 2, info);
    builder.box(b.x, h, b.z - hz + 1.1, b.w * 0.88, 1.1, 1.4, 2, info);
    builder.box(b.x, h, b.z + hz - 1.1, b.w * 0.88, 1.1, 1.4, 2, info);
    return;
  }
  if (b.landmark || b.w < 3 || b.d < 3) return;

  // Architectural cornice lip & stone plinth trim to break flat box silhouettes
  builder.box(b.x, 0, b.z, b.w + 0.18, 0.52, b.d + 0.18, 2, info);
  builder.box(b.x, top - 0.16, b.z, b.w + 0.24, 0.22, b.d + 0.24, 2, info);

  // Overhanging upper timber awnings / bazaar shade ledges (y >= 3.0m, clear of player movement)
  const r = hash01(index, 7);
  if (h >= 4.4 && b.w >= 10 && r < 0.65) {
    const side = hash01(index, 13) > 0.5 ? 1 : -1;
    builder.box(b.x, 3.05, b.z + side * (hz + 0.45), Math.min(b.w * 0.65, 8.5), 0.16, 0.9, 5, info);
  }

  // Rooftop Badgir windcatchers / adobe domes on mud-brick quarters; stair penthouses & coolers on modern roofs
  if ((b.fam === 0 || b.fam === 3) && b.w >= 8 && b.d >= 8) {
    if (r < 0.52) {
      // Stepped adobe vault dome
      const dx = b.x + (hash01(index, 5) - 0.5) * 1.4;
      const dz = b.z + (hash01(index, 6) - 0.5) * 1.4;
      builder.box(dx, h, dz, Math.min(4.2, b.w * 0.38), 0.75, Math.min(4.2, b.d * 0.38), 0, info);
      builder.box(dx, h + 0.75, dz, Math.min(2.6, b.w * 0.24), 0.65, Math.min(2.6, b.d * 0.24), 0, info);
    } else {
      // Khorasan Badgir windcatcher tower
      const bx = b.x + (hash01(index, 15) - 0.5) * (b.w * 0.3);
      const bz = b.z + (hash01(index, 16) - 0.5) * (b.d * 0.3);
      builder.box(bx, h, bz, 2.0, 2.1, 1.8, 0, info);
      builder.box(bx, h + 2.1, bz, 2.25, 0.25, 2.05, 2, info);
    }
  } else if (b.w * b.d >= 75 && h >= 5.0) {
    builder.box(b.x + (hash01(index, 17) - 0.5) * (b.w * 0.28), h, b.z + (hash01(index, 18) - 0.5) * (b.d * 0.28), 2.5, 2.1, 2.3, 0, info);
  }

  if (r < 0.78) {
    builder.box(b.x + (hash01(index, 3) - 0.5) * Math.min(2.5, b.w * 0.35), h, b.z + (hash01(index, 4) - 0.5) * Math.min(2.5, b.d * 0.35), 1.1, 0.95, 1.1, 3, info);
  }
  if (r > 0.40 && b.w * b.d >= 64) {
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
    if (kind < .5 && H > 3.2 && !(fam > 3.5 && (H > 12. || seed < 2.))) {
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
  } else if (kind < 4.5) {
    col = vec3(.80, .80, .78);
  } else {
    // Timber / woven bazaar awning stripes
    col = mix(vec3(.38, .25, .15), vec3(.62, .44, .24), step(.5, fract(uv.x * 2.4)));
  }
  diffuseColor.rgb = col;
}`);
  };
  mat.customProgramCacheKey = () => 'qaen-bld-v3';
  return mat;
}

function createRoadMaterial(texLoader = null, assetUrl = null) {
  const map = texLoader && assetUrl ? loadMapTex(texLoader, assetUrl('assets/alcatraz/weathered-road.jpg'), 1, 1, true) : null;
  const normalMap = texLoader && assetUrl ? loadMapTex(texLoader, assetUrl('assets/alcatraz/gravel_concrete_03-normal-512.jpg'), 1, 1, false) : null;
  const mat = new THREE.MeshStandardMaterial({
    color: map ? 0xf5f5fa : 0x55555a,
    ...(map ? { map } : {}),
    ...(normalMap ? { normalMap, normalScale: new THREE.Vector2(0.55, 0.55) } : {}),
    roughness: 0.92,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec4 laneData; attribute vec4 roadCoord;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nlaneData = roadCoord; vWP = (modelMatrix * vec4(position, 1.)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWP; varying vec4 laneData;
float rh(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)))*43758.5453); }
float rn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3. - 2.*f); return mix(mix(rh(i), rh(i + vec2(1, 0)), f.x), mix(rh(i + vec2(0, 1)), rh(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{ vec2 p = vWP.xz; float n = rn(p*.08)*.5 + rn(p*.5)*.3 + rn(p*3.)*.2;
  #ifndef USE_MAP
    diffuseColor.rgb = vec3(.30, .30, .31);
  #endif
  diffuseColor.rgb *= .8 + .4*n;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.44, .41, .37), smoothstep(.62, .8, rn(p*.03 + 9.))*.55);
  // Local lateral distance, chainage, half-width and approach length.
  float lateral = abs(laneData.x);
  float footprint = max(fwidth(laneData.x), .001);
  float alongPixel = max(fwidth(laneData.y), .001);
  float dash = abs(mod(laneData.y + 3., 6.) - 3.);
  float ends = laneData.w - abs(laneData.y);
  float center = (1. - smoothstep(.055,.085+footprint,lateral)) *
                 (1. - smoothstep(1.28,1.35+alongPixel,dash));
  float edge = 1. - smoothstep(.06,.09+footprint,abs(lateral-laneData.z+.48));
  float paint = max(center,edge) * smoothstep(.55,.85,ends) * min(1.,.13/footprint);
  float wear = clamp(.25 + diffuseColor.g * 1.7 + (n-.5)*.65, .12, .86);
  vec3 pigment = mix(vec3(.78,.73,.57),vec3(.86,.53,.10),center);
  diffuseColor.rgb = mix(diffuseColor.rgb, pigment, paint * wear);
}`);
  };
  mat.customProgramCacheKey = () => 'qaen-road-v4';
  return mat;
}

/** Merge non-overlapping street quads & lane dashes into 2 draw calls total. */
function buildRoadMeshes(root, roads, texLoader = null, assetUrl = null) {
  const pos = [], nrm = [], uv = [], lanes = [];
  const pushQuad = ({ x, z, w, d, axis, paint }, y) => {
    const vertical = axis === 'z';
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
    const pts = [[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z1], [x1, y, z0], [x0, y, z0]];
    for (const p of pts) {
      pos.push(p[0], p[1], p[2]);
      nrm.push(0, 1, 0);
      lanes.push(vertical ? p[0]-x : p[2]-z, vertical ? p[2]-z : p[0]-x,
        (vertical ? w : d)/2, paint ? (vertical ? d : w)/2 : 0);
      uv.push(p[0] * 0.14, p[2] * 0.14);
    }
  };
  // Split east-west roads around the central north-south & secondary avenues so no triangles overlap
  const yRoad = finishPlate(0.025, 0.01).top;
  for (const section of roadSections(roads)) pushQuad(section, yRoad);
  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  roadGeo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  roadGeo.setAttribute('roadCoord', new THREE.Float32BufferAttribute(lanes, 4));
  roadGeo.computeBoundingSphere();
  const roadMesh = new THREE.Mesh(roadGeo, createRoadMaterial(texLoader, assetUrl));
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

// A closed timber gate (solid collision), recessed pointed arch and eight-point
// tile rosettes. Paint once at map load; the pair shares one material and draw.
function tilePanelMaterial() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.scale(1, 512 / 384);
  const rect = (x,y,w,h,color) => { ctx.fillStyle = color; ctx.fillRect(x,y,w,h); };
  const glaze = '#126575', lapis = '#123754', ivory = '#ecdcae', brass = '#c39a51';
  rect(0,0,512,384,lapis);
  function star(x,y,r,color) {
    ctx.fillStyle=color;
    ctx.beginPath();
    for (let i=0; i<16; i++) {
      const a = Math.PI*i/8, d = i%2 ? r*.57 : r;
      ctx.lineTo(x+Math.cos(a)*d,y+Math.sin(a)*d);
    }
    ctx.closePath(); ctx.fill();
  }
  for (let y=0;y<=384;y+=32) for (let x=0;x<=512;x+=32) {
    star(x,y,17,'#368c93'); star(x,y,14,glaze); star(x,y,6,ivory);
    star(x+16,y+16,8,brass); star(x+16,y+16,6,lapis);
  }
  for (const [offset,width,color] of [[0,9,glaze],[9,3,ivory],[13,8,lapis],[22,2,brass],[52,3,ivory]]) {
    rect(offset,offset,512-2*offset,width,color);
    for (const x of [offset,512-offset-width]) rect(x,offset,width,384-offset,color);
  }
  function arch(r,top,color) {
    ctx.beginPath(); ctx.moveTo(256-r,384); ctx.lineTo(256-r,223);
    ctx.bezierCurveTo(256-r,157,256-r*.55,top+35,256,top);
    ctx.bezierCurveTo(256+r*.55,top+35,256+r,157,256+r,223);
    ctx.lineTo(256+r,384); ctx.closePath(); ctx.fillStyle=color; ctx.fill();
  }
  arch(170,56,ivory); arch(164,63,lapis); arch(151,76,glaze); arch(146,82,brass);
  arch(142,87,'#443831'); arch(131,98,'#282729'); arch(118,112,'#181d20');
  star(256,177,38,brass); star(256,177,34,glaze); star(256,177,15,ivory);
  rect(149,223,214,161,'#100e0c');
  for(let i=0;i<14;i++) {
    const x=152+i*15;
    rect(x,228,14,156,i%3 ? '#69432d' : '#603921');
    rect(x,228,1,156,'#975f3c');
    for(const y of [243,281,356]) {
      rect(x,y,15,7,'#241e19'); rect(x+6,y+2,3,3,brass);
    }
  }
  rect(254,228,4,156,'#201716');
  for(const x of [238,274]) {
    ctx.beginPath(); ctx.arc(x,305,6,0,Math.PI*2); ctx.strokeStyle=brass; ctx.lineWidth=3; ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map: tex, roughness: .52 });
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

export function buildQayen(scene, options = {}) {
  const { pbr = FLAT_PBR, tier = 'medium', assetUrl } = options;
  const H = QAYEN_HALF;
  const layout = qayenLayout();
  const colliders = qayenColliders(layout);
  const root = new THREE.Group();
  root.name = 'qayen';
  root.userData.batchable = true;
  scene.add(root);

  const texLoader = assetUrl ? new THREE.TextureLoader() : null;
  const makeTexMat = (baseMat, colorHex, texPair, rx = 1, ry = 1, opts = {}) => {
    if (texLoader && assetUrl && texPair) {
      const map = loadMapTex(texLoader, assetUrl(texPair.diff), rx, ry, true);
      const normalMap = texPair.norm ? loadMapTex(texLoader, assetUrl(texPair.norm), rx, ry, false) : null;
      return {
        color: colorHex, isTint: true,
        material: new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map,
          ...(normalMap ? { normalMap, normalScale: new THREE.Vector2(0.7, 0.7) } : {}),
          roughness: opts.roughness ?? 0.9,
          metalness: opts.metalness ?? 0.03,
        }),
      };
    }
    return tint(baseMat, colorHex);
  };

  const concrete = pbr.material('concrete');
  const plaster = pbr.material('plaster');
  const planks = pbr.material('planks', { metres: 1.25 });
  const patina = createPatinaBank();
  const M = {
    earth: makeTexMat(plaster, 0xd8c8ae, { diff: 'assets/alcatraz/aerial_beach_01.jpg', norm: 'assets/alcatraz/gravel_concrete_03-normal-512.jpg' }, 36, 36, { roughness: 0.96 }),
    plaza: makeTexMat(concrete, 0xe8deca, { diff: 'assets/alcatraz/gravel_concrete_03.jpg', norm: 'assets/alcatraz/gravel_concrete_03-normal-512.jpg' }, 8, 8, { roughness: 0.88 }),
    qanatBed: makeTexMat(concrete, 0x998e7f, { diff: 'assets/alcatraz/rock_boulder_dry.jpg', norm: 'assets/alcatraz/gravel_concrete_03-normal-512.jpg' }, 24, 1, { roughness: 0.92 }),
    qanatCurb: makeTexMat(concrete, 0xd4cfc4, { diff: 'assets/alcatraz/concrete_wall_008.jpg', norm: 'assets/alcatraz/concrete_wall_008-normal-512.jpg' }, 22, 1, { roughness: 0.85 }),
    jersey: makeTexMat(concrete, 0xd2cec0, { diff: 'assets/alcatraz/concrete_wall_008.jpg', norm: 'assets/alcatraz/concrete_wall_008-normal-512.jpg' }, 1, 1, { roughness: 0.86 }),
    mudWall: makeTexMat(plaster, 0xd9b892, { diff: 'assets/alcatraz/peeling_painted_wall-muted.jpg', norm: 'assets/alcatraz/white_bricks-normal-512.jpg' }, 6, 2, { roughness: 0.92 }),
    crate: makeTexMat(planks, 0xd8bc90, { diff: 'assets/alcatraz/old_wood_floor.jpg', norm: 'assets/alcatraz/concrete_wall_008-normal-512.jpg' }, 1, 1, { roughness: 0.82 }),
    wellStone: makeTexMat(concrete, 0xbab0a2, { diff: 'assets/alcatraz/rock_boulder_dry.jpg', norm: 'assets/alcatraz/concrete_wall_008-normal-512.jpg' }, 2, 1, { roughness: 0.9 }),
    wood: makeTexMat(planks, 0x9c7853, { diff: 'assets/alcatraz/old_wood_floor.jpg', norm: 'assets/alcatraz/concrete_wall_008-normal-512.jpg' }, 1, 1, { roughness: 0.84 }),
    turq: new THREE.MeshStandardMaterial({ color: 0x2299b0, roughness: 0.32, metalness: 0.1 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xd9b04a, roughness: 0.35, metalness: 0.4 }),
    fuelSign: new THREE.MeshStandardMaterial({ color: 0xc93b2b, roughness: 0.5 }),
    canopyLamp: new THREE.MeshStandardMaterial({ color: 0xfff1cc, emissive: 0xffd788, emissiveIntensity: 1.35, roughness: 0.35 }),
    trunk: texLoader && assetUrl
      ? new THREE.MeshStandardMaterial({
        color: 0x7a5b3e,
        map: loadMapTex(texLoader, assetUrl('assets/alcatraz/old_wood_floor.jpg'), 1, 2, true),
        normalMap: loadMapTex(texLoader, assetUrl('assets/alcatraz/concrete_wall_008-normal-512.jpg'), 1, 2, false),
        roughness: 0.95,
      })
      : new THREE.MeshStandardMaterial({ color: 0x5c412c, roughness: 1 }),
    leaves: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }),
  };

  // ---------- Ground + Mosque Plaza + Dry Qanat Channel ----------
  const groundMat = M.earth.material.clone(); groundMat.color.setHex(M.earth.color);
  patina.apply(groundMat, { mode: 'stone', strength: 0.34 });
  patina.apply(M.plaza.material, { mode: 'stone', strength: 0.44 });
  patina.apply(M.qanatCurb.material, { mode: 'stone', strength: 0.52 });
  patina.apply(M.mudWall.material, { mode: 'stone', strength: 0.45 });
  patina.apply(M.wellStone.material, { mode: 'stone', strength: 0.48 });
  const groundGeo = new THREE.PlaneGeometry(540, 540, 56, 56);
  groundGeo.rotateX(-Math.PI / 2);
  {
    const gPos = groundGeo.attributes.position;
    const gCol = new Float32Array(gPos.count * 3);
    for (let i = 0; i < gPos.count; i++) {
      const gx = gPos.getX(i);
      const gz = gPos.getZ(i);
      const edge = Math.max(Math.abs(gx), Math.abs(gz)) - 122;
      let y = 0;
      if (edge > 0) {
        const t = Math.min(1, edge / 140);
        const dune = Math.sin(gx * 0.045 + gz * 0.03) * 2.8 + Math.cos(gz * 0.055 - gx * 0.025) * 2.2;
        y = Math.max(0, t * t * 14.5 + dune * Math.min(1, edge / 30));
      }
      gPos.setY(i, y);
      const shade = edge > 0 ? Math.min(1.08, 0.94 + y * 0.012) : 1.0;
      gCol[i * 3] = 1.0 * shade;
      gCol[i * 3 + 1] = 0.96 * shade;
      gCol[i * 3 + 2] = 0.90 * shade;
    }
    groundGeo.setAttribute('color', new THREE.BufferAttribute(gCol, 3));
    groundGeo.computeVertexNormals();
  }
  groundMat.vertexColors = true;
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.receiveShadow = true;
  root.add(ground);

  const groundBatch = new BoxBatch();
  const batch = new BoxBatch();
  // Fortified Khorasan mud-brick ramparts with exterior bastions & arched boulevard gates
  const wallT = 1.2, wallH = 4.6;
  batch.add(M.mudWall, 0, wallH / 2, -H, H * 2 + wallT, wallH, wallT);
  batch.add(M.mudWall, 0, wallH / 2, H, H * 2 + wallT, wallH, wallT);
  batch.add(M.mudWall, -H, wallH / 2, 0, wallT, wallH, H * 2);
  batch.add(M.mudWall, H, wallH / 2, 0, wallT, wallH, H * 2);
  // Exterior bastion buttresses (outside playable [-119.4, 119.4]) + 4 boulevard gatehouses
  for (let p = -104; p <= 104; p += 26) {
    if (Math.abs(p) < 12) continue;
    batch.add(M.mudWall, p, 3.0, -H - 0.85, 2.8, 6.0, 1.4);
    batch.add(M.mudWall, p, 3.0, H + 0.85, 2.8, 6.0, 1.4);
    batch.add(M.mudWall, -H - 0.85, 3.0, p, 1.4, 6.0, 2.8);
    batch.add(M.mudWall, H + 0.85, 3.0, p, 1.4, 6.0, 2.8);
  }
  // 4 Monumental city gates framing the central avenues (overhead arch lintel y = 4.8..6.8m)
  for (const s of [-1, 1]) {
    const gz = s * (H - 0.8);
    batch.add(M.mudWall, -8.8, 3.5, gz, 2.2, 7.0, 2.4);
    batch.add(M.mudWall, 8.8, 3.5, gz, 2.2, 7.0, 2.4);
    batch.add(M.mudWall, 0, 5.9, gz, 19.8, 2.2, 2.4);
    batch.add(M.turq, 0, 6.1, gz - s * 1.22, 11.0, 0.9, 0.14);
    const gx = s * (H - 0.8);
    batch.add(M.mudWall, gx, 3.5, -8.8, 2.4, 7.0, 2.2);
    batch.add(M.mudWall, gx, 3.5, 8.8, 2.4, 7.0, 2.2);
    batch.add(M.mudWall, gx, 5.9, 0, 2.4, 2.2, 19.8);
    batch.add(M.turq, gx - s * 1.22, 6.1, 0, 0.14, 0.9, 11.0);
  }

  // Central Mosque paved stone square (lifted 1 mm above earth, below asphalt)
  const plazaPlate = finishPlate(0.014, 0.01);
  groundBatch.add(M.plaza, 0, plazaPlate.centerY, 0, 48, 0.01, 48);

  // Dry Qanat channel bed along z = 72 + stone bridge parapets at Saadi & Bozorgmehr avenues
  const qPlate = finishPlate(0.018, 0.012);
  groundBatch.add(M.qanatBed, 0, qPlate.centerY, 72, 228, 0.012, 5.4);
  const cPlate = finishPlate(0.03, 0.015);
  groundBatch.add(M.qanatCurb, 0, cPlate.centerY, 69.1, 228, 0.015, 0.45);
  groundBatch.add(M.qanatCurb, 0, cPlate.centerY, 74.9, 228, 0.015, 0.45);
  for (const bx of [-57, 0, 57]) {
    const hw = bx === 0 ? 7.2 : 5.2;
    batch.add(M.qanatCurb, bx - hw, 0.48, 72, 0.45, 0.96, 6.2);
    batch.add(M.qanatCurb, bx + hw, 0.48, 72, 0.45, 0.96, 6.2);
  }

  // Roads (merged into 2 meshes)
  buildRoadMeshes(root, layout.roads, texLoader, assetUrl);

  // ---------- Chunked Building Meshes (3×3 LOD chunks, 80×80 m) ----------
  const bldMat = createBuildingMaterial();
  if (texLoader && assetUrl) {
    bldMat.normalMap = loadMapTex(texLoader, assetUrl('assets/alcatraz/white_bricks-normal-512.jpg'), 0.25, 0.25, false);
    bldMat.normalScale = new THREE.Vector2(0.55, 0.55);
  }
  patina.apply(bldMat, { mode: 'stone', strength: 0.38 });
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
  batch.add(tileMat, -13.95, 3, 0, 0.14, 6, 8);
  batch.add(tileMat, 13.95, 3, 0, 0.14, 6, 8);
  batch.add(M.gold, -15, 14.3, -10.5, 1.4, 1.6, 1.4);
  batch.add(M.gold, -15, 14.3, 10.5, 1.4, 1.6, 1.4);
  for (const side of [-1,1]) {
    for (const z of [-4.2,4.2]) {
      batch.add(M.mudWall, side*13.91, 3.06, z, .32, 6.12, .38);
    }
    batch.add(M.mudWall, side*13.91, 6.1, 0, .36, .2, 8.8);
    for (const h of [3.2,7.96,11.18,13.2]) {
      batch.add(M.turq, -15, h, side*10.5, 2.47, .29, 2.47);
    }
  }
  // Mosque turquoise dome + minaret finial tips (1 draw for dome, gold spires in batch)
  // Taper above the crown instead of protruding through the front wall.
  const profile = [[2.5,0],[2.5,1.9],[2.68,2],[2.68,2.18],[2.58,2.26],
    [2.5,2.6],[2.24,3.05],[1.85,3.5],[1.35,3.87],[.7,4.2],[0,4.5]];
  const dome = new THREE.Mesh(new THREE.LatheGeometry(profile.map(([r,y]) => new THREE.Vector2(r,y)), 24), M.turq);
  dome.position.set(-17, 6.8, 0);
  dome.castShadow = true;
  dome.receiveShadow = true;
  root.add(dome);
  batch.add(M.gold, -17, 11.55, 0, 0.18, 0.9, 0.18);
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
  const jerseyFallbackBatch = new BoxBatch();
  const crateFallbackBatch = new BoxBatch();
  const carCovers = [];
  const carFallbackBatch = new BoxBatch();
  const carPaint = new THREE.MeshStandardMaterial({color:0x747168,roughness:.94});
  const jerseyCovers = [];
  const crateCovers = [];
  for (const c of layout.covers) {
    if (c.kind === 'car') {
      carCovers.push(c);
      carFallbackBatch.add(carPaint, c.x, c.h/2, c.z, c.w, c.h, c.d);
    } else if (c.kind === 'jersey') {
      jerseyFallbackBatch.add(M.jersey, c.x, c.h / 2, c.z, c.w, c.h, c.d);
      jerseyCovers.push(c);
    } else if (c.kind === 'crate') {
      crateFallbackBatch.add(M.crate, c.x, c.h / 2, c.z, c.w, c.h, c.d);
      crateCovers.push(c);
    } else {
      const mat = c.kind === 'lowwall' ? M.mudWall : M.wellStone;
      batch.add(mat, c.x, c.h / 2, c.z, c.w, c.h, c.d);
      if (c.kind === 'well') {
        batch.add(M.wood, c.x, c.h + 0.12, c.z, c.w * 0.85, 0.12, 0.22);
      }
    }
  }
  groundBatch.build(root, { castShadow: false, receiveShadow: true });
  batch.build(root, { castShadow: true, receiveShadow: true });
  const carProxies = carFallbackBatch.build(root);
  const jerseyFallbackGroup = new THREE.Group();
  jerseyFallbackBatch.build(jerseyFallbackGroup, { castShadow: true, receiveShadow: true });
  root.add(jerseyFallbackGroup);
  const crateFallbackGroup = new THREE.Group();
  crateFallbackBatch.build(crateFallbackGroup, { castShadow: true, receiveShadow: true });
  root.add(crateFallbackGroup);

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
    ...layout.covers.map(c => ({ ...c, reach: .12, pad: c.kind === "car" ? 1.8 : .85, lift: finishPlate(.025,.01).top + .005 })),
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

  const propsGroup = new THREE.Group();
  propsGroup.name = 'qayen-real-props';
  propsGroup.userData.noBatch = true;
  root.add(propsGroup);

  const propUpdates = [];
  let propRadius = tier === 'low' ? 26 : tier === 'high' ? 65 : 42;
  const assetStats = { glbsLoaded: 0 };
  const realAssetsPromise = (async () => {
    if (!assetUrl) return;
    const loader = createGltfLoader();
    const loadGlb = (rel) => loader.loadAsync(assetUrl(rel)).then((g) => {

      const s = g.scene || g.scenes?.[0];
      if (!s) return null;
      // Poly Haven packages pristine and rusted variants side by side.
      // Keep one full-sized object rather than squeezing both into one slot.
      if (/exterior_aircon_unit|metal_trash_can/.test(rel)) {
        for (const child of [...s.children]) if (child.name.includes('_rust')) s.remove(child);
      }
      assetStats.glbsLoaded += 1;
      s.traverse((o) => {
        if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
      });
      return s;
    }).catch(() => null);

    const [
      barrierGlb, crateGlb, airconGlb, carGlb,
      waterTowerGlb, tankGlb, propaneGlb, utilGlb, trashGlb,
    ] = await Promise.all([
      loadGlb('third-party/polyhaven/concrete_road_barrier.glb'),
      loadGlb('third-party/sketchfab/wooden-boxes.glb'),
      loadGlb('third-party/polyhaven/exterior_aircon_unit.glb'),
      loadGlb('third-party/polyhaven/covered_car.glb'),
      loadGlb('third-party/kenney-city-industrial/water-tower.glb'),
      loadGlb('third-party/kenney-city-industrial/detail-tank-large.glb'),
      loadGlb('third-party/polyhaven/propane_tank.glb'),
      loadGlb('third-party/polyhaven/utility_box_02.glb'),
      loadGlb('third-party/polyhaven/metal_trash_can.glb'),
    ]);

    // Cache dimensions once per model, then batch all its placements.
    const batches = new Map();
    function place(model, x, y, z, w, h, d, rotY) {
      if (!batches.has(model)) batches.set(model, []);
      batches.get(model).push({x, y, z, rotY, dimensions: [w, h, d]});
    }
    if (barrierGlb && jerseyCovers.length) {
      for (const c of jerseyCovers) {
        const rot = c.w >= c.d ? 0 : Math.PI / 2;
        const w = Math.max(c.w, c.d), d = Math.min(c.w, c.d);
        place(barrierGlb, c.x, 0, c.z, w, c.h, d, rot);
      }
    }
    if (crateGlb && crateCovers.length) {
      for (const c of crateCovers) {
        const rot = c.x < 0 ? Math.PI : 0; // preserve collider footprint
        place(crateGlb, c.x, 0, c.z, c.w, c.h, c.d, rot);
      }
    }
    if (airconGlb) {
      for (let i = 0; i < layout.buildings.length; i++) {
        const b = layout.buildings[i];
        if (b.landmark || b.tower || b.w < 4 || b.d < 4) continue;
        if (hash01(i, 19) > 0.55) continue;
        const rx = b.x + (hash01(i, 13) - 0.5) * Math.min(3.0, b.w * 0.3);
        const rz = b.z + (hash01(i, 17) - 0.5) * Math.min(3.0, b.d * 0.3);
        place(airconGlb, rx, b.h, rz, 1.0, 0.85, 0.65, hash01(i, 23) * Math.PI * 2);
      }
    }
    if (carGlb) {
      for (const c of carCovers) place(carGlb, c.x, 0, c.z, 2, c.h, 4.3, c.rotY);
    }
    if (waterTowerGlb) {
      place(waterTowerGlb, 102, 0, -48, 5.2, 11.5, 5.2, 0.4);
    }
    if (tankGlb) {
      place(tankGlb, 101, 0, -40, 2.2, 2.4, 2.2, 0);
      place(tankGlb, 97, 0, -40, 2.2, 2.4, 2.2, 0.8);
    }
    if (propaneGlb) {
      const spots = [[81, 0, -23, 0.2], [81, 0, -33, 1.1], [34, 0, 58, 0.6], [-34, 0, -58, 2.2]];
      for (const [px, py, pz, ry] of spots) {
        place(propaneGlb, px, py, pz, 0.65, 1.25, 0.65, ry);
      }
    }
    if (utilGlb) {
      const boxes = [[19, 0, -18, 0], [-21, 0, 21, Math.PI], [64, 0, -20, Math.PI * 0.5], [-64, 0, 18, -Math.PI * 0.5]];
      for (const [ux, uy, uz, ry] of boxes) {
        place(utilGlb, ux, uy, uz, 0.9, 1.35, 0.55, ry);
      }
    }
    if (trashGlb) {
      const cans = [[12, 0, 22, 0], [-12, 0, -22, 0.9], [48, 0, -6, 1.7], [-48, 0, 6, 2.4]];
      for (const [tx, ty, tz, ry] of cans) {
        place(trashGlb, tx, ty, tz, 0.55, 0.85, 0.55, ry);
      }
    }
    for (const [model, placements] of batches) {
      const instantiate = model === carGlb || model === trashGlb ? instanceAtlasModel : instanceModel;
      const meshes = instantiate(propsGroup, model, placements, {name: 'qayen-prop'});
      if (!meshes.length) continue;
      if (model === waterTowerGlb || model === tankGlb) continue;
      const proxies = model === barrierGlb ? jerseyFallbackGroup.children
        : model === crateGlb ? crateFallbackGroup.children : model === carGlb ? carProxies : [];
      const updateProps = distanceBatch(placements, meshes, proxies);
      updateProps(0, 0, propRadius);
      propUpdates.push(updateProps);
    }
  })();

  const setTier = (nextTier) => {
    const high = nextTier === 'high';
    propRadius = nextTier === 'low' ? 26 : high ? 65 : 42;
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
    for (const refresh of propUpdates) refresh(px, pz, propRadius);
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
    stats: { buildings: layout.buildings.length, buildingTris, chunks: chunks.length, assets: assetStats },
    canopyWind,
    landmarkShadows,
    patina,
    setTier,
    ready: Promise.all([pbr.ready, realAssetsPromise]),
    update,
  };
}
