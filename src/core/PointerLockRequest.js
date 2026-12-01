/** Capture both legacy event errors and modern requestPointerLock Promise
 * failures. Acquisition is still decided exclusively by pointerlockchange;
 * resolving a request must never start simulation or bypass GPU/save guards. */
export class PointerLockRequest {
  constructor(element, { onFailure = () => {} } = {}) {
    this.element = element;
    this.doc = element.ownerDocument;
    this.onFailure = onFailure;
    this.pending = null;
    this.sequence = 0;
    this.disposed = false;
    this.change = () => { this.pending = null; };
    this.error = () => {
      if (this.pending !== null) this.finish(this.pending, new Error('Pointer lock was denied.'));
    };
    this.doc.addEventListener('pointerlockchange', this.change);
    this.doc.addEventListener('pointerlockerror', this.error);
  }
  report(error) {
    try { this.onFailure(error); } catch { /* A UI observer cannot create an unhandled rejection. */ }
  }
  finish(id, error) {
    if (this.disposed || this.pending !== id) return;
    this.pending = null;
    if (error) this.report(error);
  }
  request({ userGesture = true } = {}) {
    if (this.disposed) return 'disposed';
    if (this.doc.pointerLockElement === this.element) return 'locked';
    if (!userGesture) return 'awaiting-gesture';
    if (this.pending !== null) return 'pending';
    if (typeof this.element.requestPointerLock !== 'function') {
      this.report(new Error('Pointer lock is unavailable in this browser or embedded preview.'));
      return 'unsupported';
    }
    const id = ++this.sequence;
    this.pending = id;
    try {
      const result = this.element.requestPointerLock();
      if (result && typeof result.then === 'function') {
        Promise.resolve(result).then(() => this.finish(id), error => this.finish(id, error));
      }
      return 'requested';
    } catch (error) {
      this.finish(id, error);
      return 'failed';
    }
  }
  dispose() {
    this.disposed = true;
    this.pending = null;
    this.doc.removeEventListener('pointerlockchange', this.change);
    this.doc.removeEventListener('pointerlockerror', this.error);
  }
}
