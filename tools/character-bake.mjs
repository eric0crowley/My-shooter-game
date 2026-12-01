// Professional character LOD for AI/scan models with fragmented UVs (e.g. the Immortal):
//   1. weld to the canonical (position-unique) skinned mesh, top-4 skin weights
//   2. simplify the geometry freely (no UV seams left to fight) to the target triangle count
//   3. unwrap a fresh, clean UV atlas with xatlas
//   4. bake the original texture onto the new UVs by casting rays along the low-poly normal
//      into the high-poly mesh (closest-point fallback), then dilate the gutters
//   5. keep the model's OWN skeleton (bones, inverse binds); put it on the ground (feet y=0),
//      scale to `height` metres, face +Z; animations are handled by character-clips.mjs
//
// GLTF_TOOLS=$HOME/.cache/gt/node_modules node tools/character-bake.mjs src.glb out.glb [tris=30000] [tex=2048] [height=1.8]
// Needs (outside the repo, never shipped): @gltf-transform/*, draco3dgltf, meshoptimizer, sharp, xatlasjs, three-mesh-bvh, three
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const TOOLS = process.env.GLTF_TOOLS;
if (!TOOLS) throw new Error('set GLTF_TOOLS to a node_modules folder with the tool packages');
const req = createRequire(path.join(TOOLS, 'x.js'));
const imp = (m) => import(pathToFileURL(req.resolve(m)).href);
const { NodeIO } = await imp('@gltf-transform/core');
const { ALL_EXTENSIONS } = await imp('@gltf-transform/extensions');
const { prune, dequantize } = await imp('@gltf-transform/functions');
const { MeshoptSimplifier } = await imp('meshoptimizer');
const draco3d = (await imp('draco3dgltf')).default;
const sharp = (await imp('sharp')).default;
const THREE = await import(pathToFileURL(path.join(TOOLS, 'three/build/three.module.js')).href);
const { MeshBVH } = await import(pathToFileURL(path.join(TOOLS, 'three-mesh-bvh/src/index.js')).href);
const { Api } = await import(pathToFileURL(path.join(TOOLS, 'xatlasjs/dist/node/api.mjs')).href);
const createXAtlasModule = (await import(pathToFileURL(path.join(TOOLS, 'xatlasjs/dist/node/xatlas.js')).href)).default;

const [inF, outF, TRIS = '30000', TEX = '2048', HEIGHT = '1.8'] = process.argv.slice(2);
const T0 = Date.now(); const log = (...a) => console.log(`[${((Date.now() - T0) / 1000).toFixed(1)}s]`, ...a);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() });
const doc = await io.read(inF);
await doc.transform(dequantize()); // already-baked (KHR_mesh_quantization) input, e.g. re-baking a LOD from model-hi.glb
const root = doc.getRoot();
for (const a of root.listAnimations()) { // clips are handled by character-clips.mjs
  for (const sm of a.listSamplers()) { const i = sm.getInput(), o = sm.getOutput(); sm.dispose(); i?.dispose(); o?.dispose(); }
  for (const ch of a.listChannels()) ch.dispose();
  a.dispose();
}
const prim = root.listMeshes()[0].listPrimitives()[0];
const P = prim.getAttribute('POSITION').getArray(), UV = prim.getAttribute('TEXCOORD_0').getArray();
const J0 = prim.getAttribute('JOINTS_0'), W0 = prim.getAttribute('WEIGHTS_0'), J1 = prim.getAttribute('JOINTS_1'), W1 = prim.getAttribute('WEIGHTS_1');
const I = Uint32Array.from(prim.getIndices().getArray());
const nv = P.length / 3, nt = I.length / 3;

// ---------- 1. canonical mesh ----------
const keyOf = (i) => `${P[i * 3]},${P[i * 3 + 1]},${P[i * 3 + 2]}`;
const canon = new Int32Array(nv); const firstOf = []; const seen = new Map();
for (let i = 0; i < nv; i++) { const k = keyOf(i); let c = seen.get(k); if (c === undefined) { c = firstOf.length; seen.set(k, c); firstOf.push(i); } canon[i] = c; }
seen.clear();
const nc = firstOf.length;
const CP = new Float32Array(nc * 3), CJ = new Uint16Array(nc * 4), CW = new Float32Array(nc * 4);
const a4 = [0, 0, 0, 0], b4 = [0, 0, 0, 0], c4 = [0, 0, 0, 0], d4 = [0, 0, 0, 0];
for (let c = 0; c < nc; c++) {
  const i = firstOf[c]; CP.set(P.subarray(i * 3, i * 3 + 3), c * 3);
  J0.getElement(i, a4); W0.getElement(i, b4);
  const m = new Map(); a4.forEach((j, k) => { if (b4[k] > 0) m.set(j, (m.get(j) || 0) + b4[k]); });
  if (J1) { J1.getElement(i, c4); W1.getElement(i, d4); c4.forEach((j, k) => { if (d4[k] > 0) m.set(j, (m.get(j) || 0) + d4[k]); }); }
  const top = [...m].sort((x, y) => y[1] - x[1]).slice(0, 4); const s = top.reduce((x, y) => x + y[1], 0) || 1;
  top.forEach(([j, w], k) => { CJ[c * 4 + k] = j; CW[c * 4 + k] = w / s; });
}
const CI = new Uint32Array(I.length); for (let t = 0; t < I.length; t++) CI[t] = canon[I[t]];
log('canonical', nc, 'verts', nt, 'tris');

// ---------- 2. simplify ----------
await MeshoptSimplifier.ready;
const target = +TRIS;
let [LI, err] = MeshoptSimplifier.simplify(CI, CP, 3, target * 3, 0.02, []);
log('simplified →', LI.length / 3, 'tris, rel. error', err.toFixed(5));
// compact
const remap = new Int32Array(nc).fill(-1); const keep = [];
for (const v of LI) if (remap[v] < 0) { remap[v] = keep.length; keep.push(v); }
const lv = keep.length;
const LP = new Float32Array(lv * 3), LJ = new Uint16Array(lv * 4), LW = new Float32Array(lv * 4);
keep.forEach((c, k) => { LP.set(CP.subarray(c * 3, c * 3 + 3), k * 3); LJ.set(CJ.subarray(c * 4, c * 4 + 4), k * 4); LW.set(CW.subarray(c * 4, c * 4 + 4), k * 4); });
const LIdx = new Uint32Array(LI.length); for (let i = 0; i < LI.length; i++) LIdx[i] = remap[LI[i]];
// smooth normals (angle-weighted)
function normalsOf(pos, idx) {
  const n = new Float32Array(pos.length); const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), fn = new THREE.Vector3();
  for (let t = 0; t < idx.length; t += 3) {
    const ia = idx[t], ib = idx[t + 1], ic = idx[t + 2];
    a.fromArray(pos, ia * 3); b.fromArray(pos, ib * 3); c.fromArray(pos, ic * 3);
    fn.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a)); if (fn.lengthSq() === 0) continue; fn.normalize();
    for (const [v, p, q] of [[ia, b, c], [ib, c, a], [ic, a, b]]) {
      const o = v === ia ? a : v === ib ? b : c;
      const ang = e1.subVectors(p, o).normalize().angleTo(e2.subVectors(q, o).normalize());
      n[v * 3] += fn.x * ang; n[v * 3 + 1] += fn.y * ang; n[v * 3 + 2] += fn.z * ang;
    }
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  return n;
}
const LN = normalsOf(LP, LIdx);

// ---------- 3. UV atlas ----------
const XA = Api(createXAtlasModule);
const xa = await new Promise((res) => { const x = new XA(() => res(x), (p, d) => path.join(TOOLS, 'xatlasjs/dist/node', p)); });
xa.createAtlas();
if (lv > 65535) throw new Error('xatlas wrapper uses 16-bit indices: lower the triangle target');
xa.addMesh(Uint16Array.from(LIdx), LP, LN, null, 'body', true, false, 1);
const texSize = +TEX;
const atlas = xa.generateAtlas({ maxIterations: 4, normalDeviationWeight: 2.5, normalSeamWeight: 4, roundnessWeight: .05, straightnessWeight: 6, maxCost: 2.5 },
  { resolution: texSize, padding: Math.max(4, texSize / 256), bilinear: true, rotateCharts: true, bruteForce: false, blockAlign: false }, true);
const am = atlas.meshes[0];
const AW = atlas.width, AH = atlas.height;
const XV = am.vertexCount, XIdx = Uint32Array.from(am.index), old = am.oldIndexes, xc = am.vertex.coords1;
let umax = 0; for (let i = 0; i < xc.length; i++) umax = Math.max(umax, xc[i]);
const pixelUV = umax > 1.5; // wrapper returns texel units
const XP = new Float32Array(XV * 3), XN = new Float32Array(XV * 3), XUV = new Float32Array(XV * 2), XJ = new Uint16Array(XV * 4), XW = new Float32Array(XV * 4);
for (let i = 0; i < XV; i++) {
  const o = old[i];
  XP.set(LP.subarray(o * 3, o * 3 + 3), i * 3); XN.set(LN.subarray(o * 3, o * 3 + 3), i * 3);
  XJ.set(LJ.subarray(o * 4, o * 4 + 4), i * 4); XW.set(LW.subarray(o * 4, o * 4 + 4), i * 4);
  XUV[i * 2] = pixelUV ? xc[i * 2] / AW : xc[i * 2]; XUV[i * 2 + 1] = pixelUV ? xc[i * 2 + 1] / AH : xc[i * 2 + 1];
}
log('atlas', AW, 'x', AH, 'charts→ verts', XV, '(was', lv + ')', pixelUV ? 'texel uv' : 'unit uv');

// ---------- 4. bake ----------
const img = sharp(Buffer.from(prim.getMaterial().getBaseColorTexture().getImage()));
const { data: SRC, info: SI } = await img.removeAlpha().raw().toBuffer({ resolveWithObject: true });
const sample = (u, v, out, o) => { // bilinear, glTF uv (v down)
  u = ((u % 1) + 1) % 1; v = ((v % 1) + 1) % 1;
  const x = u * SI.width - .5, y = v * SI.height - .5, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  for (let ch = 0; ch < 3; ch++) {
    const px = (xx, yy) => SRC[(((yy + SI.height) % SI.height) * SI.width + ((xx + SI.width) % SI.width)) * 3 + ch];
    out[o + ch] = (px(x0, y0) * (1 - fx) + px(x0 + 1, y0) * fx) * (1 - fy) + (px(x0, y0 + 1) * (1 - fx) + px(x0 + 1, y0 + 1) * fx) * fy;
  }
};
const hiGeo = new THREE.BufferGeometry();
hiGeo.setAttribute('position', new THREE.BufferAttribute(P, 3));
hiGeo.setIndex(new THREE.BufferAttribute(Uint32Array.from(I), 1));
const bvh = new MeshBVH(hiGeo, { maxLeafTris: 8 });
const HI = hiGeo.index.array; // MeshBVH reorders triangles: always resolve faces through this
log('bvh ready');
const OUT = new Uint8Array(texSize * texSize * 3), MASK = new Uint8Array(texSize * texSize);
const ray = new THREE.Ray(), pt = new THREE.Vector3(), nrm = new THREE.Vector3(), tmp = new THREE.Vector3();
const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), bary = new THREE.Vector3();
const scale = (() => { const bb = new THREE.Box3().setFromBufferAttribute(hiGeo.attributes.position); return bb.getSize(tmp).y; })();
const reach = scale * .03; // 3% of height (~5 cm)
const rgb = [0, 0, 0]; const hitInfo = { point: new THREE.Vector3(), faceIndex: -1, distance: 0 };
let rays = 0, fall = 0;
function colorAtHit(face, p, out, o) {
  const ia = HI[face * 3], ib = HI[face * 3 + 1], ic = HI[face * 3 + 2];
  A.fromArray(P, ia * 3); B.fromArray(P, ib * 3); C.fromArray(P, ic * 3);
  THREE.Triangle.getBarycoord(p, A, B, C, bary);
  const u = UV[ia * 2] * bary.x + UV[ib * 2] * bary.y + UV[ic * 2] * bary.z;
  const v = UV[ia * 2 + 1] * bary.x + UV[ib * 2 + 1] * bary.y + UV[ic * 2 + 1] * bary.z;
  sample(u, v, out, o);
}
for (let t = 0; t < XIdx.length; t += 3) {
  const ia = XIdx[t], ib = XIdx[t + 1], ic = XIdx[t + 2];
  const ax = XUV[ia * 2] * texSize, ay = XUV[ia * 2 + 1] * texSize, bx = XUV[ib * 2] * texSize, by = XUV[ib * 2 + 1] * texSize, cx = XUV[ic * 2] * texSize, cy = XUV[ic * 2 + 1] * texSize;
  const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy); if (Math.abs(den) < 1e-12) continue;
  const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx) - 1)), x1 = Math.min(texSize - 1, Math.ceil(Math.max(ax, bx, cx) + 1));
  const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy) - 1)), y1 = Math.min(texSize - 1, Math.ceil(Math.max(ay, by, cy) + 1));
  const eps = -1.2 / Math.sqrt(Math.abs(den)); // conservative: include texels touching the edge
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const px = x + .5, py = y + .5;
    let w0 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / den, w1 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / den, w2 = 1 - w0 - w1;
    if (w0 < eps || w1 < eps || w2 < eps) continue;
    const id = y * texSize + x; if (MASK[id] === 2) continue;
    const inside = w0 >= 0 && w1 >= 0 && w2 >= 0;
    w0 = Math.max(0, w0); w1 = Math.max(0, w1); w2 = Math.max(0, w2); const s = w0 + w1 + w2; w0 /= s; w1 /= s; w2 /= s;
    pt.set(XP[ia * 3] * w0 + XP[ib * 3] * w1 + XP[ic * 3] * w2, XP[ia * 3 + 1] * w0 + XP[ib * 3 + 1] * w1 + XP[ic * 3 + 1] * w2, XP[ia * 3 + 2] * w0 + XP[ib * 3 + 2] * w1 + XP[ic * 3 + 2] * w2);
    nrm.set(XN[ia * 3] * w0 + XN[ib * 3] * w1 + XN[ic * 3] * w2, XN[ia * 3 + 1] * w0 + XN[ib * 3 + 1] * w1 + XN[ic * 3 + 1] * w2, XN[ia * 3 + 2] * w0 + XN[ib * 3 + 2] * w1 + XN[ic * 3 + 2] * w2).normalize();
    // outside → in along -n (first surface = the visible one), then inside → out, then closest point
    rays++;
    // one ray through the surface along -n; keep the hit NEAREST to the low-poly point (not the first:
    // the first can be a neighbouring layer, e.g. the hood rim in front of the face)
    ray.origin.copy(pt).addScaledVector(nrm, reach); ray.direction.copy(nrm).negate();
    let hit = null, best = Infinity;
    for (const h of bvh.raycast(ray, THREE.DoubleSide, 0, reach * 2)) { const dd = Math.abs(h.distance - reach); if (dd < best) { best = dd; hit = h; } }
    if (hit) colorAtHit(hit.faceIndex, hit.point, rgb, 0);
    else { fall++; bvh.closestPointToPoint(pt, hitInfo); colorAtHit(hitInfo.faceIndex, hitInfo.point, rgb, 0); }
    OUT[id * 3] = rgb[0]; OUT[id * 3 + 1] = rgb[1]; OUT[id * 3 + 2] = rgb[2]; MASK[id] = inside ? 2 : 1;
  }
}
log('baked', rays, 'texels; closest-point fallbacks', fall);
// dilate gutters so mip-maps never bleed the background in
for (let pass = 0; pass < 24; pass++) {
  const add = [];
  for (let y = 0; y < texSize; y++) for (let x = 0; x < texSize; x++) {
    const id = y * texSize + x; if (MASK[id]) continue;
    let r = 0, g = 0, b = 0, n = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= texSize || yy >= texSize) continue;
      const j = yy * texSize + xx; if (!MASK[j]) continue; r += OUT[j * 3]; g += OUT[j * 3 + 1]; b += OUT[j * 3 + 2]; n++;
    }
    if (n) add.push([id, r / n, g / n, b / n]);
  }
  if (!add.length) break;
  for (const [id, r, g, b] of add) { OUT[id * 3] = r; OUT[id * 3 + 1] = g; OUT[id * 3 + 2] = b; MASK[id] = 1; }
}
const webp = await sharp(Buffer.from(OUT), { raw: { width: texSize, height: texSize, channels: 3 } }).webp({ quality: 90, effort: 6, smartSubsample: true }).toBuffer();
await sharp(Buffer.from(OUT), { raw: { width: texSize, height: texSize, channels: 3 } }).png().toFile(outF.replace(/\.glb$/, '-basecolor.png'));
log('texture', texSize, (webp.length / 1e3).toFixed(0) + 'KB webp');

// ---------- 5. write: own skeleton, on the ground, +Z ----------
const mk = (type, arr, size) => doc.createAccessor().setType(type).setArray(arr);
for (const s of prim.listSemantics()) { const a = prim.getAttribute(s); prim.setAttribute(s, null); }
prim.setAttribute('POSITION', mk('VEC3', XP)).setAttribute('NORMAL', mk('VEC3', XN)).setAttribute('TEXCOORD_0', mk('VEC2', XUV))
  .setAttribute('JOINTS_0', mk('VEC4', XJ)).setAttribute('WEIGHTS_0', mk('VEC4', XW))
  .setIndices(mk('SCALAR', XV < 65535 ? Uint16Array.from(XIdx) : XIdx));
const tex = prim.getMaterial().getBaseColorTexture();
tex.setImage(new Uint8Array(webp)).setMimeType('image/webp').setURI('basecolor.webp');
const mat = prim.getMaterial().setName('immortal').setMetallicFactor(0).setRoughnessFactor(.9);
for (const e of root.listExtensionsUsed()) e.dispose(); // draco (decoded) + unlit (the game picks the shading)
if (!root.listExtensionsUsed().some(e => e.extensionName === 'EXT_texture_webp')) {
  const { EXTTextureWebP } = await imp('@gltf-transform/extensions'); doc.createExtension(EXTTextureWebP).setRequired(false);
}
// ground + scale: wrap the skeleton root in "Armature" (feet → y=0, height → HEIGHT m)
const bb = new THREE.Box3().setFromBufferAttribute(new THREE.BufferAttribute(XP, 3));
const s = +HEIGHT / (bb.max.y - bb.min.y);
const scene = root.listScenes()[0];
const skin = root.listSkins()[0];
const hips = skin.listJoints()[0];
const arm = doc.createNode('Armature').setScale([s, s, s]).setTranslation([0, -bb.min.y * s, 0]);
for (const n of scene.listChildren()) { scene.removeChild(n); arm.addChild(n); }
scene.addChild(arm);
skin.setSkeleton(arm);
const { PropertyType } = await imp('@gltf-transform/core');
for (const a of root.listAccessors()) if (!a.listParents().some(p => p.propertyType !== PropertyType.ROOT)) a.dispose(); // orphans of disposed clips
const { quantize } = await imp('@gltf-transform/functions');
await doc.transform(prune(), quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12, quantizeWeight: 8 }));
await new NodeIO().registerExtensions(ALL_EXTENSIONS).write(outF, doc);
log('wrote', outF, 'tris', XIdx.length / 3, 'verts', XV, 'scale', s.toFixed(4), 'bbox', bb.min.y.toFixed(3), bb.max.y.toFixed(3));
