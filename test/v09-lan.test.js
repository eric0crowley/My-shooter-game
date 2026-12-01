import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { NetworkPlayers } from '../src/net/NetworkPlayers.js';

function fakeBody() {
  const group = new THREE.Group();
  const calls = { update: 0, shot: 0, last: null };
  return { group, calls, actor: { mixer: { stopAllAction() { calls.stopped = true; } } },
    update(dt, o) { calls.update++; calls.last = o; }, shot() { calls.shot++; } };
}

test('v0.9 LAN: remote players upgrade to the rigged body, animate, and never dispose shared assets', () => {
  const scene = new THREE.Scene();
  let ready = false; const bodies = [];
  const np = new NetworkPlayers(scene, { bodyFactory: () => { if (!ready) return null; const b = fakeBody(); bodies.push(b); return b; } });
  const st = (x, extra = {}) => ({ id: 'p2', x, y: 1.7, z: 0, yaw: .3, pitch: -.2, ...extra });
  np.update([st(0)], 'host', 1 / 30);
  const actor = np.actors.get('p2');
  assert.ok(!actor.body && actor.group.children.length === 4, 'capsule fallback while loading');
  ready = true;
  np.update([st(.2, { shots: 0 })], 'host', 1 / 30);
  assert.ok(actor.body && actor.group.children.length === 1 && actor.group.children[0] === bodies[0].group);
  for (let i = 0; i < 10; i++) np.update([st(.2 + i * .15, { shots: i >= 5 ? 3 : 0, crouch: true })], 'host', 1 / 30);
  const c = bodies[0].calls;
  assert.equal(c.shot, 1, 'shot counter increase plays one shot');
  assert.ok(c.last.crouch && Math.abs(c.last.pitch + .2) < 1e-9 && c.last.yaw === .3);
  assert.ok(c.last.velocity.x > 1, 'velocity derived from motion ' + c.last.velocity.x);
  const mat = new THREE.MeshStandardMaterial(); let disposed = false; mat.addEventListener('dispose', () => { disposed = true; });
  bodies[0].group.add(new THREE.Mesh(new THREE.BoxGeometry(), mat));
  np.update([], 'host', 1 / 30);
  assert.ok(!np.actors.has('p2') && !disposed && c.stopped, 'removed without disposing shared materials');
});
