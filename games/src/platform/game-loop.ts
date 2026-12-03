/** The cabinet owns one frame clock. Physics advances at 60 Hz regardless of
 * display refresh rate. A pause discards wall time while retaining the substep. */
export class GameLoop {
  private lastFrame?: number;
  private scheduled?: number;
  private remainder = 0;
  private readonly stepSeconds = 1 / 60;
  constructor(private readonly maxFrameSeconds: number) {}

  start(render: (now: number, elapsed: number) => void) {
    this.stop();
    const frame = (now: number) => {
      const dt =
        this.lastFrame === undefined
          ? 0
          : Math.min(this.maxFrameSeconds, Math.max(0, (now - this.lastFrame) / 1000));
      this.lastFrame = now;
      this.scheduled = requestAnimationFrame(frame);
      render(now, dt);
    };
    this.scheduled = requestAnimationFrame(frame);
  }
  advance(elapsed: number, simulate: (seconds: number) => void) {
    this.remainder += elapsed;
    while (this.remainder >= this.stepSeconds) {
      simulate(this.stepSeconds);
      this.remainder -= this.stepSeconds;
    }
    return this.remainder / this.stepSeconds;
  }
  pause() {
    this.lastFrame = undefined;
  }
  reset() {
    this.pause();
    this.remainder = 0;
  }
  stop() {
    if (this.scheduled !== undefined) cancelAnimationFrame(this.scheduled);
    this.scheduled = undefined;
    this.reset();
  }
}
