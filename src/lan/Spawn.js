import { resolveCircleBoxes, spawnFloorAt } from '../core/collision.js';
import { anyColliderSegmentHit } from '../core/ColliderBvh.js';

// Derive the same formation independently from each slot, not join order.
// Prefer nearby open space on the host's floor, then expand in rings.
export function guestSpawn(world, slot) {
  const spawn = world.playerSpawn.clone();
  const boxes = world.colliders || [];
  const floor = spawnFloorAt(spawn.x, spawn.z, boxes);
  const used = [spawn];
  for (let ring = 0; ring < 6; ring++) {
    const radius = 3 + ring * 1.5;
    const count = 12 + ring * 6;
    for (let i = 0; i < count; i++) {
      const angle = (i * (count % 5 ? 5 : 7) + ring * .5) * 2 * Math.PI / count;
      const x = spawn.x + Math.sin(angle) * radius;
      const z = spawn.z - Math.cos(angle) * radius;
      if (Math.max(Math.abs(x),Math.abs(z)) > world.bounds - .5) continue;
      const y = spawnFloorAt(x,z,boxes);
      if (Math.abs(y-floor) > .55) continue;
      const [cx,cz] = resolveCircleBoxes(x,z,.45,boxes,y);
      if (cx !== x || cz !== z || used.some(p=>Math.hypot(p.x-x,p.z-z)<1.1)) continue;
      const candidate = {x,y:y+1.7,z};
      if (anyColliderSegmentHit({x:spawn.x,y:floor+1.7,z:spawn.z},candidate,boxes)) continue;
      if (used.length === slot) return Object.assign(spawn,candidate);
      used.push(candidate);
    }
  }
  return spawn;
}

// Fresh rounds only: migration retains live positions, not lobby slots.
export function seedGuestMovement(world, peers, validator, nowMs) {
  for (const [id, peer] of peers) {
    if (!peer.joined || !Number.isInteger(peer.spawnSlot)) continue;
    validator.validateMovement(id, guestSpawn(world, peer.spawnSlot), nowMs);
  }
}
