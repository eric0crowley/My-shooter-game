// Animation packs for an operator that keeps its OWN skeleton (e.g. the Immortal: Mixamo, 52 bones).
//   GLTF_TOOLS=$HOME/.cache/gt/node_modules node tools/character-clips.mjs src.glb outDir packs.json
// packs.json: { "<pack>": { "<clip id>": { "src": "human_000089", "root": "inplace|keep" } } }
// Per clip: rename to the id, root motion → in place (remove the linear XZ drift of the hips; keeps the
// sway) unless root:"keep", drop redundant keys (resample), rotations → normalized int16 (KHR_mesh_quantization,
// read natively by three's GLTFLoader). Each pack is a mesh-less GLB with the bone node tree only.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const req = createRequire(path.join(process.env.GLTF_TOOLS, 'x.js'));
const imp = (m) => import(pathToFileURL(req.resolve(m)).href);
const { NodeIO } = await imp('@gltf-transform/core');
const { ALL_EXTENSIONS, KHRMeshQuantization } = await imp('@gltf-transform/extensions');
const { resample, prune, dedup } = await imp('@gltf-transform/functions');
const draco3d = (await imp('draco3dgltf')).default;

const [srcF, outDir, packsF, SCALE = '1'] = process.argv.slice(2); // SCALE: the model's Armature scale (character-bake.mjs prints it)
const speeds = {};
const packs = JSON.parse(fs.readFileSync(packsF, 'utf8'));
fs.mkdirSync(outDir, { recursive: true });
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() });
const report = {};
for (const [pack, clips] of Object.entries(packs)) {
  const doc = await io.read(srcF);
  const root = doc.getRoot();
  const byId = new Map(root.listAnimations().map(a => [a.getName().split('·').pop().trim(), a]));
  const want = new Map(Object.entries(clips).map(([id, c]) => [c.src, [id, c]]));
  for (const [srcId, a] of byId) {
    const w = want.get(srcId);
    if (!w) { for (const sm of a.listSamplers()) { const i = sm.getInput(), o = sm.getOutput(); sm.dispose(); i?.dispose(); o?.dispose(); } for (const ch of a.listChannels()) ch.dispose(); a.dispose(); continue; }
    const [id, c] = w;
    a.setName(id);
    for (const ch of a.listChannels()) {
      if (ch.getTargetPath() !== 'translation' || c.root === 'keep') continue;
      const o = ch.getSampler().getOutput(), t = ch.getSampler().getInput();
      const n = o.getCount(), T0 = t.getElement(0, [])[0], T1 = t.getElement(n - 1, [])[0];
      const p0 = o.getElement(0, []), p1 = o.getElement(n - 1, []), v = [0, 0, 0];
      if (T1 > T0) speeds[id] = +(Math.hypot(p1[0] - p0[0], p1[2] - p0[2]) * +SCALE / (T1 - T0)).toFixed(3);
      for (let k = 0; k < n; k++) {
        const f = T1 > T0 ? (t.getElement(k, [])[0] - T0) / (T1 - T0) : 0;
        o.getElement(k, v);
        v[0] -= (p1[0] - p0[0]) * f; v[2] -= (p1[2] - p0[2]) * f;
        if (c.root === 'pin') { v[0] = p0[0]; v[2] = p0[2]; }
        o.setElement(k, v);
      }
    }
  }
  for (const [srcId] of want) if (!byId.has(srcId)) throw new Error(`clip ${srcId} missing`);
  // mesh-less: keep the joint nodes (animation targets) only
  for (const n of root.listNodes()) if (n.getMesh()) { n.setMesh(null); n.setSkin(null); }
  for (const m of root.listMeshes()) m.dispose();
  for (const s of root.listSkins()) s.dispose();
  for (const t of root.listTextures()) t.dispose();
  for (const m of root.listMaterials()) m.dispose();
  for (const e of root.listExtensionsUsed()) e.dispose();
  await doc.transform(resample({ tolerance: 2e-4 }), prune({ keepLeaves: true }), dedup());
  // rotations → normalized int16
  doc.createExtension(KHRMeshQuantization).setRequired(true);
  for (const a of root.listAnimations()) for (const ch of a.listChannels()) {
    if (ch.getTargetPath() !== 'rotation') continue;
    const s = ch.getSampler(), o = s.getOutput(); const f = o.getArray();
    if (!(f instanceof Float32Array)) continue;
    const q = new Int16Array(f.length); for (let i = 0; i < f.length; i++) q[i] = Math.round(Math.max(-1, Math.min(1, f[i])) * 32767);
    const no = doc.createAccessor().setType('VEC4').setArray(q).setNormalized(true).setBuffer(o.getBuffer());
    s.setOutput(no); if (!o.listParents().some(p => p.propertyType !== 'Root')) o.dispose();
  }
  await doc.transform(prune({ keepLeaves: true }));
  const out = path.join(outDir, `clips-${pack}.glb`);
  await new NodeIO().registerExtensions(ALL_EXTENSIONS).write(out, doc);
  report[pack] = { clips: root.listAnimations().map(a => [a.getName(), +a.listSamplers()[0].getInput().getMax([])[0].toFixed(2)]), bytes: fs.statSync(out).size };
  console.log(pack, root.listAnimations().length, 'clips', (report[pack].bytes / 1024).toFixed(0) + 'KB');
}
fs.writeFileSync(path.join(outDir, 'clips-report.json'), JSON.stringify({ speeds, packs: report }, null, 1));
console.log('root speeds m/s', JSON.stringify(speeds));
