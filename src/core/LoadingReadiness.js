/** Completion is a resource/runtime contract, never a wall-clock deadline.
 * Optional visual failures can explicitly use the already-built fallback scene;
 * an essential failure remains pending and must not expose a broken match. */
export class LoadingReadiness {
  constructor(required = ['runtime', 'world']) {
    this.pending = new Set(required);
    this.failures = new Map();
  }
  complete(key) { this.pending.delete(key); return this.ready; }
  fail(key, error, { fallbackReady = false } = {}) {
    this.failures.set(key, error);
    if (fallbackReady) this.complete(key);
    return this.ready;
  }
  get ready() { return this.pending.size === 0; }
  canDismiss({ matchExpected = false, running = false, matchPrepared = false } = {}) {
    return this.ready && (!matchExpected || running || matchPrepared);
  }
}
