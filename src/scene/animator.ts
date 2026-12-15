/** Frame-driven tweens that resolve a promise when done. Advanced by the scene's render loop. */

interface Tween {
  elapsed: number;
  duration: number;
  update: (t: number) => void;
  resolve: () => void;
}

export const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
export const easeOutBack = (t: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
};

export class Animator {
  private tweens: Tween[] = [];
  /** Multiplies every duration; lowered when the user prefers reduced motion. */
  speed = 1;

  tween(durationMs: number, update: (t: number) => void): Promise<void> {
    return new Promise((resolve) => {
      const duration = Math.max(1, durationMs * this.speed) / 1000;
      update(0);
      this.tweens.push({ elapsed: 0, duration, update, resolve });
    });
  }

  /** True while any tween is running. */
  get active(): boolean {
    return this.tweens.length > 0;
  }

  wait(durationMs: number): Promise<void> {
    return this.tween(durationMs, () => {});
  }

  update(dt: number): void {
    const done: Tween[] = [];
    for (const tw of this.tweens) {
      tw.elapsed += dt;
      const t = Math.min(1, tw.elapsed / tw.duration);
      tw.update(t);
      if (t >= 1) done.push(tw);
    }
    if (done.length === 0) return;
    this.tweens = this.tweens.filter((tw) => !done.includes(tw));
    done.forEach((tw) => tw.resolve());
  }

  /** Finishes every running tween immediately. */
  flush(): void {
    const all = this.tweens;
    this.tweens = [];
    for (const tw of all) {
      tw.update(1);
      tw.resolve();
    }
  }
}
