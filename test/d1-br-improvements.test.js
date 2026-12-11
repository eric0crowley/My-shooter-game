import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { planBrLootSpawns } from '../src/modes/battleRoyale/BrLoot.js';
import { BrRuntime } from '../src/modes/battleRoyale/BrRuntime.js';
import { BrMatchState } from '../src/modes/battleRoyale/BrMatch.js';
import { StormRing } from '../src/modes/battleRoyale/StormRing.js';
import { BrDirector } from '../src/ai/BrBots.js';

describe('D1 / B1-BR — BR Loot Accessibility, Storm Escape, Outside Distance HUD & Squad/Solo Parity', () => {
  it('planBrLootSpawns guarantees >= 35% weapon ratio across spawns and 3-tier POIs without overlaps', () => {
    const spawns = [{ x: -40, z: -40 }, { x: 40, z: 40 }, { x: -40, z: 40 }, { x: 40, z: -40 }];
    const pois = [
      { id: 'center', name: 'دژ مرکزی', x: 0, z: 0, radius: 16, tier: 'S' },
      { id: 'dock', name: 'اسکله', x: 25, z: -18, radius: 14, tier: 'A' },
    ];
    let seed = 1337;
    const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const placed = planBrLootSpawns({ spawns, flags: [{ x: 0, z: 0 }], pois, bounds: 85, random: rng });
    assert.ok(placed.length >= 28);
    const weapons = placed.filter(p => p.item.type === 'weapon');
    assert.ok(weapons.length / placed.length >= 0.35, `Expected weapon ratio >= 0.35, got ${weapons.length}/${placed.length}`);
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        assert.ok(Math.hypot(placed[i].x - placed[j].x, placed[i].z - placed[j].z) >= 2.45);
      }
    }
  });

  it('BrRuntime.spawnLootEntry relocates unreachable high-roof loot (>3.1m) to nearest open nav cell', () => {
    const rt = new BrRuntime();
    const colliders = [{ minX: -4, maxX: 4, minY: 0, maxY: 6.0, minZ: -4, maxZ: 4 }];
    const nav = {
      cell: (p) => ({ x: Math.round(p.x), z: Math.round(p.z) }),
      nearestOpen: () => ({ x: 9, z: 9 }),
      position: (cx, cz) => ({ x: cx, z: cz }),
    };
    const entry = rt.spawnLootEntry({ x: 0, z: 0, item: { id: 'rifle-ak47', type: 'weapon', tier: 2, slot: 'rifle', model: 'ak47', color: 0xb982ff } }, colliders, nav);
    assert.equal(entry.x, 9);
    assert.equal(entry.z, 9);
    assert.equal(entry.y, 0);
  });

  it('BrRuntime.hudStats computes storm outsideMeters on ground and suppresses it while airborne', () => {
    const rt = new BrRuntime();
    rt.storm.reset(48);
    rt.storm.centerX = 0; rt.storm.centerZ = 0; rt.storm.radius = 20;
    rt.state.reset([{ id: 'player', name: 'تو', team: 'alpha' }], { squad: false });
    rt.boundPlayer = { camera: { position: { x: 35, y: 1.7, z: 0 } } };

    // On ground outside ring -> outsideMeters = 15
    rt.drop.active = false;
    rt.drop.playerPhase = 'landed';
    assert.equal(rt.hudStats().outsideMeters, 15);

    // Airborne -> outsideMeters = 0
    rt.drop.active = true;
    rt.drop.playerPhase = 'freefall';
    assert.equal(rt.hudStats().outsideMeters, 0);
  });

  it('BrDirector drives bots straight to storm center when ring is closed or bot is outside', () => {
    const storm = new StormRing();
    storm.reset(48);
    storm.state = 'closed';
    storm.radius = 0;
    storm.centerX = 6;
    storm.centerZ = -4;

    const brState = new BrMatchState();
    brState.reset([{ id: 'player', name: 'تو' }, { id: 'bot0', name: 'شبح' }], { squad: false });
    const dir = new BrDirector({ colliders: [] }, brState, { storm, squad: false });
    const bot = { slot: 0, brId: 'bot0', team: 'solo0', group: { position: { x: 18, y: 0, z: 10 } } };
    const goal = dir.goalFor(bot, null);
    assert.equal(goal.action, 'storm');
    assert.equal(goal.x, 6);
    assert.equal(goal.z, -4);
  });

  it('HUD.js and Lifecycle.js wire outsideMeters warning and squad-aware end-of-match placement text', () => {
    const hud = fs.readFileSync('src/ui/HUD.js', 'utf8');
    const lifecycle = fs.readFileSync('src/match/Lifecycle.js', 'utf8');
    assert.match(hud, /outsideMeters/);
    assert.match(hud, /خارج حلقه/);
    assert.match(lifecycle, /brResult\.squad \? 'جوخهٔ بتل رویال' : 'بتل رویال'/);
  });
});
