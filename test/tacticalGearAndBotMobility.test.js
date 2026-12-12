import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVE_SMOKE_CLOUDS,
  clearActiveSmokeClouds,
  isSegmentBlockedBySmoke,
  computeFlashIntensity,
  performQuickMelee,
  TacticalSystem,
  MELEE_DAMAGE,
  MELEE_HEAD_DAMAGE,
} from '../src/combat/TacticalGear.js';
import { botLineOfSight, canBotShoot } from '../src/ai/BotCombat.js';

describe('AAA-P2-2 Tactical Gear & Quick Melee', () => {
  it('smoke clouds block segment LOS and botLineOfSight', () => {
    clearActiveSmokeClouds();
    const from = { x: 0, y: 0, z: 0 };
    const to = { x: 0, y: 1.4, z: 12 };
    assert.equal(botLineOfSight(from, to, []), true);

    ACTIVE_SMOKE_CLOUDS.push({ x: 0, y: 0, z: 6, radius: 4.5, life: 8 });
    assert.equal(isSegmentBlockedBySmoke({ x: 0, y: 1.5, z: 0 }, to), true);
    assert.equal(botLineOfSight(from, to, []), false);

    const bot = { alive: true, group: { position: from }, shootRange: 25, eyeHeight: 1.55 };
    assert.equal(canBotShoot(bot, { alive: true }, to, []), false);
    clearActiveSmokeClouds();
  });

  it('flashed bots cannot shoot until flashedUntil expires', () => {
    clearActiveSmokeClouds();
    const bot = { alive: true, group: { position: { x: 0, y: 0, z: 0 } }, shootRange: 25, eyeHeight: 1.55, flashedUntil: 10, manager: { elapsed: 8 } };
    assert.equal(canBotShoot(bot, { alive: true }, { x: 0, y: 1.4, z: 8 }, []), false);
    bot.manager.elapsed = 11;
    assert.equal(canBotShoot(bot, { alive: true }, { x: 0, y: 1.4, z: 8 }, []), true);
  });

  it('computeFlashIntensity respects wall occlusion and facing direction', () => {
    const wall = { minX: -2, maxX: 2, minY: 0, maxY: 3, minZ: 4, maxZ: 5 };
    assert.equal(computeFlashIntensity({ x: 0, y: 1, z: 6 }, { x: 0, y: 1.5, z: 0 }, { x: 0, z: 1 }, [wall]), 0);
    const front = computeFlashIntensity({ x: 0, y: 1, z: 6 }, { x: 0, y: 1.5, z: 0 }, { x: 0, z: 1 }, []);
    const back = computeFlashIntensity({ x: 0, y: 1, z: 6 }, { x: 0, y: 1.5, z: 0 }, { x: 0, z: -1 }, []);
    assert.ok(front > back && front > 0.5 && back > 0);
  });

  it('performQuickMelee hits enemies in cone and skips occluded/allied targets', () => {
    let dmg = 0;
    const enemy = {
      alive: true,
      team: 'enemy',
      group: { position: { x: 0, y: 0, z: -1.8 } },
      takeDamage(amount) { dmg = amount; this.alive = false; return { killed: true }; },
    };
    const ally = {
      alive: true,
      team: 'ally',
      group: { position: { x: 0, y: 0, z: -1.2 } },
      takeDamage() { throw new Error('ally should not be hit'); },
    };
    const res = performQuickMelee({
      origin: { x: 0, y: 1.65, z: 0 },
      forward: { x: 0, y: 0, z: -1 },
      enemies: [ally, enemy],
      colliders: [],
    });
    assert.equal(res.hit, true);
    assert.equal(res.killed, true);
    assert.ok(dmg === MELEE_DAMAGE || dmg === MELEE_HEAD_DAMAGE);
  });

  it('TacticalSystem detonates smoke and flashbangs and resets cleanly', () => {
    clearActiveSmokeClouds();
    let elapsed = 5;
    const bot = { alive: true, group: { position: { x: 0, y: 0, z: -3 }, rotation: { y: 0 } }, flashedUntil: 0 };
    const sys = new TacticalSystem(null, {
      colliders: () => [],
      enemies: () => [bot],
      getElapsed: () => elapsed,
    });
    assert.equal(sys.throwFrom({ x: 0, y: 1.5, z: 0 }, { x: 0, y: 0, z: -1 }, 'smoke'), true);
    assert.equal(sys.charges, 0);
    for (let i = 0; i < 20; i++) sys.update(0.1);
    assert.equal(ACTIVE_SMOKE_CLOUDS.length, 1);

    assert.equal(sys.cycleType(), 'flash');
    assert.equal(sys.throwFrom({ x: 0, y: 1.5, z: 0 }, { x: 0, y: 0, z: -1 }, 'flash', { free: true }), true);
    for (let i = 0; i < 15; i++) sys.update(0.1);
    assert.ok(bot.flashedUntil > elapsed);

    sys.reset();
    assert.equal(ACTIVE_SMOKE_CLOUDS.length, 0);
    assert.equal(sys.charges, 1);
  });
});
