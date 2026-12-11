import fs from 'node:fs';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

globalThis.self ??= globalThis;
// In Node remove only texture references from JSON, preserving actual meshes,
// skins, bones and animation binary. Browser test exercises actual textures.
export async function loadWithoutImages(file) {
  const buffer = fs.readFileSync(file);
  const length = buffer.readUInt32LE(12);
  const gltf = JSON.parse(buffer.subarray(20,20+length).toString('utf8'));
  delete gltf.images; delete gltf.textures; delete gltf.samplers;
  for (const mat of gltf.materials || []) {
    if (mat.pbrMetallicRoughness) { delete mat.pbrMetallicRoughness.baseColorTexture; delete mat.pbrMetallicRoughness.metallicRoughnessTexture; }
    delete mat.normalTexture; delete mat.occlusionTexture; delete mat.emissiveTexture;
  }
  const binStart = 20 + length, binLength = buffer.readUInt32LE(binStart);
  const bin = buffer.subarray(binStart + 8, binStart + 8 + binLength);
  const json = Buffer.from(JSON.stringify(gltf)); const pad=(4-json.length%4)%4;
  const jsonPadded=Buffer.concat([json, Buffer.alloc(pad,32)]);
  const out=Buffer.alloc(12+8+jsonPadded.length+8+bin.length);
  out.write('glTF',0);out.writeUInt32LE(2,4);out.writeUInt32LE(out.length,8);
  out.writeUInt32LE(jsonPadded.length,12);out.write('JSON',16);jsonPadded.copy(out,20);
  let pos=20+jsonPadded.length;out.writeUInt32LE(bin.length,pos);out.write('BIN\0',pos+4);bin.copy(out,pos+8);
  const arr=out.buffer.slice(out.byteOffset,out.byteOffset+out.byteLength);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  return new Promise((resolve,reject)=>loader.parse(arr,'',resolve,reject));
}

