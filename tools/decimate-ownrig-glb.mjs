// Decimates existing 52-bone OwnRig GLBs (EXT_meshopt_compression) to mobile tri/texture budgets.
// Never touches protected characters (immortal, soldier).
// Usage: node tools/decimate-ownrig-glb.mjs [comma-ids]
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import { MeshoptEncoder } from 'meshoptimizer/encoder';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready, MeshoptDecoder.ready]);

const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const charRoot = path.join(repo, 'public/assets/characters');
const PROTECTED = new Set(['immortal', 'soldier']);
const TARGET_TRIS = Math.max(4000, Number(process.env.RODIN_TARGET_TRIS) || 20000);
const ids = (process.argv[2] || 'trooper,heavy,sniper,walker,screamer,mutant')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const COMP_BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const COMP_ARRAY = {
  5120: Int8Array,
  5121: Uint8Array,
  5122: Int16Array,
  5123: Uint16Array,
  5125: Uint32Array,
  5126: Float32Array,
};
const TYPE_COMPS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

function parseGlb(buf) {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('Not a GLB');
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binOff = 20 + jsonLen;
  const binLen = binOff + 8 <= buf.length ? buf.readUInt32LE(binOff) : 0;
  const bin = binLen > 0 ? buf.subarray(binOff + 8, binOff + 8 + binLen) : Buffer.alloc(0);
  return { gltf, bin };
}

function packGlb(gltf, binary) {
  gltf.buffers = [{ byteLength: binary.length }];
  let json = Buffer.from(JSON.stringify(gltf));
  if (json.length % 4) json = Buffer.concat([json, Buffer.alloc(4 - (json.length % 4), 0x20)]);
  const paddedBin = binary.length % 4 ? Buffer.concat([binary, Buffer.alloc(4 - (binary.length % 4))]) : binary;
  const header = Buffer.alloc(20);
  header.write('glTF', 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + json.length + paddedBin.length, 8);
  header.writeUInt32LE(json.length, 12);
  header.write('JSON', 16);
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(paddedBin.length, 0);
  binHeader.write('BIN\0', 4);
  return Buffer.concat([header, json, binHeader, paddedBin]);
}

function decodeAccessor(gltf, bin, accIndex) {
  const acc = gltf.accessors[accIndex];
  const view = gltf.bufferViews[acc.bufferView];
  const compBytes = COMP_BYTES[acc.componentType];
  const nComp = TYPE_COMPS[acc.type];
  const stride = compBytes * nComp;
  const ext = view.extensions?.EXT_meshopt_compression;
  const raw = Buffer.alloc(acc.count * stride);
  if (ext) {
    const srcOff = ext.byteOffset ?? view.byteOffset ?? 0;
    const slice = bin.subarray(srcOff, srcOff + ext.byteLength);
    MeshoptDecoder.decodeGltfBuffer(
      new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength),
      ext.count,
      ext.byteStride,
      new Uint8Array(slice.buffer, slice.byteOffset, slice.byteLength),
      ext.mode,
      ext.filter || 'NONE',
    );
  } else {
    const base = (view.byteOffset || 0) + (acc.byteOffset || 0);
    const srcStride = view.byteStride || stride;
    if (srcStride === stride) {
      bin.copy(raw, 0, base, base + acc.count * stride);
    } else {
      for (let i = 0; i < acc.count; i++) bin.copy(raw, i * stride, base + i * srcStride, base + i * srcStride + stride);
    }
  }
  const Typed = COMP_ARRAY[acc.componentType];
  return new Typed(raw.buffer, raw.byteOffset, acc.count * nComp);
}

function optimizeJpeg(bytes, id) {
  if (bytes.length <= 280 * 1024) return bytes;
  const tmpIn = path.join(os.tmpdir(), `decimate-${id}-in.jpg`);
  const tmpOut = path.join(os.tmpdir(), `decimate-${id}-out.jpg`);
  try {
    fs.writeFileSync(tmpIn, bytes);
    execFileSync('convert', [tmpIn, '-resize', '1024x1024>', '-quality', '88', tmpOut]);
    const out = fs.readFileSync(tmpOut);
    return out.length < bytes.length ? out : bytes;
  } catch {
    return bytes;
  } finally {
    try { fs.unlinkSync(tmpIn); } catch {}
    try { fs.unlinkSync(tmpOut); } catch {}
  }
}

function decimateCharacter(id) {
  if (PROTECTED.has(id)) throw new Error(`Refusing to modify protected character: ${id}`);
  const file = path.join(charRoot, id, 'model.glb');
  const rawBuf = fs.readFileSync(file);
  const { gltf, bin } = parseGlb(rawBuf);
  if (!gltf.meshes?.length || gltf.meshes[0].primitives.length !== 1) {
    throw new Error(`${id}: expected single-primitive OwnRig GLB`);
  }
  const prim = gltf.meshes[0].primitives[0];
  const positions = decodeAccessor(gltf, bin, prim.attributes.POSITION);
  const normals = decodeAccessor(gltf, bin, prim.attributes.NORMAL);
  const uvs = decodeAccessor(gltf, bin, prim.attributes.TEXCOORD_0);
  const joints = decodeAccessor(gltf, bin, prim.attributes.JOINTS_0);
  const weights = decodeAccessor(gltf, bin, prim.attributes.WEIGHTS_0);
  const indices = new Uint32Array(decodeAccessor(gltf, bin, prim.indices));
  const invBind = decodeAccessor(gltf, bin, gltf.skins[0].inverseBindMatrices);
  const origTris = indices.length / 3;

  const targetCount = Math.min(origTris, TARGET_TRIS) * 3;
  let [simplifiedIndices, simplifyError] = MeshoptSimplifier.simplify(
    indices,
    positions,
    3,
    targetCount,
    0.08,
    ['LockBorder'],
  );
  if (simplifiedIndices.length / 3 > TARGET_TRIS * 1.1) {
    const srcCount = positions.length / 3;
    const uvAccNorm = gltf.accessors[prim.attributes.TEXCOORD_0];
    const uvScale = uvAccNorm.componentType === 5123 && uvAccNorm.normalized ? 1 / 65535 : 1;
    const attrs = new Float32Array(srcCount * 5);
    for (let i = 0; i < srcCount; i++) {
      attrs[i * 5] = normals[i * 3];
      attrs[i * 5 + 1] = normals[i * 3 + 1];
      attrs[i * 5 + 2] = normals[i * 3 + 2];
      attrs[i * 5 + 3] = uvs[i * 2] * uvScale;
      attrs[i * 5 + 4] = uvs[i * 2 + 1] * uvScale;
    }
    [simplifiedIndices, simplifyError] = MeshoptSimplifier.simplifyWithAttributes(
      indices,
      positions,
      3,
      attrs,
      5,
      [0.5, 0.5, 0.5, 300, 300],
      null,
      targetCount,
      1.0,
      ['Permissive'],
    );
  }

  const srcCount = positions.length / 3;
  const remap = new Int32Array(srcCount).fill(-1);
  const compactIndices = new Uint32Array(simplifiedIndices.length);
  const cPos = [], cNorm = [], cUv = [], cJoint = [], cWeight = [];
  let pointCount = 0;
  const uvAcc = gltf.accessors[prim.attributes.TEXCOORD_0];
  const wAcc = gltf.accessors[prim.attributes.WEIGHTS_0];

  for (let i = 0; i < simplifiedIndices.length; i++) {
    const old = simplifiedIndices[i];
    let next = remap[old];
    if (next < 0) {
      next = pointCount++;
      remap[old] = next;
      cPos.push(positions[old * 3], positions[old * 3 + 1], positions[old * 3 + 2]);
      cNorm.push(normals[old * 3], normals[old * 3 + 1], normals[old * 3 + 2]);
      cUv.push(uvs[old * 2], uvs[old * 2 + 1]);
      for (let k = 0; k < 4; k++) {
        cJoint.push(joints[old * 4 + k]);
        cWeight.push(weights[old * 4 + k]);
      }
    }
    compactIndices[i] = next;
  }

  const finalPositions = new Float32Array(cPos);
  const finalNormals = new Float32Array(cNorm);
  const finalUvs = uvAcc.componentType === 5123 ? new Uint16Array(cUv) : new Float32Array(cUv);
  const finalJoints = new Uint8Array(cJoint);
  const finalWeights = wAcc.componentType === 5121 ? new Uint8Array(cWeight) : new Float32Array(cWeight);

  // Extract & optionally downscale embedded images
  const images = (gltf.images || []).map((img) => {
    const v = gltf.bufferViews[img.bufferView];
    const slice = bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength);
    const bytes = img.mimeType === 'image/jpeg' ? optimizeJpeg(Buffer.from(slice), id) : Buffer.from(slice);
    return { name: img.name, mimeType: img.mimeType, bytes };
  });

  const outGltf = {
    asset: gltf.asset,
    scene: gltf.scene ?? 0,
    scenes: gltf.scenes,
    nodes: gltf.nodes,
    meshes: [{ name: gltf.meshes[0].name, primitives: [{ attributes: {}, indices: 5, material: 0, mode: 4 }] }],
    skins: [{ ...gltf.skins[0], inverseBindMatrices: 6 }],
    buffers: [],
    bufferViews: [],
    accessors: [],
    materials: gltf.materials,
    images: [],
    textures: gltf.textures,
    samplers: gltf.samplers,
    extensionsUsed: ['EXT_meshopt_compression'],
    extensionsRequired: ['EXT_meshopt_compression'],
  };

  const parts = [];
  let len = 0;
  const pushEncoded = (typed, componentType, type, count, { normalized = false, min = null, max = null } = {}, mode = 'ATTRIBUTES') => {
    while (len % 4) { parts.push(Buffer.alloc(1)); len++; }
    const raw = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
    const stride = COMP_BYTES[componentType] * TYPE_COMPS[type];
    const encoded = Buffer.from(MeshoptEncoder.encodeGltfBuffer(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength), count, stride, mode));
    const byteOffset = len;
    parts.push(encoded);
    len += encoded.length;
    const viewIdx = outGltf.bufferViews.length;
    outGltf.bufferViews.push({
      buffer: 0,
      byteOffset,
      byteLength: encoded.length,
      extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset, byteLength: encoded.length, byteStride: stride, count, mode } },
    });
    const acc = { bufferView: viewIdx, componentType, count, type };
    if (normalized) acc.normalized = true;
    if (min) acc.min = min;
    if (max) acc.max = max;
    const accIdx = outGltf.accessors.length;
    outGltf.accessors.push(acc);
    return accIdx;
  };

  const minPos = [Infinity, Infinity, Infinity], maxPos = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < finalPositions.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      minPos[a] = Math.min(minPos[a], finalPositions[i + a]);
      maxPos[a] = Math.max(maxPos[a], finalPositions[i + a]);
    }
  }
  const p = outGltf.meshes[0].primitives[0];
  p.attributes.POSITION = pushEncoded(finalPositions, 5126, 'VEC3', pointCount, { min: minPos, max: maxPos });
  p.attributes.NORMAL = pushEncoded(finalNormals, 5126, 'VEC3', pointCount);
  p.attributes.TEXCOORD_0 = pushEncoded(finalUvs, uvAcc.componentType, 'VEC2', pointCount, { normalized: !!uvAcc.normalized });
  p.attributes.JOINTS_0 = pushEncoded(finalJoints, 5121, 'VEC4', pointCount);
  p.attributes.WEIGHTS_0 = pushEncoded(finalWeights, wAcc.componentType, 'VEC4', pointCount, { normalized: !!wAcc.normalized });
  p.indices = pushEncoded(compactIndices, 5125, 'SCALAR', compactIndices.length, {}, 'TRIANGLES');
  outGltf.skins[0].inverseBindMatrices = pushEncoded(invBind, 5126, 'MAT4', invBind.length / 16);

  for (const img of images) {
    while (len % 4) { parts.push(Buffer.alloc(1)); len++; }
    const viewIdx = outGltf.bufferViews.length;
    outGltf.bufferViews.push({ buffer: 0, byteOffset: len, byteLength: img.bytes.length });
    parts.push(img.bytes);
    len += img.bytes.length;
    outGltf.images.push({ name: img.name, bufferView: viewIdx, mimeType: img.mimeType });
  }

  const outBuf = packGlb(outGltf, Buffer.concat(parts, len));
  fs.writeFileSync(file, outBuf);
  const newTris = compactIndices.length / 3;
  console.log(`${id.padEnd(9)} ${(rawBuf.length / 1024).toFixed(0)}K (${origTris} tris) -> ${(outBuf.length / 1024).toFixed(0)}K (${newTris} tris) | err ${(simplifyError * 100).toFixed(2)}%`);
}

for (const id of ids) decimateCharacter(id);
