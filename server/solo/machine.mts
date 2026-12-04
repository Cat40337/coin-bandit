import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import board from "../../games/src/arena/board.ts";
import type { PinMaterial } from "../../games/src/arena/pin-contacts.ts";
import makeMatch from "../../games/src/core/match.ts";
import type { Match } from "../../games/src/core/model.ts";
import { nextRandom } from "../../games/src/core/random.ts";
import { finishWheelSpin, prizeAngle, startWheelSpin } from "../../games/src/core/wheel.ts";
import type { Command, Frame } from "../../games/src/solo/protocol.ts";

interface Rules {
  version: string;
  defaults: PinMaterial;
  pins: Record<string, Partial<PinMaterial>>;
}
export function readRules(): Rules {
  const rules = JSON.parse(readFileSync(new URL("./pins.json", import.meta.url), "utf8")) as Rules;
  if (!rules.version || !rules.pins || !rules.defaults) throw Error("缺少钉盘配置");
  function validate(m: PinMaterial) {
    for (const key of ["rebound", "softRebound", "friction"] as const)
      if (!Number.isFinite(m[key]) || m[key] < 0 || m[key] > 1) throw Error("钉子参数范围为 0～1");
    if (Object.keys(m).some((k) => !["rebound", "softRebound", "friction"].includes(k)))
      throw Error("未知钉子参数");
  }
  validate(rules.defaults);
  for (const [key, value] of Object.entries(rules.pins)) {
    const [row, column] = key.split(".").map(Number);
    if (key !== row + "." + column || !board.pinRows[row]?.[column]) throw Error("未知钉子 " + key);
    validate({ ...rules.defaults, ...value });
  }
  return rules;
}
export interface State {
  gameId: string;
  tick: number;
  auto: boolean;
  tickets: number;
  match: Match;
  rules: Rules;
  random: { seed: number };
  wheelRandom: { seed: number };
  settle: number;
  nextSpin: number;
  angle: number;
}
export interface Audit {
  tick: number;
  kind: string;
  value: unknown;
}
export function newGame(wallet = 100, tickets = 0): State {
  const random = { seed: randomBytes(4).readUInt32LE() };
  const arena = makeMatch(board.physics, board.bed, () => nextRandom(random), "solo");
  const match = board.prepare(arena.create(), nextRandom(random) * 180);
  match.teams[0].players[0].wallet = wallet;
  return {
    gameId: randomUUID(),
    tick: 0,
    auto: false,
    tickets,
    match,
    rules: readRules(),
    random,
    wheelRandom: { seed: randomBytes(4).readUInt32LE() },
    settle: 0,
    nextSpin: 0,
    angle: 0,
  };
}
export class Machine {
  rows: Audit[] = [];
  sounds: Frame["sounds"] = [];
  message = "";
  arena: ReturnType<typeof makeMatch>;
  constructor(readonly state: State) {
    const team = state.match.teams[0];
    this.arena = makeMatch(
      board.physics,
      board.bed,
      () => nextRandom(state.random),
      "solo",
      (_, piece) => {
        const count = piece.kind === "coin" ? piece.stack : 5;
        state.tickets += count;
        this.log("payout", { kind: piece.kind, x: piece.x, y: piece.y, count, tickets: state.tickets });
        this.sound(count > 1 ? "scatter" : "spill", 0.9, (piece.x - 250) / 245);
      },
    );
    const materials = board.pinRows.map((row, r) =>
      row.map((_, c) => ({ ...state.rules.defaults, ...state.rules.pins[r + "." + c] })),
    );
    board.pinControls.set(team, {
      material: (r, c) => materials[r][c],
      impact: (h) => {
        this.log("pin", h);
        if (h.normalImpulse > 35) this.sound("pin", Math.min(1, h.normalImpulse / 220), (h.x - 228) / 240);
      },
      slot: (coinId, slot, score, x, y) => {
        this.log("slot", { coinId, slot, score, x, y });
        this.sound("slot", 0.65, (slot - 3) / 3);
      },
    });
  }
  log(kind: string, value: unknown) {
    this.rows.push({ tick: this.state.tick, kind, value });
  }
  sound(kind: Frame["sounds"][number]["kind"], strength: number, pan = 0) {
    this.sounds.push({ kind, strength, pan });
  }
  drop() {
    const m = this.state.match,
      t = m.teams[0],
      p = t.players[0];
    if (!p.wallet) return false;
    if (m.phase === "ready") this.arena.start(m);
    if (!this.arena.drop(m, t, p)) return false;
    t.flights.at(-1).coinId = p.drops;
    this.log("drop", { coinId: p.drops, aim: p.aim, wallet: p.wallet });
    this.sound("insert", 0.95, p.aim / 50 - 1);
    return true;
  }
  command(cmd: Command) {
    const s = this.state,
      p = s.match.teams[0].players[0];
    if (cmd.aim !== undefined && !s.auto) p.target = p.aim = cmd.aim;
    if (cmd.action === "autoOff") s.auto = false;
    if (cmd.action === "autoOn" && !s.auto) {
      s.auto = true;
      this.drop();
    }
    if (cmd.action === "drop") return this.drop();
    return true;
  }
  step() {
    const s = this.state,
      m = s.match,
      t = m.teams[0];
    s.tick++;
    if (m.phase === "ready") {
      t.pinEpoch += 1 / 60;
      return;
    }
    const queued = t.rainRemaining;
    this.arena.step(m, 1 / 60);
    if (s.auto) this.drop();
    if (queued > t.rainRemaining) this.sound("chute", 0.58);
    const feedback = board.feedback(t);
    if (feedback && ["rim", "shelf", "land"].includes(feedback.kind) && feedback.strength > 0.1)
      this.sound(feedback.kind as "rim" | "land" | "shelf", feedback.strength, feedback.pan);
    if (s.settle && s.tick >= s.settle) {
      const prize = finishWheelSpin(m);
      s.settle = 0;
      s.nextSpin = s.tick + 42;
      this.log("wheel-paid", { prize });
      this.message = "转盘出币 · " + prize + " 枚";
    } else if (!s.settle && s.tick >= s.nextSpin) {
      const prize = startWheelSpin(m, () => nextRandom(s.wheelRandom));
      if (prize !== null) {
        s.settle = s.tick + 144;
        s.angle += 1080 + ((prizeAngle(prize) - (s.angle % 360) + 360) % 360);
        this.log("wheel-spin", { prize });
      }
    }
    for (const event of t.events) {
      this.message = event;
      this.log("machine", { event });
      if (event === "币塔倾倒") this.sound("tower", 1);
    }
    t.events.length = 0;
  }
  frame(): Frame {
    const { gameId, tick, match, auto, tickets, angle, settle } = this.state;
    const display = { ...match, teams: match.teams.map(({ seed, ...team }) => team) };
    return {
      gameId,
      tick,
      match: display,
      racks: board.samplePinRows(match.teams[0], match.teams[0].time, board.pinRows.map(() => ({x: 0, vx: 0}))),
      auto,
      tickets,
      angle,
      spinning: !!settle,
      sounds: this.sounds,
      message: this.message,
    };
  }
}
