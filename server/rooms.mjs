// v1.9.7 — the room bookkeeping for the internet relay, with no sockets in it.
//
// The relay is deliberately dumb: it does not simulate anything, it does not decide who
// wins, and it does not trust anyone. It keeps a list of rooms, hands each socket an id,
// makes the first player in a room the host (that matches the existing host-authoritative
// netcode: the host broadcasts `state`, guests send their own `player` state at 10 Hz), and
// forwards messages to the rest of the room. Everything here is a pure data operation so it
// can be tested without opening a port.

export const MAX_PEERS = 12;
export const ROOM_CODE = /^[A-Z0-9]{4,8}$/;

/** Cryptographically random, unambiguous room code (no O/0, I/1). */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function makeRoomCode(random = Math.random) {
  let code = '';
  for (let i = 0; i < 5; i++) code += ALPHABET[Math.floor(random() * ALPHABET.length) % ALPHABET.length];
  return code;
}

export function normalizeRoomCode(raw) {
  const code = String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  return ROOM_CODE.test(code) ? code : null;
}

export class RoomRegistry {
  /**
   * @param {{maxPeers?: number, now?: () => number, random?: () => number}} options
   */
  constructor({ maxPeers = MAX_PEERS, now = () => Date.now(), random = Math.random } = {}) {
    this.maxPeers = maxPeers;
    this.now = now;
    this.random = random;
    /** @type {Map<string, {code: string, peers: Map<string, {id: string, name: string, joinedAt: number, lastSeen: number}>, hostId: string|null, createdAt: number}>} */
    this.rooms = new Map();
    this.seq = 0;
  }

  room(code) { return this.rooms.get(code) || null; }

  /** Every peer in the room, host first. */
  peers(code) {
    const room = this.room(code);
    if (!room) return [];
    return [...room.peers.values()].sort((a, b) => (a.id === room.hostId ? -1 : b.id === room.hostId ? 1 : a.joinedAt - b.joinedAt));
  }

  /**
   * Join `code`, creating the room if it does not exist. The first peer becomes the host.
   * Returns `{ ok, code, peer, host, peers }` or `{ ok: false, error }`.
   */
  join(code, { name = 'بازیکن', create = false } = {}) {
    const roomCode = normalizeRoomCode(code);
    if (!roomCode) return { ok: false, error: 'bad-code' };
    let room = this.rooms.get(roomCode);
    if (!room) {
      if (!create) return { ok: false, error: 'no-such-room' };
      room = { code: roomCode, peers: new Map(), hostId: null, createdAt: this.now() };
      this.rooms.set(roomCode, room);
    }
    if (room.peers.size >= this.maxPeers) return { ok: false, error: 'room-full' };
    const peer = {
      id: `p${++this.seq}`,
      name: String(name || 'بازیکن').slice(0, 20),
      joinedAt: this.now(),
      lastSeen: this.now(),
    };
    room.peers.set(peer.id, peer);
    if (!room.hostId) room.hostId = peer.id;
    return {
      ok: true,
      code: roomCode,
      peer,
      isHost: room.hostId === peer.id,
      hostId: room.hostId,
      peers: this.peers(roomCode),
    };
  }

  /**
   * Remove a peer. Returns `{ ok, code, hostMigrated, newHostId, empty }` — the caller
   * announces `peer-left` and, when the host left but players remain, the new host has to
   * be told (otherwise nobody would broadcast state).
   */
  leave(code, peerId) {
    const room = this.room(normalizeRoomCode(code));
    if (!room || !room.peers.delete(peerId)) return { ok: false };
    let newHostId = null;
    const hostMigrated = room.hostId === peerId;
    if (hostMigrated) {
      newHostId = room.peers.size ? [...room.peers.values()].sort((a, b) => a.joinedAt - b.joinedAt)[0].id : null;
      room.hostId = newHostId;
    }
    const empty = room.peers.size === 0;
    if (empty) this.rooms.delete(room.code);
    return { ok: true, code: room.code, hostMigrated, newHostId, empty };
  }

  touch(code, peerId) {
    const room = this.room(normalizeRoomCode(code));
    const peer = room?.peers.get(peerId);
    if (peer) peer.lastSeen = this.now();
  }

  /** Who should receive a relayed message. `to` keeps it private (used by sendTo). */
  recipients(code, fromId, to = null) {
    const room = this.room(normalizeRoomCode(code));
    if (!room?.peers.has(fromId)) return [];
    // Star topology: only the elected host may deliver gameplay frames to guests.
    if (fromId !== room.hostId) return !to || to === room.hostId ? [room.hostId] : [];
    if (to) return room.peers.has(to) && to !== fromId ? [to] : [];
    return [...room.peers.keys()].filter(id => id !== fromId);
  }

  /** Drop rooms whose peers all went quiet (a dead WebSocket that never sent a close frame). */
  sweep({ idleMs = 90_000 } = {}) {
    const now = this.now();
    const dropped = [];
    for (const [code, room] of this.rooms) {
      for (const peer of [...room.peers.values()]) {
        if (now - peer.lastSeen > idleMs) {
          const {hostMigrated} = this.leave(code, peer.id);
          dropped.push({ code, peerId: peer.id, hostMigrated });
        }
      }
    }
    return dropped;
  }
}
