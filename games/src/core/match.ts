import type { CardKind, Match, Team, Player, Piece, MachinePhysics, Landing, Payout } from "../core/model";
import { validWheel } from "./wheel";
import { earnedTowers, legacyEarnedTowers } from "./tower-rules";

export const dropIntervalSeconds = 0.7;
export const soloDropIntervalSeconds = 0.5;
export function canDrop(match: Match, player: Player) {
  return match.phase === "playing" && player.wallet > 0 && match.elapsed >= player.readyAt;
}

export default function makeTeamMatch(
  physics: MachinePhysics, makeBoard: () => Piece[], rng = Math.random, mode: "teams" | "solo" = "teams",
  creditExit?: (team: Team, piece: Piece) => void,
) {
  const solo = mode === "solo";
  const dropInterval = solo ? soloDropIntervalSeconds : dropIntervalSeconds;
  const duration = solo ? Infinity : 180;
  const spillWindow = 1;
  const teamNames = solo ? ["单人机台"] : ["青柚队", "赤焰队", "紫晶队"];
  const names = ["栗子", "阿松", "花尾", "石榴", "小麦", "灰耳", "青豆", "榛果", "圆尾"];
  const cards = {
    heavy: { name: "重压金币", detail: "下一投落地时推开周围币堆" },
    split: { name: "分流投币", detail: "下一投向左右各落一枚金币" },
    gate: { name: "缓降闸门", detail: "全队出口降至低位，持续 5 秒" },
  };
  const kinds: CardKind[] = solo ? ["heavy", "split"] : ["heavy", "split", "gate"];
  const seats = solo ? [0] : [0, 1];
  function shuffled<T>(list: T[]): T[] {
    const result = [...list];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }
  function create(loadout: CardKind[] = ["heavy", "gate"]): Match {
    const aliases = shuffled(names);
    const template = makeBoard();
    const teams: Team[] = teamNames.map((name, t): Team => ({
      name,
      time: 0,
      pieces: template.map((p) =>
        p.layers ? { ...p, layers: p.layers.map((d) => d && { ...d }) } : { ...p },
      ),
      score: 0,
      found: [],
      gateRemaining: 0,
      gateBlend: 0,
      ...(solo && { fixedOutlet: true, cabinetMode: "solo" as const }),
      pendingTowers: 0,
      nextRecipient: 0,
      lastAction: "",
      players: seats.map((seat): Player => ({
        name: t === 0 && seat === 0 ? "你" : aliases.pop(),
        wallet: 100,
        aim: seat === 0 ? 50 : 68,
        target: seat === 0 ? 50 : 68,
        readyAt: 0,
        thinkAt: 0.5 + rng() * 1.2,
        throwAt: 1.2 + rng() * 2,
        cardAt: 6 + rng() * 12,
        drops: 0,
        armed: null,
        hand: [],
      })),
    }));
    const match: Match = { version: 2, phase: "ready", elapsed: 0, teams, loadout: solo ? [] : [...loadout], sound: true };
    if (solo) match.wheel = { used: 0, lastPrize: null };
    return match;
  }
  function start(match: Match) {
    if (match.phase !== "ready") return false;
    if (solo) {
      match.phase = "playing";
      return true;
    }
    if (!validPair(match.loadout)) return false;
    const out = match.teams.map((team, t) =>
      team.players.map((p, seat) => {
        const brought = !t && !seat ? match.loadout : shuffled(kinds).slice(0, 2);
        const [keep, pass] = shuffled(brought);
        p.hand = [{ kind: keep, from: t, used: false }];
        return pass;
      }),
    );
    out.forEach((pair, t) => {
      const next = match.teams[(t + 1) % match.teams.length];
      shuffled(pair).forEach((kind, seat) => next.players[seat].hand.push({ kind, from: t, used: false }));
    });
    match.phase = "playing";
    return true;
  }
  function useCard(match: Match, team: Team, player: Player, i: number) {
    const card = player.hand[i];
    if (solo || match.phase !== "playing" || !card || card.used) return false;
    if (card.kind === "gate") {
      if (team.gateRemaining > 0) return false;
      team.gateRemaining = 5;
    } else {
      if (player.armed || !player.wallet) return false;
      player.armed = card.kind;
    }
    card.used = true;
    card.usedAt = match.elapsed;
    team.lastAction = player.name + "使用了" + cards[card.kind].name;
    return true;
  }
  function drop(match: Match, team: Team, player: Player) {
    if (!canDrop(match, player)) return false;
    player.wallet--;
    player.drops++;
    player.readyAt = match.elapsed + dropInterval;
    const effect = solo ? null : player.armed;
    player.armed = null;
    const aim = physics.sharedSpout ? team.players[0].aim : player.aim;
    for (const side of effect === "split" ? [-1, 1] : [0]) {
      const p = physics.launchCoin(aim, team.time, rng());
      // Discs sharing a spout leave in a column, including simultaneous teammate drops.
      for (const other of team.pieces) {
        if (
          other.upper &&
          other.air > 0 &&
          Math.abs(other.air - p.air) < physics.THICKNESS &&
          Math.hypot(other.x - p.x, (other.y - p.y) / physics.DEPTH_SCALE) < physics.DIAMETER
        ) {
          p.air = Math.max(p.air, other.air + other.stack * physics.THICKNESS);
        }
      }
      if (effect === "heavy") p.heavy = true;
      if (effect === "split") {
        p.split = true;
        p.vx += side * 38;
      }
      if (physics.feed) physics.feed(team, p, aim, side);
      else team.pieces.push(p);
    }
    return true;
  }
  function aimBot(team: Team, player: Player) {
    const targets = team.pieces.filter((p) => !p.upper && (p.kind !== "coin" || p.stack > 1));
    const target = targets[Math.floor(rng() * targets.length)];
    const x = target && rng() < 0.8 ? ((target.x - 19) / (physics.WIDTH - 38)) * 100 : rng() * 100;
    player.target = Math.max(0, Math.min(100, x + (rng() - 0.5) * 16));
  }
  function runBot(match: Match, team: Team, p: Player, dt: number) {
    const now = match.elapsed;
    if (now >= p.thinkAt) {
      aimBot(team, p);
      p.thinkAt = now + 1.5 + rng() * 2.7;
    }
    p.aim += (p.target - p.aim) * Math.min(1, dt * 3);
    if (now >= p.cardAt) {
      const i = p.hand.findIndex((c) => !c.used);
      if (i === -1) p.cardAt = duration + 1;
      else p.cardAt = now + (useCard(match, team, p, i) ? 15 + rng() * 20 : 1.5);
    }
    if (now >= p.throwAt) {
      drop(match, team, p);
      p.throwAt = now + 0.85 + rng() * 2.1;
    }
  }
  function payout(team: Team, p: Piece) {
    const gem = p.kind !== "coin",
      value = gem ? 5 : p.stack;
    if (!solo) {
      team.score += gem ? 100 : p.stack * 10;
      if (gem && !team.found.includes(p.kind)) team.found.push(p.kind);
    }
    for (let i = 0; i < value; i++) {
      team.players[team.nextRecipient].wallet++;
      team.nextRecipient = (team.nextRecipient + 1) % team.players.length;
    }
  }
  const noop = () => {};
  function spillLabel(team: Team) {
    const count = team.spillRun?.count || 0;
    if (count < 2) return "";
    return "连落 " + count + " 枚";
  }
  function step(
    match: Match,
    dt: number,
    landing: Landing = noop,
    award: Payout = noop,
    viewedIndex = 0,
    onScore: (index: number, score: number) => void = noop,
    onExit: (team: Team, piece: Piece) => void = noop,
  ) {
    if (match.phase !== "playing") return;
    dt = Math.min(dt, duration - match.elapsed);
    if (dt <= 0) {
      if (match.elapsed >= duration) match.phase = "finished";
      return;
    }
    match.elapsed += dt;
    for (const [t, team] of match.teams.entries()) {
      for (const [seat, p] of team.players.entries()) {
        if ((t || seat) && match.elapsed < duration) runBot(match, team, p, dt);
      }
      const scoreBefore = team.score;
      if (team.spillRun && match.elapsed - team.spillRun.at > spillWindow + 1e-7) delete team.spillRun;
      physics.step(team, dt, t === viewedIndex ? landing : noop, (p) => {
        if (creditExit) creditExit(team, p);
        else payout(team, p);
        if (p.kind === "coin") {
          const run = team.spillRun || (team.spillRun = { count: 0, at: match.elapsed });
          run.count += p.stack;
          run.at = match.elapsed;
        }
        onExit(team, p);
        if (t === viewedIndex) award(p);
      });
      if (team.score !== scoreBefore) {
        // Use the crossed thresholds so an older save resumes at its next milestone.
        const earned = earnedTowers(team.score, mode) - earnedTowers(scoreBefore, mode);
        team.pendingTowers = (team.pendingTowers || 0) + earned;
        onScore(t, team.score);
      }
      if (team.pendingTowers && physics.raiseTower(team)) team.pendingTowers--;
    }
    if (match.elapsed >= duration - 1e-7) match.phase = "finished";
  }
  function validPair(pair: unknown) {
    return (
      Array.isArray(pair) && pair.length === 2 && pair[0] !== pair[1] && pair.every((k) => kinds.includes(k))
    );
  }
  const number = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0;
  function valid(match: Partial<Match>): match is Match {
    if (
      !match ||
      match.version !== 2 ||
      !["ready", "playing", "finished"].includes(match.phase) ||
      !number(match.elapsed) ||
      match.elapsed > duration ||
      !(solo || match.phase === "ready"
        ? Array.isArray(match.loadout) &&
          match.loadout.length <= 2 &&
          match.loadout.every((k) => kinds.includes(k)) &&
          new Set(match.loadout).size === match.loadout.length
        : validPair(match.loadout)) ||
      !Array.isArray(match.teams) ||
      match.teams.length !== teamNames.length
    )
      return false;
    const validTeams = match.teams.every(
      (team, t) =>
        team &&
        team.name === teamNames[t] &&
        !!team.fixedOutlet === solo &&
        (team.cabinetMode === undefined || (solo && team.cabinetMode === "solo")) &&
        number(team.time) &&
        Number.isSafeInteger(team.score) &&
        team.score >= 0 &&
        Array.isArray(team.found) &&
        (team.spillRun === undefined ||
          (team.spillRun &&
            Number.isSafeInteger(team.spillRun.count) &&
            team.spillRun.count > 0 &&
            (solo || team.spillRun.count <= team.score / 10) &&
            number(team.spillRun.at) &&
            team.spillRun.at <= match.elapsed)) &&
        (team.pendingTowers === undefined ||
          (Number.isSafeInteger(team.pendingTowers) &&
            team.pendingTowers >= 0 &&
            // Older solo saves could already have an order for every 1,000 points.
            team.pendingTowers <= legacyEarnedTowers(team.score, team.cabinetMode ?? "teams"))) &&
        team.found.every((k) => ["jade", "ruby", "crystal"].includes(k)) &&
        number(team.gateRemaining) &&
        number(team.gateBlend) &&
        seats.includes(team.nextRecipient) &&
        Array.isArray(team.pieces) &&
        team.pieces.every(
          (p) =>
            p &&
            ["coin", "jade", "ruby", "crystal"].includes(p.kind) &&
            [p.x, p.y, p.vx, p.vy, p.air, p.vz].every(Number.isFinite) &&
            [0, 1].includes(p.tone) &&
            (p.tower === undefined || (p.tower === true && !p.upper && p.kind === "coin" && p.air === 0)) &&
            (p.tipTime === undefined
              ? p.tipLayers === undefined
              : p.tower &&
                number(p.tipTime) &&
                Number.isInteger(p.tipLayers) &&
                p.tipLayers >= p.stack &&
                p.tipLayers <= physics.stackLimit(p)) &&
            (p.ringSlot === undefined
              ? p.ringId === undefined
              : p.tower &&
                Number.isInteger(p.ringSlot) &&
                p.ringSlot >= 0 &&
                p.ringSlot < physics.RING_SIZE &&
                Number.isSafeInteger(p.ringId) &&
                p.ringId > 0) &&
            (p.buried === undefined ||
              (p.tower &&
                number(p.buried) &&
                p.buried <= physics.towerLayers(p) * physics.THICKNESS &&
                (p.stack >= physics.towerLayers(p) ||
                  (Number.isFinite(p.driveAngle) && team.classicLift?.ringId === p.ringId)))) &&
            Number.isInteger(p.stack) &&
            p.stack >= 1 &&
            p.stack <= physics.stackLimit(p) &&
            (p.layers == null ||
              (Array.isArray(p.layers) &&
                p.layers.length <= p.stack - 1 &&
                p.layers.every(
                  (d) =>
                    d == null || (Number.isFinite(d.x) && Number.isFinite(d.y) && [0, 1].includes(d.tone)),
                ))),
        ) &&
        Array.isArray(team.players) &&
        team.players.length === seats.length &&
        team.players.every(
          (p) =>
            p &&
            typeof p.name === "string" &&
            Number.isSafeInteger(p.wallet) &&
            p.wallet >= 0 &&
            [p.aim, p.target, p.readyAt, p.thinkAt, p.throwAt, p.cardAt, p.drops].every(number) &&
            (p.armed === null || ["split", "heavy"].includes(p.armed)) &&
            Array.isArray(p.hand) &&
            (p.hand.length === (match.phase === "ready" ? 0 : 2) || (solo && p.hand.length === 0)) &&
            p.hand.every(
              (c) => c && kinds.includes(c.kind) && Number.isInteger(c.from) &&
                c.from >= 0 && c.from < teamNames.length && typeof c.used === "boolean",
            ),
        ),
    );
    return validTeams && (solo ? validWheel(match.wheel, match.teams[0].score) : match.wheel === undefined);
  }
  return { cards, kinds: solo ? [] : kinds, duration, create, start, useCard, drop, step, valid, spillLabel };
}
