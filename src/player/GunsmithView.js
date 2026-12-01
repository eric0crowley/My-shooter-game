// v1.2 Gunsmith: simple attachment meshes on the first-person gun (≤3 extra
// draws: one shared dark material, one laser material). Placed from the gun's
// own bounds + muzzle point, so it works on every normalised model.
import * as THREE from 'three';

const _v = new THREE.Vector3();
let mats = null;
function materials() {
  if (mats) return mats;
  mats = {
    body: new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: .55, metalness: .6 }),
    lens: new THREE.MeshBasicMaterial({ color: 0x3a6a8a, transparent: true, opacity: .55 }),
    laser: new THREE.MeshBasicMaterial({ color: 0xff2a2a, transparent: true, opacity: .55, blending: THREE.AdditiveBlending, depthWrite: false }),
  };
  return mats;
}

/** Gun-mesh bounds in the template's parent space (arms excluded); cached. */
export function gunBounds(template) {
  if (template.userData.gsBox) return template.userData.gsBox;
  template.updateMatrixWorld(true);
  const inv = new THREE.Matrix4(); if (template.parent) inv.copy(template.parent.matrixWorld).invert();
  const box = new THREE.Box3();
  template.traverse((o) => {
    if (!o.isMesh || /arm|hand|glove|sleeve/i.test(o.name || '')) return;
    const pos = o.geometry.attributes.position; const step = Math.max(1, Math.floor(pos.count / 3000));
    for (let i = 0; i < pos.count; i += step) box.expandByPoint(_v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).applyMatrix4(inv));
  });
  template.userData.gsBox = box.isEmpty() ? null : box;
  return template.userData.gsBox;
}

/**
 * Adds the attachment group for weapon stats `w` (buildStats output) to `view`.
 * Returns { group, optic, muzzleShift }.
 */
export function buildAttachmentView(view, template, muzzle, w) {
  const out = { group: null, optic: null, muzzleShift: 0 };
  if (!w || !muzzle || (!w.optic && !w.laser && !w.muzzleDevice && !w.underbarrel)) return out;
  const m = materials();
  const g = new THREE.Group(); g.name = 'gunsmith';
  const box = template ? gunBounds(template) : null;
  const len = box ? Math.max(.12, box.max.z - box.min.z) : .5;
  const top = box ? box.max.y : muzzle.y + .04;
  const scale = THREE.MathUtils.clamp(len / .75, .45, 1.2); // pistols get smaller parts
  const parts = [];
  if (w.muzzleDevice) {
    const long = w.muzzleDevice === 'suppressor';
    const l = (long ? .15 : .05) * scale, r = (long ? .019 : .016) * scale;
    const geo = new THREE.CylinderGeometry(r, r, l, 10, 1, false); geo.rotateX(Math.PI / 2);
    geo.translate(muzzle.x, muzzle.y, muzzle.z - l / 2 + .004);
    parts.push(geo); out.muzzleShift = l - .004;
  }
  if (w.underbarrel && box) {
    const geo = new THREE.BoxGeometry(.022 * scale, .07 * scale, .028 * scale);
    geo.translate(muzzle.x, box.min.y + (muzzle.y - box.min.y) * .35 - .02 * scale, muzzle.z + len * .28);
    // only below the barrel line (never through the hand on the grip)
    parts.push(geo);
  }
  if (w.laser) {
    const geo = new THREE.BoxGeometry(.018 * scale, .016 * scale, .05 * scale);
    geo.translate(muzzle.x + .022 * scale, muzzle.y - .012, muzzle.z + len * .12);
    parts.push(geo);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(.0012, .0012, 1.6, 4, 1, true).rotateX(Math.PI / 2), m.laser.clone());
    beam.material.color.set(w.laser);
    beam.position.set(muzzle.x + .022 * scale, muzzle.y - .012, muzzle.z + len * .12 - .025 - .8);
    beam.name = 'gs-laser'; beam.raycast = () => {};
    g.add(beam);
  }
  if (parts.length) {
    const merged = parts.length === 1 ? parts[0] : mergeSimple(parts);
    const mesh = new THREE.Mesh(merged, m.body); mesh.raycast = () => {}; g.add(mesh);
  }
  if (w.optic) {
    const o = new THREE.Group(); o.name = 'gs-optic';
    const big = w.optic.reticle === 'acog';
    const l = (big ? .13 : .07) * scale, h = (big ? .045 : .038) * scale, wd = (big ? .04 : .034) * scale;
    const z = muzzle.z + len * (big ? .62 : .66);
    const base = new THREE.Mesh(new THREE.BoxGeometry(wd, .012 * scale, l), m.body); base.position.set(muzzle.x, top + .006 * scale, z);
    const ring = new THREE.Mesh(big ? new THREE.CylinderGeometry(h * .5, h * .5, l, 12, 1, true).rotateX(Math.PI / 2) : new THREE.TorusGeometry(h * .5, .004 * scale, 6, 14), m.body);
    ring.position.set(muzzle.x, top + .012 * scale + h * .5, z - (big ? 0 : l * .3));
    const lens = new THREE.Mesh(new THREE.CircleGeometry(h * .46, 14), m.lens); lens.position.copy(ring.position); lens.position.z -= big ? l / 2 : 0;
    o.add(base, ring, lens); o.traverse(x => { x.raycast = () => {}; });
    g.add(o); out.optic = o;
  }
  view.add(g); out.group = g;
  return out;
}

function mergeSimple(geos) {
  // tiny local merge (non-indexed) to keep one draw call for the dark parts
  const list = geos.map(x => x.index ? x.toNonIndexed() : x);
  let n = 0; for (const x of list) n += x.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  let o = 0;
  for (const x of list) { pos.set(x.attributes.position.array, o * 3); nor.set(x.attributes.normal.array, o * 3); o += x.attributes.position.count; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return g;
}

export function disposeAttachmentView(av) {
  av?.group?.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); if (o.name === 'gs-laser') o.material.dispose(); } });
  av?.group?.parent?.remove(av.group);
}
