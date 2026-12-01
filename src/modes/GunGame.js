// v1.2 Gun Game (roadmap §6): every kill moves you up a weapon ladder; finish
// the last weapon to win. Pure state (unit-tested); main.js applies it to the
// Weapon (slot + model) and the HUD. Bots compete on the same ladder: a bot
// moves up when it kills you, and bot-vs-bot fights are simulated on a timer
// so there is always someone chasing you.

export const GUN_LADDER = [
  { slot: 'rifle', model: 'm4a1', kills: 2 },
  { slot: 'rifle', model: 'ak47', kills: 2 },
  { slot: 'rifle', model: 'carbine', kills: 2 },
  { slot: 'shotgun', model: 'pump', kills: 2 },
  { slot: 'shotgun', model: 'classic', kills: 1 },
  { slot: 'sniper', model: 'r700', kills: 2 },
  { slot: 'pistol', model: 'makarov', kills: 1 },
  { slot: 'pistol', model: 'deagle', kills: 1 }, // final weapon
];
export const GG_RESPAWN_DELAY = 2.2;
export const GG_BOT_SIM = [13, 21]; // seconds between simulated bot-vs-bot level ups
export const GG_BOT_NAMES = ['شاهین', 'عقاب', 'پلنگ', 'گرگ', 'کفتار', 'روباه', 'شغال', 'ببر'];

export const totalKills = (ladder = GUN_LADDER) => ladder.reduce((n, t) => n + t.kills, 0);

export class GunGameState {
  constructor(ladder = GUN_LADDER, random = Math.random) {
    this.ladder = ladder; this.random = random;
    this.reset();
  }
  reset(botCount = 0) {
    this.level = 0; this.tierKills = 0; this.deaths = 0; this.finished = null;
    this.bots = Array.from({ length: botCount }, (_, i) => ({ id: i, name: GG_BOT_NAMES[i % GG_BOT_NAMES.length], level: 0 }));
    this.simTimer = this.nextSim();
  }
  nextSim() { return GG_BOT_SIM[0] + this.random() * (GG_BOT_SIM[1] - GG_BOT_SIM[0]); }
  get tier() { return this.ladder[Math.min(this.level, this.ladder.length - 1)]; }
  get isFinal() { return this.level === this.ladder.length - 1; }
  get leader() { return this.bots.reduce((best, b) => (!best || b.level > best.level ? b : best), null); }
  /** Player rank among everyone (1 = first). Ties go to the player. */
  get rank() { return 1 + this.bots.filter(b => b.level > this.level).length; }

  /** A player kill. Returns { promoted, won, tier } (tier = the weapon now in hand). */
  playerKill() {
    if (this.finished) return { promoted: false, won: false, tier: this.tier };
    this.tierKills++;
    if (this.tierKills < this.tier.kills) return { promoted: false, won: false, tier: this.tier };
    if (this.isFinal) { this.finished = 'player'; this.level = this.ladder.length; return { promoted: true, won: true, tier: this.ladder[this.ladder.length - 1] }; }
    this.level++; this.tierKills = 0;
    return { promoted: true, won: false, tier: this.tier };
  }
  /** The player died: lose the kills inside the current tier (not the tier itself). */
  playerDied(botId = null) {
    this.deaths++; this.tierKills = 0;
    return botId === null || botId === undefined ? null : this.botScored(botId);
  }
  /** A bot moved up a level. Returns { bot, won }. */
  botScored(botId) {
    const bot = this.bots.find(b => b.id === botId);
    if (!bot || this.finished) return null;
    bot.level++;
    if (bot.level >= this.ladder.length) { this.finished = 'bot'; this.winner = bot; return { bot, won: true }; }
    return { bot, won: false };
  }
  /** Simulated bot-vs-bot progress; returns the botScored result when one happens. */
  update(dt) {
    if (this.finished || !this.bots.length) return null;
    this.simTimer -= dt;
    if (this.simTimer > 0) return null;
    this.simTimer = this.nextSim();
    // the trailing bots win fights a bit more often (keeps the race close)
    const weights = this.bots.map(b => 1 + Math.max(0, this.level - b.level) * .5);
    let r = this.random() * weights.reduce((a, b) => a + b, 0);
    const bot = this.bots.find((b, i) => (r -= weights[i]) <= 0) || this.bots[this.bots.length - 1];
    return this.botScored(bot.id);
  }
}

/** Respawn point farthest from the nearest living bot (Gun Game / FFA respawns). */
export function pickRespawn(points, bots) {
  if (!bots.length) return points[0];
  let best = points[0], bestD = -1;
  for (const p of points) {
    const d = Math.min(...bots.map(b => Math.hypot(b.x - p.x, b.z - p.z)));
    if (d > bestD) { bestD = d; best = p; }
  }
  return best;
}

/** Loadout for one tier: the tier's model in its slot, the player's own skins kept. */
export function tierLoadout(base, tier) {
  const out = JSON.parse(JSON.stringify(base || {}));
  out[tier.slot] = { ...(out[tier.slot] || {}), model: tier.model };
  return out;
}

/**
 * Respawn facing: the yaw (camera looks along (−sin, −cos)) with the longest
 * open line of sight at eye height, preferring directions towards the middle,
 * so you never respawn staring into a wall.
 */
export function openYaw(p, colliders, { eye = 1.6, reach = 24, steps = 16 } = {}) {
  const blocked = (x, z) => colliders.some(b => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ && (b.minY || 0) < eye && b.maxY > eye);
  const centre = Math.atan2(p.x, p.z);
  let best = centre, bestScore = -Infinity;
  for (let i = 0; i < steps; i++) {
    const yaw = -Math.PI + i * (2 * Math.PI / steps);
    const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
    let d = 0;
    while (d < reach && !blocked(p.x + dx * (d + .5), p.z + dz * (d + .5))) d += .5;
    const off = Math.abs(Math.atan2(Math.sin(yaw - centre), Math.cos(yaw - centre)));
    const score = Math.min(d, 16) - off * 1.5;
    if (score > bestScore) { bestScore = score; best = yaw; }
  }
  return best;
}
