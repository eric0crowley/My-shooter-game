// Converts the recovered Rodin Draco mesh + .rodinrig packages into standalone,
// skinned glTF binary assets for this game's existing 52-bone OwnRig pipeline.
// Usage: node tools/convert-rodin-characters.mjs [ingest-root] [output-root] [comma-ids]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import { MeshoptEncoder } from 'meshoptimizer/encoder';

await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready]);

const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const ingestRoot = path.resolve(process.argv[2] || '/home/user/.cache/character-ingest');
const outputRoot = path.resolve(process.argv[3] || path.join(repo, 'public/assets/characters'));
const requestedIds = process.argv[4] ? process.argv[4].split(',').map((s) => s.trim()).filter(Boolean) : ['trooper', 'heavy', 'sniper'];
const cacheDecoderDir = '/home/user/.cache/immortal-pipeline-reference';
const threeDecoderDir = path.join(repo, 'node_modules/three/examples/jsm/libs/draco');
const decoderDir = fs.existsSync(path.join(cacheDecoderDir, 'draco_decoder.js')) ? cacheDecoderDir : threeDecoderDir;
let DracoModule;
if (decoderDir === cacheDecoderDir) {
  DracoModule = (await import(pathToFileURL(path.join(decoderDir, 'draco_decoder.js')))).default;
} else {
  const req = createRequire(import.meta.url);
  const code = fs.readFileSync(path.join(decoderDir, 'draco_decoder.js'), 'utf8');
  DracoModule = new Function('require', '__dirname', `${code}; return DracoDecoderModule;`)(req, decoderDir);
}
const draco = await DracoModule({ wasmBinary: fs.readFileSync(path.join(decoderDir, 'draco_decoder.wasm')) });

function locate(root, character, suffixes, required = true) {
  const list = Array.isArray(suffixes) ? suffixes : [suffixes];
  const base = path.join(root, character);
  const entries = fs.readdirSync(base, { recursive: true }).map((entry) => path.join(base, String(entry)));
  for (const suffix of list) {
    const found = entries.find((file) => file.endsWith(suffix));
    if (found) return found;
  }
  if (required) throw new Error(`${character}: missing ${list.join(' or ')}`);
  return null;
}

function decodeArray(decoder, geometry, attr, ArrayType = Float32Array) {
  const count = geometry.num_points() * attr.num_components();
  const byteLength = count * ArrayType.BYTES_PER_ELEMENT;
  const ptr = draco._malloc(byteLength);
  try {
    const dtype = ArrayType === Float32Array ? draco.DT_FLOAT32 : draco.DT_UINT32;
    if (!decoder.GetAttributeDataArrayForAllPoints(geometry, attr, dtype, byteLength, ptr)) throw new Error('Draco attribute decode failed');
    return new ArrayType(draco.HEAPU8.buffer, ptr, count).slice();
  } finally { draco._free(ptr); }
}

function readRig(file) {
  const zipped = fs.readFileSync(file);
  const raw = gunzipSync(zipped);
  if (raw.subarray(0, 8).toString('ascii') !== 'DRCRIG01') throw new Error(`Bad rig signature: ${file}`);
  const jsonLength = raw.readUInt32LE(8), alignedJsonLength = raw.readUInt32LE(12);
  const rig = JSON.parse(raw.subarray(16, 16 + jsonLength).toString('utf8'));
  const start = 16 + alignedJsonLength;
  const s = rig.skin;
  let offset = start;
  const unpackBits = (bytes, bitWidth, n) => {
    const out = new Uint16Array(n);
    let bit = 0;
    for (let i = 0; i < n; i++) {
      let value = 0;
      for (let b = 0; b < bitWidth; b++, bit++) value |= ((raw[offset + (bit >> 3)] >> (bit & 7)) & 1) << b;
      out[i] = value;
    }
    offset += bytes;
    return out;
  };
  const counts = unpackBits(s.countBytes, s.countBits, rig.vertexCount);
  const jointIndices = unpackBits(s.indexBytes, s.indexBits, s.influenceCount);
  const quantizedWeights = unpackBits(s.weightBytes, s.weightBits, s.influenceCount);
  if (offset > raw.length || counts.reduce((a, b) => a + b, 0) !== s.influenceCount) throw new Error(`Invalid sparse skin payload: ${file}`);
  const indices = new Uint8Array(rig.vertexCount * 8);
  const weights = new Uint16Array(rig.vertexCount * 8);
  let cursor = 0, maxInfluences = 0;
  for (let vertex = 0; vertex < rig.vertexCount; vertex++) {
    const n = counts[vertex];
    if (!n || n > 8) throw new Error(`Unsupported ${n} influences at ${vertex} (${file})`);
    maxInfluences = Math.max(maxInfluences, n);
    const order = Array.from({ length: n }, (_, j) => j).sort((a, b) => quantizedWeights[cursor + b] - quantizedWeights[cursor + a] || a - b);
    const total = order.reduce((sum, j) => sum + quantizedWeights[cursor + j], 0);
    const exact = order.map((j) => total ? quantizedWeights[cursor + j] / total * 65535 : 0);
    let assigned = 0;
    for (let j = 0; j < n; j++) {
      const out = vertex * 8 + j;
      indices[out] = jointIndices[cursor + order[j]];
      weights[out] = Math.floor(exact[j]);
      assigned += weights[out];
    }
    const remainderOrder = exact.map((value, j) => ({ j, remainder: value - Math.floor(value) })).sort((a, b) => b.remainder - a.remainder || a.j - b.j);
    for (let j = 0; j < 65535 - assigned; j++) weights[vertex * 8 + remainderOrder[j % n].j]++;
    cursor += n;
  }
  return { ...rig, indices, weights, maxInfluences };
}

function packGlb(gltf, binary) {
  gltf.buffers = [{ byteLength: binary.length }];
  let json = Buffer.from(JSON.stringify(gltf));
  if (json.length % 4) json = Buffer.concat([json, Buffer.alloc(4 - json.length % 4, 0x20)]);
  const paddedBin = binary.length % 4 ? Buffer.concat([binary, Buffer.alloc(4 - binary.length % 4)]) : binary;
  const header = Buffer.alloc(20);
  header.write('glTF', 0); header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + json.length + paddedBin.length, 8);
  header.writeUInt32LE(json.length, 12); header.write('JSON', 16);
  const binHeader = Buffer.alloc(8); binHeader.writeUInt32LE(paddedBin.length, 0); binHeader.write('BIN\0', 4);
  return Buffer.concat([header, json, binHeader, paddedBin]);
}

function convert(character) {
  const modelFile = locate(ingestRoot, character, ['/texture_refine/model.glb', '/model_refine/model.glb']);
  const rigFile = locate(ingestRoot, character, '.rodinrig');
  const textureFile = locate(ingestRoot, character, ['/texture_refine/texture_diffuse.jpg', '/texture_generate/ALL/v1/texture_diffuse.jpg']);
  const emissiveFile = locate(ingestRoot, character, ['/texture_refine/texture_emissive.jpg'], false);
  const glb = fs.readFileSync(modelFile);
  const jsonLength = glb.readUInt32LE(12);
  const source = JSON.parse(glb.subarray(20, 20 + jsonLength).toString('utf8'));
  const sourceBin = glb.subarray(28 + jsonLength);
  const primitive = source.meshes[0].primitives[0];
  const ext = primitive.extensions?.KHR_draco_mesh_compression;
  if (!ext) throw new Error(`${character}: source primitive is not Draco-compressed`);
  const view = source.bufferViews[ext.bufferView];
  const dracoBytes = sourceBin.subarray(view.byteOffset || 0, (view.byteOffset || 0) + view.byteLength);
  const decoderBuffer = new draco.DecoderBuffer();
  decoderBuffer.Init(new Int8Array(dracoBytes.buffer, dracoBytes.byteOffset, dracoBytes.byteLength), dracoBytes.byteLength);
  const decoder = new draco.Decoder(), mesh = new draco.Mesh();
  const status = decoder.DecodeBufferToMesh(decoderBuffer, mesh);
  if (!status.ok()) throw new Error(`${character}: Draco decode failed: ${status.error_msg()}`);
  try {
    const attrFor = (semantic) => {
      const attr = decoder.GetAttributeByUniqueId(mesh, ext.attributes[semantic]);
      if (!attr) throw new Error(`${character}: missing ${semantic} decoder attribute`);
      return attr;
    };
    const positionAttr = attrFor('POSITION');
    const normalAttr = attrFor('NORMAL');
    const uvAttr = attrFor('TEXCOORD_0');
    const positions = decodeArray(decoder, mesh, positionAttr);
    const normals = decodeArray(decoder, mesh, normalAttr);
    const uvs = decodeArray(decoder, mesh, uvAttr);
    const corners = mesh.num_faces() * 3;
    const pointIndicesPtr = draco._malloc(corners * 4);
    let pointIndices, roleIndices = null;
    try {
      if (!decoder.GetTrianglesUInt32Array(mesh, corners * 4, pointIndicesPtr)) throw new Error(`${character}: triangle indices unavailable`);
      pointIndices = new Uint32Array(draco.HEAPU8.buffer, pointIndicesPtr, corners).slice();
      if (typeof decoder.GetAttributeFaceIndices === 'function') {
        const roleIndicesPtr = draco._malloc(corners * 4);
        try {
          if (!decoder.GetAttributeFaceIndices(mesh, positionAttr, corners * 4, roleIndicesPtr)) throw new Error(`${character}: canonical position roles unavailable`);
          roleIndices = new Uint32Array(draco.HEAPU8.buffer, roleIndicesPtr, corners).slice();
        } finally { draco._free(roleIndicesPtr); }
      }
    } finally { draco._free(pointIndicesPtr); }

    const rig = readRig(rigFile);
    if (rig.bones.length !== 52 || rig.vertexCount !== rig.indices.length / 8) throw new Error(`${character}: unexpected rig layout`);
    const roleForPoint = new Int32Array(mesh.num_points()).fill(-1);
    if (roleIndices) {
      for (let corner = 0; corner < corners; corner++) {
        const point = pointIndices[corner], role = roleIndices[corner];
        if (point >= roleForPoint.length || role >= rig.vertexCount) throw new Error(`${character}: role/point index out of range`);
        if (roleForPoint[point] >= 0 && roleForPoint[point] !== role) throw new Error(`${character}: seam point maps to two rig roles`);
        roleForPoint[point] = role;
      }
    } else {
      const roleCount = positionAttr.size();
      if (roleCount !== rig.vertexCount) throw new Error(`${character}: canonical attribute size ${roleCount} != rig ${rig.vertexCount}`);
      const attrVec = new draco.DracoFloat32Array();
      const posToRole = new Map();
      try {
        for (let role = 0; role < roleCount; role++) {
          decoder.GetAttributeFloat(positionAttr, role, attrVec);
          const key = `${attrVec.GetValue(0)},${attrVec.GetValue(1)},${attrVec.GetValue(2)}`;
          if (!posToRole.has(key)) posToRole.set(key, role);
        }
      } finally { draco.destroy(attrVec); }
      for (let point = 0; point < mesh.num_points(); point++) {
        const key = `${positions[point * 3]},${positions[point * 3 + 1]},${positions[point * 3 + 2]}`;
        const role = posToRole.get(key);
        if (role !== undefined) roleForPoint[point] = role;
      }
    }
    const unmapped = roleForPoint.reduce((n, role) => n + Number(role < 0), 0);
    if (unmapped) throw new Error(`${character}: ${unmapped} Draco points lack canonical rig roles`);

    const sourcePointCount = mesh.num_points();
    // Three.js' core glTF skinning shader consumes JOINTS_0/WEIGHTS_0 (four slots).
    // Keep the four strongest source influences and renormalize them instead of emitting
    // JOINTS_1/WEIGHTS_1, which the runtime shader would silently ignore.
    const sourceJoints = new Uint8Array(sourcePointCount * 4), sourceWeights = new Uint8Array(sourcePointCount * 4);
    for (let point = 0; point < sourcePointCount; point++) {
      const role = roleForPoint[point];
      sourceJoints.set(rig.indices.subarray(role * 8, role * 8 + 4), point * 4);
      const top = rig.weights.subarray(role * 8, role * 8 + 4);
      const total = top.reduce((sum, w) => sum + w, 0);
      const exact = Array.from(top, (w) => total ? w / total * 255 : 0);
      const q = exact.map(Math.floor);
      const missing = 255 - q.reduce((sum, w) => sum + w, 0);
      const order = exact.map((value, j) => ({ j, remainder: value - q[j] })).sort((a, b) => b.remainder - a.remainder || a.j - b.j);
      for (let j = 0; j < missing; j++) q[order[j].j]++;
      sourceWeights.set(q, point * 4);
    }

    // Keep a production-friendly base mesh (<= 20k tris by default); game runtime adds two more distance LODs.
    // Never use simplifySloppy: Rodin meshes split vertices along UV islands, so sloppy welding
    // collapses triangles across disconnected UV seams and smears textures across the body.
    const maxTargetTris = Math.max(2000, Number(process.env.RODIN_TARGET_TRIS) || 20000);
    const targetTriangles = Math.min(maxTargetTris, Math.floor(mesh.num_faces() * 0.15));
    const targetIndexCount = Math.max(1000, targetTriangles * 3);
    let [simplifiedIndices, simplifyError] = MeshoptSimplifier.simplify(
      pointIndices, positions, 3, targetIndexCount, 0.08, ['LockBorder'],
    );
    if (simplifiedIndices.length / 3 > maxTargetTris * 1.1) {
      const attrs = new Float32Array(sourcePointCount * 5);
      for (let i = 0; i < sourcePointCount; i++) {
        attrs[i * 5] = normals[i * 3];
        attrs[i * 5 + 1] = normals[i * 3 + 1];
        attrs[i * 5 + 2] = normals[i * 3 + 2];
        attrs[i * 5 + 3] = uvs[i * 2];
        attrs[i * 5 + 4] = uvs[i * 2 + 1];
      }
      [simplifiedIndices, simplifyError] = MeshoptSimplifier.simplifyWithAttributes(
        pointIndices, positions, 3, attrs, 5, [0.5, 0.5, 0.5, 300, 300], null, targetIndexCount, 1.0, ['Permissive'],
      );
    }
    const remap = new Int32Array(sourcePointCount).fill(-1);
    const compactIndices = new Uint32Array(simplifiedIndices.length);
    const compactPositions = [], compactNormals = [], compactUvs = [], compactJoints = [], compactWeights = [];
    let pointCount = 0;
    for (let i = 0; i < simplifiedIndices.length; i++) {
      const old = simplifiedIndices[i];
      let next = remap[old];
      if (next < 0) {
        next = pointCount; remap[old] = next; pointCount++;
        compactPositions.push(positions[old * 3], positions[old * 3 + 1], positions[old * 3 + 2]);
        compactNormals.push(normals[old * 3], normals[old * 3 + 1], normals[old * 3 + 2]);
        compactUvs.push(uvs[old * 2], uvs[old * 2 + 1]);
        for (let k = 0; k < 4; k++) { compactJoints.push(sourceJoints[old * 4 + k]); compactWeights.push(sourceWeights[old * 4 + k]); }
      }
      compactIndices[i] = next;
    }
    const finalPositions = new Float32Array(compactPositions), finalNormals = new Float32Array(compactNormals);
    const finalUvs = Uint16Array.from(compactUvs, (v) => Math.max(0, Math.min(65535, Math.round(v * 65535))));
    const joints = new Uint8Array(compactJoints), weights = new Uint8Array(compactWeights);
    const finalIndices = compactIndices;
    const binaryParts = [];
    let binaryLength = 0;
    const gltf = {
      asset: { version: '2.0', generator: 'Rodin-to-OwnRig converter', extras: { sourceModel: path.basename(modelFile), sourceRig: path.basename(rigFile), canonicalRigMapping: 'exact Draco per-face POSITION role indices', sourceInfluences: 8, runtimeInfluences: 4 } },
      scene: 0,
      scenes: [{ name: `${character} scene`, nodes: [0] }],
      nodes: [], meshes: [], skins: [], buffers: [], bufferViews: [], accessors: [], materials: [], images: [], textures: [], samplers: [],
      extensionsUsed: [],
    };
    const addBuffer = (data, componentType, type, count, { normalized = false, min = null, max = null } = {}) => {
      while (binaryLength % 4) { binaryParts.push(Buffer.alloc(1)); binaryLength++; }
      const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
      const bufferView = gltf.bufferViews.length;
      gltf.bufferViews.push({ buffer: 0, byteOffset: binaryLength, byteLength: bytes.length });
      binaryParts.push(bytes); binaryLength += bytes.length;
      const accessor = { bufferView, componentType, count, type };
      if (normalized) accessor.normalized = true;
      if (min) accessor.min = min;
      if (max) accessor.max = max;
      gltf.accessors.push(accessor);
      return gltf.accessors.length - 1;
    };
    const minPos = [Infinity, Infinity, Infinity], maxPos = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < finalPositions.length; i += 3) for (let a = 0; a < 3; a++) { minPos[a] = Math.min(minPos[a], finalPositions[i + a]); maxPos[a] = Math.max(maxPos[a], finalPositions[i + a]); }
    const posAcc = addBuffer(finalPositions, 5126, 'VEC3', pointCount, { min: minPos, max: maxPos });
    const normAcc = addBuffer(finalNormals, 5126, 'VEC3', pointCount);
    const uvAcc = addBuffer(finalUvs, 5123, 'VEC2', pointCount, { normalized: true });
    const j0 = addBuffer(joints, 5121, 'VEC4', pointCount);
    const w0 = addBuffer(weights, 5121, 'VEC4', pointCount, { normalized: true });
    const indexAcc = addBuffer(finalIndices, 5125, 'SCALAR', finalIndices.length);
    const imageViews = new Set();
    const readOptimizedJpeg = (file, maxDim, quality) => {
      const raw = fs.readFileSync(file);
      if (raw.length <= 220 * 1024) return raw;
      return execFileSync('convert', [
        file, '-resize', `${maxDim}x${maxDim}>`, '-quality', String(quality), '-strip', 'jpg:-',
      ], { maxBuffer: 16 * 1024 * 1024 });
    };
    const appendImage = (file, label, maxDim = 1024, quality = 82) => {
      const jpeg = readOptimizedJpeg(file, maxDim, quality);
      while (binaryLength % 4) { binaryParts.push(Buffer.alloc(1)); binaryLength++; }
      const viewIdx = gltf.bufferViews.length;
      gltf.bufferViews.push({ buffer: 0, byteOffset: binaryLength, byteLength: jpeg.length });
      binaryParts.push(jpeg); binaryLength += jpeg.length;
      imageViews.add(viewIdx);
      const imageIdx = gltf.images.length;
      gltf.images.push({ name: `${character} ${label}`, bufferView: viewIdx, mimeType: 'image/jpeg' });
      const texIdx = gltf.textures.length;
      gltf.textures.push({ sampler: 0, source: imageIdx });
      return texIdx;
    };
    gltf.samplers.push({ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 });
    const diffuseTex = appendImage(textureFile, 'diffuse', 1024, 82);
    const emissiveTex = emissiveFile ? appendImage(emissiveFile, 'emissive', 512, 80) : null;
    const mat = {
      name: `${character} original diffuse`,
      doubleSided: true,
      pbrMetallicRoughness: { baseColorTexture: { index: diffuseTex }, metallicFactor: 0.04, roughnessFactor: 0.82 },
    };
    if (emissiveTex !== null) {
      mat.emissiveTexture = { index: emissiveTex };
      mat.emissiveFactor = [1.15, 1.15, 1.15];
    }
    gltf.materials.push(mat);
    gltf.meshes.push({ name: character, primitives: [{ attributes: { POSITION: posAcc, NORMAL: normAcc, TEXCOORD_0: uvAcc, JOINTS_0: j0, WEIGHTS_0: w0 }, indices: indexAcc, material: 0, mode: 4 }] });
    const boneOffset = 1, meshNodeIndex = boneOffset + rig.bones.length;
    // Match the established Soldier/Immortal armature root so the mesh's local
    // pelvis-centred coordinates land with the feet at the game floor (~1.8 m tall).
    gltf.nodes.push({ name: 'Armature', translation: [0, 0.8987158531456468, 0], scale: [0.945842881341854, 0.945842881341854, 0.945842881341854], children: [boneOffset, meshNodeIndex] });
    for (let i = 0; i < rig.bones.length; i++) {
      const bone = rig.bones[i];
      const node = { name: bone.name, translation: bone.position, rotation: bone.quaternion, scale: bone.scale };
      if (bone.parent >= 0) {
        const parent = gltf.nodes[boneOffset + bone.parent];
        (parent.children ||= []).push(boneOffset + i);
      }
      gltf.nodes.push(node);
    }
    gltf.nodes.push({ name: `${character} mesh`, mesh: 0, skin: 0 });
    const inverseBinds = new Float32Array(rig.boneInverses.flat());
    const inverseBindAcc = addBuffer(inverseBinds, 5126, 'MAT4', rig.bones.length);
    gltf.skins.push({ name: `${character} 52-bone rig`, inverseBindMatrices: inverseBindAcc, skeleton: boneOffset, joints: rig.bones.map((_, i) => boneOffset + i) });

    // Meshopt keeps the mobile bundle compact while leaving standard glTF accessors and
    // all skinning data intact. OwnRig's GLTFLoader is configured with MeshoptDecoder.
    const rawBinary = Buffer.concat(binaryParts, binaryLength), compressedParts = [];
    let compressedLength = 0;
    for (let i = 0; i < gltf.bufferViews.length; i++) {
      const view = gltf.bufferViews[i];
      const sourceBytes = rawBinary.subarray(view.byteOffset, view.byteOffset + view.byteLength);
      while (compressedLength % 4) { compressedParts.push(Buffer.alloc(1)); compressedLength++; }
      const byteOffset = compressedLength;
      if (imageViews.has(i)) {
        compressedParts.push(sourceBytes); compressedLength += sourceBytes.length;
        view.buffer = 0; view.byteOffset = byteOffset; view.byteLength = sourceBytes.length;
        continue;
      }
      const accessor = gltf.accessors.find((a) => a.bufferView === i);
      if (!accessor) throw new Error(`${character}: bufferView ${i} has no accessor`);
      const componentBytes = ({ 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 })[accessor.componentType];
      const itemComponents = ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 })[accessor.type];
      const stride = componentBytes * itemComponents;
      const mode = accessor.componentType === 5125 && accessor.type === 'SCALAR' ? 'TRIANGLES' : 'ATTRIBUTES';
      const encoded = Buffer.from(MeshoptEncoder.encodeGltfBuffer(
        new Uint8Array(sourceBytes.buffer, sourceBytes.byteOffset, sourceBytes.byteLength), accessor.count, stride, mode,
      ));
      compressedParts.push(encoded); compressedLength += encoded.length;
      view.buffer = 0; view.byteOffset = byteOffset; view.byteLength = encoded.length;
      view.extensions = { EXT_meshopt_compression: { buffer: 0, byteOffset, byteLength: encoded.length, byteStride: stride, count: accessor.count, mode } };
    }
    gltf.extensionsUsed.push('EXT_meshopt_compression');
    gltf.extensionsRequired = ['EXT_meshopt_compression'];
    const compressedBinary = Buffer.concat(compressedParts, compressedLength);
    const result = packGlb(gltf, compressedBinary);
    fs.mkdirSync(path.join(outputRoot, character), { recursive: true });
    const output = path.join(outputRoot, character, 'model.glb');
    fs.writeFileSync(output, result);
    console.log(`${character}: wrote ${(result.length / 1048576).toFixed(2)} MiB | ${pointCount.toLocaleString()} vertices | ${(finalIndices.length / 3).toLocaleString()} / ${mesh.num_faces().toLocaleString()} source triangles | ${rig.vertexCount.toLocaleString()} canonical rig vertices | up to ${rig.maxInfluences} influences | simplify error ${(simplifyError * 100).toFixed(2)}% | y ${minPos[1].toFixed(3)}..${maxPos[1].toFixed(3)}`);
  } finally {
    draco.destroy(mesh); draco.destroy(decoder); draco.destroy(decoderBuffer);
  }
}

for (const id of requestedIds) convert(id);
