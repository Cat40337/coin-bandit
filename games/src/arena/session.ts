import { bindPointerAim } from "../platform/pointer-aim";
import { GameLoop } from "../platform/game-loop";
import { SpaceDrop } from "../platform/space-drop";
import makeTeamMatch, { canDrop } from "../core/match";
import type { Match, CardKind, Piece } from "../core/model";
import ArenaBoard from "./board";
import ArenaTray from "./tray";
import ArenaBumpers from "./pins";
import ArenaSound from "./sound";
import type { CoinAudio } from "../solo/coin-audio";
import { releaseScene } from "../platform/scene";
import { finishWheelSpin, prizeAngle, startWheelSpin } from "../core/wheel";
import { PlayHistory } from "../solo/history";
import { observeDrop, observeStep, sampleMinute } from "../solo/observations";

export type Panel = "" | "hand" | "album" | "rules" | "result";
export interface Screens {
  tray: HTMLCanvasElement;
  targets: HTMLCanvasElement;
  minis: HTMLCanvasElement[];
}
export function createSession(solo = false, coins?: CoinAudio) {
  const arena = makeTeamMatch(ArenaBoard.physics, ArenaBoard.bed, Math.random, solo ? "solo" : "teams");
  const storageKey = solo ? "coin-bandit.solo-wheel.v1" : "coin-bandit.rain.v1";
  const history = solo ? new PlayHistory(() => localStorage) : null;
  let historyNotice = "";
  let matchSaveFailed = false;
  function fresh(loadout?: CardKind[]) {
    return ArenaBoard.prepare(arena.create(loadout));
  }
  function load(): Match {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      if (
        arena.valid(saved) &&
        saved.teams.every(
          (t) =>
            [t.towers, t.flights, t.impacts, t.events].every(Array.isArray) &&
            [t.rainRemaining, t.rainDelay, t.rainCount, t.charge, t.seed].every(Number.isFinite),
        )
      ) {
        if (
          saved.phase === "ready" &&
          saved.teams.some((t) => t.bedVersion !== ArenaBoard.openingVersion(solo) || (solo && !t.cabinetMode))
        ) {
          for (const team of saved.teams) team.pieces = ArenaBoard.bed();
          return ArenaBoard.prepare(saved);
        }
        for (const team of saved.teams) ArenaBoard.resume(team);
        // Timed solo saves can continue on the same board with their existing rewards.
        if (solo && saved.phase === "finished") saved.phase = "playing";
        return saved;
      }
    } catch {}
    return fresh();
  }
  let revision = 0;
  const listeners = new Set<() => void>();
  const notify = () => {
    revision++;
    for (const listener of listeners) listener();
  };
  let message = "",
    pressedUntil = 0,
    screens: Screens;
  const loop = new GameLoop(0.15);
  let autoDrop = false;
  const spaceDrop = new SpaceDrop(solo ? toggleAutoDrop : drop);
  let match = load(),
    view = 0,
    panel: Panel = "",
    ready = false;
  let wheelAngle = prizeAngle(match.wheel?.lastPrize);
  let spinEnds = 0;
  let nextSpinAt = 0;
  let lastUI = 0,
    lastMini = 0,
    lastSave = 0,
    eventEnds = 0,
    renderNeeded = true,
    audio: AudioContext;
  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(match));
      matchSaveFailed = false;
    } catch { matchSaveFailed = true; }
    history?.save();
  }
  function exportHistory() {
    const lines = history.exportLines();
    historyNotice = lines ? "已导出本机可读取的对局记录。" : "本机还没有可导出的对局记录。";
    if (lines) {
      const url = URL.createObjectURL(new Blob([lines], { type: "application/x-ndjson" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "coinbandit-solo-" + new Date().toISOString().replace(/:/g, "-") + ".jsonl";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    notify();
  }
  const local = () => match.teams[0].players[0];
  const current = () => match.teams[view];
  function note(frequency: number, delay = 0, length = 0.07, shape: OscillatorType = "sine", volume = 0.045) {
    if (!match.sound || !audio || audio.state !== "running") return;
    const at = audio.currentTime + delay,
      osc = audio.createOscillator(),
      gain = audio.createGain();
    osc.type = shape;
    osc.frequency.setValueAtTime(frequency, at);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + 0.007);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start(at);
    osc.stop(at + length + 0.01);
  }
  function unlockSound() {
    if (!match.sound) return;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (Audio && !audio) audio = new Audio();
      if (audio?.state === "suspended") audio.resume().catch(() => {});
      if (audio) coins?.prepare(audio);
    } catch {}
  }
  function say(text: string, seconds = 1.5) {
    message = text;
    notify();
    eventEnds = performance.now() + seconds * 1000;
  }
  function choose(index: number) {
    spaceDrop.release();
    view = index;
    renderNeeded = true;
    message = "";
    eventEnds = 0;
    notify();
    draw(true);
  }
  function setAim(value: number) {
    if (view || panel || autoDrop || match.phase === "finished") return;
    const player = local();
    const aim = Math.max(0, Math.min(100, value));
    if (aim === player.aim) return;
    player.aim = player.target = aim;
    notify();
  }
  function doDrop(automatic: boolean) {
    if (!ready || view || panel || match.phase === "finished") return;
    if (match.phase === "ready" && !arena.start(match)) {
      openPanel("hand");
      return;
    }
    unlockSound();
    const log = history?.observe(match);
    if (arena.drop(match, match.teams[0], local())) {
      if (log) observeDrop(log, match, automatic);
      if (coins) {
        if (match.sound) coins.play(audio, "insert", .95, local().aim / 50 - 1);
      } else {
        note(440, 0, 0.045, "triangle");
        note(690, 0.03, 0.07);
      }
      renderNeeded = true;
      pressedUntil = performance.now() + 110;
      notify();
    } else if (!local().wallet) say("等待推台落币补充余币");
  }
  function drop() { doDrop(false); }

  function toggleAutoDrop() {
    if (!solo || !ready || view || panel || match.phase === "finished") return;
    if (!autoDrop) {
      doDrop(true);
      if (match.phase !== "playing") return;
    }
    autoDrop = !autoDrop;
    notify();
  }

  function draw(minis: boolean, alpha = 1) {
    if (!ready || !screens) return;
    ArenaBumpers.draw(screens.targets, current(), alpha);
    ArenaTray.draw(screens.tray, current(), { alpha });
    if (minis)
      screens.minis.forEach((canvas, index) =>
        ArenaTray.draw(canvas, match.teams[index + 1], { mini: true }),
      );
  }
  function openPanel(value: Panel) {
    if (solo && (value === "hand" || value === "album")) return;
    spaceDrop.release();
    panel = value;
    quietCoins();
    loop.pause();
    save();
    notify();
  }
  function dismiss() {
    if (panel === "result") return;
    panel = "";
    loop.pause();
    renderNeeded = true;
    notify();
  }
  function restart() {
    quietCoins();
    history?.restart();
    historyNotice = "";
    const sound = match.sound;
    match = fresh(match.loadout.length === 2 ? match.loadout : undefined);
    match.sound = sound;
    autoDrop = false;
    wheelAngle = 0;
    spinEnds = 0;
    nextSpinAt = 0;
    panel = "";
    loop.reset();
    choose(0);
    save();
  }
  function toggleCard(kind: CardKind) {
    if (view || match.phase !== "ready" || !arena.kinds.includes(kind)) return;
    if (match.loadout.includes(kind)) match.loadout = match.loadout.filter((k) => k !== kind);
    else if (match.loadout.length < 2) match.loadout.push(kind);
    save();
    notify();
  }
  function playCard(slot: number) {
    if (view) return;
    const player = local(),
      kind = player.hand[slot]?.kind;
    if (!kind || !arena.useCard(match, current(), player, slot)) return;
    dismiss();
    say(arena.cards[kind].name + (kind === "gate" ? " · 5 秒" : " · 下一投生效"));
    save();
  }
  function advanceWheel(now: number) {
    if (spinEnds) {
      if (now < spinEnds) return;
      const prize = finishWheelSpin(match);
      if (prize !== null) history?.prize(match, prize);
      spinEnds = 0;
      nextSpinAt = now + 700;
      save();
      say("转盘出币 · " + prize + " 枚", 2);
      // The dispenser sounds as its coins actually enter the chute.
      return;
    }
    if (now < nextSpinAt) return;
    const prize = match.wheel.pendingPrize ?? startWheelSpin(match);
    if (prize === null) return;
    if (match.sound) coins?.play(audio, "slot", .65);
    const turn = (prizeAngle(prize) - wheelAngle % 360 + 360) % 360;
    wheelAngle += 3 * 360 + turn;
    spinEnds = now + (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 100 : 2400);
    save();
    notify();
  }
  function toggleSound() {
    match.sound = !match.sound;
    if (match.sound) {
      unlockSound();
      if (coins) coins.play(audio, "insert", .6);
      else note(620);
    } else quietCoins();
    save();
    notify();
  }
  let nextPinNote = 0,
    nextSpillNote = 0;
  let collected = 0, collectedPan = 0, collectionAt = 0;
  function quietCoins() {
    coins?.stop();
    collected = collectedPan = 0;
  }
  function collect(piece: Piece) {
    history.payout(piece);
    if (!match.sound || !audio || piece.kind !== "coin") return;
    if (!collected) collectionAt = match.elapsed + .045;
    collected += piece.stack;
    collectedPan += (piece.x - 250) / 245 * piece.stack;
  }
  function contact(kind: string, strength: number, pan: number) {
    if (!coins) ArenaSound.play(audio, { kind, strength, pan });
    else if (kind === "rim" || kind === "land" || kind === "shelf" || kind === "pin")
      coins.play(audio, kind, strength, pan);
  }
  function simulate(dt: number) {
    const team = current(),
      previousHits = team.impacts.at(-1);
    const lastPayout = team.spillRun?.count || 0, queued = team.rainRemaining;
    const log = history?.observe(match);
    arena.step(match, dt, undefined, coins ? collect : history?.payout);
    if (solo) {
      observeStep(log, match, previousHits);
      if (autoDrop && canDrop(match, local())) doDrop(true);
      sampleMinute(log);
    } else spaceDrop.advance(match, local());
    if (match.sound && audio?.state === "running") {
      const count = team.spillRun?.count || 0;
      if (coins) {
        if (team.rainRemaining < queued) coins.play(audio, "chute", .58);
        if (collected && match.elapsed >= collectionAt) {
          coins.play(audio, collected > 1 ? "scatter" : "spill", Math.min(1, .78 + collected * .04), collectedPan / collected);
          collected = collectedPan = 0;
        }
      } else if (count > lastPayout && audio.currentTime >= nextSpillNote) {
        const pitch = Math.min(6, Math.floor(Math.log2(count)));
        note(660 * 2 ** (pitch / 8), 0, 0.085, "triangle", 0.045);
        nextSpillNote = audio.currentTime + 0.095;
      }
      const feedback = ArenaBoard.feedback(team);
      if (feedback?.strength > 0.06) contact(feedback.kind, feedback.strength, feedback.pan);
      if (!coins && feedback?.load > 0) ArenaSound.scrape(audio, feedback.load);
    }
    const hit = team.impacts.at(-1);
    if (hit && hit !== previousHits) {
      if (coins) {
        if (match.sound) coins.play(audio, "slot", .65, (hit.x - 228) / 240);
      } else note(510 + hit.value * 19, 0, 0.12, "triangle");
    } else if (match.sound && audio && audio.currentTime >= nextPinNote) {
      const strike = team.flights.find((f) => f.pinHit && f.pinHit.age < dt);
      if (strike) {
        contact("pin", Math.min(1, (strike.pinHit.speed ?? 75) / 205), (strike.x - 228) / 240);
        nextPinNote = audio.currentTime + 0.055;
      }
    }
    for (const t of match.teams) {
      for (const msg of t.events)
        if (t === team) {
          if (match.sound && msg.includes("倾")) {
            if (!coins) ArenaSound.play(audio, { kind: "tower", strength: .78, pan: 0 });
            else if (msg === "币塔倾倒") coins.play(audio, "tower");
          }
          say(msg);
          if (msg.includes("金币雨"))
            [620, 784, 988, 1245].forEach((f, i) => note(f, i * 0.09, 0.14, "triangle"));
        }
      t.events.length = 0;
    }
  }
  function frame(now: number, dt: number) {
    const visible = ready && !panel && !document.hidden;
    const active = visible && match.phase === "playing";
    const aiming = visible && match.phase === "ready";
    let alpha = 1;
    if (aiming) {
      // The pin drives already run while the first player is lining up a shot.
      // Carry their visible phase into the match without starting its clock.
      for (const t of match.teams) t.pinEpoch += dt;
    }
    if (active) {
      alpha = loop.advance(dt, (seconds) => {
        if (match.phase === "playing") simulate(seconds);
      });
    }
    if (visible && solo) advanceWheel(now);
    if (visible && match.phase === "finished") openPanel("result");
    if (renderNeeded || active) {
      const minis = renderNeeded || now - lastMini > 65;
      draw(minis, alpha);
      if (minis) lastMini = now;
      renderNeeded = false;
    } else if (aiming) ArenaBumpers.draw(screens.targets, current());
    if (now - lastUI > 85) {
      if (eventEnds && now > eventEnds) {
        message = "";
        eventEnds = 0;
      }
      notify();
      lastUI = now;
    }
    if (active && now - lastSave > 2500) {
      save();
      lastSave = now;
    }
  }

  function mount(surface: Screens) {
    screens = surface;
    const abort = new AbortController(),
      options = { signal: abort.signal };
    spaceDrop.bind(
      abort.signal,
      (e) =>
        ready &&
        !view &&
        !panel &&
        match.phase !== "finished" &&
        (!(e.target instanceof HTMLButtonElement) || e.target.id === "drop" || e.target.id === "auto-drop"),
    );
    bindPointerAim(
      surface.targets,
      ArenaBumpers.aimRail,
      setAim,
      abort.signal,
      surface.targets.parentElement,
    );
    const leave = () => {
      quietCoins();
      loop.pause();
      save();
    };
    window.addEventListener("pagehide", leave, options);
    document.addEventListener(
      "visibilitychange",
      () => {
        loop.pause();
        if (document.hidden) leave();
      },
      options,
    );
    document.addEventListener(
      "keydown",
      (e) => {
        if (panel || e.altKey || e.ctrlKey || e.metaKey) return;
        if (e.code === "Escape") {
          if (view) choose(0);
          else openPanel(match.phase === "finished" ? "result" : "rules");
          return;
        }
        if (view) return;
        const target = e.target as HTMLElement;
        if (target.id !== "aim" && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
          e.preventDefault();
          setAim(local().aim + (e.key === "ArrowLeft" ? -3 : 3));
        }
      },
      options,
    );
    const resize = new ResizeObserver(() => {
      renderNeeded = true;
    });
    resize.observe(surface.tray);
    Promise.all([ArenaTray.ready, ArenaBumpers.ready])
      .then(() => {
        if (abort.signal.aborted) return;
        ready = true;
        notify();
        draw(true);
        if (match.phase === "finished") openPanel("result");
        loop.start(frame);
      })
      .catch((error) => {
        if (!abort.signal.aborted) {
          console.error(error);
          say("机台加载失败，请刷新重试", 60);
        }
      });
    return () => {
      quietCoins();
      abort.abort();
      resize.disconnect();
      loop.stop();
      save();
      ArenaBumpers.detach(surface.targets);
      for (const canvas of [surface.tray, ...surface.minis]) ArenaTray.detach(canvas);
      for (const canvas of [surface.targets, surface.tray, ...surface.minis]) releaseScene(canvas);
      ready = false;
      autoDrop = false;
      screens = undefined;
      if (audio) {
        void audio.close();
        audio = undefined;
      }
    };
  }
  return {
    mount,
    arena,
    solo,
    getRevision: () => revision,
    subscribe(callback: () => void) {
      listeners.add(callback);
      return () => {
        listeners.delete(callback);
      };
    },
    get state() {
      return {
        match, view, panel, ready, message, autoDrop, wheelAngle,
        spinning: !!spinEnds, pressed: performance.now() < pressedUntil,
        historyNotice, historyStorageFailed: solo && (matchSaveFailed || history.storageFailed),
      };
    },
    choose,
    setAim,
    drop,
    toggleAutoDrop,
    exportHistory,
    openPanel,
    dismiss,
    restart,
    toggleCard,
    playCard,
    toggleSound,
  };
}
export type Session = ReturnType<typeof createSession>;
