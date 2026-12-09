import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as THREE from 'three';
import { NetworkPlayers } from '../src/net/NetworkPlayers.js';
import { chooseBodyClip } from '../src/player/ThirdPerson.js';

const mainSrc = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');

function extractSlice(startMarker, endMarker) {
  const a = mainSrc.indexOf(startMarker);
  const b = mainSrc.indexOf(endMarker, a);
  assert.ok(a >= 0 && b > a, `Missing slice: ${startMarker} -> ${endMarker}`);
  return mainSrc.slice(a, b);
}

test('LAN host assigns unique free spawn slots across disconnects, rejoins, and churn', async () => {
  const code = extractSlice('function removeLanPeer(', '// Host and guests must load the same map');
  const welcomeByPeer = new Map();
  const ctx = {
    lanPeers: new Map(),
    remotePlayerStates: new Map(),
    lanMatchStarted: false,
    localPlayerName: 'میزبان',
    currentMapId: 'lenj',
    activeMode: 'zombie',
    player: { maxHealth: 100 },
    enemyMgr: { enemies: [], getNetworkState: () => ({}) },
    getLanPlayersSnapshot: () => [],
    makePlayerState: () => null,
    renderLanPlayers: () => {},
    updateHud: () => {},
    setLanStatus: () => {},
    lanTransport: {
      async sendTo(peerId, msg) {
        if (msg.type === 'welcome') welcomeByPeer.set(peerId, msg.spawnSlot);
      },
    },
  };
  vm.runInNewContext(code, ctx);

  for (const id of ['A', 'B', 'C', 'D']) {
    await ctx.handleHostMessage(id, { type: 'join', playerId: id, name: id });
  }
  assert.deepEqual(
    ['A', 'B', 'C', 'D'].map((id) => ctx.lanPeers.get(id).spawnSlot),
    [1, 2, 3, 4],
  );

  // B disconnects, E joins -> E must take freed slot 2 without colliding with D (slot 4)
  ctx.removeLanPeer('B');
  await ctx.handleHostMessage('E', { type: 'join', playerId: 'E', name: 'E' });
  assert.equal(ctx.lanPeers.get('A').spawnSlot, 1);
  assert.equal(ctx.lanPeers.get('C').spawnSlot, 3);
  assert.equal(ctx.lanPeers.get('D').spawnSlot, 4);
  assert.equal(ctx.lanPeers.get('E').spawnSlot, 2);
  assert.equal(welcomeByPeer.get('E'), 2);

  // Duplicate join from A retains A's existing slot 1
  await ctx.handleHostMessage('A', { type: 'join', playerId: 'A', name: 'A' });
  assert.equal(ctx.lanPeers.get('A').spawnSlot, 1);

  // Further churn: A and D leave via leave/remove, F and G join -> fill 1 and 4 uniquely
  await ctx.handleHostMessage('A', { type: 'leave' });
  ctx.removeLanPeer('D');
  await ctx.handleHostMessage('F', { type: 'join', playerId: 'F', name: 'F' });
  await ctx.handleHostMessage('G', { type: 'join', playerId: 'G', name: 'G' });
  const activeSlots = ['C', 'E', 'F', 'G'].map((id) => ctx.lanPeers.get(id).spawnSlot);
  assert.equal(new Set(activeSlots).size, 4);
  assert.deepEqual(activeSlots.sort((a, b) => a - b), [1, 2, 3, 4]);
});

test('LAN state & NetworkPlayers preserve elevated platforms (y=7.7), crouch height, and onGround jump/land transitions', () => {
  const stateCode = extractSlice('function makePlayerState(', 'function getLanPlayersSnapshot(');
  const ctx = {
    THREE,
    world: { bounds: 32 },
    worldMaxY: 16,
    localLanId: 'host',
    localPlayerName: 'میزبان',
    localShotCount: 0,
    weapon: { current: { id: 'rifle' } },
    player: {
      maxHealth: 100,
      health: 100,
      alive: true,
      crouchBlend: 0,
      onGround: true,
      eyeHeight: 1.7,
      crouchHeight: 1.12,
      eyeNow() { return this.eyeHeight - (this.eyeHeight - this.crouchHeight) * this.crouchBlend; },
      camera: { position: new THREE.Vector3(2, 7.7, -4), rotation: { x: 0.1, y: 0.5 } },
    },
  };
  vm.runInNewContext(stateCode, ctx);

  // 1) Jumping on Metro concourse (feetY=6.0, eye=1.7 -> y=7.7, airborne)
  ctx.player.onGround = false;
  const localAir = ctx.getLocalPlayerState();
  assert.equal(localAir.y, 7.7);
  assert.ok(Math.abs(localAir.feetY - 6.0) < 1e-6);
  assert.equal(localAir.onGround, false);

  const parsedAir = ctx.makePlayerState('host', 'میزبان', localAir);
  assert.equal(parsedAir.y, 7.7, 'must not clamp elevated eye y to 5');
  assert.ok(Math.abs(parsedAir.feetY - 6.0) < 1e-6);
  assert.equal(parsedAir.onGround, false);

  // 2) Crouching on ground (feetY=0, eye=1.12) must not clamp y up to 1.7
  ctx.player.onGround = true;
  ctx.player.crouchBlend = 1;
  ctx.player.camera.position.set(1, 1.12, 2);
  const localCrouch = ctx.getLocalPlayerState();
  const parsedCrouch = ctx.makePlayerState('host', 'میزبان', localCrouch);
  assert.ok(Math.abs(parsedCrouch.y - 1.12) < 1e-6);
  assert.ok(Math.abs(parsedCrouch.feetY - 0) < 1e-6);
  assert.equal(parsedCrouch.crouch, true);
  assert.equal(parsedCrouch.onGround, true);

  // 3) Invalid non-finite heights are rejected
  assert.equal(ctx.makePlayerState('host', 'میزبان', { ...localAir, y: NaN }), null);

  // 4) Real NetworkPlayers.update with late-upgrade + airborne -> grounded transition
  const scene = new THREE.Scene();
  let bodyReady = false;
  const bodyCalls = [];
  const np = new NetworkPlayers(scene, {
    maxY: 16,
    bodyFactory: () => {
      if (!bodyReady) return null;
      return {
        group: new THREE.Group(),
        actor: { mixer: { stopAllAction() {} } },
        update(_dt, opts) {
          const speed = Math.hypot(opts.velocity?.x || 0, opts.velocity?.z || 0);
          bodyCalls.push({
            onGround: opts.onGround,
            clip: chooseBodyClip({
              speed,
              sprint: opts.sprint,
              crouch: opts.crouch,
              onGround: opts.onGround,
              aiming: opts.aiming,
              firing: false,
              reloading: opts.reloading,
            }),
          });
        },
        shot() {},
      };
    },
  });

  // Late joiner joins while remote host is already airborne at y=7.7 (feetY=6.0)
  np.update([parsedAir], 'guest-1', 1 / 30);
  const actor = np.actors.get('host');
  assert.ok(Math.abs(actor.group.position.y - 6.0) < 1e-6, 'initial snap must preserve feetY=6.0, not clamp to 3.5');

  // Legacy packet without feetY also resolves above 3.5
  np.update([{ id: 'host', x: 2, y: 7.7, z: -4, yaw: 0.5, pitch: 0.1, onGround: false }], 'guest-1', 1 / 30);
  assert.ok(actor.group.position.y > 5.0);

  // Rigged body finishes loading while still airborne -> immediately receives onGround=false & selects jump
  bodyReady = true;
  np.update([parsedAir], 'guest-1', 1 / 30);
  assert.equal(bodyCalls.at(-1).onGround, false);
  assert.equal(bodyCalls.at(-1).clip, 'jump');

  // Remote player lands on concourse (feetY=3.5, onGround=true) -> transitions cleanly out of jump
  np.update([{ ...parsedAir, y: 5.2, feetY: 3.5, onGround: true }], 'guest-1', 1 / 30);
  assert.equal(bodyCalls.at(-1).onGround, true);
  assert.notEqual(bodyCalls.at(-1).clip, 'jump');
});
