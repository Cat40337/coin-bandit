import { canDrop } from "../core/match";
import type { Match, Player } from "../core/model";

/** Keyboard events only set intent. The cabinet clock and the player's cooldown control repeat shots. */
export class SpaceDrop {
  private held = false;
  constructor(private readonly drop: () => void) {}

  release = () => {
    this.held = false;
  };

  bind(signal: AbortSignal, accepts: (e: KeyboardEvent) => boolean) {
    document.addEventListener(
      "keydown",
      (e) => {
        if (
          e.code !== "Space" ||
          e.defaultPrevented ||
          e.isComposing ||
          e.ctrlKey ||
          e.metaKey ||
          e.altKey ||
          document.hidden ||
          !accepts(e)
        )
          return;
        e.preventDefault();
        if (e.repeat || this.held) return;
        this.held = true;
        this.drop();
      },
      { signal },
    );
    window.addEventListener(
      "keyup",
      (e) => {
        if (e.code === "Space") this.release();
      },
      { signal, capture: true },
    );
    window.addEventListener("blur", this.release, { signal });
    window.addEventListener("pagehide", this.release, { signal });
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.hidden) this.release();
      },
      { signal },
    );
    signal.addEventListener("abort", this.release, { once: true });
  }

  advance(match: Match, player: Player) {
    if (this.held && canDrop(match, player)) this.drop();
  }
}
