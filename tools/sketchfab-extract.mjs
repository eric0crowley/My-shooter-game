// v1.6.1 — split optimized Sketchfab packs into one GLB per piece (so each piece
// can be instanced on its own) and print the piece sizes in metres at a given scale.
//
//   node tools/sketchfab-extract.mjs <in.glb> <out.glb> <scale> [meshNodeName ...]
//
// No names = keep everything. The kept meshes are baked into world space,
// scaled, re-centred (bottom-centre pivot at the origin) and flattened, so the
// game can place them with plain metres. Needs glTF-Transform from
// ~/.cache/gltf-tools (not a project dependency).
import path from 'node:path';
import os from 'node:os';

const tools = process.env.GLTF_TOOLS || path.join(os.homedir(), '.cache/gltf-tools/node_modules');
const { NodeIO, getBounds } = await import(path.join(tools, '@gltf-transform/core/dist/index.js'));
const { ALL_EXTENSIONS } = await import(path.join(tools, '@gltf-transform/extensions/dist/index.js'));
const { prune, dedup, flatten, transformMesh, dequantize, quantize } = await import(path.join(tools, '@gltf-transform/functions/dist/index.js'));

const [input, output, scaleArg, ...keep] = process.argv.slice(2);
const scale = Number(scaleArg || 1);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const root = doc.getRoot(), scene = root.getDefaultScene() || root.listScenes()[0];

// drop meshes that are not kept (by node name or mesh name)
const keepSet = new Set(keep);
for (const node of root.listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue;
  if (keepSet.size && !keepSet.has(node.getName()) && !keepSet.has(mesh.getName())) node.setMesh(null);
}
await doc.transform(prune(), dequantize());
await doc.transform(flatten());
// bake every mesh node's world matrix into its vertices (scaled), then reset the node
for (const node of root.listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue;
  const m = node.getWorldMatrix().slice();
  for (let i = 0; i < 12; i++) m[i] *= scale; // scale the basis
  m[12] *= scale; m[13] *= scale; m[14] *= scale;
  transformMesh(mesh, m);
  node.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  for (const c of node.listChildren()) node.removeChild(c);
}
// remove parents' transforms (flatten keeps mesh nodes at the scene root)
for (const node of scene.listChildren()) if (!node.getMesh()) node.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const b = getBounds(scene);
const raw = { min: b.min.map(v => +v.toFixed(2)), max: b.max.map(v => +v.toFixed(2)) };
const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2, y0 = b.min[1];
for (const node of root.listNodes()) { const mesh = node.getMesh(); if (mesh) transformMesh(mesh, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -cx, -y0, -cz, 1]); }
// CLEAN=1: mobile-safe variant — no tangents (normal maps use derivatives), blended
// materials become alpha-tested, no occlusion texture, float attributes (no quantization).
if (process.env.CLEAN) {
  for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) p.setAttribute('TANGENT', null);
  for (const m of root.listMaterials()) { if (m.getAlphaMode() === 'BLEND') m.setAlphaMode('MASK').setAlphaCutoff(.5); m.setOcclusionTexture(null); }
  await doc.transform(dedup(), prune());
} else await doc.transform(dedup(), prune(), quantize());
await io.write(output, doc);

const out = getBounds(scene);
const size = out.max.map((v, i) => +(v - out.min[i]).toFixed(2));
let tris = 0;
for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) tris += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3;
console.log(JSON.stringify({ out: path.basename(output), size, raw, min: out.min.map(v => +v.toFixed(2)), max: out.max.map(v => +v.toFixed(2)), tris, materials: root.listMaterials().length, textures: root.listTextures().length }));
