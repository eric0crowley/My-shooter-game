import { Wallet, matchReward } from './Crates.js';
import { loadProfile, recordMatch, saveProfile, levelFromXp } from './PlayerCard.js';
import { isRankedMode } from './SeasonalRank.js';
import { claimDailyRewards, DailyJournal } from './DailyRewards.js';
import { DailyChallenges } from './Daily.js';
import { updateWinStreak } from '../modes/MatchStats.js';
import { loadBest, saveBest } from '../ui/CombatFeed.js';

/** Only detached models touch the staging store. A failure cannot mutate live
 * wallet/profile/daily or publish a successful reward. Retry uses the same ID
 * and immutable summary. Call while end-of-match UI blocks further gameplay. */
export function settleMatch(store, matchId, summary, journal = new DailyJournal(store)) {
  const recovery = journal.recover();
  if (!recovery.ok) return { ok: false, duplicate: false, error: recovery.error };
  return store.once(matchId, stage => {
    const wallet = new Wallet(stage, () => summary.endedAt);
    const profile = loadProfile(stage);
    const daily = new DailyChallenges(stage, () => new Date(summary.endedAt));
    const completed = claimDailyRewards(daily, wallet, summary.teamResult === 'win' ? daily.record('teamwin') : []);
    const dailyBonus = daily.pendingXp;
    const coins = wallet.earn(matchReward({ kills: summary.kills, points: summary.points, wave: summary.wave,
      bestStreak: summary.bestStreak, headshots: summary.headshots })
      + (summary.sndResult ? (summary.sndResult === 'win' ? 120 : 40) : 0) + (summary.teamBonus || 0));
    const won = summary.result === 'win';
    const rec = summary.lanRole ? null : recordMatch(profile, { score: summary.points, kills: summary.kills,
      deaths: summary.deaths || 0, draw: summary.result === 'draw', headshots: summary.headshots, won, bonus: dailyBonus,
      ranked: isRankedMode(summary.mode) });
    if (rec) {
      if (!saveProfile(stage, rec.profile)) throw new Error('Profile staging failed');
      daily.pendingXp = 0; daily.save();
    }
    const got = summary.lanRole === 'client' ? [] : wallet.rewardMatch({ first: !!summary.first, won,
      points: summary.points, level: levelFromXp((rec?.profile || profile).stats.xp).level });
    const streak = summary.lanRole ? null : updateWinStreak(stage, summary.result);
    const previousBest = loadBest(stage, summary.mode);
    const newBest = saveBest(stage, summary.mode, summary.points);
    return { coins: coins + completed.reduce((n,c) => n + c.coins, 0), rec, pendingXp: daily.pendingXp, consumedDailyXp: rec ? dailyBonus : 0, got, streak, previousBest, newBest,
      completed: completed.map(c => ({ id: c.id, coins: c.coins, xp: c.xp })) };
  });
}
