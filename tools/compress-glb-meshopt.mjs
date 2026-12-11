// Roadmap 3.2 — Lossless/exact EXT_meshopt_compression pass for non-protected GLBs
// using the already-installed meshoptimizer package. Never touches protected files
// or Weapon.js viewmodels (carbine/shotgun/view_deagle).
import fs from 'node:fs';
import path from 'node:path';
import { MeshoptEncoder } from 'meshoptimizer/encoder';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);

const PROTECTED = new Set([
  'public/assets/characters/immortal/model.glb',
  'public/assets/characters/soldier/model.glb',
  'public/openstrike/weapons/carbine.glb',
  'public/openstrike/weapons/shotgun.glb',
  'public/third-party/dustline/view_deagle.glb',
]);

const TARGETS = [
  'public/assets/characters/soldier/model-hi.glb',
  'public/assets/characters/soldier/clips-lobby.glb',
  'public/assets/characters/immortal/model-hi.glb',
  'public/assets/characters/immortal/clips-lobby.glb',
  'public/third-party/sketchfab/operators/ksk.glb',
  'public/third-party/sketchfab/operators/jungle.glb',
  'public/third-party/sketchfab/desert/shop.glb',
  'public/third-party/sketchfab/crates-tarp.glb',
  'public/openstrike/characters/operator.glb',
  'public/third-party/quaternius/zombie_a.glb',
  'public/third-party/quaternius/zombie_b.glb',
  'public/third-party/quaternius/zombie_c.glb',
];

const COMP_BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const TYPE_COMPS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

function parseGlb(buf) {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('Not a GLB');
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binOff = 20 + jsonLen;
  const binLen = binOff + 8 <= buf.length ? buf.readUInt32LE(binOff) : 0;
  const bin = binLen > 0 ? buf.subarray(binOff + 8, binOff + 8 + binLen) : Buffer.alloc(0);
  return { json, bin };
}

function packGlb(json, bin) {
  let jbuf = Buffer.from(JSON.stringify(json), 'utf8');
  while (jbuf.length % 4) jbuf = Buffer.concat([jbuf, Buffer.from([0x20])]);
  let bbuf = bin;
  while (bbuf.length % 4) bbuf = Buffer.concat([bbuf, Buffer.from([0x00])]);
  const total = 12 + 8 + jbuf.length + 8 + bbuf.length;
  const out = Buffer.alloc(total);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(total, 8);
  out.writeUInt32LE(jbuf.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  jbuf.copy(out, 20);
  const bo = 20 + jbuf.length;
  out.writeUInt32LE(bbuf.length, bo);
  out.writeUInt32LE(0x004e4942, bo + 4);
  bbuf.copy(out, bo + 8);
  return out;
}

function extractAccessorBytes(acc, views, bin) {
  const cBytes = COMP_BYTES[acc.componentType];
  const nComp = TYPE_COMPS[acc.type];
  const elemSize = cBytes * nComp;
  const out = Buffer.alloc(acc.count * elemSize);
  if (acc.bufferView == null) return out;
  const view = views[acc.bufferView];
  const srcStride = view.byteStride || elemSize;
  const base = (view.byteOffset || 0) + (acc.byteOffset || 0);
  if (srcStride === elemSize) {
    bin.copy(out, 0, base, base + acc.count * elemSize);
  } else {
    for (let i = 0; i < acc.count; i++) {
      bin.copy(out, i * elemSize, base + i * srcStride, base + i * srcStride + elemSize);
    }
  }
  return { bytes: out, elemSize };
}

function summarizeScene(gltf) {
  let meshes = 0, verts = 0, indices = 0;
  gltf.scene.traverse((o) => {
    if (o.isMesh && o.geometry) {
      meshes++;
      verts += o.geometry.attributes.position?.count || 0;
      indices += o.geometry.index?.count || 0;
    }
  });
  return {
    meshes,
    verts,
    indices,
    anims: (gltf.animations || []).length,
    tracks: (gltf.animations || []).reduce((s, a) => s + a.tracks.length, 0),
  };
}

const stripImagesForVerify = (buf) => {
  const { json, bin } = parseGlb(buf);
  delete json.images; delete json.textures;
  for (const m of json.materials || []) {
    delete m.pbrMetallicRoughness?.baseColorTexture;
    delete m.pbrMetallicRoughness?.metallicRoughnessTexture;
    delete m.normalTexture;
    delete m.occlusionTexture;
    delete m.emissiveTexture;
  }
  return packGlb(json, bin);
};

const loadVerify = (buf) => new Promise((resolve, reject) => {
  const stripped = stripImagesForVerify(buf);
  const ab = stripped.buffer.slice(stripped.byteOffset, stripped.byteOffset + stripped.byteLength);
  new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parse(ab, '', resolve, reject);
});

async function compressFile(relPath, { dryRun = false } = {}) {
  if (PROTECTED.has(relPath)) return { relPath, skipped: 'protected' };
  const abs = path.resolve(relPath);
  if (!fs.existsSync(abs)) return { relPath, skipped: 'missing' };
  const origBuf = fs.readFileSync(abs);
  const { json, bin } = parseGlb(origBuf);
  if ((json.extensionsUsed || []).includes('EXT_meshopt_compression')) {
    return { relPath, skipped: 'already-meshopt', before: origBuf.length, after: origBuf.length };
  }
  if ((json.buffers || []).length !== 1 || (json.extensionsRequired || []).some((e) => e !== 'EXT_texture_webp' && e !== 'KHR_mesh_quantization')) {
    return { relPath, skipped: 'unsupported-extensions', before: origBuf.length, after: origBuf.length };
  }

  const origViews = json.bufferViews || [];
  const origAccessors = json.accessors || [];
  const indexAccessors = new Set();
  for (const m of json.meshes || []) {
    for (const p of m.primitives || []) {
      if (p.indices != null) indexAccessors.add(p.indices);
    }
  }

  // Track which bufferViews belong to images (keep verbatim) vs accessors
  const imageViews = new Set((json.images || []).map((im) => im.bufferView).filter((v) => v != null));
  const usedRawViews = new Set();
  const newViews = [];
  const newParts = [];
  let newBinLen = 0;

  const pushRaw = (slice) => {
    while (newBinLen % 4) { newParts.push(Buffer.alloc(1)); newBinLen++; }
    const byteOffset = newBinLen;
    newParts.push(slice);
    newBinLen += slice.length;
    const idx = newViews.length;
    newViews.push({ buffer: 0, byteOffset, byteLength: slice.length });
    return idx;
  };

  // Preserve image bufferViews first
  const imageViewRemap = new Map();
  for (const iv of imageViews) {
    const v = origViews[iv];
    const slice = bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength);
    imageViewRemap.set(iv, pushRaw(slice));
    usedRawViews.add(iv);
  }
  for (const im of json.images || []) {
    if (im.bufferView != null) im.bufferView = imageViewRemap.get(im.bufferView);
  }

  // Re-pack each accessor individually so interleaved/shared views encode cleanly
  let encodedCount = 0;
  for (let ai = 0; ai < origAccessors.length; ai++) {
    const acc = origAccessors[ai];
    if (acc.bufferView == null) continue;
    const { bytes, elemSize } = extractAccessorBytes(acc, origViews, bin);
    acc.byteOffset = 0;
    const isTri = indexAccessors.has(ai) && (acc.componentType === 5123 || acc.componentType === 5125) && acc.count % 3 === 0;
    const canAttr = !indexAccessors.has(ai) && elemSize % 4 === 0 && acc.count > 0;
    if (isTri || canAttr) {
      const mode = isTri ? 'TRIANGLES' : 'ATTRIBUTES';
      const encoded = Buffer.from(MeshoptEncoder.encodeGltfBuffer(
        new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
        acc.count,
        elemSize,
        mode,
      ));
      while (newBinLen % 4) { newParts.push(Buffer.alloc(1)); newBinLen++; }
      const byteOffset = newBinLen;
      newParts.push(encoded);
      newBinLen += encoded.length;
      acc.bufferView = newViews.length;
      newViews.push({
        buffer: 0,
        byteOffset,
        byteLength: encoded.length,
        extensions: {
          EXT_meshopt_compression: {
            buffer: 0,
            byteOffset,
            byteLength: encoded.length,
            byteStride: elemSize,
            count: acc.count,
            mode,
          },
        },
      });
      encodedCount++;
    } else {
      acc.bufferView = pushRaw(bytes);
    }
  }

  if (!encodedCount) return { relPath, skipped: 'nothing-encoded', before: origBuf.length, after: origBuf.length };

  json.bufferViews = newViews;
  json.buffers = [{ byteLength: newBinLen }];
  const extUsed = new Set(json.extensionsUsed || []);
  extUsed.add('EXT_meshopt_compression');
  json.extensionsUsed = [...extUsed];
  const extReq = new Set(json.extensionsRequired || []);
  extReq.add('EXT_meshopt_compression');
  json.extensionsRequired = [...extReq];

  const nextBuf = packGlb(json, Buffer.concat(newParts, newBinLen));
  if (nextBuf.length >= origBuf.length * 0.97) {
    return { relPath, skipped: 'no-gain', before: origBuf.length, after: nextBuf.length };
  }

  // Round-trip structural verification before writing to disk
  const [origParsed, nextParsed] = await Promise.all([loadVerify(origBuf), loadVerify(nextBuf)]);
  const s0 = summarizeScene(origParsed);
  const s1 = summarizeScene(nextParsed);
  if (JSON.stringify(s0) !== JSON.stringify(s1)) {
    throw new Error(`${relPath}: structural mismatch after meshopt: ${JSON.stringify(s0)} vs ${JSON.stringify(s1)}`);
  }

  if (!dryRun) fs.writeFileSync(abs, nextBuf);
  return { relPath, compressed: true, before: origBuf.length, after: nextBuf.length, summary: s1 };
}

const dryRun = process.argv.includes('--dry-run');
let totalBefore = 0, totalAfter = 0;
for (const t of TARGETS) {
  const res = await compressFile(t, { dryRun });
  if (res.before) {
    totalBefore += res.before;
    totalAfter += res.after;
  }
  const mb = (n) => `${(n / 1048576).toFixed(2)} MB`;
  if (res.compressed) {
    console.log(`COMPRESSED ${t}: ${mb(res.before)} -> ${mb(res.after)} (${Math.round((1 - res.after / res.before) * 100)}% saved)`);
  } else {
    console.log(`SKIPPED    ${t}: ${res.skipped}${res.before ? ` (${mb(res.before)})` : ''}`);
  }
}
console.log(`TOTAL: ${(totalBefore / 1048576).toFixed(2)} MB -> ${(totalAfter / 1048576).toFixed(2)} MB (saved ${((totalBefore - totalAfter) / 1048576).toFixed(2)} MB)`);
