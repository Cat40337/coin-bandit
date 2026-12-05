import { bindPointerAim } from "../platform/pointer-aim";
import { GameLoop } from "../platform/game-loop";
import { SpaceDrop } from "../platform/space-drop";
import makeTeamMatch, { canDrop } from "../core/match";
import type { Match, CardKind, Piece } from "../core/model";
import ArenaBoard from "./board";
import ArenaTray from "./tray";
import ArenaBumpers from "./pins";
import ArenaSound from "./sound";
import type { Online } from "../solo/online";
import type { Action, Frame } from "../solo/protocol";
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
export function createSession(solo = false, coins?: CoinAudio, online?: Online) {
  const arena = makeTeamMatch(ArenaBoard.physics, ArenaBoard.bed, Math.random, solo ? "solo" : "teams");
  const storageKey = solo ? "coin-bandit.solo-wheel.v1" : "coin-bandit.rain.v1";
  const history = solo && !online ? new PlayHistory(() => localStorage) : null;
  let historyNotice = "";
  let restarting = false, restartError = "";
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
  let match = online?.frame.match ?? load(),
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
    if (online) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(match));
      matchSaveFailed = false;
    } catch { matchSaveFailed = true; }
    history?.save();
  }
  function exportHistory() {
    if (online) {
      const link = document.createElement("a");
      link.href = "/api/solo/history"; link.download = "solo-server.jsonl"; link.click();
      return;
    }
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
  let aimTimer: ReturnType<typeof setTimeout>, wantedAim: number | undefined;
  let mounted = false, muted = false;
  let lastTicketTotal: number | undefined;
  if (online) {
    try { muted = localStorage.getItem("coin-bandit.solo.mute") === "1"; } catch {}
    match.sound = !muted;
  }
  function receive(frame: Frame) {
    const changed = gameShown !== frame.gameId;
    const earned = !changed && lastTicketTotal !== undefined ? frame.tickets - lastTicketTotal : 0;
    lastTicketTotal = frame.tickets;
    renderNeeded ||= changed || match.phase !== frame.match.phase;
    gameShown = frame.gameId;
    if (changed) { wantedAim = undefined; clearTimeout(aimTimer); }
    match = frame.match;
    match.sound = !muted;
    autoDrop = frame.auto;
    wheelAngle = frame.angle;
    spinEnds = frame.spinning ? 1 : 0;
    if (wantedAim !== undefined && !autoDrop) local().aim = wantedAim;
    if (frame.message || earned > 0) {
      message = [frame.message, earned > 0 ? `彩票 +${earned} 张` : ""].filter(Boolean).join(" · ");
      eventEnds = performance.now() + 1800;
    }
    else if (message === "连接中，正在恢复原局…") message="";
    if (match.sound && audio) for (const cue of frame.sounds) coins?.play(audio,cue.kind,cue.strength,cue.pan);
    if (changed || frame.tick === 0 || frame.message || earned > 0) notify();
  }
  let gameShown = online?.frame.gameId;
  function watch() {
    if (online && mounted && !panel && !document.hidden) {
      lastTicketTotal = undefined;
      online.watch(receive, () => {
        lastTicketTotal = undefined;
        message = "连接中，正在恢复原局…"; eventEnds=0; notify();
      });
    }
  }
  async function command(action: Action, aim?: number) {
    try {
      const receipt = await online.send(action, aim);
      if (!receipt.accepted && !local().wallet) say("余币用尽");
      return true;
    } catch { say("机台操作未确认，请重新连接原局"); return false; }
  }
  function setAim(value: number) {
    if (view || panel || autoDrop || match.phase === "finished" || (online && !online.connected)) return;
    const player = local();
    const aim = Math.max(0, Math.min(100, value));
    if (aim === player.aim) return;
    player.aim = player.target = aim;
    if (online) {
      wantedAim = aim;
      clearTimeout(aimTimer);
      aimTimer = setTimeout(async () => {
        await command("aim",aim);
        if (wantedAim === aim) wantedAim = undefined;
      },80);
    }
    notify();
  }
  function doDrop(automatic: boolean) {
    if (!ready || view || panel || match.phase === "finished") return;
    if (online) {
      if (!online.connected) return;
      unlockSound();
      void command("drop", wantedAim ?? local().aim);
      return;
    }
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
    if (online) {
      if (!online.connected) return;
      unlockSound(); void command(autoDrop ? "autoOff" : "autoOn", wantedAim ?? local().aim);
      return;
    }
    if (!autoDrop) {
      doDrop(true);
      if (match.phase !== "playing") return;
    }
    autoDrop = !autoDrop;
    notify();
  }

  function draw(minis: boolean, alpha = 1, now = performance.now()) {
    if (!ready || !screens) return;
    const display = online?.playback.sample(now);
    const team = display?.team ?? current();
    ArenaBumpers.draw(screens.targets, team, alpha, display?.racks ?? online?.frame.racks, current().players[0].aim);
    ArenaTray.draw(screens.tray, team, { alpha });
    if (minis)
      screens.minis.forEach((canvas, index) =>
        ArenaTray.draw(canvas, match.teams[index + 1], { mini: true }),
      );
  }
  function openPanel(value: Panel) {
    if (solo && (value === "hand" || value === "album")) return;
    spaceDrop.release();
    panel = value;
    restartError = "";
    online?.sleep();
    quietCoins();
    loop.pause();
    save();
    notify();
  }
  function dismiss() {
    if (panel === "result" || restarting) return;
    panel = "";
    watch();
    loop.pause();
    renderNeeded = true;
    notify();
  }
  async function restart(fromBeginning = false) {
    if (online) {
      if (restarting) return;
      restarting = true;
      restartError = "";
      clearTimeout(aimTimer); wantedAim = undefined;
      notify();
      try {
        const receipt = await online.send(fromBeginning ? "freshStart" : "restart");
        if (!receipt.accepted) throw Error();
        const next = receipt.frame ?? await online.refresh();
        online.frame = next;
        receive(next);
        panel = "";
        view = 0;
        loop.reset();
        renderNeeded = true;
        say(fromBeginning ? "已从头开始" : "已重新开局");
        watch();
      } catch (error) {
        restartError = "未能确认重开，请检查连接后重试。";
        if ((error as { status?: number }).status === 409) {
          try {
            receive(await online.refresh());
            restartError = "对局已在其他页面切换。已载入当前局。";
          } catch { /* Keep the retry action available. */ }
        }
      } finally {
        restarting = false;
        notify();
      }
      return;
    }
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
    if (online) {
      muted = !match.sound;
      try { localStorage.setItem("coin-bandit.solo.mute", muted ? "1" : "0"); } catch {}
    }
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
    if (!online && aiming) {
      // The pin drives already run while the first player is lining up a shot.
      // Carry their visible phase into the match without starting its clock.
      for (const t of match.teams) t.pinEpoch += dt;
    }
    if (!online && active) {
      alpha = loop.advance(dt, (seconds) => {
        if (match.phase === "playing") simulate(seconds);
      });
    }
    if (!online && visible && solo) advanceWheel(now);
    if (visible && match.phase === "finished") openPanel("result");
    if (renderNeeded || (active && (!online || online.connected))) {
      const minis = renderNeeded || now - lastMini > 65;
      draw(minis, alpha, now);
      if (minis) lastMini = now;
      renderNeeded = false;
    } else if (aiming) {
      const display = online?.playback.sample(now);
      ArenaBumpers.draw(screens.targets, current(), 1, display?.racks, current().players[0].aim);
    }
    if (now - lastUI > 85) {
      if (eventEnds && now > eventEnds) {
        message = "";
        eventEnds = 0;
      }
      notify();
      lastUI = now;
    }
    if (!online && active && now - lastSave > 2500) {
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
      online?.sleep();
      quietCoins();
      loop.pause();
      save();
    };
    window.addEventListener("pagehide", leave, options);
    window.addEventListener("pageshow", watch, options);
    document.addEventListener(
      "visibilitychange",
      () => {
        loop.pause();
        if (document.hidden) leave();
        else watch();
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
        ready = true; mounted = true;
        watch();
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
      mounted = false; clearTimeout(aimTimer); online?.sleep();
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
    online: !!online,
    getRevision: () => revision,
    subscribe(callback: () => void) {
      listeners.add(callback);
      return () => {
        listeners.delete(callback);
      };
    },
    get state() {
      return {
        match, view, panel, ready: ready && (!online || online.connected), message, autoDrop, wheelAngle,
        tickets: online?.frame.tickets ?? 0,
        spinning: !!spinEnds, pressed: performance.now() < pressedUntil,
        restarting, restartError, historyNotice, historyStorageFailed: solo && !online && (matchSaveFailed || history.storageFailed),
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
