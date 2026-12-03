import { bindPointerAim } from "../platform/pointer-aim";
import { classicTable, deliveryCoins, deliveryMouth, validAssembly, advanceFalls } from "./table";
import { castShadow } from "../platform/cabinet-light";
import { GameLoop } from "../platform/game-loop";
import { SpaceDrop } from "../platform/space-drop";
import { frameScene, releaseScene } from "../platform/scene";
import { element } from "./elements";
import type { Match, CardKind, Team, Piece, ClassicFall } from "../core/model";
import createArt from "./art";
import createClearArt from "./clear-art";
import createPhotoArt from "./photo-art";
import createMascot from "./mascot";
import PusherPhysics from "../core/pusher";
import makeTeamMatch from "../core/match";
interface LaneItem {
  x?: number;
  y?: number;
  bottom?: number;
  zOrder?: number;
  depth?: number;
  discs?: LaneItem[];
  count?: number;
  courses?: number;
  piece?: Piece;
  sector?: Piece;
  upper?: boolean;
  shadowZ?: number;
  separateLayers?: boolean;
  layer?: number;
  grade?: number;
  exposed?: number;
  top?: number;
  glint?: number;
}
export interface ClassicHUD {
  match: Match;
  view: number;
  cards: ReturnType<typeof makeTeamMatch>["cards"];
  spill: string;
  mate: string;
  result: string;
}
export function mountClassic(publish: (hud: ClassicHUD) => void) {
  const abort = new AbortController(),
    signal = abort.signal;
  const Art = createArt(signal),
    ClearArt = createClearArt(Art),
    PhotoArt = createPhotoArt(Art, signal),
    MarqueeMascot = createMascot(Art, signal);
  const loop = new GameLoop(0.075);
  const spaceDrop = new SpaceDrop(drop);
  const $ = element;
  const field = $("field"),
    ctx = field.getContext("2d");
  const cabinet = field.closest<HTMLElement>(".cabinet");
  const { rect, star, newCanvas, random } = Art;
  const {
    WIDTH,
    FRONT,
    DIAMETER,
    DEPTH_SCALE,
    THICKNESS,
    SHELF_HEIGHT,
    RAMP_START,
    shelfEdge,
    deckHeight,
    rampHeight,
    piece,
    outlet,
  } = PusherPhysics;
  const KEY = "coin-bandit.teams.v2";
  let skin = document.documentElement.dataset.skin;
  let smoothArt = skin !== "pixel";
  const prizes = { jade: "翡翠", ruby: "红宝石", crystal: "紫水晶" };
  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
  // Coordinates in the cabinet photograph. Each lane uses the same physics space.
  const sceneWidth = 1672,
    sceneHeight = 941;
  function project(x: number, y: number, z = 0, side = 0) {
    const t = y / FRONT;
    const u = x / WIDTH;
    if (side === 0) {
      const span = 615 + 370 * t + 72 * t * t;
      return {
        x: 836 + (u - 0.5) * span,
        y: 306 + 432 * t - 52 * t * t - z * (1.75 + 0.4 * t),
        scale: span / WIDTH,
      };
    }
    const depth = side < 0 ? 1 - u : u;
    // The side bay's outer back corner is at (159, 242) on the upper shelf.
    // Its inner front corner is at (170, 600) on the lower deck.
    const span = 500 + 345 * t;
    const innerX = 659 - 489 * t;
    const px = innerX - depth * span;
    return {
      x: side < 0 ? px : sceneWidth - px,
      y: 262 + 390 * t - 113 * t * t + px * (0.09 + 0.27 * t) - z * (1.45 + 0.3 * t),
      scale: span / WIDTH,
    };
  }
  // The back wall and playing surface visible through each side window.
  const dividerAtShelfBack = [342, 258];
  const leftWindow = [
    [0, 308],
    [157, 242],
    [157, 104],
    [436, 104],
    dividerAtShelfBack,
    [208, 475],
    [204, 544],
    [173, 581],
    [0, 519],
  ];
  const bayWindows = { left: leftWindow, right: leftWindow.map(([x, y]) => [sceneWidth - x, y]) };
  // At the back of the side shelf the divider cuts across the projected deck.
  // Mount the meter halfway between that edge and the outer corner of the shelf.
  const outerBackX = project(0, 0, SHELF_HEIGHT, -1).x;
  const fullBackWidth = project(WIDTH, 0, SHELF_HEIGHT, -1).x - outerBackX;
  const sideMidpoint = (WIDTH * (dividerAtShelfBack[0] - outerBackX)) / (2 * fullBackWidth);
  const meterCenters = { left: sideMidpoint, center: WIDTH / 2, right: WIDTH - sideMidpoint };
  const meterFace = { width: 124, height: 40, halfSpan: 48 };
  const scoreMounts = $("score-mounts");
  const svgElement = (name: string) => document.createElementNS(scoreMounts.namespaceURI, name);
  for (const [bay, points] of Object.entries(bayWindows)) {
    const clip = svgElement("clipPath"),
      polygon = svgElement("polygon");
    clip.id = "bay-window-" + bay;
    polygon.setAttribute("points", points.map((p) => p.join(",")).join(" "));
    clip.append(polygon);
    scoreMounts.querySelector("defs").append(clip);
  }
  function mountScore(sign: (typeof signs)[number], bay: keyof typeof meterCenters) {
    const side = { left: -1, center: 0, right: 1 }[bay];
    const mid = meterCenters[bay];
    const top = project(mid - meterFace.halfSpan, 0, 108, side);
    const right = project(mid + meterFace.halfSpan, 0, 108, side);
    const bottom = project(mid - meterFace.halfSpan, 0, 85, side);
    sign.mount.setAttribute(
      "transform",
      "matrix(" +
        [
          (right.x - top.x) / meterFace.width,
          (right.y - top.y) / meterFace.width,
          0,
          (bottom.y - top.y) / meterFace.height,
          top.x,
          top.y,
        ].join(" ") +
        ")",
    );
    if (side) sign.frame.setAttribute("clip-path", "url(#bay-window-" + bay + ")");
    else sign.frame.removeAttribute("clip-path");
  }
  function makeBoard() {
    const rng = random(Math.floor(Math.random() * 0xffffffff)),
      pieces = [];
    for (let row = 0; row < 18; row++) {
      const upper = row < 4;
      for (let col = 0; col < 19; col++) {
        if (rng() < (upper ? 0.08 : 0.035)) continue;
        const x = 13 + col * 24.7 + (row % 2) * 7 + (rng() - 0.5) * 10;
        const y = (upper ? 12 + row * 17 : 96 + (row - 4) * 14.65) + (rng() - 0.5) * 5;
        const stack = rng() < 0.06 ? 2 + Math.floor(rng() * 2) : 1;
        pieces.push(piece(x, y, upper, "coin", stack, rng() < 0.4 ? 1 : 0));
      }
    }
    for (const [kind, x, y] of [
      ["jade", 88, 228],
      ["ruby", 362, 196],
      ["crystal", 279, 267],
    ] as const) {
      const slot = pieces
        .filter((p) => !p.upper && p.kind === "coin")
        .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
      slot.kind = kind;
      slot.stack = 1;
    }
    return PusherPhysics.openingBoard(pieces);
  }
  const arena = makeTeamMatch(classicTable, makeBoard);
  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY));
      if (arena.valid(saved) && saved.teams.every(validAssembly)) {
        for (const team of saved.teams) {
          for (const p of team.pieces) {
            if (!Number.isFinite(p.outletOffset)) continue;
            if (p.upper && p.air > 0) {
              const offset = p.outletOffset * Math.min(1, p.air / outlet.air);
              const seconds =
                (p.vz + Math.sqrt(p.vz * p.vz + 2 * PusherPhysics.GRAVITY * p.air)) / PusherPhysics.GRAVITY;
              p.x += offset;
              p.vx -= offset / Math.max(seconds, 1 / 60);
            }
            delete p.outletOffset;
          }
        }
        return saved;
      }
    } catch {}
    const match = arena.create();
    try {
      const old = JSON.parse(localStorage.getItem("coin-bandit.arcade.v1"));
      if (typeof old?.sound === "boolean") match.sound = old.sound;
    } catch {}
    return match;
  }
  let viewedIndex = 0;
  let match = load(),
    viewTeam = match.teams[0],
    me = viewTeam.players[0],
    particles: { x: number; y: number; vx: number; vy: number; life: number; color: string }[] = [],
    audio: AudioContext,
    saveTimer: number,
    feedbackTimer: number,
    rewardTimer: number,
    pressedTimer: number;
  // All three cameras interpolate from the same fixed physics tick.
  const priorFrames = new WeakMap<Team, { aim: number[]; edge?: number; rise?: number }>();
  let pendingCoins = 0,
    pendingScore = 0;
  const motionLimited = matchMedia("(prefers-reduced-motion: reduce)").matches;
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(match));
    } catch {
      $("save-state").textContent = "当前进度仅在本页保留";
    }
  }
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(save, 400);
  }
  function playNotes(notes: number[][], shape: OscillatorType = "triangle") {
    if (!match.sound) return;
    try {
      const AudioEngine = window.AudioContext || window.webkitAudioContext;
      if (!AudioEngine) return;
      audio ??= new AudioEngine();
      if (audio.state === "suspended") audio.resume().catch(() => {});
      notes.forEach(([freq, offset, duration]) => {
        const osc = audio.createOscillator(),
          gain = audio.createGain(),
          t = audio.currentTime + offset;
        osc.type = shape;
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(0.045, t + 0.009);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
        osc.connect(gain);
        gain.connect(audio.destination);
        osc.start(t);
        osc.stop(t + duration + 0.02);
        osc.onended = () => {
          osc.disconnect();
          gain.disconnect();
        };
      });
    } catch {}
  }
  function say(msg: string) {
    const tag = $("feedback");
    tag.textContent = msg;
    tag.classList.add("on");
    $("announce").textContent = msg;
    clearTimeout(feedbackTimer);
    feedbackTimer = window.setTimeout(() => tag.classList.remove("on"), 1550);
  }
  function setAim(value: number, persist = true) {
    if (viewedIndex !== 0) return;
    const aim = clamp(Math.round(value), 0, 100);
    if (persist && aim === me.aim) return;
    me.aim = aim;
    $("cab-aim").value = String(me.aim);
    $("aim").value = String(me.aim);
    $("aim").style.setProperty("--pos", me.aim + "%");
    $("aim-value").textContent = me.aim + "%";
    if (persist) scheduleSave();
  }
  // Clockwise from the top, then the middle bar. The dark segments stay visible inside the lens.
  const segments = [
    "M2 1H12L10 3H4Z",
    "M12.6 1.7V10.5L11.4 11.7L10.4 10.5V4Z",
    "M11.4 12.4L12.6 13.6V22.4L10.4 20.2V13.6Z",
    "M2 23H12L10 21H4Z",
    "M1.4 13.6L2.6 12.4L3.6 13.6V20.2L1.4 22.4Z",
    "M1.4 1.7L3.6 4V10.5L2.6 11.7L1.4 10.5Z",
    "M2.9 12L4.1 10.9H9.9L11.1 12L9.9 13.1H4.1Z",
  ];
  const numerals = [
    "abcdef",
    "bc",
    "abdeg",
    "abcdg",
    "bcfg",
    "acdfg",
    "acdefg",
    "abc",
    "abcdefg",
    "abcdfg",
  ].map((bars) => [...bars].map((bar) => segments["abcdefg".indexOf(bar)]).join(""));
  // The three channels follow the curved upper metalwork in the panorama's own coordinates.
  const lampChannels = {
    center:
      "M311 32Q550 3 820 4Q1116 3 1360 32L1364 38L1366 82Q1366 89 1358 89Q837 82 312 89Q305 89 305 82L305 39Z",
    left: "M11 65Q156 43 284 34Q293 33 292 41L288 78Q288 84 281 85L14 96Q7 97 7 91L7 72Z",
    right:
      "M1388 34Q1516 43 1661 65L1665 72V91Q1665 97 1658 96L1391 85Q1384 84 1384 78L1380 41Q1379 33 1388 34Z",
  };
  const signs = match.teams.map((_, index) => {
    const button = $("station-sign").firstElementChild.cloneNode(true) as HTMLButtonElement;
    const bank = $("station-sign").querySelector(".lamp-bank").cloneNode(true) as SVGGElement;
    const gradient = "lamp-colors-" + index,
      mask = "lamp-sweep-" + index;
    button.dataset.team = String(index);
    bank.dataset.team = String(index);
    bank.querySelector("linearGradient").id = gradient;
    bank.querySelector("mask").id = mask;
    bank.querySelector(".lamp-track").setAttribute("stroke", "url(#" + gradient + ")");
    bank.querySelector(".lamp-runner").setAttribute("mask", "url(#" + mask + ")");
    button.addEventListener("click", () => viewMachine(index), { signal });
    const frame = svgElement("g"),
      mount = svgElement("foreignObject");
    mount.setAttribute("width", String(meterFace.width));
    mount.setAttribute("height", String(meterFace.height));
    mount.append(button);
    frame.append(mount);
    scoreMounts.append(frame);
    $("overhead-lights").append(bank);
    return {
      button,
      bank,
      frame,
      mount,
      digits: button.querySelector(".score-digits"),
      bars: [] as SVGPathElement[],
      head: bank.querySelector(".lamp-head"),
      tail: bank.querySelector(".lamp-tail"),
      laps: 0,
      progress: 0,
    };
  });
  function displayScore(index: number, score: number) {
    const sign = signs[index],
      value = String(score).padStart(4, "0");
    if (sign.button.dataset.score === String(score)) return;
    sign.button.dataset.score = String(score);
    sign.digits.setAttribute("viewBox", "0 0 " + (value.length * 16 - 2) + " 24");
    while (sign.bars.length > value.length) sign.bars.pop().parentElement.remove();
    while (sign.bars.length < value.length) {
      const group = document.createElementNS(sign.digits.namespaceURI, "g");
      group.setAttribute("transform", "translate(" + sign.bars.length * 16 + " 0)");
      const unlit = document.createElementNS(sign.digits.namespaceURI, "path");
      unlit.setAttribute("d", segments.join(""));
      const lit = unlit.cloneNode(false) as SVGPathElement;
      lit.classList.add("lit");
      group.append(unlit, lit);
      sign.digits.append(group);
      sign.bars.push(lit);
    }
    sign.bars.forEach((bar, i) => bar.setAttribute("d", numerals[Number(value[i])]));
    sign.button.setAttribute(
      "aria-label",
      (index ? match.teams[index].name : "我方" + match.teams[0].name) + "，" + score + "分",
    );
  }
  function scoreChanged(index: number, score: number) {
    displayScore(index, score);
    signs[index].laps++;
    signs[index].bank.classList.add("scoring");
  }
  function advanceLamps(dt: number) {
    for (const sign of signs) {
      if (!sign.laps) continue;
      // Keep distinct laps for consecutive awards, picking up speed when several arrive together.
      sign.progress += dt * Math.min(4, 1.35 + (sign.laps - 1) * 0.65);
      if (sign.progress >= 1) {
        sign.progress -= 1;
        if (--sign.laps === 0) {
          sign.progress = 0;
          sign.bank.classList.remove("scoring");
          continue;
        }
      }
      if (!motionLimited) {
        const offset = -sign.progress * 100;
        sign.head.setAttribute("stroke-dashoffset", String(offset));
        sign.tail.setAttribute("stroke-dashoffset", String(offset + 10));
      }
    }
  }
  function actionLabel(team: Team) {
    if (team === match.teams[0] || !team.lastAction) return team.lastAction;
    const seat = team.players.findIndex((p) => team.lastAction.startsWith(p.name + "使用了"));
    return seat < 0 ? "" : seat + 1 + " 号位" + team.lastAction.slice(team.players[seat].name.length);
  }
  function updateUI() {
    const mate = viewTeam.players[1],
      action = actionLabel(viewTeam);
    const mateText = viewedIndex
      ? action
        ? "最近出牌 · " + action
        : ""
      : match.phase === "ready"
        ? "队友 " + mate.name + " 已就位"
        : "队友 " +
          mate.name +
          " · " +
          mate.hand.map((c) => arena.cards[c.kind].name + (c.used ? "（已用）" : "")).join(" / ");
    const winners = match.teams.filter((t) => t.score === Math.max(...match.teams.map((t) => t.score)));
    const result =
      match.phase === "finished"
        ? winners.map((t) => (t === match.teams[0] ? "我方" : "") + t.name).join("、") +
          (winners.length > 1 ? "并列第一" : "获胜")
        : "";
    publish({
      match,
      view: viewedIndex,
      cards: arena.cards,
      spill: arena.spillLabel(viewTeam),
      mate: mateText,
      result,
    });
    const icon = match.sound ? "sound" : "mute",
      el = $("sound").querySelector<HTMLElement>(".icon");
    if (el.dataset.icon !== icon) {
      el.dataset.icon = icon;
      Art.icon(el, icon);
    }
    return result;
  }
  function playCard(i: number) {
    if (viewedIndex) return;
    if (match.phase === "ready") {
      const kind = (Object.keys(arena.cards) as CardKind[])[i];
      if (match.loadout.includes(kind)) match.loadout = match.loadout.filter((k) => k !== kind);
      else if (match.loadout.length < 2) match.loadout.push(kind);
      else {
        say("先取消一张已携带的卡牌");
        return;
      }
    } else if (arena.useCard(match, match.teams[0], me, i)) {
      say(viewTeam.lastAction);
    } else return;
    updateUI();
    save();
  }
  function drop() {
    if (viewedIndex !== 0 || $("rules").open || $("drop").disabled) return;
    if (match.phase === "finished") {
      spaceDrop.release();
      const sound = match.sound;
      match = arena.create(match.loadout);
      for (const sign of signs) {
        sign.progress = sign.laps = 0;
        sign.bank.classList.remove("scoring");
      }
      resetNeighbors();
      drawNeighbors();
      match.sound = sound;
      viewTeam = match.teams[0];
      me = viewTeam.players[0];
      particles = [];
      clearTimeout(rewardTimer);
      rewardTimer = 0;
      pendingCoins = pendingScore = 0;
      setAim(me.aim, false);
      say("新一局已就位，可以调整出战卡牌");
      updateUI();
      save();
      render();
      return;
    }
    if (match.phase === "ready") {
      if (!arena.start(match)) return;
      say("与 " + viewTeam.players[1].name + " 组队 · 已完成传牌");
    }
    if (!arena.drop(match, match.teams[0], me)) return;
    $("drop").classList.add("pressed");
    clearTimeout(pressedTimer);
    pressedTimer = window.setTimeout(() => $("drop").classList.remove("pressed"), 115);
    playNotes([
      [740, 0, 0.055],
      [1110, 0.045, 0.11],
    ]);
    updateUI();
    scheduleSave();
  }
  const particleRandom = random(7237);
  function spark(x: number, y: number, color: string, count = 6) {
    if (skin === "photo") return;
    if (motionLimited) return;
    for (let i = 0; i < count && particles.length < 100; i++)
      particles.push({
        x,
        y,
        vx: (particleRandom() - 0.5) * 60,
        vy: -20 - particleRandom() * 34,
        life: 0.45 + particleRandom() * 0.25,
        color,
      });
  }
  function award(p: Piece) {
    const treasure = p.kind !== "coin",
      coins = treasure ? 5 : p.stack,
      points = treasure ? 100 : p.stack * 10;
    MarqueeMascot.react(treasure ? "treasure" : "coin");
    const pos = project(p.x, FRONT, rampHeight(FRONT, PusherPhysics.gateRise(viewTeam)));
    spark(pos.x, pos.y - 4, treasure ? "#b8ffeb" : "#ffe28b", 8);
    pendingCoins += coins;
    pendingScore += points;
    if (p.kind !== "coin") {
      clearTimeout(rewardTimer);
      rewardTimer = 0;
      pendingCoins = 0;
      pendingScore = 0;
      say("收集" + prizes[p.kind] + "！ +100 分");
      playNotes([
        [523, 0, 0.13],
        [659, 0.09, 0.13],
        [784, 0.18, 0.14],
        [1047, 0.26, 0.2],
      ]);
    } else if (!rewardTimer) {
      rewardTimer = window.setTimeout(() => {
        say("金币 +" + pendingCoins + "　得分 +" + pendingScore);
        const pitch = Math.min(6, Math.floor(Math.log2(viewTeam.spillRun?.count || 1)));
        playNotes([
          [660 * 2 ** (pitch / 8), 0, 0.07],
          [990 * 2 ** (pitch / 8), 0.045, 0.09],
        ]);
        pendingCoins = 0;
        pendingScore = 0;
        rewardTimer = 0;
      }, 120);
    }
    scheduleSave();
  }
  function landing(p: Piece, stacked: boolean) {
    const layer = stacked ? p.stack - 1 : 0,
      offset = PusherPhysics.layerOffset(p, layer);
    const height = deckHeight(p, PusherPhysics.gateRise(viewTeam)) + layer * THICKNESS;
    const pos = project(p.x + offset.x, p.y + offset.y, height);
    spark(pos.x, pos.y, stacked ? "#9ffcf0" : "#fff1a8", 4);
    if (stacked) {
      if (!$("feedback").classList.contains("on")) say("金币叠成了 " + p.stack + " 层");
      scheduleSave();
    }
  }
  function step(dt: number) {
    if (match.phase === "playing") {
      for (const team of match.teams) {
        let frame = priorFrames.get(team);
        if (!frame) priorFrames.set(team, (frame = { aim: [0, 0] }));
        frame.edge = shelfEdge(team.time);
        frame.rise = PusherPhysics.gateRise(team);
        frame.aim[0] = team.players[0].aim;
        frame.aim[1] = team.players[1].aim;
      }
    }
    const second = Math.floor(match.elapsed),
      lastAction = viewTeam.lastAction,
      wasPlaying = match.phase === "playing";
    const priorScore = viewTeam.score,
      hadRun = !!viewTeam.spillRun;
    arena.step(match, dt, landing, award, viewedIndex, scoreChanged);
    spaceDrop.advance(match, me);
    if (!wasPlaying) for (const t of match.teams) advanceFalls(t, dt);
    if (viewTeam.lastAction !== lastAction) say(actionLabel(viewTeam));
    if (
      Math.floor(match.elapsed) !== second ||
      viewTeam.lastAction !== lastAction ||
      viewTeam.score !== priorScore ||
      (hadRun && !viewTeam.spillRun)
    )
      updateUI();
    if (wasPlaying && match.phase === "finished") {
      const result = updateUI();
      save();
      say(result);
    } else if (Math.floor(match.elapsed / 3) !== Math.floor(second / 3)) scheduleSave();
    MarqueeMascot.step(dt);
    for (const s of particles) {
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy += 90 * dt;
      s.life -= dt;
    }
    particles = particles.filter((s) => s.life > 0);
  }
  function enlargeSprite(source: HTMLCanvasElement) {
    const out = newCanvas(source.width * 3, source.height * 3);
    const g = out.getContext("2d");
    g.imageSmoothingEnabled = false;
    g.drawImage(source, 0, 0, out.width, out.height);
    return out;
  }
  const pixelFaces = Art.coins.map(enlargeSprite);
  const pixelFigures = Object.fromEntries(
    ["coin", ...Object.keys(prizes)].map((k) => [k, enlargeSprite(Art.sprites[k])]),
  );
  let figures: Record<string, HTMLCanvasElement | HTMLImageElement>;
  const gatePhase = $("gate-phase");
  function syncSprites() {
    const library = smoothArt ? ClearArt.sprites : Art.sprites;
    figures = smoothArt ? { ...library } : pixelFigures;
    if (skin === "photo") {
      for (const [kind, image] of Object.entries(PhotoArt.sprites)) {
        if (image.naturalWidth) figures[kind] = image;
      }
    }
    document.querySelectorAll<HTMLCanvasElement>("[data-sprite]").forEach((canvas) => {
      const picture = skin === "photo" ? figures[canvas.dataset.sprite] : library[canvas.dataset.sprite];
      const w = picture instanceof HTMLImageElement ? picture.naturalWidth || picture.width : picture.width,
        h = picture instanceof HTMLImageElement ? picture.naturalHeight || picture.height : picture.height;
      canvas.width = w;
      canvas.height = skin === "photo" ? w : h;
      canvas.getContext("2d").drawImage(picture, 0, (canvas.height - h) / 2, w, h);
    });
  }
  function applySkin(name: string) {
    skin = name;
    smoothArt = skin !== "pixel";
    document.documentElement.dataset.skin = skin;
    document.documentElement.classList.toggle("enamel-console", smoothArt);
    MarqueeMascot.setSkin(skin);
    document.querySelector<HTMLMetaElement>('meta[name="theme-color"]').content = {
      photo: "#142323",
      clear: "#211018",
      pixel: "#0a0813",
    }[skin];
    document.querySelectorAll<HTMLButtonElement>("[data-skin-choice]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.skinChoice === skin));
    });
    syncSprites();
  }
  function chooseSkin(skin: string) {
    applySkin(skin);
    try {
      localStorage.setItem("coin-bandit.skin", skin);
    } catch {}
    sizeField();
    render();
  }
  applySkin(skin);
  for (const image of Object.values(PhotoArt.sprites)) {
    image.addEventListener(
      "load",
      () => {
        if (skin === "photo") syncSprites();
      },
      { once: true, signal },
    );
  }
  const mix = (from: number, to: number, alpha: number) => from + (to - from) * alpha;

  const tokenFinishes: HTMLCanvasElement[] = [];
  function prepareToken() {
    if (!token.naturalWidth) return;
    if (tokenFinishes.length) return;
    for (const brightness of [1.15, 1.25]) {
      const face = newCanvas(72, Math.round((72 * token.naturalHeight) / token.naturalWidth));
      const g = face.getContext("2d");
      g.imageSmoothingQuality = "high";
      g.filter = "brightness(" + brightness + ") saturate(1.13)";
      g.drawImage(token, 0, 0, face.width, face.height);
      tokenFinishes.push(face);
    }
  }
  // Project the same circular footprint and thickness used by the contact solver.
  // The two axes also shear the far side bays and follow the slope of the payout lip.
  function drawDisc(
    g: CanvasRenderingContext2D,
    tone: number,
    x: number,
    y: number,
    bottom: number,
    grade: number,
    side: number,
    photoFace: HTMLCanvasElement | false,
    thickness: number,
    tilt?: number,
  ) {
    const radius = DIAMETER / 2,
      depth = radius * DEPTH_SCALE * Math.cos(tilt ?? 0),
      z = bottom + thickness / 2;
    const left = project(x - radius, y, z, side),
      right = project(x + radius, y, z, side);
    const rimZ = tilt === undefined ? depth * grade : -radius * Math.sin(tilt);
    const back = project(x, y - depth, bottom + thickness - rimZ, side);
    const front = project(x, y + depth, bottom + rimZ, side);
    g.save();
    g.transform(
      (right.x - left.x) / 2,
      (right.y - left.y) / 2,
      (front.x - back.x) / 2,
      (front.y - back.y) / 2,
      (front.x + back.x) / 2,
      (front.y + back.y) / 2,
    );
    if (photoFace) {
      g.drawImage(photoFace, -1, -1, 2, 2);
    } else if (smoothArt) {
      if (tokenFinishes.length) g.drawImage(tokenFinishes[tone], -1, -1, 2, 2);
      else ClearArt.drawCoinStack(g, tone, 1, 0, 0.3, 2 / 25.6, 1.4);
    } else {
      const sprite = pixelFaces[tone],
        k = sprite.width / 33;
      g.drawImage(sprite, 2 * k, 2 * k, 29 * k, 19 * k, -1, -1, 2, 2);
    }
    g.restore();
  }

  function drawLayer(
    g: CanvasRenderingContext2D,
    p: Piece,
    i: number,
    x: number,
    y: number,
    base: number,
    grade: number,
    side: number,
  ) {
    const thickness = p.tower ? Math.min(THICKNESS, base + THICKNESS) : THICKNESS;
    if (thickness <= 0) return;
    const tone = PusherPhysics.layerOffset(p, i).tone ?? p.tone;
    const face = skin === "photo" && PhotoArt.disc(p, i, tone, x / WIDTH);
    drawDisc(
      g,
      tone,
      x,
      y,
      base + THICKNESS - thickness,
      grade,
      side,
      face,
      thickness,
      p.tipAngle ?? p.bearingAngle ?? (p.tilt || undefined),
    );
  }
  function drawObject(
    g: CanvasRenderingContext2D,
    p: Piece,
    x: number,
    y: number,
    bottom: number,
    grade: number,
    side: number,
    time: number,
  ) {
    if (p.kind === "coin") {
      for (let i = 0; i < p.stack; i++) {
        const offset = PusherPhysics.layerOffset(p, i);
        drawLayer(
          g,
          p,
          i,
          x + offset.x,
          y + offset.y,
          bottom + PusherPhysics.layerHeight(p, i) + grade * offset.y,
          grade,
          side,
        );
      }
      return;
    }
    const pos = project(x, y, bottom, side),
      size = 30 * pos.scale;
    const sprite = figures[p.kind];
    const h =
      skin === "photo" && sprite instanceof HTMLImageElement && sprite.naturalWidth
        ? (size * sprite.naturalHeight) / sprite.naturalWidth
        : size;
    g.drawImage(sprite, pos.x - size / 2, pos.y - h * 0.71, size, h);
    if (skin !== "photo" && !motionLimited && Math.cos(time * 1.65 + x) > 0.83)
      star(g, pos.x + size * 0.2, pos.y - size * 0.55, 3, "#fff2f6");
  }

  function drawPiece(g: CanvasRenderingContext2D, entry: LaneItem, rise: number, time: number, side: number) {
    const { piece: p, x, y, bottom, upper, shadowZ } = entry;
    const shadow = project(x, y, shadowZ, side);
    const gap = Math.max(0, bottom - shadowZ),
      size = shadow.scale;
    castShadow(g, shadow.x, shadow.y, 29 * size, 12 * size, gap * size, !smoothArt);
    if ((p.heavy || p.split) && p.air > 0) {
      const pos = project(x, y, bottom, side);
      g.strokeStyle = p.heavy ? "#ffaf79" : "#8ff3f5";
      g.lineWidth = p.heavy ? 3 : 1.5;
      g.beginPath();
      g.ellipse(pos.x, pos.y, 14 * size, 10 * size, 0, 0, 2 * Math.PI);
      g.stroke();
    }
    if (!entry.separateLayers)
      drawObject(g, p, x, y, bottom, upper ? 0 : PusherPhysics.coinSlope(y, rise, bottom), side, time);
    const glint =
      !side && !motionLimited && p.kind === "coin" && p.stack === 1 && PusherPhysics.previousPose(p)?.glint;
    if (glint > 0.1) {
      const pos = project(x, y, bottom + THICKNESS, side);
      g.strokeStyle = "rgba(255,242,193," + glint * 0.8 + ")";
      g.lineWidth = 1.4 * size;
      g.beginPath();
      g.ellipse(pos.x, pos.y, 11 * size, 5 * size, 0, 3.3, 4.9);
      g.stroke();
    }
  }

  const neighborViews = [...document.querySelectorAll<HTMLCanvasElement>(".neighbor-field")].map(
    (canvas, i) => ({
      canvas,
      camera: new DOMMatrix(),
      teamIndex: i + 1,
      side: i === 0 ? -1 : 1,
      score: null as number,
      action: "",
      pulseUntil: 0,
    }),
  );
  function viewMachine(index: number) {
    if (viewedIndex === index) return;
    spaceDrop.release();
    viewedIndex = index;
    viewTeam = match.teams[index];
    const watching = index !== 0;
    particles = [];
    pendingCoins = pendingScore = 0;
    clearTimeout(rewardTimer);
    rewardTimer = 0;
    clearTimeout(feedbackTimer);
    $("feedback").classList.remove("on");
    MarqueeMascot.clearReaction();
    mouseAiming = false;
    resetNeighbors();
    updateUI();
    sizeField();
    render();
    $("announce").textContent = watching ? "正在观战" + viewTeam.name : "已返回我方机台";
    if (!watching) field.focus({ preventScroll: true });
  }
  function resetNeighbors() {
    const bays = ["center", "left", "right"] as const;
    signs.forEach((sign, i) => {
      const bay = bays[(i - viewedIndex + signs.length) % signs.length];
      mountScore(sign, bay);
      sign.button.dataset.bay = sign.bank.dataset.bay = bay;
      sign.bank.querySelectorAll("path").forEach((path) => path.setAttribute("d", lampChannels[bay]));
      sign.button.setAttribute("aria-pressed", String(i === viewedIndex));
      sign.button.title = i === viewedIndex ? "当前机台" : "切换到此机台";
      displayScore(i, match.teams[i].score);
    });
    for (const [side, view] of neighborViews.entries()) {
      view.teamIndex = (viewedIndex + side + 1) % match.teams.length;
      const team = match.teams[view.teamIndex];
      const button = view.canvas.parentElement;
      view.score = team.score;
      view.action = team.lastAction;
      view.pulseUntil = 0;
      delete view.canvas.parentElement.dataset.pulse;
    }
  }
  const plate = $("panorama-plate"),
    pixelPlate = $("pixel-plate"),
    token = $("brass-token");
  token.addEventListener("load", prepareToken, { once: true, signal });
  if (token.complete) prepareToken();
  function trace(g: CanvasRenderingContext2D, points: number[][]) {
    g.beginPath();
    points.forEach(([x, y], i: number) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
  }
  function quad(g: CanvasRenderingContext2D, corners: number[][], color: string | CanvasGradient) {
    trace(g, corners);
    g.fillStyle = color;
    g.fill();
  }
  function metal(
    ctx: CanvasRenderingContext2D,
    points: number[][],
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    fallback: string,
  ) {
    const surface = skin === "photo" ? PhotoArt.plate : plate;
    trace(ctx, points);
    if (!surface.complete || !surface.naturalWidth) {
      ctx.fillStyle = fallback;
      ctx.fill();
      return;
    }
    const xs = points.map((p) => p[0]),
      ys = points.map((p) => p[1]);
    const x = Math.min(...xs),
      y = Math.min(...ys);
    ctx.save();
    ctx.clip();
    if (skin === "photo") {
      // The front edge of a neighbour's shelf slopes across the photograph.
      // Keep the brushing and the bevel parallel to that edge as it moves.
      const slope = (ys[1] - ys[0]) / (xs[1] - xs[0]);
      const localY = ys.map((v: number, i: number) => v - (xs[i] - x) * slope);
      const top = Math.min(...localY);
      ctx.transform(1, slope, 0, 1, x, top);
      ctx.drawImage(surface, sx, sy, sw, sh, 0, 0, Math.max(...xs) - x, Math.max(...localY) - top);
    } else {
      ctx.drawImage(surface, sx, sy, sw, sh, x, y, Math.max(...xs) - x, Math.max(...ys) - y);
    }
    ctx.restore();
  }
  function shelf(ctx: CanvasRenderingContext2D, side: number, edge: number, rise: number) {
    const at = (x: number, y: number, z = 0) => {
      const p = project(x, y, z, side);
      return [p.x, p.y] as [number, number];
    };
    const rearL = at(0, -1, SHELF_HEIGHT),
      rearR = at(WIDTH, -1, SHELF_HEIGHT);
    const topL = at(0, edge, SHELF_HEIGHT),
      topR = at(WIDTH, edge, SHELF_HEIGHT);
    const footL = at(0, edge),
      footR = at(WIDTH, edge);
    metal(ctx, [rearL, rearR, topR, topL], 548, 260, 564, 110, "#916433");
    metal(ctx, [topL, topR, footR, footL], 475, 378, 720, 53, "#8a5527");
    ctx.strokeStyle = skin === "photo" ? "#c1b5a2" : "#dca65c";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(...topL);
    ctx.lineTo(...topR);
    ctx.stroke();
    // Follow the same curve and fixed hinge as the collision surface.
    for (let i = 0; i < 4; i++) {
      const back = RAMP_START + ((FRONT - RAMP_START) * i) / 4;
      const front = RAMP_START + ((FRONT - RAMP_START) * (i + 1)) / 4;
      const low = rampHeight(back, rise),
        high = rampHeight(front, rise);
      metal(
        ctx,
        [at(0, back, low), at(WIDTH, back, low), at(WIDTH, front, high), at(0, front, high)],
        443,
        581 + (i * 77) / 4,
        773,
        77 / 4,
        "#a6743b",
      );
    }
  }
  function drawGateFace(ctx: CanvasRenderingContext2D, side: number, rise: number, payout: string | boolean) {
    const at = (x: number, z: number) => {
      const p = project(x, FRONT, z, side);
      return [p.x, p.y] as [number, number];
    };
    const d = at(0, rise),
      c = at(WIDTH, rise);
    if (skin === "photo") {
      // The lifting gate reveals its steel face all the way down to the trough.
      metal(ctx, [d, c, at(WIDTH, -2), at(0, -2)], 422, 681, 828, 54, "#767166");
      ctx.strokeStyle = payout ? "#eee2bb" : "#c5beb0";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(...d);
      ctx.lineTo(...c);
      ctx.stroke();
      return;
    }
    const lip = ctx.createLinearGradient(0, d[1], 0, d[1] + 27);
    lip.addColorStop(0, payout ? "#ffeca1" : "#edba68");
    lip.addColorStop(0.16, "#bf8844");
    lip.addColorStop(1, "#5d3a24");
    quad(ctx, [d, c, at(WIDTH, -7), at(0, -7)], lip);
  }
  // Work in the vertical plane through the release point. The bottom of the
  // slot is at local y=0, so the first falling frame emerges through the lip.
  function drawFeedAssembly(g: CanvasRenderingContext2D, team: Team, side: number, alpha: number) {
    const height = SHELF_HEIGHT + outlet.air;
    const origin = project(0, outlet.y, height, side);
    const across = project(WIDTH, outlet.y, height, side);
    const down = project(0, outlet.y, height - 1, side);
    g.save();
    g.transform(
      (across.x - origin.x) / WIDTH,
      (across.y - origin.y) / WIDTH,
      0,
      down.y - origin.y,
      origin.x,
      origin.y,
    );

    const rail = g.createLinearGradient(0, -17, 0, -11);
    rail.addColorStop(0, "#ae8150");
    rail.addColorStop(0.18, "#67432f");
    rail.addColorStop(0.44, "#382520");
    rail.addColorStop(0.66, "#201719");
    rail.addColorStop(1, "#805535");
    g.fillStyle = "#261519";
    g.fillRect(9, -16, WIDTH - 18, 7);
    g.fillStyle = rail;
    g.fillRect(9, -17, WIDTH - 18, 6);
    if (skin === "photo" && PhotoArt.plate.naturalWidth) {
      g.drawImage(PhotoArt.plate, 566, 241, 535, 22, 9, -17, WIDTH - 18, 6);
    }
    for (const x of [9, WIDTH - 15]) {
      g.fillStyle = "#815733";
      g.fillRect(x, -18, 6, 8);
      g.fillStyle = "#301e17";
      g.fillRect(x + 2, -15, 2, 2);
    }

    function drawCarriage(seat: number, label: string, accent: string) {
      const player = team.players[seat],
        frame = priorFrames.get(team);
      const aim = frame && player !== me ? mix(frame.aim[seat], player.aim, alpha) : player.aim;
      g.save();
      g.translate(outlet.x(aim), 0);
      if (skin === "photo" && PhotoArt.spout.naturalWidth) {
        g.drawImage(PhotoArt.spout, -19, -20, 38, 21);
        if (label) {
          g.font = "bold 6px sans-serif";
          g.textAlign = "center";
          g.fillStyle = "#241e19";
          g.fillText(label, 0, -12, 17);
        }
        g.restore();
        return;
      }
      const brass = g.createLinearGradient(-19, 0, 19, 0);
      brass.addColorStop(0, "#54341f");
      brass.addColorStop(0.1, "#c49a60");
      brass.addColorStop(0.18, "#a47a4c");
      brass.addColorStop(0.62, "#87603c");
      brass.addColorStop(0.9, "#62442d");
      brass.addColorStop(1, "#b28a52");
      // A dark runner grips the rail behind the short, forward-bent brass spout.
      g.fillStyle = "#35231d";
      g.fillRect(-18, -18.5, 36, 11);
      g.fillStyle = brass;
      g.fillRect(-17, -18.5, 34, 10);
      if (plate.naturalWidth && smoothArt) {
        g.drawImage(plate, 665, 235, 146, 18, -15, -18, 30, 9);
      }
      g.fillStyle = "#d9b17a";
      g.fillRect(-16, -18.5, 32, 0.8);
      quad(
        g,
        [
          [-14, -9],
          [14, -9],
          [18, -3],
          [-18, -3],
        ],
        brass,
      );
      quad(
        g,
        [
          [-18, -3],
          [18, -3],
          [16, 1],
          [-16, 1],
        ],
        "#815c37",
      );
      quad(
        g,
        [
          [-15.5, -2.6],
          [15.5, -2.6],
          [14.4, 0],
          [-14.4, 0],
        ],
        "#1f1412",
      );
      g.fillStyle = "#dbb074";
      g.fillRect(-17, -3.6, 34, 0.8);
      g.fillStyle = player.drops && match.elapsed < player.readyAt ? "#fff4c6" : accent;
      g.fillRect(-14, -16.5, 2, 5.5);
      if (label) {
        g.font = "bold 8px sans-serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillStyle = "#21150e";
        g.fillText(label, 2, -13.2, 21);
      } else {
        g.fillStyle = "#5b402b";
        for (const x of [-4, 0, 4]) g.fillRect(x, -15.5, 1.4, 4);
      }
      g.restore();
    }
    drawCarriage(1, side ? "" : viewedIndex ? "2号" : "队友", "#e29b9e");
    drawCarriage(0, !side && viewedIndex ? "1号" : "", "#f5cf82");
    g.restore();
  }
  const visiblePieces: LaneItem[] = [];
  const drawOrder = new WeakMap<Piece, LaneItem>();
  // The inner wall loses the cabinet's overhead light as more courses emerge.
  // Paint this translucent shadow beneath the top course and any loose coins.
  const boreShade = newCanvas(64, 64);
  {
    const g = boreShade.getContext("2d");
    const shade = g.createRadialGradient(32, 32, 6, 32, 32, 32);
    shade.addColorStop(0, "rgba(20,10,4,.07)");
    shade.addColorStop(0.68, "rgba(27,14,6,.38)");
    shade.addColorStop(1, "rgba(37,20,8,0)");
    g.fillStyle = shade;
    g.fillRect(0, 0, 64, 64);
  }
  function drawBore(g: CanvasRenderingContext2D, bore: LaneItem, side: number) {
    const r = DIAMETER * 0.89;
    const c = project(bore.x, bore.y, bore.top, side);
    const x = project(bore.x + r, bore.y, bore.top, side);
    const y = project(bore.x, bore.y + r * DEPTH_SCALE, bore.top, side);
    g.save();
    g.globalAlpha = Math.min(1, bore.exposed / (4 * THICKNESS));
    g.transform(x.x - c.x, x.y - c.y, y.x - c.x, y.y - c.y, c.x, c.y);
    g.drawImage(boreShade, -1, -1, 2, 2);
    g.restore();
  }
  const photoWindow = [
    [521, 103],
    [1151, 103],
    [1143, 269],
    [1203, 429],
    [1397, 739],
    [1364, 764],
    [308, 764],
    [275, 739],
    [469, 429],
    [529, 269],
  ];
  const deliveryToken = PusherPhysics.piece(0, 0, false, "coin", 1, 1);
  function drawLiftPocket(g: CanvasRenderingContext2D, team: Team, side: number) {
    const lift = team.classicLift;
    const centre = project(lift.x, lift.y, 0, side);
    const radius = PusherPhysics.lift.radius + DIAMETER / 2 + 1;
    const across = project(lift.x + radius, lift.y, 0, side);
    const front = project(lift.x, lift.y + radius * DEPTH_SCALE, 0, side);
    g.save();
    g.beginPath();
    g.save();
    g.transform(
      across.x - centre.x,
      across.y - centre.y,
      front.x - centre.x,
      front.y - centre.y,
      centre.x,
      centre.y,
    );
    g.arc(0, 0, 1, 0, 2 * Math.PI);
    g.restore();
    g.strokeStyle = "#9f8054";
    g.lineWidth = 2 * centre.scale;
    g.stroke();
    g.clip();
    g.fillStyle = "rgba(47,36,25," + 0.85 * lift.lid + ")";
    g.fill();
    const below = [];
    for (const p of team.pieces) {
      if (p.wellZ !== undefined) {
        below.push({ p, x: p.x, y: p.y, z: p.wellZ + (p.stack - 1) * THICKNESS, i: 0 });
      } else if (p.driveAngle !== undefined && p.ringId === lift.ringId) {
        const top = Math.min(p.stack, Math.ceil(p.buried / THICKNESS));
        for (let i = Math.max(0, top - 3); i < top; i++) {
          const off = PusherPhysics.layerOffset(p, i);
          below.push({ p, x: p.x + off.x, y: p.y + off.y, z: i * THICKNESS - p.buried, i });
        }
      }
    }
    below.sort((a, b) => a.z - b.z || a.y - b.y);
    for (const { p, x, y, z, i } of below) {
      const face = skin === "photo" && PhotoArt.disc(p, i, p.tone, x / WIDTH);
      drawDisc(g, p.tone, x, y, z, 0, side, face, p.tower ? Math.min(THICKNESS, -z) : THICKNESS);
    }
    g.restore();
  }
  function drawLane(
    g: CanvasRenderingContext2D,
    team: Team,
    side: number,
    alpha: number,
    payout: string | boolean,
  ) {
    const prior = priorFrames.get(team);
    const currentEdge = shelfEdge(team.time);
    const edge = prior ? mix(prior.edge, currentEdge, alpha) : currentEdge;
    const rise = PusherPhysics.renderRise(team, alpha);
    g.save();
    if (side || skin === "photo") {
      trace(g, side ? (side < 0 ? bayWindows.left : bayWindows.right) : photoWindow);
      g.clip();
    }
    shelf(g, side, edge, rise);
    if (team.classicLift) drawLiftPocket(g, team, side);
    visiblePieces.length = 0;
    const hasRing = team.pieces.some((p: Piece) => p.ringSlot !== undefined);
    const bores = hasRing ? new Map<number, LaneItem>() : null;
    for (const p of team.pieces) {
      if (p.wellZ !== undefined) continue;
      if (p.ringId) {
        let bore = bores.get(p.ringId);
        if (!bore) {
          bore = { sector: p, count: 0, courses: PusherPhysics.TOWER_LAYERS };
          bores.set(p.ringId, bore);
        }
        bore.count++;
        bore.courses = Math.min(bore.courses, p.stack);
      }
      if (side) {
        const x = project(p.x, p.y, 0, side).x;
        const fromOutside = side < 0 ? x : sceneWidth - x;
        if (fromOutside < -38 || fromOutside > 385) continue;
      }
      let entry = drawOrder.get(p);
      if (!entry) drawOrder.set(p, (entry = { piece: p, depth: 0 }));
      const old = PusherPhysics.previousPose(p) || p;
      entry.x = mix(old.x, p.x, alpha);
      entry.y = mix(old.y, p.y, alpha);
      entry.upper = old.upper === p.upper ? p.upper : entry.y <= edge;
      entry.bottom = PusherPhysics.renderBottom(p, entry.y, rise, alpha);
      const floor = entry.upper ? SHELF_HEIGHT : rampHeight(entry.y, rise);
      const visibleBottom = p.tower ? Math.max(floor, entry.bottom) : entry.bottom;
      entry.shadowZ = Math.min(
        visibleBottom,
        Math.max(floor, ("shadowZ" in old ? old.shadowZ : floor) ?? floor),
      );
      entry.depth = entry.y + DEPTH_SCALE * visibleBottom * 0.75;
      entry.separateLayers = hasRing && p.kind === "coin" && (p.stack > 1 || p.tower);
      entry.zOrder = entry.separateLayers ? floor - 0.01 : entry.bottom;
      if (hasRing) entry.depth = project(entry.x, entry.y, 0, side).y;
      visiblePieces.push(entry);
      if (entry.separateLayers) {
        const inclination = p.tipAngle ?? p.bearingAngle;
        const grade =
          inclination !== undefined
            ? -Math.tan(inclination) / DEPTH_SCALE
            : entry.upper
              ? 0
              : PusherPhysics.coinSlope(entry.y, rise, entry.bottom);
        const layers = (entry.discs ??= []);
        for (let i = 0; i < p.stack; i++) {
          const offset = PusherPhysics.layerOffset(p, i);
          const base =
            entry.bottom +
            PusherPhysics.layerHeight(p, i) +
            (inclination === undefined ? grade * offset.y : 0);
          if (p.tower && base + THICKNESS <= 0) continue;
          const disc = (layers[i] ??= { piece: p, layer: i });
          disc.x = entry.x + offset.x;
          disc.y = entry.y + offset.y;
          disc.grade = grade;
          disc.bottom = base;
          disc.zOrder = Math.max(0, base);
          disc.depth = project(disc.x, disc.y, 0, side).y;
          visiblePieces.push(disc);
        }
      }
    }
    if (team.classicLift) {
      const mouth = deliveryMouth(team.classicLift);
      const foot = project(mouth.x + 6, mouth.y - 6, 0, side);
      const head = project(mouth.x + 6, mouth.y - 6, mouth.z + 3, side);
      const end = project(mouth.x, mouth.y, mouth.z + 3, side);
      g.save();
      g.lineJoin = "round";
      g.lineWidth = 5 * head.scale;
      g.strokeStyle = "#594935";
      g.beginPath();
      g.moveTo(foot.x, foot.y);
      g.lineTo(head.x, head.y);
      g.lineTo(end.x, end.y);
      g.stroke();
      g.lineWidth = 1.8 * head.scale;
      g.strokeStyle = "#d6b983";
      g.stroke();
      g.fillStyle = "#503c29";
      g.beginPath();
      g.ellipse(end.x, end.y, 6 * end.scale, 2 * end.scale, 0, 0, 2 * Math.PI);
      g.fill();
      g.restore();
      for (const coin of deliveryCoins(team.classicLift)) {
        visiblePieces.push({
          piece: deliveryToken,
          layer: 0,
          x: coin.x,
          y: coin.y,
          bottom: coin.z,
          grade: 0,
          zOrder: coin.z,
          depth: project(coin.x, coin.y, 0, side).y,
        });
      }
    }
    if (bores)
      for (const bore of bores.values()) {
        if (bore.count !== PusherPhysics.RING_SIZE || bore.sector.tipTime !== undefined) continue;
        const p = bore.sector,
          old = PusherPhysics.previousPose(p) || p;
        const seat = PusherPhysics.ringSeat(p.ringSlot);
        bore.x = p.driveAngle !== undefined ? team.classicLift.x : mix(old.x, p.x, alpha) - seat.x;
        bore.y = p.driveAngle !== undefined ? team.classicLift.y : mix(old.y, p.y, alpha) - seat.y;
        bore.exposed = bore.courses * THICKNESS - mix(old.buried || 0, p.buried || 0, alpha);
        if (bore.exposed <= 0) continue;
        bore.top = rampHeight(bore.y, rise) + bore.exposed;
        bore.zOrder = bore.top - THICKNESS - 0.001;
        bore.depth = project(bore.x, bore.y, 0, side).y;
        visiblePieces.push(bore);
      }
    // A single course crosses all six sectors. Paint it back-to-front, then
    // paint the next course, so the rear top rim and the open bore stay visible.
    visiblePieces.sort(
      hasRing ? (a, b) => a.zOrder - b.zOrder || a.depth - b.depth : (a, b) => a.depth - b.depth,
    );
    function paint(e: LaneItem) {
      if (e.sector) drawBore(g, e, side);
      else if (e.layer === undefined) drawPiece(g, e, rise, team.time, side);
      else drawLayer(g, e.piece, e.layer, e.x, e.y, e.bottom, e.grade, side);
    }
    const falling = team.classicFalls ?? [];
    function paintFall(f: ClassicFall, y: number) {
      drawObject(
        g,
        f.piece,
        mix(f.oldX ?? f.x, f.x, alpha),
        y,
        mix(f.oldZ ?? f.z, f.z, alpha),
        f.grade,
        side,
        team.time,
      );
    }
    for (const e of visiblePieces) if (e.y <= FRONT) paint(e);
    for (const f of falling) {
      const y = mix(f.oldY ?? f.y, f.y, alpha);
      if (y <= FRONT) paintFall(f, y);
    }
    drawGateFace(g, side, rise, payout);
    for (const e of visiblePieces) if (e.y > FRONT) paint(e);
    if (falling.length) {
      g.save();
      const left = project(0, FRONT + 30, -21, side),
        right = project(WIDTH, FRONT + 30, -21, side);
      trace(g, [
        [left.x, 0],
        [right.x, 0],
        [right.x, right.y],
        [left.x, left.y],
      ]);
      g.clip();
      for (const f of falling) {
        const y = mix(f.oldY ?? f.y, f.y, alpha);
        if (y > FRONT) paintFall(f, y);
      }
      g.restore();
    }
    drawFeedAssembly(g, team, side, alpha);
    g.restore();
    return rise;
  }
  function drawNeighbors(alpha = 1) {
    for (const view of neighborViews) {
      if (!view.canvas.width) continue;
      const team = match.teams[view.teamIndex],
        node = view.canvas.parentElement;
      if (view.score !== null && (team.score > view.score || team.lastAction !== view.action)) {
        node.dataset.pulse = team.lastAction !== view.action ? "card" : "payout";
        view.pulseUntil = match.elapsed + 0.65;
      } else if (view.pulseUntil && (match.elapsed >= view.pulseUntil || match.phase === "finished")) {
        view.pulseUntil = 0;
        delete node.dataset.pulse;
      }
      view.score = team.score;
      view.action = team.lastAction;
      const scene = frameScene(view.canvas, view.canvas.width, view.canvas.height);
      scene.layer((ctx) => {
        ctx.setTransform(view.camera);
        drawLane(ctx, team, view.side, alpha, node.dataset.pulse === "payout");
      });
      scene.render();
    }
  }
  function sizeField() {
    const bounds = field.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const density = smoothArt ? Math.min(window.devicePixelRatio || 1, 2) : 0.8;
    const width = Math.max(1, Math.min(1920, Math.round(bounds.width * density)));
    const height = Math.max(1, Math.round((width * bounds.height) / bounds.width));
    if (field.width !== width || field.height !== height) {
      field.width = width;
      field.height = height;
    }
    ctx.setTransform(field.width / sceneWidth, 0, 0, field.height / sceneHeight, 0, 0);
    for (const view of neighborViews) {
      const box = view.canvas.getBoundingClientRect();
      if (!box.width || !box.height) continue;
      const density = smoothArt ? Math.min(window.devicePixelRatio || 1, 1.5) : 0.8;
      const width = Math.max(1, Math.round(box.width * density)),
        height = Math.max(1, Math.round(box.height * density));
      if (view.canvas.width !== width || view.canvas.height !== height) {
        view.canvas.width = width;
        view.canvas.height = height;
      }
      const dx = view.canvas.width / box.width,
        dy = view.canvas.height / box.height;
      view.camera = new DOMMatrix([
        (bounds.width / sceneWidth) * dx,
        0,
        0,
        (bounds.height / sceneHeight) * dy,
        (bounds.left - box.left) * dx,
        (bounds.top - box.top) * dy,
      ]);
    }
    drawNeighbors();
  }
  function prepareShell() {
    if (!plate.naturalWidth) return;
    pixelPlate.getContext("2d").drawImage(plate, 0, 0, pixelPlate.width, pixelPlate.height);
    drawNeighbors();
  }
  plate.addEventListener("load", prepareShell, { signal });
  if (plate.complete) prepareShell();
  function render(alpha = 1) {
    const scene = frameScene(field, sceneWidth, sceneHeight);
    scene.layer((ctx) => {
      const rise = drawLane(ctx, viewTeam, 0, alpha, cabinet.dataset.payout);
      const phase =
        viewTeam.gateRemaining > 0
          ? "缓降中"
          : rise < 8
            ? "低位"
            : rise > 22
              ? "高位"
              : PusherPhysics.gateRise(viewTeam) < priorFrames.get(viewTeam)?.rise
                ? "下降中"
                : "上升中";
      if (gatePhase.textContent !== phase) gatePhase.textContent = phase;
    });
    scene.layer((ctx) => {
      for (const p of particles) rect(ctx, p.x, p.y, 5, 3, p.color);
    });
    scene.render();
  }
  let mouseAiming = false;
  const aimRail = [
    project(outlet.x(0), outlet.y).x / sceneWidth,
    project(outlet.x(100), outlet.y).x / sceneWidth,
  ] as const;
  bindPointerAim(
    field,
    aimRail,
    (aim, event) => {
      if (viewedIndex || rules.open || match.phase === "finished") return;
      mouseAiming = event.pointerType === "mouse";
      setAim(aim);
    },
    signal,
  );
  field.addEventListener(
    "pointerleave",
    () => {
      mouseAiming = false;
    },
    { signal },
  );
  document.addEventListener(
    "focusin",
    () => {
      mouseAiming = false;
    },
    { signal },
  );
  function toggleSound() {
    match.sound = !match.sound;
    updateUI();
    if (match.sound) playNotes([[660, 0, 0.08]]);
    save();
  }
  const rules = $("rules");
  function openRules() {
    spaceDrop.release();
    rules.showModal();
  }
  spaceDrop.bind(
    signal,
    (e) =>
      !viewedIndex &&
      !rules.open &&
      (mouseAiming ||
        !(e.target instanceof HTMLButtonElement) ||
        e.target.id === "drop" ||
        e.target.id === "cab-drop"),
  );
  rules.addEventListener(
    "click",
    (e) => {
      if (e.target === rules) {
        const b = rules.getBoundingClientRect();
        if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
          rules.close();
      }
    },
    { signal },
  );
  document.addEventListener(
    "keydown",
    (e) => {
      if (viewedIndex !== 0 || rules.open || e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.code === "ArrowLeft" || e.code === "ArrowRight") {
        e.preventDefault();
        setAim(me.aim + (e.code === "ArrowLeft" ? -3 : 3));
      }
    },
    { signal },
  );
  function tick(_now: number, dt: number) {
    if (!document.hidden && !rules.open) {
      const playing = match.phase === "playing";
      const settling = match.teams.some((t) => t.classicFalls?.length);
      const fraction = loop.advance(dt, step);
      const alpha = match.phase === "playing" ? fraction : 1;
      render(alpha);
      advanceLamps(dt);
      if (playing || settling) drawNeighbors(alpha);
    }
  }
  window.addEventListener("pagehide", save, { signal });
  document.addEventListener(
    "visibilitychange",
    () => {
      loop.pause();
      if (document.hidden) save();
    },
    { signal },
  );
  resetNeighbors();
  setAim(me.aim, false);
  updateUI();
  sizeField();
  const observer = new ResizeObserver(sizeField);
  observer.observe(field);
  window.addEventListener("resize", sizeField, { signal });
  render();
  loop.start(tick);
  return {
    drop,
    openRules,
    setAim,
    nudge: (amount: number) => setAim(me.aim + amount),
    toggleSound,
    chooseSkin,
    viewMachine,
    home: () => viewMachine(0),
    playCard,
    icon: Art.icon,
    dispose() {
      abort.abort();
      observer.disconnect();
      loop.stop();
      for (const timer of [saveTimer, rewardTimer, feedbackTimer, pressedTimer]) clearTimeout(timer);
      scoreMounts.querySelector("defs").replaceChildren();
      for (const sign of signs) {
        sign.frame.remove();
        sign.bank.remove();
      }
      save();
      releaseScene(field);
      for (const v of neighborViews) releaseScene(v.canvas);
      if (audio) void audio.close();
    },
  };
}
