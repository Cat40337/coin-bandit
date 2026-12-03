import { bindPointerAim } from "../platform/pointer-aim";
import { GameLoop } from "../platform/game-loop";
import { SpaceDrop } from "../platform/space-drop";
import { arena, snapshot, clamp } from "./rules";
import { createRenderer } from "./renderer";
import { releaseScene } from "../platform/scene";
export function createPrototype() {
  let match = snapshot(),
    view = 0,
    playing = false,
    paused = false,
    finished = false,
    ready = false;
  const loop = new GameLoop(0.1);
  const spaceDrop = new SpaceDrop(drop);
  let lastUI = 0,
    notice = "",
    until = 0,
    pressedUntil = 0,
    version = 0;
  let repaint = () => {};
  let aimChanged = false;
  const listeners = new Set<() => void>();
  const update = () => {
    version++;
    for (const fn of listeners) fn();
  };
  function say(text: string) {
    notice = text;
    until = performance.now() + 1350;
  }
  function start() {
    if (!playing) {
      playing = true;
      loop.pause();
    }
  }
  function select(index: number) {
    if (paused || finished) return;
    spaceDrop.release();
    view = index;
    notice = "";
    if (index) say("观战 · " + match.teams[index].name.replace(/队$/, ""));
    repaint();
    update();
  }
  function setAim(value: number) {
    if (view || paused || finished) return;
    const p = match.teams[0].players[0];
    const aim = clamp(value, 0, 100);
    if (p.aim === aim) return;
    p.aim = p.target = aim;
    aimChanged = true;
    update();
  }
  function drop() {
    if (!ready || paused || finished || view) return;
    start();
    const t = match.teams[0],
      p = t.players[0];
    if (arena.drop(match, t, p)) pressedUntil = performance.now() + 110;
    else if (!p.wallet) say("等待落币补充余币");
    update();
  }
  function card(slot: number) {
    if (paused || finished || view) return;
    const t = match.teams[0],
      p = t.players[0],
      kind = p.hand[slot].kind;
    if (arena.useCard(match, t, p, slot)) {
      start();
      say(kind === "gate" ? "全队缓降闸门 · 5 秒" : arena.cards[kind].name + " · 下一投生效");
      update();
    }
  }
  function pause(on: boolean) {
    if (!finished) {
      spaceDrop.release();
      paused = on;
      loop.pause();
      update();
    }
  }
  function reset() {
    spaceDrop.release();
    match = snapshot(false);
    view = 0;
    playing = paused = finished = false;
    loop.reset();
    notice = "";
    repaint();
    update();
  }
  function mount(canvas: HTMLCanvasElement) {
    const renderer = createRenderer(canvas),
      abort = new AbortController();
    spaceDrop.bind(
      abort.signal,
      (e) =>
        ready &&
        !view &&
        !paused &&
        !finished &&
        (!(e.target instanceof HTMLButtonElement) || e.target.id === "drop"),
    );

    bindPointerAim(canvas, renderer.aimRail, setAim, abort.signal);
    let alpha = 1;
    repaint = () => {
      aimChanged = false;
      if (ready) renderer.drawCabinet(match.teams[view], view === 0, alpha);
    };
    const resize = new ResizeObserver(repaint);
    resize.observe(canvas);
    function frame(now: number, dt: number) {
      if (playing && !paused && !finished && dt > 0) {
        alpha = loop.advance(dt, (seconds) => {
          arena.step(match, seconds, undefined, undefined, view);
          spaceDrop.advance(match, match.teams[0].players[0]);
        });
        for (const [i, t] of match.teams.entries()) {
          if (t.events.length && i === view) say(t.events.at(-1));
          t.events.length = 0;
        }
        repaint();
        if (match.phase === "finished") {
          finished = true;
          update();
        }
      }
      if (aimChanged) repaint();
      if (now - lastUI > 100) {
        if (notice && now > until) notice = "";
        update();
        lastUI = now;
      }
    }
    document.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape" && !finished) {
          pause(!paused);
          return;
        }
        if (paused || finished) return;
        if (!view && ["ArrowLeft", "ArrowRight"].includes(e.key) && document.activeElement?.id !== "aim") {
          e.preventDefault();
          setAim(match.teams[0].players[0].aim + (e.key === "ArrowLeft" ? -3 : 3));
        }
      },
      { signal: abort.signal },
    );
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.hidden && playing) pause(true);
        loop.pause();
      },
      { signal: abort.signal },
    );
    renderer
      .loadArt()
      .then(() => {
        if (abort.signal.aborted) return;
        ready = true;
        repaint();
        update();
        loop.start(frame);
      })
      .catch((error) => {
        if (!abort.signal.aborted) {
          console.error(error);
          notice = "机台图像加载失败，请重新打开";
          update();
        }
      });
    return () => {
      abort.abort();
      loop.stop();
      resize.disconnect();
      renderer.detach();
      releaseScene(canvas);
      ready = false;
    };
  }
  return {
    mount,
    select,
    setAim,
    drop,
    card,
    pause,
    reset,
    getRevision: () => version,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    get state() {
      return {
        match,
        view,
        paused,
        finished,
        playing,
        ready,
        notice,
        pressed: performance.now() < pressedUntil,
      };
    },
  };
}
