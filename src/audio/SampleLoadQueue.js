/** One budget shared by every audio pack. A slot covers fetch, encoded bytes
 * and decode, not just the HTTP request. This bounds in-flight startup work;
 * it does NOT cap the total size of the decoded sample cache. */
export class SampleLoadQueue {
  constructor(concurrency = 4) {
    if (!Number.isSafeInteger(concurrency) || concurrency < 1) throw new RangeError('Invalid audio concurrency');
    this.concurrency = concurrency;
    this.active = 0;
    this.pending = [];
  }
  run(task) {
    return new Promise((resolve, reject) => {
      this.pending.push({ task, resolve, reject });
      this.drain();
    });
  }
  drain() {
    while (this.active < this.concurrency && this.pending.length) {
      const { task, resolve, reject } = this.pending.shift();
      this.active++;
      const finish = (settle, value) => {
        this.active--;
        this.drain();
        settle(value);
      };
      Promise.resolve().then(task).then(value => finish(resolve, value), error => finish(reject, error));
    }
  }
}
