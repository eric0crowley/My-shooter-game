// v1.9.7 — internet transport for the existing host-authoritative netcode.
//
// Same surface as LanTransport (listen/startHost/connect/send/sendTo/close/available), so the
// game glue in main.js keeps its event names and message shapes and only the pipe changes:
// instead of a TCP socket straight to the host phone, every player opens a WebSocket to the
// relay and the relay fans the frames out (server/relay.mjs).
//
// Not wired into the menu yet — main.js still uses LanTransport. See docs/HOSTING-FA.md.

const RECONNECT_DELAYS = [400, 1200, 3000, 6000];

/** Same event names the native LAN plugin emits, so either transport can drive main.js. */
export class RelayTransport {
  /**
   * @param {{url?: string, WebSocketImpl?: typeof WebSocket, room?: string, name?: string,
   *          reconnect?: boolean, random?: () => number}} options
   *   url: ws:// or wss:// of the relay, e.g. 'wss://rof.example.workers.dev'
   */
  constructor({ url = '', WebSocketImpl = globalThis.WebSocket, name = 'بازیکن', reconnect = true, random = Math.random } = {}) {
    this.url = String(url || '').replace(/\/+$/, '');
    this.WebSocketImpl = WebSocketImpl;
    this.name = name;
    this.reconnect = reconnect;
    this.random = random;
    this.role = null;
    this.roomCode = null;
    this.peerId = null;
    this.hostId = null;
    this.isHost = false;
    this.joined = false;
    this.socket = null;
    this.handlers = new Map();
    this.peers = new Map();
    this.queue = [];
    this.attempt = 0;
    this.closedByUser = false;
  }

  /** A relay URL plus a WebSocket implementation are both required. */
  get available() {
    return !!this.url && typeof this.WebSocketImpl === 'function';
  }

  async listen(eventName, callback) {
    if (!this.handlers.has(eventName)) this.handlers.set(eventName, new Set());
    this.handlers.get(eventName).add(callback);
    return { remove: async () => this.handlers.get(eventName)?.delete(callback) };
  }

  emit(eventName, payload) {
    for (const callback of this.handlers.get(eventName) || []) {
      try { callback(payload); } catch (error) { console.warn('relay listener failed', eventName, error); }
    }
  }

  /** Create a new room on the relay and become its host. */
  async startHost() {
    this.requireAvailable();
    this.role = 'host';
    this.closedByUser = false;
    await this.open({ create: true });
    return { roomCode: this.roomCode, peerId: this.peerId, url: this.url };
  }

  /** Join an existing room by its code. */
  async connect(room, name = this.name) {
    this.requireAvailable();
    this.role = 'client';
    this.closedByUser = false;
    this.name = name;
    await this.open({ room: String(room || '').toUpperCase(), create: false });
    return { roomCode: this.roomCode, peerId: this.peerId };
  }

  open({ room = null, create = false }) {
    return new Promise((resolve, reject) => {
      let done = false;
      let joined = false;
      const fail = (error) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(error);
        socket.close();
      };
      const socket = new this.WebSocketImpl(this.url);
      this.joined = false;
      this.socket = socket;
      const timer = setTimeout(() => fail(new Error('relay: no answer within 10 s')), 10_000);

      socket.addEventListener('open', () => {
        socket.send(JSON.stringify({ t: 'hello', room, create, name: this.name }));
      });
      socket.addEventListener('message', (event) => {
        if (this.socket !== socket) return;
        let msg = null;
        try { msg = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data)); } catch { return; }
        if (!done && msg?.t === 'error') {
          this.handleFrame(msg);
          fail(new Error(this.errorText(msg.code)));
          return;
        }
        if (msg?.t === 'welcome' && !done) {
          this.joined = true; joined = true; done = true; clearTimeout(timer);
          this.roomCode = msg.code;
          this.peerId = msg.peerId;
          // Older relays send a server-sorted roster (RoomRegistry.peers puts host first).
          this.hostId = msg.hostId || msg.peers?.[0]?.peerId || null;
          this.isHost = !!msg.isHost;
          this.role = this.isHost ? 'host' : 'client';
          this.peers = new Map((msg.peers || []).map(p => [p.peerId, p]));
          // A reconnect gets a new peer ID. Never replay events or authority
          // snapshots from a previous connection into the new session.
          const pending = this.queue.splice(0);
          if (!this.attempt) for (const frame of pending) this.sendRaw(frame);
          resolve(msg);
          return;
        }
        this.handleFrame(msg);
      });
      socket.addEventListener('error', () => {
        if (!done) { clearTimeout(timer); fail(new Error('relay: connection failed')); }
        this.emit('error', { message: 'اتصال به سرور آنلاین قطع شد.' });
      });
      socket.addEventListener('close', () => {
        clearTimeout(timer);
        if (!done) { done = true; reject(new Error('relay: closed before joining')); return; }
        if (!joined || this.socket !== socket) return;
        this.joined = false;
        this.emit('disconnected', {});
        if (this.reconnect && !this.closedByUser && this.attempt < RECONNECT_DELAYS.length) this.scheduleReconnect();
      });
    });
  }

  handleFrame(msg) {
    if (!msg || typeof msg.t !== 'string') return;
    if (msg.t === 'peer-joined') {
      this.peers.set(msg.peerId, { peerId: msg.peerId, name: msg.name });
      this.emit('peerConnected', { peerId: msg.peerId, name: msg.name });
      return;
    }
    if (msg.t === 'peer-left') {
      this.peers.delete(msg.peerId);
      this.emit('peerDisconnected', { peerId: msg.peerId });
      return;
    }
    if (msg.t === 'host') {
      this.hostId = msg.peerId;
      this.isHost = msg.peerId === this.peerId;
      this.role = this.isHost ? 'host' : 'client';
      this.emit('hostChanged', { peerId: msg.peerId, isHost: this.isHost });
      return;
    }
    if (msg.t === 'msg') {
      if (!this.isHost && (!this.hostId || msg.from !== this.hostId)) return;
      this.emit('message', { peerId: msg.from, message: msg.data });
      return;
    }
    if (msg.t === 'error') { this.emit('error', { code: msg.code, message: this.errorText(msg.code) }); }
  }

  errorText(code) {
    return ({
      'room-full': 'این اتاق پر است (حداکثر ۱۲ نفر).',
      'no-such-room': 'اتاقی با این کد پیدا نشد.',
      'bad-code': 'کد اتاق نامعتبر است.',
      'too-large': 'پیام بیش از حد بزرگ بود.',
      'not-joined': 'اول باید وارد اتاق شوی.',
    })[code] || 'خطای سرور آنلاین.';
  }

  scheduleReconnect() {
    if (this.attempt >= RECONNECT_DELAYS.length) return;
    const delay = RECONNECT_DELAYS[this.attempt++];
    this.retryTimer = setTimeout(() => {
      if (this.closedByUser || !this.roomCode) return;
      this.open({ room: this.roomCode, create: this.isHost })
        .then(() => {
          this.attempt = 0;
          this.emit('reconnected', {peerId:this.peerId, isHost:this.isHost});
        })
        .catch(() => { if (!this.closedByUser) this.scheduleReconnect(); });
    }, delay);
  }

  async send(message) {
    this.sendRaw({ data: message });
  }

  async sendTo(peerId, message) { this.sendRaw({ to: peerId, data: message }); }

  sendRaw({ to = null, data }) {
    if (!this.joined || this.socket?.readyState !== 1) {
      if (this.closedByUser || this.roomCode) return;
      // Before the first welcome, coalesce transient snapshots and preserve
      // ordering of one-shot messages without an unbounded offline backlog.
      if (data?.type === 'state' || data?.type === 'player') {
        this.queue = this.queue.filter(f => f.to !== to || f.data?.type !== data.type);
      }
      if (this.queue.length >= 32) this.queue.shift();
      this.queue.push({to,data});
      return;
    }
    try { this.socket.send(JSON.stringify({ t: 'msg', to, data })); } catch { /* reconnect will resend state */ }
  }

  async close() {
    clearTimeout(this.retryTimer);
    this.attempt = 0;
    this.queue.length = 0;
    this.closedByUser = true;
    this.role = null;
    const socket = this.socket;
    this.joined = false;
    this.socket = null;
    this.roomCode = null;
    this.peerId = null;
    this.hostId = null;
    this.isHost = false;
    this.peers.clear();
    if (!socket) return;
    try { socket.send(JSON.stringify({ t: 'bye' })); } catch { /* already closing */ }
    try { socket.close(); } catch { /* already closed */ }
  }

  requireAvailable() {
    if (!this.available) throw new Error('سرور آنلاین تنظیم نشده است (آدرس relay خالی است).');
  }
}
