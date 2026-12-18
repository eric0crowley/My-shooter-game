import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createGltfLoader } from '../core/GltfLoader.js';

// v1.5 Sketchfab props (public/third-party/sketchfab, CC BY 4.0 — see NOTICE.md).
// Every model is loaded once, normalised (bottom-centre pivot, fitted to a
// target size in metres) and drawn as ONE InstancedMesh per source mesh, so
// any number of placements costs the same draw calls. Materials are rebuilt as
// plain MeshStandardMaterial (the Sketchfab exports use specular / physical
// extensions — too heavy for mid phones), blended foliage becomes alpha-tested.

export const SKETCHFAB_DIR = 'third-party/sketchfab/';

/** Cheap standard material from whatever the glTF importer produced. */
export function simplifyMaterial(src) {
  const m = new THREE.MeshStandardMaterial({
    name: src.name,
    color: src.color ? src.color.clone() : new THREE.Color(0xffffff),
    map: src.map || null,
    normalMap: src.normalMap || null,
    roughnessMap: src.roughnessMap || null,
    metalnessMap: src.metalnessMap || null,
    roughness: src.roughness ?? .8,
    metalness: Math.min(src.metalness ?? 0, .4),
    side: src.side ?? THREE.FrontSide,
  });
  if (src.transparent || src.alphaTest > 0) { m.alphaTest = .5; m.transparent = false; }
  if (m.normalMap && src.normalScale) m.normalScale.copy(src.normalScale);
  return m;
}

/** Matrix that puts the model's bottom centre at the origin and fits it: fit = ['x'|'y'|'z'|'max', metres] or a number (uniform scale). */
export function normaliseMatrix(box, fit) {
  const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  let s = 1;
  if (typeof fit === 'number') s = fit;
  else if (Array.isArray(fit)) {
    const [axis, metres] = fit;
    const d = axis === 'max' ? Math.max(size.x, size.z) : size[axis];
    s = d > 0 ? metres / d : 1;
  }
  return new THREE.Matrix4().makeScale(s, s, s).multiply(new THREE.Matrix4().makeTranslation(-c.x, -box.min.y, -c.z));
}

/**
 * Instance a loaded glTF scene at placements [{ x, y, z, rotY, scale?, dimensions?: [width,height,depth] }].
 * Returns the created meshes (one per source mesh).
 */
export function instanceModel(parent, model, placements, { fit = 1, castShadow = true, receiveShadow = true, tint = null, name = 'model' } = {}) {
  if (!placements.length) return [];
  model.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(model);
  const norm = normaliseMatrix(bounds, fit);
  const size = bounds.getSize(new THREE.Vector3());
  const pivot = normaliseMatrix(bounds, 1);
  const o = new THREE.Object3D(), m = new THREE.Matrix4(), out = [], cache = new Map();
  model.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const src = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (!cache.has(src)) { const sm = simplifyMaterial(src); if (tint) sm.color.multiply(new THREE.Color(tint)); cache.set(src, sm); }
    const inst = new THREE.InstancedMesh(mesh.geometry, cache.get(src), placements.length);
    placements.forEach((p, i) => {
      o.position.set(p.x, p.y || 0, p.z); o.rotation.set(0, p.rotY || 0, 0);
      if (p.dimensions) {
        const [w,h,d] = p.dimensions;
        o.scale.set(w / Math.max(.01,size.x), h / Math.max(.01,size.y), d / Math.max(.01,size.z));
      } else o.scale.setScalar(p.scale || 1);
      o.updateMatrix();
      m.multiplyMatrices(o.matrix, p.dimensions ? pivot : norm).multiply(mesh.matrixWorld); inst.setMatrixAt(i, m);
    });
    if (castShadow) {
      mesh.geometry.computeBoundingBox?.();
      const bb = mesh.geometry.boundingBox;
      const sz = bb ? bb.getSize(new THREE.Vector3()) : null;
      inst.userData._shadowVol = sz ? sz.x * sz.y * sz.z : 0;
    }
    inst.name = name; inst.castShadow = castShadow; inst.receiveShadow = receiveShadow;
    inst.computeBoundingSphere(); inst.matrixAutoUpdate = false; inst.updateMatrix();
    parent.add(inst); out.push(inst);
  });
  if (castShadow && out.length > 2) {
    const sorted = [...out].sort((a, b) => (b.userData._shadowVol || 0) - (a.userData._shadowVol || 0));
    for (let i = 2; i < sorted.length; i++) sorted[i].castShadow = false;
  }
  return out;
}

function get2dCanvas(w, h) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement?.('canvas');
  if (!c) return null;
  c.width = w; c.height = h;
  const ctx = c.getContext?.('2d');
  if (!ctx || typeof ctx.drawImage !== 'function') return null;
  return { canvas: c, ctx };
}

function uvsInUnitRange(geo) {
  const uv = geo?.attributes?.uv;
  if (!uv) return false;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    if (u < -0.05 || u > 1.05 || v < -0.05 || v > 1.05) return false;
  }
  return true;
}

function buildAtlasBuckets(items, { name = 'atlas', maxCols = 4, tint = null } = {}) {
  const probe = get2dCanvas(2, 2);
  if (!probe) return null;
  if (!items.length) return [];
  const buckets = { opaque: [], cutout: [] };
  for (const item of items) {
    const src = item.src;
    if (!item.geo || !uvsInUnitRange(item.geo)) return null;
    const isCutout = !!(src.transparent || src.alphaTest > 0);
    (isCutout ? buckets.cutout : buckets.opaque).push(item);
  }
  const built = [];
  const tintCache = new Map();
  const getTint = (hex) => {
    if (hex == null) return null;
    let c = tintCache.get(hex);
    if (!c) { c = new THREE.Color(hex); tintCache.set(hex, c); }
    return c;
  };
  const baseTint = getTint(tint);

  for (const [kind, list] of [['opaque', buckets.opaque], ['cutout', buckets.cutout]]) {
    if (!list.length) continue;
    const slots = [];
    const slotByKey = new Map();
    for (const item of list) {
      const img = item.src.map?.image || null;
      const key = img || item.src.uuid;
      if (!slotByKey.has(key)) {
        slotByKey.set(key, {
          index: slots.length,
          img,
          normalImg: item.src.normalMap?.image || null,
          src: item.src,
        });
        slots.push(slotByKey.get(key));
      }
    }
    const cols = Math.min(maxCols, slots.length);
    const rows = Math.ceil(slots.length / cols);
    const cell = slots.length > 6 ? 256 : 512;
    const width = cols * cell;
    const height = rows * cell;
    const colorAtlas = get2dCanvas(width, height);
    if (!colorAtlas) return null;
    colorAtlas.ctx.clearRect(0, 0, width, height);

    let hasNormal = false;
    for (const s of slots) if (s.normalImg) { hasNormal = true; break; }
    const normalAtlas = hasNormal ? get2dCanvas(width, height) : null;
    if (normalAtlas) {
      normalAtlas.ctx.fillStyle = '#8080ff';
      normalAtlas.ctx.fillRect(0, 0, width, height);
    }

    for (const s of slots) {
      const col = s.index % cols;
      const row = Math.floor(s.index / cols);
      const dx = col * cell, dy = row * cell;
      if (s.img) {
        try { colorAtlas.ctx.drawImage(s.img, dx, dy, cell, cell); }
        catch { return null; }
      } else {
        colorAtlas.ctx.fillStyle = '#ffffff';
        colorAtlas.ctx.fillRect(dx, dy, cell, cell);
      }
      if (normalAtlas && s.normalImg) {
        try { normalAtlas.ctx.drawImage(s.normalImg, dx, dy, cell, cell); }
        catch { /* leave flat normal */ }
      }
    }

    const geos = [];
    let roughnessSum = 0, metalnessSum = 0, doubleSide = false;
    for (const item of list) {
      const slot = slotByKey.get(item.src.map?.image || item.src.uuid);
      const col = slot.index % cols;
      const row = Math.floor(slot.index / cols);
      let g = item.geo.clone();
      if (item.matrix) g.applyMatrix4(item.matrix);
      for (const attr of Object.keys(g.attributes)) {
        if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') g.deleteAttribute(attr);
      }
      if (!g.attributes.normal) g.computeVertexNormals();
      if (g.index) { const ni = g.toNonIndexed(); g.dispose(); g = ni; }
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        const u = Math.max(0.004, Math.min(0.996, uv.getX(i)));
        const v = Math.max(0.004, Math.min(0.996, uv.getY(i)));
        uv.setXY(i, (col + u) / cols, (row + v) / rows);
      }
      const n = g.attributes.position.count;
      const colAttr = new Float32Array(n * 3);
      const sc = item.src.color || new THREE.Color(1, 1, 1);
      const it = getTint(item.tint) || baseTint;
      const cr = sc.r * (it ? it.r : 1);
      const cg = sc.g * (it ? it.g : 1);
      const cb = sc.b * (it ? it.b : 1);
      for (let i = 0; i < n; i++) { colAttr[i * 3] = cr; colAttr[i * 3 + 1] = cg; colAttr[i * 3 + 2] = cb; }
      g.setAttribute('color', new THREE.BufferAttribute(colAttr, 3));
      geos.push(g);
      roughnessSum += item.src.roughness ?? .8;
      metalnessSum += Math.min(item.src.metalness ?? 0, .4);
      if (item.src.side === THREE.DoubleSide) doubleSide = true;
    }

    const merged = geos.length > 1 ? mergeGeometries(geos, false) : geos[0];
    if (geos.length > 1) for (const g of geos) g.dispose();
    if (!merged) return null;
    merged.computeBoundingSphere();

    const colorTex = new THREE.CanvasTexture(colorAtlas.canvas);
    colorTex.flipY = false;
    colorTex.colorSpace = THREE.SRGBColorSpace;
    let normalTex = null;
    if (normalAtlas) {
      normalTex = new THREE.CanvasTexture(normalAtlas.canvas);
      normalTex.flipY = false;
      normalTex.colorSpace = THREE.NoColorSpace;
    }
    const mat = new THREE.MeshStandardMaterial({
      name: `${name}-${kind}`,
      map: colorTex,
      normalMap: normalTex,
      vertexColors: true,
      roughness: roughnessSum / list.length,
      metalness: metalnessSum / list.length,
      side: doubleSide ? THREE.DoubleSide : THREE.FrontSide,
    });
    if (kind === 'cutout') mat.alphaTest = .5;
    built.push({ geometry: merged, material: mat, kind });
  }
  return built;
}

/**
 * Pack a multi-mesh glTF model into 1-2 atlased InstancedMeshes (opaque + cutout).
 * Falls back to `instanceModel` when a 2D canvas context is unavailable (Node tests)
 * or any sub-mesh uses tiled UVs outside [0, 1].
 */
export function instanceAtlasModel(parent, model, placements, opts = {}) {
  const { fit = 1, castShadow = true, receiveShadow = true, tint = null, name = 'model' } = opts;
  if (!placements.length) return [];
  model.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(model);
  const norm = normaliseMatrix(bounds, fit);
  const size = bounds.applyMatrix4(norm).getSize(new THREE.Vector3());
  const items = [];
  model.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const src = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const mat = new THREE.Matrix4().multiplyMatrices(norm, mesh.matrixWorld);
    items.push({ geo: mesh.geometry, src, matrix: mat });
  });
  const buckets = buildAtlasBuckets(items, { name, tint });
  if (!buckets) return instanceModel(parent, model, placements, opts);

  const o = new THREE.Object3D();
  const out = [];
  buckets.forEach((b, idx) => {
    const inst = new THREE.InstancedMesh(b.geometry, b.material, placements.length);
    placements.forEach((p, i) => {
      o.position.set(p.x, p.y || 0, p.z);
      o.rotation.set(0, p.rotY || 0, 0);
      if (p.dimensions) {
        const [w,h,d] = p.dimensions;
        o.scale.set(w / Math.max(.01,size.x), h / Math.max(.01,size.y), d / Math.max(.01,size.z));
      } else o.scale.setScalar(p.scale || 1);
      o.updateMatrix();
      inst.setMatrixAt(i, o.matrix);
    });
    inst.name = name;
    inst.castShadow = castShadow && idx === 0;
    inst.receiveShadow = receiveShadow;
    inst.computeBoundingSphere();
    inst.matrixAutoUpdate = false;
    inst.updateMatrix();
    parent.add(inst);
    out.push(inst);
  });
  return out;
}

/**
 * Load several Sketchfab props. specs: { key: { file, fit, placements, castShadow?, tint?, atlas?, atlasGroup?, fallback?() } }.
 * Without an assetUrl (tests) or when a file fails, the spec's fallback() builds a box stand-in.
 * Resolves to { key: meshes[] | 'fallback' }.
 */
export function loadModelProps(parent, assetUrl, specs) {
  const loader = assetUrl ? createGltfLoader() : null;
  const entries = Object.entries(specs).filter(([, s]) => s.placements.length);
  const grouped = new Map();
  return Promise.all(entries.map(([key, s]) => {
    const fallback = () => { s.fallback?.(); return [key, 'fallback']; };
    if (!loader) return Promise.resolve(fallback());
    return loader.loadAsync(assetUrl(SKETCHFAB_DIR + s.file))
      .then((g) => {
        if (s.atlasGroup) {
          let list = grouped.get(s.atlasGroup);
          if (!list) { list = []; grouped.set(s.atlasGroup, list); }
          list.push({ key, spec: s, model: g.scene });
          return [key, []];
        }
        const buildFn = s.atlas ? instanceAtlasModel : instanceModel;
        return [key, buildFn(parent, g.scene, s.placements, { ...s, name: key })];
      })
      .catch((error) => { console.warn(`Sketchfab prop ${key} fallback.`, error); return fallback(); });
  })).then((pairs) => {
    const result = Object.fromEntries(pairs);
    for (const [groupName, members] of grouped) {
      const items = [];
      const o = new THREE.Object3D();
      for (const { spec, model } of members) {
        model.updateMatrixWorld(true);
        const norm = normaliseMatrix(new THREE.Box3().setFromObject(model), spec.fit ?? 1);
        model.traverse((mesh) => {
          if (!mesh.isMesh) return;
          const src = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
          for (const p of spec.placements) {
            o.position.set(p.x, p.y || 0, p.z);
            o.rotation.set(0, p.rotY || 0, 0);
            o.scale.setScalar(p.scale || 1);
            o.updateMatrix();
            const mat = new THREE.Matrix4().multiplyMatrices(o.matrix, norm).multiply(mesh.matrixWorld);
            items.push({ geo: mesh.geometry, src, matrix: mat, tint: spec.tint ?? null });
          }
        });
      }
      const anyShadow = members.some(m => m.spec.castShadow);
      const anyReceive = members.some(m => m.spec.receiveShadow !== false);
      const buckets = buildAtlasBuckets(items, { name: groupName });
      if (buckets) {
        const meshes = buckets.map((b, idx) => {
          const mesh = new THREE.Mesh(b.geometry, b.material);
          mesh.name = groupName;
          mesh.castShadow = anyShadow && idx === 0;
          mesh.receiveShadow = anyReceive;
          mesh.matrixAutoUpdate = false;
          mesh.updateMatrix();
          parent.add(mesh);
          return mesh;
        });
        for (const { key } of members) result[key] = meshes;
      } else {
        for (const { key, spec, model } of members) {
          result[key] = instanceModel(parent, model, spec.placements, { ...spec, name: key });
        }
      }
    }
    return result;
  });
}
