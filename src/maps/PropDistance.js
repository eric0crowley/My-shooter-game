// Keep the full bounding sphere (conservative for every subset). Only upload
// matrices on threshold crossings. The proxy batch shares placement order.
export function distanceBatch(placements, meshes, proxies = []) {
  const batches = [...meshes, ...proxies].map(mesh => {
    if (mesh.count !== placements.length) throw Error('Prop placement count mismatch');
    mesh.userData.noBatch = true;
    return {mesh, near: !proxies.includes(mesh), original: mesh.instanceMatrix.array.slice()};
  });
  const near = new Uint8Array(placements.length);
  let first = true;
  return (x, z, radius) => {
    let changed = first;
    for (let i=0;i<placements.length;i++) {
      const p = placements[i], dx=p.x-x, dz=p.z-z;
      const limit = radius + (near[i] ? 4 : 0);
      const value = dx*dx + dz*dz <= limit*limit ? 1 : 0;
      if (near[i] !== value) { near[i] = value; changed = true; }
    }
    if (!changed) return;
    first = false;
    for (const batch of batches) {
      const {mesh, original} = batch;
      const dest = mesh.instanceMatrix.array;
      let n = 0;
      for (let i=0;i<near.length;i++) {
        if (!!near[i] !== batch.near) continue;
        dest.set(original.subarray(i*16,i*16+16),n++*16);
      }
      mesh.count = n;
      mesh.visible = n>0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  };
}
