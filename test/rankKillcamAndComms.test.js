import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_MMR, MIN_MMR, rankTierForMmr, computeMmrUpdate } from '../src/progression/SeasonalRank.js';
import { normalizeProfile, recordMatch } from '../src/progression/PlayerCard.js';
import { MatchStats } from '../src/modes/MatchStats.js';
import { KillcamRecorder, renderPostMatchBreakdown } from '../src/combat/Killcam.js';
import { raycastPingPoint } from '../src/ui/TacticalComms.js';

describe('AAA-P2-3 Seasonal Rank, Post-Match Breakdown, Killcam & Tactical Ping', () => {
  it('computes rank tiers and MMR promotion/floor cleanly', () => {
    assert.equal(rankTierForMmr(DEFAULT_MMR).id, 'silver');
    assert.equal(rankTierForMmr(1500).id, 'gold');
    const win = computeMmrUpdate(1485, { won: true, kills: 12, deaths: 3, headshots: 4, score: 1800 });
    assert.ok(win.delta >= 20 && win.newMmr >= 1505);
    assert.equal(win.promoted, true);
    assert.equal(win.tier.id, 'gold');

    const floor = computeMmrUpdate(MIN_MMR, { won: false, kills: 0, deaths: 10, headshots: 0, score: 0 });
    assert.equal(floor.newMmr, MIN_MMR);
  });

  it('PlayerCard normalizeProfile and recordMatch persist MMR updates', () => {
    const p = normalizeProfile({});
    assert.equal(p.stats.mmr, DEFAULT_MMR);
    const res = recordMatch(p, { score: 1400, kills: 10, deaths: 4, headshots: 3, won: true });
    assert.ok(res.mmrUpdate && res.profile.stats.mmr > DEFAULT_MMR);
  });

  it('KillcamRecorder picks highest-impact POTM and renders escaped breakdown HTML', () => {
    const kc = new KillcamRecorder();
    kc.record({ killer: 'You', victim: 'Bot A', weapon: 'AK-47', headshot: false, distance: 12, chain: 1, points: 100 });
    kc.record({ killer: 'You', victim: '<Bot B>', weapon: 'AWP', headshot: true, distance: 44, chain: 3, points: 250 });
    const potm = kc.selectPotm();
    assert.equal(potm.victim, '<Bot B>');
    assert.equal(potm.headshot, true);

    const stats = new MatchStats();
    stats.shot();
    stats.hit(true, 95);
    stats.tacticalUsed();
    stats.meleeKill();
    const html = renderPostMatchBreakdown({
      stats,
      mmrUpdate: computeMmrUpdate(1200, { won: true, kills: 5, deaths: 2, headshots: 2, score: 900 }),
      potm,
      lang: 'en',
    });
    assert.ok(html.includes('PLAY OF THE MATCH'));
    assert.ok(html.includes('&lt;Bot B&gt;'));
    assert.ok(html.includes('95'));
    assert.ok(html.includes('MMR'));
  });

  it('raycastPingPoint stops on collider boxes along aim ray', () => {
    const wall = { minX: -2, maxX: 2, minY: 0, maxY: 4, minZ: -11, maxZ: -9 };
    const hit = raycastPingPoint({ x: 0, y: 1.6, z: 0 }, { x: 0, y: 0, z: -1 }, [wall], 75);
    assert.ok(hit.distance >= 8 && hit.distance <= 10);
    assert.ok(hit.z <= -8.5 && hit.z >= -9.5);
  });
});
