import { distanceBatch } from './PropDistance.js';
import * as THREE from 'three';
import { mergeGeometries, deinterleaveGeometry } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createPickups } from '../world/World.js';
import { createGltfLoader } from '../core/GltfLoader.js';
import { createPatinaBank } from '../render/PatinaShader.js';
import {
  ALCATRAZ_TERRAIN_MX,
  ALCATRAZ_TERRAIN_MZ,
  ALCATRAZ_X0,
  ALCATRAZ_X1,
  ALCATRAZ_Z0,
  ALCATRAZ_Z1,
  getAlcatrazHeights,
  getAlcatrazBeach,
} from './AlcatrazTerrainData.js';
import {
  ALCATRAZ_HALF,
  ALCATRAZ_Y_OFFSET,
  ALCATRAZ_WATER_Y,
  ALCATRAZ_POIS,
  FLAG_SPOTS,
  alcatrazLayout,
  alcatrazColliders,
  alcatrazZoneAt,
  alcatrazHeightAt,
} from './AlcatrazLayout.js';

// Alcatraz Island (آلکاتراز) — 400 × 400 m multi-elevation coastal prison fortress.
// Adapted from the standalone modular Alcatraz build with ROF terrain heightfield
// collision, Meshopt GLB props, per-module geometry batching, and dynamic shadows.

const SUN_POS = [-120, 200, 100];
const SHADOW_HALF = 110;

const TEXTURE_FILES = {
  grass: 'leafy_grass-cool.jpg',
  rock: 'rock_boulder_dry.jpg',
  floor: 'gravel_concrete_03.jpg',
  roofConcrete: 'concrete_wall_008.jpg',
  sand: 'aerial_beach_01.jpg',
  wall: 'white_bricks-muted.jpg',
  wall2: 'factory_brick-muted.jpg',
  road: 'weathered-road.jpg',
  warden: 'peeling_painted_wall-muted.jpg',
  redroof: 'clay_roof_tiles_02.jpg',
  wood: 'old_wood_floor.jpg',
  rust: 'rusty_metal_05.jpg',
  water: 'water-generated.jpg',
  terrainMobile: 'terrain-baked-mobile.jpg',
  normalBrick: 'white_bricks-normal-512.jpg',
  normalFactory: 'factory_brick-normal-512.jpg',
  normalConcrete: 'concrete_wall_008-normal-512.jpg',
  normalFloor: 'gravel_concrete_03-normal-512.jpg',
  normalGrass: 'leafy_grass-normal-512.jpg',
};

function rawHeight(x, z) {
  return alcatrazHeightAt(x, z) - ALCATRAZ_Y_OFFSET;
}

function seed(n) {
  const a = Math.sin(n * 63.31 + 15.7) * 43285.924;
  return a - Math.floor(a);
}

function batchGroup(g) {
  const submodules = g.children.filter((o) => o.isGroup && o.userData.module);
  for (const child of submodules) batchGroup(child);
  const sets = new Map();
  g.updateMatrixWorld(true);
  const inv = g.matrixWorld.clone().invert();
  const tmpMat = new THREE.Matrix4();
  function collect(o) {
    if (o !== g && o.isGroup && o.userData.module) return;
    if (o.isMesh && !Array.isArray(o.material)) {
      const a = o.geometry.clone();
      deinterleaveGeometry(a);
      tmpMat.multiplyMatrices(inv, o.matrixWorld);
      a.applyMatrix4(tmpMat);
      const sig = Object.entries(a.attributes)
        .sort(([x], [y]) => x.localeCompare(y))
        .map(([name, attr]) => `${name}:${attr.itemSize}:${attr.array.constructor.name}:${attr.normalized}`)
        .join('|');
      const key = `${o.material.uuid}|${a.index ? 'indexed' : 'plain'}|${sig}`;
      if (!sets.has(key)) sets.set(key, { material: o.material, geometries: [] });
      sets.get(key).geometries.push(a);
    }
    for (const c of o.children) collect(c);
  }
  collect(g);
  for (const c of [...g.children]) {
    if (!submodules.includes(c)) g.remove(c);
  }
  for (const { material, geometries: arr } of sets.values()) {
    const geo = mergeGeometries(arr, false);
    if (geo) {
      g.add(new THREE.Mesh(geo, material));
      for (const a of arr) a.dispose();
    } else {
      for (const part of arr) g.add(new THREE.Mesh(part, material));
    }
  }
}

export function buildAlcatraz(scene, { assetUrl, tier = 'medium' } = {}) {
  const layout = alcatrazLayout();
  const colliders = alcatrazColliders(layout);

  const root = new THREE.Group();
  root.name = 'alcatraz_root';
  scene.add(root);

  const landRoot = new THREE.Group();
  landRoot.name = 'alcatraz_land_root';
  landRoot.position.y = ALCATRAZ_Y_OFFSET;
  root.add(landRoot);

  const groups = {};
  const section = (id, parent = landRoot) => {
    const g = new THREE.Group();
    g.name = id;
    parent.add(g);
    groups[id] = g;
    return g;
  };

  const land = section('terrain');
  const roads = section('roads');
  const prison = section('cellhouse');
  const roof = section('cellhouse_roof');
  const cellBasement = section('cellhouse_basement');
  const yard = section('recreation_yard');
  const model = section('model_industries');
  const newind = section('new_industries');
  const power = section('powerhouse');
  const officers = section('officers_club');
  const dock = section('docks');
  const warden = section('wardens_house');
  const lighthouse = section('lighthouse');
  const tower = section('water_tower');
  const parade = section('parade_grounds');
  const ruins = section('ruins');
  const shipwreck = section('shipwreck');
  const nature = section('vegetation');
  const props = section('details');
  const water = section('water', root);

  // Texture loader helper (skipped cleanly in headless Node unit tests without assetUrl)
  const pendingTextures = [];
  const imageSources = new Map();
  const textureLoader = assetUrl ? new THREE.TextureLoader() : null;

  function textureSource(key) {
    if (!textureLoader) return null;
    if (!imageSources.has(key)) {
      const url = assetUrl(`assets/alcatraz/${TEXTURE_FILES[key]}`);
      let tex;
      const ready = new Promise((resolve) => {
        tex = textureLoader.load(url, resolve, undefined, resolve);
      });
      imageSources.set(key, tex);
      pendingTextures.push(ready);
    }
    return imageSources.get(key);
  }

  function makeTex(key, rx = 1, ry = 1) {
    const src = textureSource(key);
    if (!src) return null;
    const t = src.clone();
    t.colorSpace = THREE.SRGBColorSpace;
    if (key === 'terrainMobile') t.flipY = false;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rx, ry);
    t.anisotropy = tier === 'high' ? 4 : 2;
    t.needsUpdate = true;
    return t;
  }

  function makeNormalTex(key, rx = 1, ry = 1, flipY = true) {
    if (tier === 'low') return null;
    const src = textureSource(key);
    if (!src) return null;
    const t = src.clone();
    t.colorSpace = THREE.NoColorSpace;
    t.flipY = flipY;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rx, ry);
    t.anisotropy = tier === 'high' ? 4 : 2;
    t.needsUpdate = true;
    return t;
  }

  const M = {
    land: new THREE.MeshStandardMaterial({
      map: makeTex('terrainMobile', 1, 1),
      normalMap: makeNormalTex('normalGrass', 23, 12, false),
      normalScale: new THREE.Vector2(0.28, 0.28),
      color: 0xb8c2b0,
      vertexColors: true,
      roughness: 1,
    }),
    wall: new THREE.MeshStandardMaterial({
      map: makeTex('wall', 2, 1),
      normalMap: makeNormalTex('normalBrick', 2, 1),
      normalScale: new THREE.Vector2(0.55, 0.55),
      color: 0xc5c3b6,
      roughness: 1,
    }),
    wallDark: new THREE.MeshStandardMaterial({
      map: makeTex('wall2', 1, 1),
      normalMap: makeNormalTex('normalFactory', 1, 1),
      normalScale: new THREE.Vector2(0.55, 0.55),
      color: 0xc2cbc2,
      roughness: 1,
    }),
    plaster: new THREE.MeshStandardMaterial({ map: makeTex('warden', 1, 1), color: 0xb8c1bb, roughness: 1 }),
    floor: new THREE.MeshStandardMaterial({
      map: makeTex('floor', 4, 2),
      normalMap: makeNormalTex('normalFloor', 4, 2),
      normalScale: new THREE.Vector2(0.4, 0.4),
      color: 0xb4b2a8,
      roughness: 1,
    }),
    road: new THREE.MeshStandardMaterial({
      map: makeTex('road', 2, 1),
      normalMap: makeNormalTex('normalFloor', 2, 1),
      normalScale: new THREE.Vector2(0.3, 0.3),
      color: 0xe7e5df,
      roughness: 1,
      side: THREE.DoubleSide,
    }),
    quay: new THREE.MeshStandardMaterial({
      map: makeTex('road', 2, 1),
      normalMap: makeNormalTex('normalFloor', 2, 1),
      normalScale: new THREE.Vector2(0.32, 0.32),
      color: 0xb5bbb2,
      roughness: 1,
    }),
    metal: new THREE.MeshStandardMaterial({ color: 0x424e4e, metalness: 0.55, roughness: 0.62 }),
    tank: new THREE.MeshStandardMaterial({ color: 0x929d96, metalness: 0.28, roughness: 0.82 }),
    lighthouseStone: new THREE.MeshStandardMaterial({
      map: makeTex('roofConcrete', 2, 4),
      normalMap: makeNormalTex('normalConcrete', 2, 4),
      normalScale: new THREE.Vector2(0.5, 0.5),
      color: 0xbcc3bb,
      roughness: 1,
    }),
    black: new THREE.MeshStandardMaterial({ color: 0x252f30, roughness: 0.8 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x526869, metalness: 0.25, roughness: 0.45 }),
    trim: new THREE.MeshStandardMaterial({ color: 0x818b82, roughness: 1 }),
    roof: new THREE.MeshStandardMaterial({ map: makeTex('floor', 3, 2), color: 0xc1c8bc, roughness: 1 }),
    cellroof: new THREE.MeshStandardMaterial({
      map: makeTex('roofConcrete', 1, 1),
      normalMap: makeNormalTex('normalConcrete', 1, 1),
      normalScale: new THREE.Vector2(0.5, 0.5),
      color: 0xadb5aa,
      roughness: 1,
    }),
    prisonRoof: new THREE.MeshStandardMaterial({
      map: makeTex('roofConcrete', 1, 1),
      normalMap: makeNormalTex('normalConcrete', 1, 1),
      normalScale: new THREE.Vector2(0.45, 0.45),
      color: 0x929b94,
      roughness: 1,
    }),
    rust: new THREE.MeshStandardMaterial({ map: makeTex('rust', 1, 1), color: 0xa7aaa5, metalness: 0.3, roughness: 0.9 }),
    wood: new THREE.MeshStandardMaterial({ map: makeTex('wood', 1, 1), color: 0xc4b8a8, roughness: 1 }),
    grass2: new THREE.MeshStandardMaterial({ color: 0x6d8056, roughness: 1 }),
    redroof: new THREE.MeshStandardMaterial({ map: makeTex('redroof', 6, 4), color: 0x9a8c80, roughness: 1 }),
    light: new THREE.MeshStandardMaterial({ color: 0xffedbb, emissive: 0xffd79b, emissiveIntensity: 1.15 }),
    yellow: new THREE.MeshStandardMaterial({ color: 0xb5a26e, roughness: 1 }),
  };

  const patina = createPatinaBank();
  patina.apply(M.wall, { mode: 'stone', strength: 0.50 });
  patina.apply(M.wallDark, { mode: 'stone', strength: 0.56 });
  patina.apply(M.floor, { mode: 'stone', strength: 0.45, wetFloor: true });
  patina.apply(M.quay, { mode: 'stone', strength: 0.58, wetFloor: true });
  patina.apply(M.lighthouseStone, { mode: 'stone', strength: 0.46 });
  patina.apply(M.cellroof, { mode: 'stone', strength: 0.50, wetFloor: true });
  patina.apply(M.prisonRoof, { mode: 'stone', strength: 0.50, wetFloor: true });
  patina.apply(M.metal, { mode: 'metal', strength: 0.65 });
  patina.apply(M.tank, { mode: 'metal', strength: 0.58 });
  patina.apply(M.rust, { mode: 'metal', strength: 0.65 });

  // Water plane at y = ALCATRAZ_WATER_Y (0.0 m)
  const waterMap = makeTex('water', 18, 18);
  const seaMat = new THREE.MeshStandardMaterial({
    map: waterMap,
    color: 0x7ea6b0,
    roughness: 0.30,
    metalness: 0.18,
  });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(1800, 1800), seaMat);
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = ALCATRAZ_WATER_Y;
  water.add(sea);

  // Thin grilles use two intersecting strips so the silhouette survives side views.
  const grille = M.metal.clone();
  grille.side = THREE.DoubleSide;
  patina.apply(grille, { mode:'metal', strength:0.65 });
  // Geometry helpers
  function box(g, x, y, z, w, h, d, m, rot = 0) {
    let geo;
    if (m === M.metal && tier !== 'high' && d <= .08 && (w <= .08 || h <= .08)) {
      const front = new THREE.PlaneGeometry(w,h);
      const cross = w <= .08 ? new THREE.PlaneGeometry(d,h).rotateY(Math.PI/2)
        : new THREE.PlaneGeometry(w,d).rotateX(Math.PI/2);
      geo = mergeGeometries([front,cross]);
      m = grille;
    } else {
      geo = new THREE.BoxGeometry(w, h, d);
      // Vertical metal window bars terminate inside the frame. Keep their
      // four lit sides on high, but skip buried top and bottom triangles.
      if (m === M.metal && w <= .08 && d <= .08 && h > 1.2) {
        const index = geo.index.array;
        geo.setIndex([...index.slice(0, 12), ...index.slice(24)]);
        geo.clearGroups();
      }
    }
    const p = geo.attributes.position;
    const n = geo.attributes.normal;
    const uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const px = p.getX(i) + x;
      const py = p.getY(i) + y;
      const pz = p.getZ(i) + z;
      const nx = Math.abs(n.getX(i));
      const ny = Math.abs(n.getY(i));
      if (nx > 0.5) uv.setXY(i, pz * 0.3, py * 0.3);
      else if (ny > 0.5) uv.setXY(i, px * 0.3, pz * 0.3);
      else uv.setXY(i, px * 0.3, py * 0.3);
    }
    uv.needsUpdate = true;
    const b = new THREE.Mesh(geo, m);
    b.position.set(x, y, z);
    b.rotation.y = rot;
    g.add(b);
    return b;
  }

  function cyl(g, x, y, z, a, b, h, m, n = 10) {
    const segments = tier === 'low' && Math.max(a, b) < .5 ? Math.min(n, 6) : n;
    const o = new THREE.Mesh(new THREE.CylinderGeometry(a, b, h, segments), m);
    o.position.set(x, y, z);
    g.add(o);
    return o;
  }

  function beam(g, a, b, width, m) {
    const v1 = new THREE.Vector3(...a);
    const v2 = new THREE.Vector3(...b);
    const dir = v2.clone().sub(v1);
    const o = new THREE.Mesh(new THREE.BoxGeometry(width, dir.length(), width), m);
    o.position.copy(v1.add(v2).multiplyScalar(0.5));
    o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    g.add(o);
    return o;
  }

  function ground(g, x, y, z, w, d, m = M.floor) {
    return box(g, x, y - 0.16, z, w, 0.32, d, m);
  }

  function gable(g, x, z, w, d, y, peak, mat) {
    const v = new Float32Array([
      -w / 2, 0, -d / 2, w / 2, 0, -d / 2, 0, peak, -d / 2,
      -w / 2, 0, d / 2, w / 2, 0, d / 2, 0, peak, d / 2,
    ]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(v, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.5, 0, 0, 1, 1, 1, 0.5, 1], 2));
    geo.setIndex([0, 2, 1, 3, 4, 5, 0, 3, 5, 0, 5, 2, 1, 2, 5, 1, 5, 4]);
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    g.add(m);
    return m;
  }

  // Terrain mesh from decoded TS=2 heightfield
  {
    const H = getAlcatrazHeights();
    const B = getAlcatrazBeach();
    const mx = ALCATRAZ_TERRAIN_MX;
    const mz = ALCATRAZ_TERRAIN_MZ;
    const pos = [];
    const uv = [];
    const colors = [];
    const idx = [];
    for (let j = 0; j < mz; j++) {
      const z = ALCATRAZ_Z0 + ((ALCATRAZ_Z1 - ALCATRAZ_Z0) * j) / (mz - 1);
      for (let i = 0; i < mx; i++) {
        const x = ALCATRAZ_X0 + ((ALCATRAZ_X1 - ALCATRAZ_X0) * i) / (mx - 1);
        const k = j * mx + i;
        const y = H[k] * 0.01;
        pos.push(x, y, z);
        uv.push(i / (mx - 1), j / (mz - 1));
        const n = 0.93 + 0.05 * Math.sin(i * 0.26) * Math.cos(j * 0.24);
        if (B[k] && y > -2.1) colors.push(n * 1.05, n * 1.02, n * 0.9);
        else colors.push(n, n, n);
      }
    }
    for (let j = 0; j < mz - 1; j++) {
      for (let i = 0; i < mx - 1; i++) {
        const a = j * mx + i;
        const b = a + mx;
        const x = ALCATRAZ_X0 + ((ALCATRAZ_X1 - ALCATRAZ_X0) * i) / (mx - 1);
        const zz = ALCATRAZ_Z0 + ((ALCATRAZ_Z1 - ALCATRAZ_Z0) * j) / (mz - 1);
        if (x > -47.8 && x < -12.2 && zz > -12.8 && zz < 8.8) continue;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    // Preserve shoreline normals from the full grid, then omit triangles entirely
    // beneath the opaque sea. Physics still samples the original height field.
    const underwater = (ALCATRAZ_WATER_Y - ALCATRAZ_Y_OFFSET) * 100;
    let write = 0;
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i], b = idx[i+1], c = idx[i+2];
      if (Math.max(H[a], H[b], H[c]) < underwater) continue;
      idx[write++] = a;
      idx[write++] = b;
      idx[write++] = c;
    }
    idx.length = write;
    g.setIndex(idx);
    land.add(new THREE.Mesh(g, M.land));
  }

  // Roads & graded approaches
  function ribbon(points, width, mat = M.road) {
    const fine = [];
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.8));
      for (let k = 0; k < n; k++) {
        const t = k / n;
        fine.push([a[0] * (1 - t) + b[0] * t, a[1] * (1 - t) + b[1] * t]);
      }
    }
    fine.push(points[points.length - 1]);
    const p = [];
    const uv = [];
    const ind = [];
    let distance = 0;
    const N = 5;
    for (let i = 0; i < fine.length; i++) {
      const [x, z] = fine[i];
      const a = fine[Math.max(0, i - 1)];
      const b = fine[Math.min(fine.length - 1, i + 1)];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const n = Math.hypot(dx, dz) || 1;
      if (i) distance += Math.hypot(x - fine[i - 1][0], z - fine[i - 1][1]);
      for (let j = 0; j < N; j++) {
        const s = (j / (N - 1)) * 2 - 1;
        const xx = x - (s * dz / n) * (width / 2);
        const zz = z + (s * dx / n) * (width / 2);
        p.push(xx, rawHeight(xx, zz) + 0.16, zz);
        uv.push(j / (N - 1), distance / 5);
      }
      if (i) {
        for (let j = 0; j < N - 1; j++) {
          const q = i * N + j;
          ind.push(q - N, q - N + 1, q, q, q - N + 1, q + 1);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(ind);
    g.computeVertexNormals();
    roads.add(new THREE.Mesh(g, mat));
  }

  ribbon([[-82, -54], [-70, -55], [-46, -55], [-19, -55], [-5, -50], [2, -43.5], [20, -43.5], [40, -43.5], [60, -43], [76, -39], [91, -30], [111, -26], [123, -25], [124, -10], [124, 14], [120, 30], [109, 33], [101, 31], [94, 31], [85, 31]], 5.0);
  ribbon([[-156, 24], [-146, 27], [-130, 36], [-110, 37], [-90, 40], [-70, 44], [-52, 49], [-31, 56], [-13, 58], [8, 54], [32, 56], [53, 53], [70, 45], [85, 31]], 5.0);
  ribbon([[-43, 52], [-46, 39], [-44, 30], [-42.45, 27.34]], 3.8);
  ribbon([[3, -43.5], [3, -35], [2.65, -31.34]], 3.8);
  ribbon([[60, -43], [57.75, -32], [57.75, -27]], 3.5);
  ribbon([[16.6, -42.5], [16.6, -46.9]], 3.2);
  ribbon([[-55.38, -55], [-55.38, -51.5]], 3.2);
  ribbon([[-82, -30], [-85, -30]], 3.2);
  ribbon([[-82, -54], [-82, -43], [-82, -20.5], [-82, -16]], 4.4);

  // Wall & slab builders
  function wallX(g, x1, x2, z, y, levels, material, { doors = [], upperDoors = [], bars = false, wideUpper = false, storey = 3.9 } = {}) {
    const width = x2 - x1;
    const n = Math.max(1, Math.round(width / 3.6));
    const bay = width / n;
    for (let f = 0; f < levels; f++) {
      for (let i = 0; i < n; i++) {
        const left = x1 + i * bay;
        const c = left + bay / 2;
        const base = y + f * storey;
        const mat = Array.isArray(material) ? material[Math.min(f, material.length - 1)] : material;
        const door = (f === 0 && doors.some((x) => Math.abs(c - x) < bay * 0.55)) || (f === 1 && upperDoors.some((x) => Math.abs(c - x) < bay * 0.55));
        const wide = wideUpper && f > 0 && !door;
        const ww = wide ? Math.min(3.0, bay - 0.4) : Math.min(1.8, bay - 0.6);
        const bottom = door ? 0 : wide ? 1.45 : 1.0;
        const openH = door ? 2.65 : wide ? 1.15 : 1.9;
        const post = (bay - ww) / 2;
        if (bottom) box(g, c, base + bottom / 2, z, bay, bottom, 0.5, mat);
        box(g, c, base + bottom + openH + (storey - bottom - openH) / 2, z, bay, storey - bottom - openH, 0.5, mat);
        box(g, left + post / 2, base + bottom + openH / 2, z, post, openH, 0.5, mat);
        box(g, left + bay - post / 2, base + bottom + openH / 2, z, post, openH, 0.5, mat);
        if (!door) {
          box(g, c, base + bottom - 0.04, z, ww + 0.25, 0.13, 0.65, M.trim);
          for (let k = -1; k <= 1; k++) box(g, c + (k * ww) / 3, base + bottom + openH / 2, z, 0.045, openH, 0.06, M.metal);
          if (bars) box(g, c, base + bottom + openH * 0.5, z, ww, 0.05, 0.06, M.metal);
        }
      }
    }
  }

  function wallZ(g, z1, z2, x, y, levels, material, { door = true, doorTarget = null, doorWidth = 1.8, storey = 3.9 } = {}) {
    const width = z2 - z1;
    const n = Math.max(1, Math.round(width / 3.6));
    const bay = width / n;
    for (let f = 0; f < levels; f++) {
      for (let i = 0; i < n; i++) {
        const left = z1 + i * bay;
        const c = left + bay / 2;
        const base = y + f * storey;
        const mat = Array.isArray(material) ? material[Math.min(f, material.length - 1)] : material;
        const isDoor = door && f === 0 && (doorTarget === null ? i === Math.floor(n / 2) : Math.abs(c - doorTarget) < bay * 0.5);
        const ww = isDoor ? Math.min(doorWidth, bay - 0.2) : Math.min(1.8, bay - 0.6);
        const bottom = isDoor ? 0 : 1;
        const oh = isDoor ? 2.65 : 1.9;
        const post = (bay - ww) / 2;
        if (bottom) box(g, x, base + bottom / 2, c, 0.5, bottom, bay, mat);
        box(g, x, base + bottom + oh + (storey - bottom - oh) / 2, c, 0.5, storey - bottom - oh, bay, mat);
        box(g, x, base + bottom + oh / 2, left + post / 2, 0.5, oh, post, mat);
        box(g, x, base + bottom + oh / 2, left + bay - post / 2, 0.5, oh, post, mat);
        if (!isDoor) {
          box(g, x, base + bottom - 0.04, c, 0.65, 0.13, ww + 0.25, M.trim);
          for (let k = -1; k <= 1; k++) box(g, x, base + bottom + oh / 2, c + (k * ww) / 3, 0.06, oh, 0.045, M.metal);
        }
      }
    }
  }

  function cellWallX(g, x1, x2, z, y, doors = []) {
    const H = 11.7;
    const n = Math.max(1, Math.round((x2 - x1) / 4.1));
    const bay = (x2 - x1) / n;
    const r = Math.min(1.35, (bay - 0.7) / 2);
    for (let i = 0; i < n; i++) {
      const left = x1 + i * bay;
      const x = left + bay / 2;
      const door = doors.some((q) => Math.abs(q - x) < bay * 0.5);
      const post = (bay - 2 * r) / 2;
      box(g, left + post / 2, y + H / 2, z, post, H, 0.6, M.wall);
      box(g, left + bay - post / 2, y + H / 2, z, post, H, 0.6, M.wall);
      const sill = door ? 0 : 0.85;
      const spring = 3.15;
      if (sill > 0) box(g, x, y + sill / 2, z, 2 * r, sill, 0.6, M.wall);
      const sh = new THREE.Shape();
      sh.moveTo(-r, spring);
      sh.absarc(0, spring, r, Math.PI, 0, true);
      sh.lineTo(r, 5.85);
      sh.lineTo(-r, 5.85);
      sh.closePath();
      const spandrel = new THREE.Mesh(new THREE.ShapeGeometry(sh, 5), M.wall);
      spandrel.position.set(x, y, z);
      g.add(spandrel);
      if (!door) {
        for (let k = -2; k <= 2; k++) box(g, x + (k * r) / 2, y + (sill + spring) / 2, z, 0.055, spring - sill, 0.07, M.metal);
        for (const h of [1.45, 2.35, 3.05]) box(g, x, y + h, z, 2 * r, 0.055, 0.08, M.metal);
        box(g, x, y + sill, z, 2 * r + 0.25, 0.16, 0.75, M.trim);
      }
      const arch = new THREE.Mesh(new THREE.TorusGeometry(r, 0.08, tier === 'high' ? 4 : 3, 10, Math.PI), M.trim);
      arch.position.set(x, y + spring, z + 0.03);
      g.add(arch);
      const low = 6.55;
      const upper = 9.4;
      box(g, x, y + (5.85 + low) / 2, z, 2 * r, low - 5.85, 0.6, M.wall);
      box(g, x, y + (upper + H) / 2, z, 2 * r, H - upper, 0.6, M.wall);
      for (let k = -2; k <= 2; k++) box(g, x + (k * r) / 2, y + (low + upper) / 2, z, 0.06, upper - low, 0.08, M.metal);
      for (const yy of [7.4, 8.35]) box(g, x, y + yy, z, 2 * r, 0.06, 0.08, M.metal);
      box(g, x, y + low, z, 2 * r + 0.28, 0.16, 0.78, M.trim);
    }
  }

  function cellWallZ(g, z1, z2, x, y, door) {
    const a = new THREE.Group();
    a.position.set(x, 0, 0);
    a.rotation.y = -Math.PI / 2;
    g.add(a);
    cellWallX(a, z1, z2, 0, y, door ? [0.1] : []);
  }

  function slabHole(g, x, z, w, d, y, hole, material = M.floor) {
    const [xa, xb, za, zb] = hole;
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
    const s = (a, b, c, e) => { if (b - a > 0.05 && e - c > 0.05) ground(g, (a + b) / 2, y, (c + e) / 2, b - a, e - c, material); };
    s(x0, xa, z0, z1); s(xb, x1, z0, z1); s(xa, xb, z0, za); s(xa, xb, zb, z1);
  }

  function flight(g, x0, z, y, dir = 1, width = 3.2, run = 0.48) {
    for (let i = 0; i < 15; i++) {
      const x = x0 + dir * (i + 0.5) * run;
      const yy = y + (i + 1) * 0.26;
      box(g, x, yy - 0.09, z, run + 0.02, 0.18, width, M.floor);
      if (i % 3 === 0) box(g, x, yy + 0.48, z + width / 2 + 0.1, 0.08, 0.96, 0.08, M.metal);
    }
    beam(g, [x0, y + 1, z + width / 2 + 0.1], [x0 + dir * 15 * run, y + 4.9, z + width / 2 + 0.1], 0.08, M.metal);
  }

  function slabMultiple(g, x, z, w, d, y, holes, material) {
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
    let xs = [x0, x1], zs = [z0, z1];
    for (const [a, b, c, e] of holes) {
      xs.push(THREE.MathUtils.clamp(a, x0, x1), THREE.MathUtils.clamp(b, x0, x1));
      zs.push(THREE.MathUtils.clamp(c, z0, z1), THREE.MathUtils.clamp(e, z0, z1));
    }
    xs = [...new Set(xs)].sort((a, b) => a - b);
    zs = [...new Set(zs)].sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) {
      for (let j = 1; j < zs.length; j++) {
        const a = xs[i - 1], b = xs[i], c = zs[j - 1], e = zs[j];
        const mx = (a + b) / 2, mz = (c + e) / 2;
        if (b - a < 0.01 || e - c < 0.01 || holes.some(([ha, hb, hc, hd]) => mx > ha && mx < hb && mz > hc && mz < hd)) continue;
        ground(g, mx, y, mz, b - a, e - c, material);
      }
    }
  }

  function roofMulti(g, w, d, y, holes) {
    slabMultiple(g, 0, 0, w, d, y, holes, M.roof);
    for (const z of [-d / 2, d / 2]) box(g, 0, y + 0.5, z, w, 1, 0.4, M.trim);
    for (const x of [-w / 2, w / 2]) box(g, x, y + 0.5, 0, 0.4, 1, d, M.trim);
    for (const [a, b, c, e] of holes.slice(1)) {
      for (const z of [c, e]) box(g, (a + b) / 2, y + 0.08, z, b - a, 0.16, 0.14, M.metal);
      for (const x of [a, b]) box(g, x, y + 0.08, (c + e) / 2, 0.14, 0.16, e - c, M.metal);
    }
  }

  function roofHatch(g, x, z, w, d, y, hole, material = M.roof) {
    slabHole(g, x, z, w, d, y, hole, material);
    for (const zz of [z - d / 2, z + d / 2]) box(g, x, y + 0.5, zz, w, 1, 0.4, M.trim);
    for (const xx of [x - w / 2, x + w / 2]) box(g, xx, y + 0.5, z, 0.4, 1, d, M.trim);
  }

  // --- Cellhouse ---
  const C = { x: -24, z: -2, w: 82, d: 42, y: 10, levels: 3, h: 3.9 };
  const cx0 = C.x - C.w / 2, cx1 = C.x + C.w / 2, cz0 = C.z - C.d / 2, cz1 = C.z + C.d / 2;
  slabHole(prison, C.x, C.z, C.w, C.d, C.y, [-34, -25.8, -4.1, 0.1]);
  cellWallX(prison, cx0, cx1, cz0, C.y, [-42.45, 2.65]);
  cellWallX(prison, cx0, cx1, cz1, C.y, [-42.45, 2.65]);
  cellWallZ(prison, cz0, cz1, cx0, C.y, true);
  cellWallZ(prison, cz0, cz1, cx1, C.y, true);
  for (const yy of [C.y + 0.15, C.y + 5.85, C.y + 11.65]) {
    for (const z of [cz0, cz1]) box(prison, C.x, yy, z, C.w, 0.18, 0.7, M.trim);
    for (const x of [cx0, cx1]) box(prison, x, yy, C.z, 0.7, 0.18, C.d, M.trim);
  }
  box(prison, cx0, 9.1, (-23 - 1.6) / 2, 0.6, 1.8, 21.4, M.wallDark);
  box(prison, cx0, 9.1, (1.1 + 19) / 2, 0.6, 1.8, 17.9, M.wallDark);
  // Cellhouse basement & stair
  ground(cellBasement, -30, 6.1, -2, 32, 18, M.floor);
  for (const z of [-11, 7]) box(cellBasement, -30, 8.05, z, 32, 3.9, 0.5, M.wallDark);
  for (const x of [-46, -14]) box(cellBasement, x, 8.05, -2, 0.5, 3.9, 18, M.wallDark);
  for (const x of [-43, -38, -20, -17]) for (const z of [-8, 4]) box(cellBasement, x, 8.05, z, 0.35, 3.9, 0.35, M.wall);
  flight(cellBasement, -33.4, -2, 6.1, 1, 3.2);
  ground(prison, -25.4, 10, -2, 1.2, 4.2, M.floor);
  for (const z of [-9, 5]) {
    beam(cellBasement, [-44, 9.55, z], [-16, 9.55, z], 0.13, M.metal);
    for (const x of [-40, -22]) box(cellBasement, x, 9.35, z, 1.2, 0.12, 0.3, M.light);
  }
  for (const x of [-43, -18]) {
    box(cellBasement, x, 7.0, 3.8, 2.2, 1.8, 0.8, M.metal);
    for (const y of [6.45, 7.05, 7.65]) box(cellBasement, x, y, 3.8, 2.2, 0.08, 0.9, M.wood);
  }
  // Cells & galleries
  for (const side of [-1, 1]) {
    const line = C.z + side * 6.5;
    for (let i = 0; i < 21; i++) {
      const x = cx0 + 4 + i * 3.55;
      for (let f = 0; f < 2; f++) {
        const y = C.y + f * 3.9;
        const doorOpen = i % 5 === 1;
        box(prison, x - 1.4, y + 1.7, line, 0.65, 3.4, 0.28, M.wallDark);
        box(prison, x + 1.4, y + 1.7, line, 0.65, 3.4, 0.28, M.wallDark);
        box(prison, x, y + 3.55, line, 2.2, 0.7, 0.28, M.wallDark);
        if (!doorOpen) {
          for (let k = -3; k <= 3; k++) box(prison, x + k * 0.24, y + 1.5, line, 0.055, 3, 0.07, M.metal);
          for (const h of [0.5, 2.5]) box(prison, x, y + h, line, 1.65, 0.06, 0.08, M.metal);
        }
      }
      box(prison, x + 1.77, C.y + 1.8, line + side * 3.3, 0.18, 3.6, 6.6, M.wallDark);
      box(prison, x + 0.75, C.y + 0.45, line + side * 5, 1.25, 0.18, 2.2, M.floor);
    }
    for (let i = 0; i < 21; i += 2) {
      const x = cx0 + 4 + i * 3.55;
      const z = line + side * 4.8;
      cyl(prison, x - 0.6, C.y + 0.3, z, 0.3, 0.24, 0.6, M.trim, 8);
      box(prison, x - 0.6, C.y + 0.65, z, 0.35, 0.12, 0.38, M.metal);
      box(prison, x + 0.8, C.y + 1.45, z, 1.15, 0.12, 1.9, M.metal);
    }
    ground(prison, C.x, C.y + 3.9, C.z + side * 9.7, C.w - 3, 7.0);
    ground(prison, C.x, C.y + 3.9, C.z + side * 5.0, C.w - 3, 3.0);
    for (let x = cx0 + 2; x < cx1 - 1; x += 2.8) {
      if (Math.abs(x + 55) < 2 || Math.abs(x - 14) < 2) continue;
      box(prison, x, C.y + 4.45, C.z + side * 3.5, 0.06, 1.1, 0.06, M.metal);
    }
    for (const [x, w] of [[-60.15, 6.7], [-20.4, 65.6]]) box(prison, x, C.y + 5, C.z + side * 3.5, w, 0.09, 0.09, M.metal);
  }
  for (const side of [-1, 1]) ground(prison, cx0 + 5.2, C.y + 3.9, C.z + side * 4.2, 10, 5.4);
  ground(prison, cx0 + 10.1, C.y + 3.9, C.z, 2, 12);
  flight(prison, cx0 + 2, C.z, C.y, 1, 3.4);
  for (let f = 0; f < 3; f++) {
    flight(prison, cx1 - 10, C.z, C.y + f * 3.9, 1, 3.4);
    if (f) {
      for (const side of [-1, 1]) ground(prison, cx1 - 6, C.y + f * 3.9, C.z + side * 4.2, 9, 5.4);
      ground(prison, cx1 - 2.2, C.y + f * 3.9, C.z, 1.4, 12);
      ground(prison, cx1 - 1, C.y + f * 3.9, C.z, 1.7, 12);
    }
  }
  for (let x = cx0 + 8; x < cx1 - 4; x += 10) {
    if (x > cx1 - 11) continue;
    box(prison, x, C.y + 10.8, C.z, 2, 0.12, 0.4, M.light);
    box(prison, x, C.y + 11.2, C.z, 0.18, 0.35, 35, M.metal);
  }
  const hatch = [cx1 - 10, cx1 - 2, C.z - 2, C.z + 2];
  roofHatch(roof, C.x, C.z, C.w + 0.7, C.d + 0.7, C.y + 11.7, hatch, M.prisonRoof);
  for (let x = cx0 + 6; x < cx1 - 10; x += 9) {
    box(roof, x, C.y + 12.1, C.z, 5, 0.7, 2.4, M.roof);
    box(roof, x, C.y + 12.55, C.z, 5.4, 0.2, 2.8, M.trim);
  }
  for (const x of [cx0 + 15, cx1 - 14]) {
    box(roof, x, C.y + 12, C.z - 11, 4, 0.55, 3, M.metal);
    cyl(roof, x, C.y + 13, C.z - 11, 0.45, 0.45, 1.5, M.metal);
  }
  for (const [x, w, z, d] of [[-46, 23, -7, 14], [-15, 37, 4, 22]]) {
    box(roof, x, C.y + 11.88, z, w, 0.28, d, M.cellroof);
    for (const zz of [z - d / 2, z + d / 2]) box(roof, x, C.y + 12.12, zz, w, 0.25, 0.28, M.trim);
  }
  for (let x = -55; x < 12; x += 9) {
    box(roof, x, C.y + 12.3, -7, 3, 0.38, 1.9, M.glass);
    box(roof, x, C.y + 12.3, 7, 3, 0.38, 1.9, M.glass);
  }
  box(roof, -3, C.y + 13.0, -12, 5, 2.2, 4, M.wallDark);
  box(roof, -3, C.y + 14.15, -12, 5.4, 0.2, 4.4, M.roof);
  for (const x of [-4, -2]) cyl(roof, x, C.y + 15, -12, 0.25, 0.25, 1.8, M.metal, 8);
  for (const [x, side] of [[-42.45, 1], [2.65, -1]]) {
    const outer = side > 0 ? cz1 + 6 : cz0 - 6;
    const inner = side > 0 ? cz1 : cz0;
    const mid = (outer + inner) / 2;
    ground(prison, x, C.y, mid, 17, 6);
    wallX(prison, x - 8.5, x + 8.5, outer, C.y, 2, M.wall, { doors: [x] });
    wallZ(prison, Math.min(inner, outer), Math.max(inner, outer), x - 8.5, C.y, 2, M.wall, { door: false });
    wallZ(prison, Math.min(inner, outer), Math.max(inner, outer), x + 8.5, C.y, 2, M.wall, { door: false });
    ground(roof, x, C.y + 7.8, mid, 17.3, 6.4, M.roof);
    for (const xx of [x - 8.5, x + 8.5]) box(roof, xx, C.y + 8.2, mid, 0.3, 0.8, 6.5, M.trim);
  }
  for (const [x, z, side] of [[-42.45, cz1 + 6, 1], [2.65, cz0 - 6, -1]]) {
    for (let i = 0; i < 5; i++) box(prison, x, C.y - 0.95 + i * 0.18, z + side * (2.34 - i * 0.42), 3.5, 0.18, 0.44, M.floor);
    box(prison, x, 9.9, z + side * 0.15, 3.5, 0.2, 0.7, M.floor);
  }
  box(prison, 2.65, 8.57, -32.18, 3.5, 0.18, 0.44, M.floor);
  box(prison, 2.65, 8.77, -31.76, 3.5, 0.18, 0.44, M.floor);

  // --- Recreation Yard ---
  for (let i = 0; i < 8; i++) box(yard, -82, 6.85 + (i + 1) * 0.2 - 0.09, -19.6 + i * 0.5, 3, 0.18, 0.52, M.floor);
  for (let i = 0; i < 7; i++) box(yard, -93.2 + i * 0.6, 7.2 + (i + 1) * 0.2 - 0.09, -7, 0.62, 0.18, 3, M.floor);
  ground(yard, -77, 8.5, -7, 25, 18);
  box(yard, -86.625, 9.35, -16, 5.75, 1.7, 0.45, M.wall);
  box(yard, -72.375, 9.35, -16, 15.75, 1.7, 0.45, M.wall);
  box(yard, -77, 9.35, 2, 25, 1.7, 0.45, M.wall);
  for (const z of [-12, -2]) box(yard, -89.5, 9.35, z, 0.45, 1.7, 7, M.wall);
  for (let i = 0; i < 8; i++) box(yard, -69 + i * 0.55, 8.55 + i * 0.18, -0.25, 0.56, 0.18, 3, M.floor);
  for (const z of [-15, 1]) {
    for (let x = -87; x < -65; x += 4) {
      if (z < 0 && Math.abs(x + 82) < 2) continue;
      box(yard, x, 10.4, z, 0.1, 2.1, 0.1, M.metal);
    }
  }
  box(yard, -76, 11.35, 1, 22, 0.08, 0.08, M.metal);
  box(yard, -85.5, 11.35, -15, 3, 0.08, 0.08, M.metal);
  box(yard, -72.5, 11.35, -15, 15, 0.08, 0.08, M.metal);

  // --- Industrial Buildings ---
  function industrial(g, id, x, z, w, d, levels, y, material, { roofOpening = true, upperDoors = [], wideUpper = false, basement = false, facade = null, stairInset = null, roofOpenings = [], positiveEndDoor = null, endDoorWidth = 1.8 } = {}) {
    const modRoot = new THREE.Group();
    modRoot.name = id;
    modRoot.userData.module = true;
    modRoot.position.set(x, 0, z);
    g.add(modRoot);
    stairInset = stairInset ?? (w < 12 ? 1 : 2);
    const a = -w / 2, b = w / 2, c = -d / 2, e = d / 2, sh = 3.9, h = levels * sh, stepRun = w < 12 ? 0.38 : 0.48;
    const hole = [a + 0.6, Math.min(b - 0.6, a + stairInset + 15 * stepRun + 0.6), -2.1, 2.1];
    if (basement) {
      slabHole(modRoot, 0, 0, w, d, y, hole);
      ground(modRoot, 0, y - sh, 0, w - 0.5, d - 0.5);
      for (const zz of [c, e]) box(modRoot, 0, y - sh / 2, zz, w, sh, 0.5, material);
      for (const xx of [a, b]) box(modRoot, xx, y - sh / 2, 0, 0.5, sh, d, material);
      flight(modRoot, a + stairInset, 0, y - sh, 1, 3.3, stepRun);
      for (let xx = a + 5; xx < b - 2; xx += 7) for (const zz of [c + 3, e - 3]) box(modRoot, xx, y - sh / 2, zz, 0.4, sh, 0.4, M.wallDark);
    } else {
      ground(modRoot, 0, y, 0, w, d);
    }
    wallX(modRoot, a, b, c, y, levels, facade || material, { doors: [-w * 0.25, w * 0.25], upperDoors, wideUpper });
    wallX(modRoot, a, b, e, y, levels, facade || material, { doors: [-w * 0.25, w * 0.25], upperDoors, wideUpper });
    wallZ(modRoot, c, e, a, y, levels, facade || material, { doorWidth: endDoorWidth });
    wallZ(modRoot, c, e, b, y, levels, facade || material, { doorTarget: positiveEndDoor, doorWidth: endDoorWidth });
    for (let f = 1; f < levels; f++) slabHole(modRoot, 0, 0, w - 0.5, d - 0.5, y + f * sh, hole);
    for (let f = basement ? 0 : 1; f < levels + (roofOpening ? 1 : 0); f++) {
      ground(modRoot, a + stairInset + 15 * stepRun + 0.4, y + f * sh, 0, 1.2, 4.2, M.floor);
      ground(modRoot, a + (0.6 + stairInset) / 2, y + f * sh, 0, stairInset - 0.6, 4.2, M.floor);
    }
    for (let f = 0; f < levels - 1 + (roofOpening ? 1 : 0); f++) flight(modRoot, a + stairInset, 0, y + f * sh, 1, 3.3, stepRun);
    if (roofOpening) {
      if (roofOpenings.length) roofMulti(modRoot, w + 0.4, d + 0.4, y + h, [hole, ...roofOpenings]);
      else roofHatch(modRoot, 0, 0, w + 0.4, d + 0.4, y + h, hole);
    } else {
      ground(modRoot, 0, y + h, 0, w + 0.4, d + 0.4, M.roof);
    }
    for (let yy = y + sh; yy < y + h; yy += sh) {
      box(modRoot, 0, yy, c, w, 0.2, 0.7, M.trim);
      box(modRoot, 0, yy, e, w, 0.2, 0.7, M.trim);
    }
    for (let xx = a + 5, i = 0; xx < b - 1; xx += 7, i++) {
      const vv = i % 3 === 1 ? 1.9 : 2.8;
      box(modRoot, xx, y + h + 0.3, -d * 0.25, vv, 0.55, 1.6, M.metal);
      box(modRoot, xx, y + h + 0.63, -d * 0.25, vv + 0.35, 0.12, 1.95, M.roof);
      if (i % 3 === 0) cyl(modRoot, xx, y + h + 1.1, d * 0.18, 0.22, 0.32, 2.1, M.metal, 8);
    }
    for (let xx = a + 6; xx < b - 2; xx += 8) {
      for (let f = 0; f < levels; f++) {
        if (xx < a + stairInset + 15 * stepRun + 1.3) continue;
        box(modRoot, xx, y + f * sh + 3.5, 0, 0.18, 0.35, d - 0.9, M.metal);
        box(modRoot, xx, y + f * sh + 3.3, 0, 1.5, 0.08, 0.4, M.light);
      }
    }
    return modRoot;
  }

  industrial(model, 'model_factory', -145, 5, 25, 26, 3, 3, M.wallDark, { upperDoors: [-3.57], wideUpper: true, basement: true, positiveEndDoor: -7.5, endDoorWidth: 2.8 });
  industrial(model, 'model_industries_wing', -122.3, -3.5, 18, 12, 3, 3, M.wallDark, { wideUpper: true, endDoorWidth: 2.8 });
  const newIndBuilding = industrial(newind, 'new_industries_factory', -100, 22, 54, 19, 2, 3.2, M.wallDark, { roofOpenings: [[-6, -1, -2, 2], [10, 15, -2, 2]] });
  newIndBuilding.rotation.y = -0.3;
  industrial(power, 'powerhouse_building', -111, -30, 52, 19, 2, 4.5, M.wallDark);
  industrial(power, 'powerhouse_annex', -103.5, -14.8, 23, 9, 1, 4.5, M.wallDark, { roofOpening: false });
  industrial(officers, 'officers_club_building', -45, -44, 45, 15, 2, 5, M.wall);
  industrial(dock, 'docks_warehouse', 31, -58, 54, 22, 3, 1, M.wall, { roofOpening: false, facade: [M.wall, M.wall, M.wall] });

  box(officers, -55.38, 4.76, -51.75, 3, 0.18, 0.5, M.floor);
  ground(model, -131.9, 3, -3, 1.2, 1.6, M.floor);
  ground(power, -98, 4.5, -19.9, 1.5, 1.2, M.floor);
  ground(model, -145, 3, 19.1, 25, 2.4, M.floor);
  flight(model, -155.8, 20.2, 3, 1, 2.8);
  ground(model, -147.9, 6.9, 19.15, 2.6, 2.7, M.floor);
  for (const z of [-40.5, -39.9, -39.3]) {
    beam(power, [-133, 9.5, z], [-91, 9.5, z], 0.24, M.rust);
    for (const x of [-130, -120, -110, -100, -92]) beam(power, [x, 9.5, z], [x, 6.0, z], 0.18, M.rust);
  }
  cyl(power, -128, 21, -38, 1.3, 2.1, 29, M.wallDark, 12);
  cyl(power, -128, 36, -38, 1.55, 1.55, 1.1, M.rust, 12);
  cyl(model, -153, 17, 13, 1.0, 1.65, 20, M.wallDark, 12);
  for (const x of [-162, -154, -146, -135]) for (const z of [-8, 19]) box(model, x, 3.7, z, 2, 1.4, 1, M.wood);

  // --- Water Tower ---
  {
    const wx = -75, wz = -22, wy = rawHeight(wx, wz);
    for (const x of [wx - 2.3, wx + 2.3]) {
      for (const z of [wz - 2.3, wz + 2.3]) beam(tower, [x, wy, z], [wx + (x - wx) * 0.82, wy + 13, wz + (z - wz) * 0.82], 0.3, M.metal);
    }
    for (const y of [wy + 3, wy + 8, wy + 12]) {
      for (const z of [wz - 2, wz + 2]) beam(tower, [wx - 2, y, z], [wx + 2, y, z], 0.18, M.metal);
      for (const x of [wx - 2, wx + 2]) beam(tower, [x, y, wz - 2], [x, y, wz + 2], 0.18, M.metal);
    }
    cyl(tower, wx, wy + 15, wz, 3.5, 3.5, 4.8, M.tank, 16);
    cyl(tower, wx, wy + 17.55, wz, 3.7, 3.7, 0.3, M.trim, 16);
    cyl(tower, wx, wy + 12.5, wz, 3.7, 3.7, 0.25, M.metal, 16);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(3.65, 0.055, 6, 20), M.metal);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(wx, wy + 13.55, wz);
    tower.add(ring);
  }

  // --- Docks ---
  ground(dock, 33, 0.8, -75, 67, 17, M.quay);
  for (const px of [14, 50]) {
    box(dock, px, 0.74, -88, 4.6, 0.12, 11.0, M.wood);
    for (const pz of [-85, -89, -92.5]) {
      for (const dx of [-1.9, 1.9]) cyl(dock, px + dx, -0.7, pz, 0.22, 0.24, 3.0, M.wood, 6);
    }
  }
  for (let x = 1; x <= 66; x += 8) {
    for (const z of [-82, -69]) cyl(dock, x, -1.5, z, 0.45, 0.5, 4.5, M.metal, 8);
    box(dock, x, 0.95, -82, 0.2, 0.25, 0.2, M.yellow);
  }
  for (const x of [8, 41]) {
    const z = -79;
    for (const q of [-1, 1]) beam(dock, [x + q * 4, 1, z], [x + q * 3, 16, z], 0.5, M.metal);
    beam(dock, [x - 3, 16, z], [x + 3, 16, z], 0.55, M.metal);
    beam(dock, [x, 16, z], [x + 11, 19, z - 2], 0.6, M.metal);
    beam(dock, [x + 11, 19, z - 2], [x + 11, 4, z - 2], 0.12, M.metal);
    box(dock, x, 16.8, z, 3, 2.2, 2.8, M.wallDark);
  }
  for (let i = 0; i < 4; i++) box(dock, 16.6, 0.8 + (i + 1) * 0.05, -71.1 + i * 0.5, 3, 0.1, 0.52, M.floor);
  for (let x = 4; x <= 64; x += 5) {
    if (Math.abs(x - 14) < 3 || Math.abs(x - 50) < 3) continue;
    cyl(dock, x, 1.35, -81.5, 0.19, 0.25, 1.0, M.rust, 8);
  }
  for (const x of [5, 34, 63]) {
    cyl(dock, x, 4, -79.5, 0.12, 0.16, 6, M.metal, 8);
    beam(dock, [x, 7, -79.5], [x + 1.1, 7.5, -79.5], 0.13, M.metal);
    box(dock, x + 1.1, 7.38, -79.5, 0.5, 0.15, 0.45, M.light);
  }
  const dockRoof = gable(dock, 31, -58, 22.8, 54.8, 13.55, 2.4, M.roof);
  dockRoof.rotation.y = Math.PI / 2;
  // Freight crates on quay
  const freight = new THREE.Group();
  freight.name = 'docks_freight';
  freight.userData.module = true;
  dock.add(freight);
  for (const [x, z, w, d, h] of [[34, -76, 2.2, 1.5, 1.5], [37, -75.7, 1.8, 1.4, 1.2], [47, -74.5, 2, 1.4, 1.3], [54, -76, 1.8, 1.4, 1.1]]) {
    box(freight, x, 0.8 + h / 2, z, w, h, d, M.wood);
  }

  // --- Warden's House, Residences & Lighthouse ---
  industrial(warden, 'wardens_house', 52, -18, 23, 17, 2, 8, M.plaster, { roofOpening: false, stairInset: 2 });
  gable(warden, 52, -18, 24, 18, 15.9, 3.2, M.redroof);
  industrial(warden, 'warden_annex', 71.2, -25, 13, 11, 1, 6.1, M.wall, { roofOpening: false });
  gable(warden, 71.2, -25, 13.5, 11.5, 10.0, 2.3, M.redroof);
  for (const [name, x, z, w, d, levels, y] of [['coastal_residence_1', 75, -49, 8, 7, 2, 3.1], ['coastal_residence_2', 98, -43, 9, 8, 2, 2.4], ['coastal_residence_3', 108, -37, 8, 7, 1, 1.7]]) {
    const home = industrial(warden, name, x, z, w, d, levels, y, M.plaster, { roofOpening: false });
    gable(home, 0, 0, w + 0.5, d + 0.5, y + levels * 3.9, 2.0, M.redroof);
  }
  for (let i = 0; i < 23; i++) {
    const z = 9.6 - i * 0.87;
    const y = 2.4 + (i + 1) * 0.24;
    box(warden, 57.75, y - 0.09, z, 4, 0.18, 0.9, M.floor);
  }
  beam(warden, [59.95, 3.5, 9.6], [59.95, 9.0, -9.55], 0.1, M.metal);
  for (let i = 0; i < 10; i++) box(warden, 63.8 + i * 0.6, 7.9 - i * 0.2, -18, 0.62, 0.18, 3.2, M.floor);
  ground(warden, 69.5, 6.1, -18.9, 4.3, 4.2, M.floor);

  const ly = rawHeight(64, -4);
  cyl(lighthouse, 64, ly + 10, -4, 1.5, 2.5, 20, M.lighthouseStone, 14);
  cyl(lighthouse, 64, ly + 20.05, -4, 2.6, 2.6, 0.4, M.trim, 14);
  cyl(lighthouse, 64, ly + 21.35, -4, 1.5, 1.5, 2.2, M.glass, 12);
  cyl(lighthouse, 64, ly + 21.35, -4, 0.38, 0.38, 1.6, M.light, 10);
  cyl(lighthouse, 64, ly + 22.65, -4, 1.9, 1.9, 0.35, M.metal, 12);
  cyl(lighthouse, 64, ly + 23.25, -4, 0.3, 1.9, 0.9, M.rust, 12);

  const beaconPivot = new THREE.Group();
  beaconPivot.position.set(64, ly + 21.35 + ALCATRAZ_Y_OFFSET, -4);
  const beaconConeGeo = new THREE.ConeGeometry(3.4, 34, 12, 1, true);
  beaconConeGeo.translate(0, -17, 0);
  beaconConeGeo.rotateX(Math.PI / 2);
  const beaconMat = new THREE.MeshBasicMaterial({
    color: 0xffe4a0,
    transparent: true,
    opacity: 0.13,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const beamA = new THREE.Mesh(beaconConeGeo, beaconMat);
  const beamB = new THREE.Mesh(beaconConeGeo, beaconMat);
  beamB.rotation.y = Math.PI;
  beaconPivot.add(beamA, beamB);
  root.add(beaconPivot);

  // --- Parade Tents & Ruins ---
  ground(parade, 96, 2.4, 4, 47, 43, M.quay);
  const tentMat = new THREE.MeshStandardMaterial({ color: 0x99a68b, roughness: 1, side: THREE.DoubleSide });
  for (let x = 74; x <= 110; x += 9) {
    for (const z of [-8, 4, 16]) {
      ground(parade, x, 2.48, z, 6, 4, M.floor);
      for (const dx of [-3, 3]) for (const dz of [-2, 2]) box(parade, x + dx, 3.5, z + dz, 0.12, 2.2, 0.12, M.metal);
      for (const dz of [-2, 2]) box(parade, x, 3.55, z + dz, 6, 2.1, 0.09, tentMat);
      gable(parade, x, z, 6.3, 4.3, 4.55, 1.1, tentMat);
    }
  }
  for (let i = 0; i < 7; i++) {
    const x = 8 + i * 3.6;
    box(ruins, x, 2.2, 47, 2.3, 1.8, 0.5, M.wallDark);
    if (i % 2 === 0) box(ruins, x, 3.5, 47, 1.1, 1, 0.5, M.wallDark);
  }
  for (const x of [8, 29]) box(ruins, x, 2.3, 43, 0.5, 2, 8, M.wallDark);

  // --- Shipwreck & Islet ---
  const beachRockMat = new THREE.MeshStandardMaterial({ map: makeTex('rock', 1, 1), color: 0xbab8a2, roughness: 1 });
  for (const [x, z, angle] of [[134, 26, 0.3], [148, 35, -0.4], [177, 8, 0.6], [188, 22, 0.9]]) {
    const o = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), beachRockMat);
    o.position.set(x, rawHeight(x, z) + 0.15, z);
    o.scale.set(1.6, 0.6, 1.0);
    o.rotation.y = angle;
    shipwreck.add(o);
  }
  const ix = 168, iz = 24, iy = rawHeight(ix, iz);
  const islet = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), beachRockMat);
  islet.position.set(ix, iy + 0.3, iz);
  islet.scale.set(7, 1.7, 4.8);
  shipwreck.add(islet);
  const grassCap = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), M.grass2);
  grassCap.position.set(ix, iy + 1.25, iz);
  grassCap.scale.set(4, 0.7, 2.8);
  shipwreck.add(grassCap);

  const boat = new THREE.Group();
  boat.name = 'wrecked_workboat';
  boat.userData.module = true;
  boat.position.set(141, rawHeight(141, 3), 3);
  boat.rotation.y = -0.17;
  shipwreck.add(boat);
  const stations = [[-12, 1.55, 1.25], [-10, 2.35, 1.55], [-7, 2.9, 1.85], [-3, 3.15, 1.9], [3, 3.05, 1.9], [7, 2.7, 1.9], [10, 1.75, 2.0], [12, 0.12, 2.15]];
  for (const side of [-1, 1]) {
    const p = [], uvv = [], idxs = [];
    for (let i = 0; i < stations.length; i++) {
      const [x, w, top] = stations[i];
      p.push(x, 0.12, side * w * 0.52, x, top, side * w);
      uvv.push(i * 0.4, 0, i * 0.4, 1);
      if (i) { const n = i * 2; idxs.push(n - 2, n, n - 1, n - 1, n, n + 1); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvv, 2));
    geo.setIndex(idxs);
    geo.computeVertexNormals();
    const mat = M.rust.clone();
    mat.side = THREE.DoubleSide;
    boat.add(new THREE.Mesh(geo, mat));
  }
  for (const x of [-10, -7, -4, 2, 5, 8]) {
    const t = Math.abs(x) / 12;
    box(boat, x, 0.52, 0, 2.75, 0.13, 5.5 * (1 - 0.55 * t), M.wood);
  }
  box(boat, -7, 1.65, -1.15, 3.1, 2.1, 0.16, M.wood);
  box(boat, -8.5, 1.65, 0, 0.16, 2.1, 2.3, M.wood);
  box(boat, -7.1, 2.78, -0.45, 3.25, 0.13, 1.45, M.rust);

  // --- Vegetation (crossed leaf clusters) ---
  const leafCanvas = document.createElement('canvas');
  leafCanvas.width = leafCanvas.height = 128;
  const lctx = leafCanvas.getContext('2d');
  for (let i = 0; i < 220; i++) {
    const u = seed(i + 19), v = seed(i + 711);
    const x = 64 + (u - 0.5) * 110, y = 62 + (v - 0.5) * 105;
    const nx = (x - 64) / 52, ny = (y - 62) / 51;
    if (nx * nx + ny * ny > 1) continue;
    const n = seed(i + 1300);
    lctx.fillStyle = `rgba(${Math.round(34 + n * 32)},${Math.round(64 + n * 54)},${Math.round(30 + n * 25)},${0.58 + n * 0.42})`;
    lctx.beginPath();
    lctx.ellipse(x, y, 3 + n * 4, 1.5 + n * 2.5, n * 3, 0, Math.PI * 2);
    lctx.fill();
  }
  const leafTex = new THREE.CanvasTexture(leafCanvas);
  leafTex.colorSpace = THREE.SRGBColorSpace;
  const leafMat = new THREE.MeshStandardMaterial({ map: leafTex, transparent: true, alphaTest: 0.28, side: THREE.DoubleSide, roughness: 1 });
  for (const [tx, tz] of layout.trees) {
    const y = rawHeight(tx, tz);
    if (y < 0.2) continue;
    const s = 1.05;
    const tr = new THREE.Group();
    tr.position.set(tx, y, tz);
    nature.add(tr);
    cyl(tr, 0, 2.6 * s, 0, 0.2 * s, 0.38 * s, 5.2 * s, M.wood, 7);
    for (let level = 0; level < 2; level++) {
      for (let k = 0; k < 3; k++) {
        const leaf = new THREE.Mesh(new THREE.PlaneGeometry(6 * s, 4.8 * s), leafMat);
        leaf.position.set((level ? -0.35 : 0.25) * s, (5.6 + level * 1.65) * s, (level ? 0.35 : -0.25) * s);
        leaf.rotation.y = (k * Math.PI) / 3;
        tr.add(leaf);
      }
    }
  }

  // --- Signage & Powerhouse Roof Landmark ---
  function sign(g, text, x, y, z, w, h, angle = 0) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#243a3a'; ctx.fillRect(0, 0, 256, 64);
    ctx.strokeStyle = '#a5aba0'; ctx.lineWidth = 3; ctx.strokeRect(3, 3, 250, 58);
    ctx.font = 'bold 26px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#c9d1c6'; ctx.fillText(text, 128, 33, 235);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, roughness: 1, side: THREE.DoubleSide }));
    o.position.set(x, y, z);
    o.rotation.y = angle;
    g.add(o);
  }
  sign(prison, 'CELL BLOCK', -56, 17.5, -2, 4.8, 1.2, Math.PI / 2);
  sign(model, 'MODEL INDUSTRIES', -145, 13.2, 18.35, 9.5, 1.2, 0);
  sign(dock, 'DOCKS', 31, 9.9, -69.36, 5, 1, Math.PI);

  // Low road cover props (visual match for layout.covers)
  for (const [x, z] of [[-105, 33], [-80, 30], [-50, 24], [15, 23], [52, 40], [76, 28], [10, -46]]) {
    const y = rawHeight(x, z);
    if (y < 0) continue;
    box(props, x, y + 0.48, z, 2.2, 0.95, 1.1, M.wallDark);
    box(props, x, y + 1.0, z, 2.2, 0.1, 1.1, M.trim);
  }

  // Batch static geometry across buildings/props into minimal draw calls for mobile FPS
  const structuresBatch = new THREE.Group();
  structuresBatch.name = 'alcatraz_structures';
  landRoot.add(structuresBatch);
  for (const [id, g] of Object.entries(groups)) {
    if (id === 'vegetation') batchGroup(g);
    if (id === 'terrain' || id === 'roads' || id === 'water' || id === 'vegetation' || id === 'ground_cover') {
      g.traverse((o) => {
        if (o.isMesh) {
          o.receiveShadow = true;
          o.castShadow = false;
        }
      });
    } else {
      for (const child of [...g.children]) {
        child.userData.module = false;
        structuresBatch.attach(child);
      }
    }
  }
  batchGroup(structuresBatch);
  structuresBatch.traverse((o) => {
    if (o.isMesh) {
      o.receiveShadow = true;
      o.castShadow = true;
    }
  });

  // Load 6 Meshopt GLB props + moored bay boats asynchronously when assetUrl is provided (browser / WebGL runtime)
  const bobbingBoats = [];
  const detailUpdates = [];
  let detailTier = tier;
  function refreshDetails(pos) {
    const radius = detailTier === 'low' ? 16 : detailTier === 'high' ? 60 : 22;
    const height = Math.max(0,(pos.y || 0)-32);
    const range = Math.sqrt(Math.max(0,radius*radius-height*height));
    for (const refresh of detailUpdates) refresh(pos.x,pos.z,range);
  }
  const assets = {glbsLoaded:0};
  let glbReady = Promise.resolve();
  if (assetUrl) {
    const loader = createGltfLoader();
    const loadGlb = (rel) => loader.loadAsync(assetUrl(rel)).then((g) => { assets.glbsLoaded++; return g.scene; }).catch(() => null);
    glbReady = Promise.all([
      loadGlb('assets/alcatraz/old_military_crate_lod.glb'),
      loadGlb('assets/alcatraz/modular_wooden_pier_lod.glb'),
      loadGlb('assets/alcatraz/modular_chainlink_fence.glb'),
      loadGlb('assets/alcatraz/barrel_03.glb'),
      loadGlb('assets/alcatraz/portable_generator_mobile.glb'),
      loadGlb('assets/alcatraz/worn_metal_rack_lod_512.glb'),
      loadGlb('third-party/sketchfab/fishing-boat.glb'),
      loadGlb('third-party/sketchfab/rowboat.glb'),
    ]).then(([crate, pier, fence, barrel, generator, rack, fishingBoat, rowboat]) => {
      // All six static prop sections share landRoot coordinates. Keep authored
      // pivots and instance each repeated mesh without baking duplicate vertices.
      const parts = new Map();
      function collect(obj) {
        obj.updateMatrixWorld(true);
        obj.traverse(m => {
          if (!m.isMesh) return;
          const key = m.geometry.uuid + ':' + m.material.uuid;
          if (!parts.has(key)) parts.set(key, {source:m, placements:[]});
          parts.get(key).placements.push({x:obj.position.x,z:obj.position.z,matrix:m.matrixWorld});
        });
      }
      if (crate) {
        for (const child of [...crate.children]) if (child.name.endsWith('_b')) crate.remove(child);
        for (const [x, y, z, s] of [
          [26, 1, -77, 1.5], [29, 1, -77, 1.1], [32, 1, -77, 1.2],
          [-143, 3, 18, 1], [-91, 3.2, 26, 1], [75, 2.4, 12, 1],
          [-52, 10, 0, 1.25], [-30, 10, 1.8, 1.5], [-6, 10, 1.2, 1.25],
        ]) {
          const c = crate.clone(true);
          c.position.set(x, y, z);
          c.scale.setScalar(s);
          collect(c);
        }
      }
      if (pier) {
        for (const x of [14, 50]) {
          for (let k = 0; k < 3; k++) {
            const o = pier.clone(true);
            o.position.set(x, -2.05, -84 - k * 3.2);
            collect(o);
          }
        }
      }
      if (fence) {
        for (let x = -86; x <= -68; x += 2) {
          for (const z of [-15.8, 1.8]) {
            if (z < 0 && x >= -84 && x <= -80) continue;
            const o = fence.clone(true);
            o.position.set(x + 1, 8.5, z);
            collect(o);
          }
        }
      }
      if (barrel) {
        for (const [x, y, z] of [
          [10, 0.85, -76], [12, 0.85, -76], [44, 0.85, -75],
          [-140, 3, 4], [-108, 4.5, -30], [72, 2.4, 13], [-44, 10, -1.7],
        ]) {
          const o = barrel.clone(true);
          o.position.set(x, y, z);
          collect(o);
        }
      }
      if (generator) {
        for (const [x, y, z, s, a] of [
          [-108, 4.5, -32, 1.3, 0.7],
          [-143, -0.9, 4, 1.3, -0.4],
          [-21, 6.1, 1.5, 1.2, 0.5],
        ]) {
          const o = generator.clone(true);
          o.position.set(x, y, z);
          o.scale.setScalar(s);
          o.rotation.y = a;
          collect(o);
        }
      }
      if (rack) {
        for (const [x, y, z, a] of [
          [-148, -0.9, 12, Math.PI / 2],
          [37.5, 1, -65, 0],
          [-100, 4.5, -35, 0],
        ]) {
          const o = rack.clone(true);
          o.position.set(x, y, z);
          o.rotation.y = a;
          collect(o);
        }
      }
      for (const {source,placements} of parts.values()) {
        const mesh = new THREE.InstancedMesh(source.geometry,source.material,placements.length);
        mesh.name = 'alcatraz-detail';
        placements.forEach((p,i)=>mesh.setMatrixAt(i,p.matrix));
        landRoot.add(mesh);
        detailUpdates.push(distanceBatch(placements,[mesh]));
      }
      refreshDetails(layout.playerSpawn);
      if (fishingBoat) {
        const boat = fishingBoat.clone(true);
        boat.scale.setScalar(1.1);
        boat.position.set(6, ALCATRAZ_WATER_Y + 0.15, -92);
        boat.rotation.y = 0.45;
        root.add(boat);
        bobbingBoats.push({ obj: boat, baseY: ALCATRAZ_WATER_Y + 0.15, phase: 0.4 });
      }
      if (rowboat) {
        rowboat.updateMatrixWorld(true);
        const rbSize = new THREE.Box3().setFromObject(rowboat).getSize(new THREE.Vector3());
        const rbScale = 3.6 / Math.max(0.01, rbSize.z, rbSize.x);
        for (const [bx, bz, ry, ph] of [[56, -89, -0.35, 1.7], [-24, -82, 0.8, 2.9]]) {
          const rb = rowboat.clone(true);
          rb.scale.setScalar(rbScale);
          rb.position.set(bx, ALCATRAZ_WATER_Y + 0.08, bz);
          rb.rotation.y = ry;
          root.add(rb);
          bobbingBoats.push({ obj: rb, baseY: ALCATRAZ_WATER_Y + 0.08, phase: ph });
        }
      }
      scene.updateMatrixWorld(true);
    });
  }

  // Lighting (cool SF Bay ambient + north bay sky bounce vs warm golden-hour rim sun)
  scene.add(new THREE.HemisphereLight(0xe0f0f8, 0x828c7e, 1.62));
  const bayFill = new THREE.DirectionalLight(0xaecbe0, 0.54);
  bayFill.position.set(110, 85, -135);
  bayFill.castShadow = false;
  scene.add(bayFill);
  const sun = new THREE.DirectionalLight(0xfff0d4, 2.25);
  sun.position.set(...SUN_POS);
  sun.castShadow = tier === 'high';
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {
    left: -SHADOW_HALF, right: SHADOW_HALF, top: SHADOW_HALF, bottom: -SHADOW_HALF, near: 5, far: 450,
  });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  root.add(sun.target);
  scene.add(sun);

  const dockLights = [
    [14, 6.8, -79.5, 0xffd9a0, 16, 32],
    [50, 6.8, -79.5, 0xffd9a0, 16, 32],
    [20, 2.65, -58, 0xffdfb0, 22, 36],
    [42, 2.65, -58, 0xffdfb0, 22, 36],
  ].map(([lx, ly, lz, color, intensity, dist]) => {
    const pl = new THREE.PointLight(color, intensity, dist, 1.8);
    pl.position.set(lx, ly, lz);
    pl.castShadow = false;
    pl.visible = tier !== 'low';
    dock.add(pl);
    return pl;
  });

  const pickups = createPickups(scene, layout.pickups);

  const setTier = (nextTier) => {
    detailTier = nextTier;
    const high = nextTier === 'high';
    sun.castShadow = high;
    for (let i = 0; i < dockLights.length; i++) dockLights[i].visible = nextTier !== 'low';
    if (!high) {
      sun.target.position.set(0, 0, 0);
      sun.position.set(...SUN_POS);
      sun.target.updateMatrixWorld();
    }
  };

  let clock = 0;
  const update = (dt, pos = null) => {
    clock += dt || 0;
    if (pos) refreshDetails(pos);
    patina.update(dt);
    beaconPivot.rotation.y = clock * 0.85;
    seaMat.roughness = 0.28 + Math.sin(clock * 1.1) * 0.04;
    if (waterMap) {
      waterMap.offset.x = (clock * 0.008) % 1;
      waterMap.offset.y = (clock * 0.005) % 1;
    }
    for (let i = 0; i < bobbingBoats.length; i++) {
      const b = bobbingBoats[i];
      if (pos) b.obj.visible = Math.hypot(pos.x-b.obj.position.x,pos.z-b.obj.position.z,pos.y || 0) < 105;
      b.obj.position.y = b.baseY + Math.sin(clock * 1.4 + b.phase) * 0.08;
      b.obj.rotation.z = Math.sin(clock * 1.0 + b.phase) * 0.03;
    }
    if (sun.castShadow && pos) {
      const texel = (SHADOW_HALF * 2) / (sun.shadow.mapSize.x || 2048);
      const sx = Math.round(pos.x / texel) * texel;
      const sz = Math.round(pos.z / texel) * texel;
      sun.target.position.set(sx, 0, sz);
      sun.position.set(sx + SUN_POS[0], SUN_POS[1], sz + SUN_POS[2]);
      sun.target.updateMatrixWorld();
    }
  };

  const ready = Promise.all([...pendingTextures, glbReady]).then(() => {});

  return {
    id: 'alcatraz',
    stats: {assets},
    bounds: ALCATRAZ_HALF,
    cameraFar: 720,
    colliders,
    pickups,
    barrelSpots: layout.barrelSpots,
    playerSpawn: layout.playerSpawn,
    playerSpawnYaw: Math.PI * 0.85,
    attackerSpawns: layout.attackerSpawns,
    defenderSpawns: layout.defenderSpawns,
    enemySpawns: layout.enemySpawns,
    flagSpots: FLAG_SPOTS,
    brPois: ALCATRAZ_POIS,
    zoneAt: alcatrazZoneAt,
    heightAt: alcatrazHeightAt,
    mapProps: false,
    skyline: false,
    grading: 'alcatraz',
    sky: { zenith: 0x3b6d8c, horizon: 0x9db8b9, sun: SUN_POS },
    atmosphere: { background: 0x9db8b9, fog: [0x9db8b9, 180, 560] },
    patina,
    setTier,
    ready,
    update,
  };
}
