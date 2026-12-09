// Rebuilds broken `runBack` (180° inverted Hips yaw) and `jump` / `runJump` (double-bounce Hips.y & sideways roll)
// inside own-rig `clips-core.glb` packs while preserving every other clip and KHR_mesh_quantization.
import fs from 'node:fs';
import * as THREE from 'three';

const OPS = ['soldier', 'immortal'];

function readAccessor(gltf, bin, idx) {
  const acc = gltf.accessors[idx];
  const bv = gltf.bufferViews[acc.bufferView];
  const off = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const ncomp = acc.type === 'SCALAR' ? 1 : acc.type === 'VEC3' ? 3 : 4;
  const ct = acc.componentType;
  const out = new Float32Array(acc.count * ncomp);
  for (let i = 0; i < out.length; i++) {
    if (ct === 5126) out[i] = bin.readFloatLE(off + i * 4);
    else if (ct === 5122) out[i] = bin.readInt16LE(off + i * 2) / 32767;
    else if (ct === 5123) out[i] = bin.readUInt16LE(off + i * 2) / 65535;
    else if (ct === 5120) out[i] = bin.readInt8(off + i) / 127;
    else if (ct === 5121) out[i] = bin.readUInt8(off + i) / 255;
  }
  return { count: acc.count, ncomp, data: out, componentType: ct };
}

function appendChunk(chunks, buf, align = 4) {
  const offset = chunks.reduce((s, c) => s + c.length, 0);
  const pad = (align - (buf.length % align)) % align;
  chunks.push(buf);
  if (pad) chunks.push(Buffer.alloc(pad));
  return offset;
}

function addFloatAccessor(gltf, chunks, type, floatArr) {
  const buf = Buffer.from(floatArr.buffer, floatArr.byteOffset, floatArr.byteLength);
  const byteOffset = appendChunk(chunks, buf);
  const bvIdx = gltf.bufferViews.length;
  gltf.bufferViews.push({ buffer: 0, byteOffset, byteLength: buf.length });
  const count = type === 'SCALAR' ? floatArr.length : type === 'VEC3' ? floatArr.length / 3 : floatArr.length / 4;
  const acc = { bufferView: bvIdx, componentType: 5126, count, type };
  if (type === 'SCALAR') {
    let min = Infinity, max = -Infinity;
    for (const v of floatArr) { if (v < min) min = v; if (v > max) max = v; }
    acc.min = [min];
    acc.max = [max];
  }
  const idx = gltf.accessors.length;
  gltf.accessors.push(acc);
  return idx;
}

function addNormInt16Vec4Accessor(gltf, chunks, floatArr) {
  const i16 = new Int16Array(floatArr.length);
  for (let i = 0; i < floatArr.length; i++) {
    i16[i] = Math.round(Math.max(-1, Math.min(1, floatArr[i])) * 32767);
  }
  const buf = Buffer.from(i16.buffer, i16.byteOffset, i16.byteLength);
  const byteOffset = appendChunk(chunks, buf);
  const bvIdx = gltf.bufferViews.length;
  gltf.bufferViews.push({ buffer: 0, byteOffset, byteLength: buf.length });
  const idx = gltf.accessors.length;
  gltf.accessors.push({ bufferView: bvIdx, componentType: 5122, normalized: true, count: floatArr.length / 4, type: 'VEC4' });
  return idx;
}

function sampleTrack(times, data, ncomp, t, isQuat) {
  if (t <= times[0]) return data.slice(0, ncomp);
  const last = times.length - 1;
  if (t >= times[last]) return data.slice(last * ncomp, (last + 1) * ncomp);
  let i = 0;
  while (i < last - 1 && times[i + 1] < t) i++;
  const span = Math.max(1e-6, times[i + 1] - times[i]);
  const a = (t - times[i]) / span;
  if (isQuat) {
    const q0 = new THREE.Quaternion(data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3]).normalize();
    const q1 = new THREE.Quaternion(data[(i + 1) * 4], data[(i + 1) * 4 + 1], data[(i + 1) * 4 + 2], data[(i + 1) * 4 + 3]).normalize();
    q0.slerp(q1, a);
    return [q0.x, q0.y, q0.z, q0.w];
  }
  const out = [];
  for (let k = 0; k < ncomp; k++) out.push(data[i * ncomp + k] + (data[(i + 1) * ncomp + k] - data[i * ncomp + k]) * a);
  return out;
}

function ensureQuatContinuity(arr) {
  const n = arr.length / 4;
  for (let i = 1; i < n; i++) {
    const dot = arr[i * 4] * arr[i * 4 - 4] + arr[i * 4 + 1] * arr[i * 4 - 3]
      + arr[i * 4 + 2] * arr[i * 4 - 2] + arr[i * 4 + 3] * arr[i * 4 - 1];
    if (dot < 0) for (let k = 0; k < 4; k++) arr[i * 4 + k] *= -1;
  }
}

function buildClipMap(gltf, bin, animName) {
  const anim = gltf.animations.find((a) => a.name === animName);
  const tracks = new Map();
  for (const ch of anim.channels) {
    const nodeName = gltf.nodes[ch.target.node]?.name;
    if (!nodeName) continue;
    const samp = anim.samplers[ch.sampler];
    const input = readAccessor(gltf, bin, samp.input);
    const output = readAccessor(gltf, bin, samp.output);
    tracks.set(`${nodeName}.${ch.target.path}`, { node: ch.target.node, nodeName, path: ch.target.path, times: input.data, data: output.data, ncomp: output.ncomp });
  }
  return { anim, tracks };
}

for (const op of OPS) {
  const filePath = `public/assets/characters/${op}/clips-core.glb`;
  const buf = fs.readFileSync(filePath);
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8'));
  const binChunkOffset = 20 + jsonLen + 8;
  const binLen = buf.readUInt32LE(20 + jsonLen);
  const origBin = buf.slice(binChunkOffset, binChunkOffset + binLen);
  const chunks = [origBin];
  const pad0 = (4 - (origBin.length % 4)) % 4;
  if (pad0) chunks.push(Buffer.alloc(pad0));

  const useQuant = Array.isArray(gltf.extensionsRequired) && gltf.extensionsRequired.includes('KHR_mesh_quantization');
  const jumpMap = buildClipMap(gltf, origBin, 'jump');
  const runJumpMap = buildClipMap(gltf, origBin, 'runJump');
  const idleMap = buildClipMap(gltf, origBin, 'idle');

  // 1) Fix runBack: pre-multiply Hips.rotation by 180° Y so the character faces +Z instead of backwards (-Z),
  //    and lift Hips.y so the stance isn't sunken below standing height.
  {
    const { anim, tracks } = buildClipMap(gltf, origBin, 'runBack');
    const q180 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
    const idleHips = buildClipMap(gltf, origBin, 'idle').tracks.get('Hips.translation');
    const idleY = idleHips ? idleHips.data[1] : 0;

    const hr = tracks.get('Hips.rotation');
    if (hr) {
      const ch = anim.channels.find((c) => gltf.nodes[c.target.node]?.name === 'Hips' && c.target.path === 'rotation');
      const smp = anim.samplers[ch.sampler];
      const out = new Float32Array(hr.data.length);
      const q = new THREE.Quaternion();
      for (let i = 0; i < hr.data.length / 4; i++) {
        q.set(hr.data[i * 4], hr.data[i * 4 + 1], hr.data[i * 4 + 2], hr.data[i * 4 + 3]).normalize();
        q.premultiply(q180).normalize();
        out[i * 4] = q.x; out[i * 4 + 1] = q.y; out[i * 4 + 2] = q.z; out[i * 4 + 3] = q.w;
      }
      ensureQuatContinuity(out);
      smp.output = useQuant ? addNormInt16Vec4Accessor(gltf, chunks, out) : addFloatAccessor(gltf, chunks, 'VEC4', out);
    }
    const hp = tracks.get('Hips.translation');
    if (hp) {
      const ch = anim.channels.find((c) => gltf.nodes[c.target.node]?.name === 'Hips' && c.target.path === 'translation');
      const smp = anim.samplers[ch.sampler];
      const out = new Float32Array(hp.data.length);
      let avgY = 0;
      for (let i = 0; i < hp.data.length / 3; i++) avgY += hp.data[i * 3 + 1];
      avgY /= (hp.data.length / 3);
      const shiftY = (idleY - 0.03) - avgY;
      for (let i = 0; i < hp.data.length / 3; i++) {
        out[i * 3] = hp.data[i * 3];
        out[i * 3 + 1] = hp.data[i * 3 + 1] + shiftY;
        out[i * 3 + 2] = hp.data[i * 3 + 2];
      }
      smp.output = addFloatAccessor(gltf, chunks, 'VEC3', out);
    }
  }

  // 2) Clean runJump Hips.translation vertical bounce so physics feetY owns the jump arc
  {
    const { anim, tracks } = buildClipMap(gltf, origBin, 'runJump');
    const idleHips = buildClipMap(gltf, origBin, 'idle').tracks.get('Hips.translation');
    const idleY = idleHips ? idleHips.data[1] : 0;
    const hp = tracks.get('Hips.translation');
    if (hp) {
      const ch = anim.channels.find((c) => gltf.nodes[c.target.node]?.name === 'Hips' && c.target.path === 'translation');
      const smp = anim.samplers[ch.sampler];
      const out = new Float32Array(hp.data.length);
      for (let i = 0; i < hp.data.length / 3; i++) {
        out[i * 3] = hp.data[i * 3];
        out[i * 3 + 1] = THREE.MathUtils.clamp(hp.data[i * 3 + 1], idleY - 0.02, idleY + 0.04);
        out[i * 3 + 2] = hp.data[i * 3 + 2];
      }
      smp.output = addFloatAccessor(gltf, chunks, 'VEC3', out);
    }
  }

  // 3) Rebuild `jump` from the clean athletic airborne window of `runJump` (t = 0.16..0.52s)
  //    ping-ponged seamlessly over 0.72s with straight-ahead Hips yaw/roll and non-squatting Hips.y.
  //    Result: crisp takeoff knee lift -> clean mid-air athletic hang -> smooth loop if airborne long.
  {
    const N = 27; // 0.86s @ 30fps
    const DUR = 0.86;
    const times = new Float32Array(N);
    for (let i = 0; i < N; i++) times[i] = (i / (N - 1)) * DUR;
    const timeAcc = addFloatAccessor(gltf, chunks, 'SCALAR', times);

    const idleHipsY = idleMap.tracks.get('Hips.translation')?.data[1] ?? 0;
    const idleHipsR = idleMap.tracks.get('Hips.rotation')?.data.slice(0, 4) ?? [0, 0, 0, 1];
    const anim = jumpMap.anim;
    const newChannels = [];
    const newSamplers = [];

    // Blend window inside runJump: [0.18 .. 0.48] is peak athletic mid-air stride
    const srcTimes = times.map((_, i) => {
      const u = i / (N - 1);
      // Smooth ping-pong starting near takeoff-apex and gently breathing in air, seamless at u=0 and u=1
      const tri = 0.5 - 0.5 * Math.cos(u * Math.PI * 2);
      return 0.18 + tri * 0.28;
    });

    for (const ch of anim.channels) {
      const nodeName = gltf.nodes[ch.target.node]?.name;
      if (!nodeName) continue;
      const key = `${nodeName}.${ch.target.path}`;
      const src = runJumpMap.tracks.get(key) || idleMap.tracks.get(key) || jumpMap.tracks.get(key);
      if (!src) continue;
      const isQuat = ch.target.path === 'rotation';
      const ncomp = isQuat ? 4 : 3;
      const out = new Float32Array(N * ncomp);
      for (let i = 0; i < N; i++) {
        const val = sampleTrack(src.times, src.data, src.ncomp, srcTimes[i], isQuat);
        if (nodeName === 'Hips' && ch.target.path === 'translation') {
          val[1] = idleHipsY + 0.015;
        } else if (nodeName === 'Hips' && ch.target.path === 'rotation') {
          // Keep torso facing straight forward (+Z) with slight athletic forward pitch (no sideways roll/yaw twist)
          const qSrc = new THREE.Quaternion(val[0], val[1], val[2], val[3]).normalize();
          const qIdle = new THREE.Quaternion(idleHipsR[0], idleHipsR[1], idleHipsR[2], idleHipsR[3]).normalize();
          qIdle.slerp(qSrc, 0.35);
          // Remove yaw & roll deviations relative to idle by clamping Euler Y/Z
          const e = new THREE.Euler().setFromQuaternion(qIdle, 'YXZ');
          const eIdle = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(idleHipsR[0], idleHipsR[1], idleHipsR[2], idleHipsR[3]), 'YXZ');
          e.y = eIdle.y;
          e.z = eIdle.z;
          const qClean = new THREE.Quaternion().setFromEuler(e).normalize();
          val[0] = qClean.x; val[1] = qClean.y; val[2] = qClean.z; val[3] = qClean.w;
        }
        for (let k = 0; k < ncomp; k++) out[i * ncomp + k] = val[k];
      }
      if (isQuat) ensureQuatContinuity(out);
      const outAcc = isQuat
        ? (useQuant ? addNormInt16Vec4Accessor(gltf, chunks, out) : addFloatAccessor(gltf, chunks, 'VEC4', out))
        : addFloatAccessor(gltf, chunks, 'VEC3', out);
      const sIdx = newSamplers.length;
      newSamplers.push({ input: timeAcc, interpolation: 'LINEAR', output: outAcc });
      newChannels.push({ sampler: sIdx, target: { node: ch.target.node, path: ch.target.path } });
    }
    anim.samplers = newSamplers;
    anim.channels = newChannels;
  }

  const finalBin = Buffer.concat(chunks);
  gltf.buffers[0].byteLength = finalBin.length;
  const jsonText = JSON.stringify(gltf);
  const jsonPad = (4 - (Buffer.byteLength(jsonText) % 4)) % 4;
  const jsonBuf = Buffer.concat([Buffer.from(jsonText), Buffer.alloc(jsonPad, 0x20)]);

  const totalLen = 12 + 8 + jsonBuf.length + 8 + finalBin.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // glTF
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLen, 8);
  const jsonHdr = Buffer.alloc(8);
  jsonHdr.writeUInt32LE(jsonBuf.length, 0);
  jsonHdr.writeUInt32LE(0x4e4f534a, 4); // JSON
  const binHdr = Buffer.alloc(8);
  binHdr.writeUInt32LE(finalBin.length, 0);
  binHdr.writeUInt32LE(0x004e4942, 4); // BIN

  fs.writeFileSync(filePath, Buffer.concat([header, jsonHdr, jsonBuf, binHdr, finalBin]));
  console.log('Updated', filePath, 'bytes:', totalLen);
}
