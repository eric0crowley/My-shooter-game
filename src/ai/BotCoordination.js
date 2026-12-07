// Roadmap 2.5 — Squad cover & coordination for S&D / Team bots.
// Pure helpers (no Three.js, no DOM): spotter callouts alert nearby teammates and
// multi-bot engagements split between cover-holding anchors and flankers.
import { pickCover } from './BotTactics.js';

export const SQUAD_COORD = Object.freeze({
  calloutRadius: 22,
  calloutTtl: 4.5,
  sameTargetRadius: 7,
  flankRadius: 9,
  flankAngle: 0.95, // ~54 deg off the direct line to target
  coverSeekDist: 14,
});

export function shareSquadContact(squadBots = [], spotter, targetPos, now = 0, radius = SQUAD_COORD.calloutRadius) {
  if (!spotter?.group?.position || !targetPos) return 0;
  const sp = spotter.group.position;
  let alerted = 0;
  for (const mate of squadBots) {
    if (!mate || mate === spotter || mate.alive === false || mate.sndTarget || !mate.group?.position) continue;
    const mp = mate.group.position;
    if (Math.hypot(mp.x - sp.x, mp.z - sp.z) <= radius) {
      mate.squadAssist = {
        x: targetPos.x,
        y: Number.isFinite(targetPos.y) ? targetPos.y : 1.4,
        z: targetPos.z,
        at: now,
        by: spotter.slot ?? 0,
      };
      alerted++;
    }
  }
  return alerted;
}

export function activeSquadAssist(bot, now = 0, ttl = SQUAD_COORD.calloutTtl) {
  const assist = bot?.squadAssist;
  if (!assist || !Number.isFinite(assist.x) || !Number.isFinite(assist.z)) return null;
  if (now - assist.at > ttl) {
    bot.squadAssist = null;
    return null;
  }
  return assist;
}

export function coordinateEngagement({
  bot,
  squadBots = [],
  targetPos,
  colliders = [],
  bounds = 40,
} = {}) {
  if (!bot?.group?.position || !targetPos) return { role: 'solo', goal: null };
  const from = bot.group.position;
  const myDist = Math.hypot(targetPos.x - from.x, targetPos.z - from.z);

  const peers = [];
  for (const mate of squadBots) {
    if (!mate || mate === bot || mate.alive === false || !mate.group?.position) continue;
    const mp = mate.sndTarget?.pos;
    if (!mp) continue;
    if (Math.hypot(mp.x - targetPos.x, mp.z - targetPos.z) <= SQUAD_COORD.sameTargetRadius) {
      peers.push({
        mate,
        dist: Math.hypot(targetPos.x - mate.group.position.x, targetPos.z - mate.group.position.z),
      });
    }
  }

  if (!peers.length) return { role: 'solo', goal: null };

  const anyCloser = peers.some((p) => p.dist < myDist - 0.5 || (Math.abs(p.dist - myDist) <= 0.5 && (p.mate.slot ?? 0) < (bot.slot ?? 0)));
  if (!anyCloser) {
    // Anchor holds or steps into nearby cover while maintaining fire
    const cover = pickCover({ from, threat: targetPos, colliders, maxDist: SQUAD_COORD.coverSeekDist });
    if (cover && cover.distance > 1.2) return { role: 'cover', goal: { x: cover.x, z: cover.z } };
    return { role: 'anchor', goal: null };
  }

  // Secondary shooter flanks +/-54 deg around the threat instead of stacking behind the anchor
  const baseAngle = Math.atan2(from.z - targetPos.z, from.x - targetPos.x);
  const side = ((bot.slot ?? 0) % 2 === 0 ? 1 : -1);
  const flankAngle = baseAngle + side * SQUAD_COORD.flankAngle;
  const desiredR = Math.max(6, Math.min(13, myDist * 0.85));
  const limit = Math.max(4, (Number(bounds) || 40) - 1.5);
  const gx = Math.max(-limit, Math.min(limit, targetPos.x + Math.cos(flankAngle) * desiredR));
  const gz = Math.max(-limit, Math.min(limit, targetPos.z + Math.sin(flankAngle) * desiredR));
  if (Math.hypot(gx - from.x, gz - from.z) < 1.2) return { role: 'anchor', goal: null };
  return { role: 'flank', goal: { x: gx, z: gz } };
}
