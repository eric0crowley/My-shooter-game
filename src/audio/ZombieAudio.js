// One nearby vocalization at a time. Driven by simulation time so pause and
// tab suspension don't produce a burst of sounds on return.
export class ZombieAudio {
  constructor(play, random = Math.random) {
    this.play = play;
    this.random = random;
    this.remaining = 1.5;
  }
  reset() { this.remaining = 1.5; }
  update(dt, enemies, listener) {
    if (!Number.isFinite(dt) || dt <= 0 || !listener) return;
    this.remaining -= dt;
    if (this.remaining > 0) return;
    const nearby = enemies.filter(e => e.kind === 'zombie' && e.alive && e.group?.position)
      .map(e => ({enemy:e, distance:Math.hypot(e.group.position.x-listener.x,e.group.position.z-listener.z)}))
      .filter(e => e.distance < 24).sort((a,b) => a.distance-b.distance);
    if (!nearby.length) { this.remaining = 1; return; }
    const candidate = nearby[Math.min(nearby.length - 1, Math.floor(this.random() * Math.min(nearby.length, 3)))];
    this.play(candidate.enemy.group.position, candidate.distance);
    this.remaining = 4 + this.random() * 4;
  }
}
