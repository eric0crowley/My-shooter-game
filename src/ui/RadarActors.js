/** One marker per living actor. Equal coordinates do not mean equal actors:
 * two teammates can legitimately stand at the same XZ on different floors. */
export function radarAllies(remoteStates, bots, includeBots) {
  const points = [];
  for (const p of remoteStates) if (p.alive) points.push({ x: p.x, z: p.z });
  if (includeBots) for (const b of bots) {
    if (b.alive && b.team === 'ally') points.push({ x: b.group.position.x, z: b.group.position.z });
  }
  return points;
}
