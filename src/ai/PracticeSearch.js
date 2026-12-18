import { hearingRadius } from './BotTactics.js';

// Sounds are navigation clues, never a firing solution. Copy mutable camera
// points at the instant of emission. Ground-level noises carry no stance data.
export function hearPractice(manager, pos, type, opts) {
  if (!Number.isFinite(pos?.x) || !Number.isFinite(pos?.z)) return 0;
  const range = hearingRadius(type, opts);
  let count = 0;
  for (const bot of manager.enemies) {
    if (!bot.alive || bot.kind !== 'bot') continue;
    const p = bot.group.position;
    if (Math.hypot(pos.x-p.x,pos.z-p.z) > range) continue;
    bot.heard = {x:pos.x,z:pos.z,at:manager.elapsed,feet:bot.floorY || 0};
    count++;
  }
  return count;
}

// Practice begins with an assault on the spawn lane. Once contact breaks,
// search the last observed point, then sweep known map anchors, not the
// hidden player's current coordinates. Offset routes by stable bot slot.
export function practiceGoal(bot, target, actor, visible) {
  const {elapsed:now, spawns} = bot.manager;
  if (!bot.searchOrigin) {
    // Standalone arenas without spawn metadata get one opening waypoint,
    // not a live reference that follows the player around a corner.
    const origin = bot.manager.practiceSpawn || target;
    bot.searchOrigin = {x:origin.x,z:origin.z,feet:0,at:now};
  }
  if (visible) {
    const point = bot.lastKnownPlayer || {};
    point.x = target.x; point.z = target.z;
    point.feet = target.y - (actor.eyeNow?.() ?? 1.7);
    point.at = now;
    bot.lastKnownPlayer = point;
    bot.heard = null;
    bot.patrol = null;
    return point;
  }
  const seen = bot.lastKnownPlayer;
  const clue = bot.heard && (!seen || bot.heard.at > seen.at) ? bot.heard : seen;
  if (clue && now-clue.at < 4) return clue;
  const p = bot.group.position;
  const goal = bot.patrol || bot.searchOrigin;
  if (!spawns?.length || (Math.hypot(p.x-goal.x,p.z-goal.z)>1.5 && now-goal.at < 12)) return goal;
  bot.searchIndex = bot.searchIndex == null ? (bot.slot ?? 0) % spawns.length : (bot.searchIndex+1) % (spawns.length+1);
  const anchor = spawns[bot.searchIndex] || bot.searchOrigin;
  bot.patrol = {x:anchor.x,z:anchor.z,feet:anchor.feet ?? anchor.y ?? 0,at:now};
  return bot.patrol;
}
