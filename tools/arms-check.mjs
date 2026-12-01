import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { extendViewArms, eyeInModelSpace, findArmRoots } from '../src/player/ViewArms.js';
globalThis.self = globalThis; globalThis.window = globalThis;
console.warn = () => {}; console.error = () => {};
export async function load(file) {
  const buf = fs.readFileSync(file);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return new Promise((res, rej) => new GLTFLoader().parse(ab, '', g => res(g.scene), rej));
}
const [file, scale, x, y, z] = process.argv.slice(2);
const m = await load(file);
m.scale.setScalar(+scale); m.position.set(+x, +y, +z);
console.log(findArmRoots(m).map(a=>a.name));
const r = extendViewArms(m, eyeInModelSpace(m));
process.stdout.write(JSON.stringify(r, null, 1) + '\n');
