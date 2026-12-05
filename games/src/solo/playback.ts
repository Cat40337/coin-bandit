import type { Piece, Team } from "../core/model";
import type { DisplayPacket, Frame } from "./protocol";

export class DisplayReader {
  private pieces = new Map<number, Piece>();

  read({ frame, order, changed }: DisplayPacket) {
    for (const piece of changed) this.pieces.set(piece.viewId, piece);
    const visible = new Map<number, Piece>();
    for (const id of order) {
      const piece = this.pieces.get(id);
      if (!piece) throw Error("缺少机台画面基准帧");
      visible.set(id, piece);
    }
    this.pieces = visible;
    frame.match.teams[0].pieces = [...visible.values()];
    return frame;
  }
}

type Scene = { team: Team; racks: Frame["racks"] };
const scene = (frame: Frame): Scene => ({ team: frame.match.teams[0], racks: frame.racks });

// Only the draw calls see these interpolated poses. Inputs and the HUD use the latest server state.
function transition(from: Frame, to: Frame) {
  const moves: ((fraction: number) => void)[] = [];
  function blend<T extends object>(a: T, b: T | undefined, keys: (keyof T)[]) {
    if (!b || a === b) return a;
    const pose = { ...a };
    for (const key of keys) {
      const start = a[key], end = b[key];
      if (typeof start === "number" && typeof end === "number" && start !== end) {
        const distance = end - start;
        moves.push(u => { pose[key] = (start + distance * u) as T[keyof T]; });
      }
    }
    return pose;
  }
  function objects<T extends object>(a: T[], b: T[], id: keyof T, keys: (keyof T)[], phase?: keyof T) {
    const targets = new Map(b.map(item => [item[id], item]));
    return a.map(item => {
      const next = item[id] === undefined ? undefined : targets.get(item[id]);
      // The build and rise clocks have different origins.
      return phase && next && item[phase] !== next[phase] ? item : blend(item, next, keys);
    });
  }
  const a = from.match.teams[0], b = to.match.teams[0];
  const team = blend({ ...a }, b, ["time", "gateBlend", "pinEpoch"]);
  const flights = objects(a.flights, b.flights, "coinId", ["x", "y", "angle", "age"]);
  // A straight line between packet endpoints can cut through a pin. Visit each actual impact.
  for (const flight of flights) {
    const turns = to.turns?.filter(hit => hit.coinId === flight.coinId && hit.tick > from.tick && hit.tick < to.tick);
    if (!turns?.length) continue;
    const end = b.flights.find(f => f.coinId === flight.coinId);
    if (!end) continue;
    const path = [{ tick: from.tick, x: flight.x, y: flight.y }, ...turns, { tick: to.tick, x: end.x, y: end.y }];
    moves.push(u => {
      const tick = from.tick + u * (to.tick - from.tick);
      let i = 1;
      while (i < path.length - 1 && path[i].tick <= tick) i++;
      const start = path[i - 1], next = path[i];
      const fraction = (tick - start.tick) / (next.tick - start.tick);
      flight.x = start.x + (next.x - start.x) * fraction;
      flight.y = start.y + (next.y - start.y) * fraction;
    });
  }
  Object.assign(team, {
    pieces: objects(a.pieces, b.pieces, "viewId", ["x", "y", "air", "tilt", "bearingZ", "buried", "driveAngle"]),
    flights,
    discharged: objects(a.discharged ?? [], b.discharged ?? [], "viewId", ["x", "y", "z", "age"]),
    towers: objects(a.towers, b.towers, "viewId", ["x", "y", "progress", "tipping", "pitch", "offset", "lid"], "phase"),
  });
  const view = { team, racks: from.racks.map((rack, i) => blend(rack, to.racks[i], ["x", "vx"])) };
  return (u: number) => {
    for (const move of moves) move(u);
    return view;
  };
}

export class BoardPlayback {
  private frames: Frame[] = [];
  private position = 0;
  private lastDraw = 0;
  private received = 0;
  private between?: ReturnType<typeof transition>;

  clear() {
    this.frames = [];
    this.between = undefined;
  }
  push(frame: Frame, now: number) {
    let last = this.frames.at(-1);
    if (last && (frame.gameId !== last.gameId || frame.tick < last.tick || frame.tick - last.tick > 15 || now - this.received > 250)) {
      this.clear();
      last = undefined;
    }
    if (!last) {
      this.position = frame.tick - 5;
      this.lastDraw = now;
    } else if (last.tick === frame.tick) {
      if (!frame.turns?.length) frame.turns = last.turns;
      this.frames.pop();
      this.between = undefined;
    }
    this.received = now;
    this.frames.push(frame);
    if (this.frames.length > 8) {
      this.frames.shift();
      this.between = undefined;
    }
  }
  sample(now: number): Scene | undefined {
    if (!this.frames.length) return;
    const latest = this.frames.at(-1);
    // A five-tick buffer absorbs packet jitter. Stop at the newest committed tick on a stall.
    const speed = Math.max(.9, Math.min(1.1, 1 + (latest.tick - 5 - this.position) * .015));
    this.position = Math.min(latest.tick, this.position + Math.max(0, now - this.lastDraw) * .06 * speed);
    this.lastDraw = now;
    while (this.frames.length > 1 && this.frames[1].tick <= this.position) {
      this.frames.shift();
      this.between = undefined;
    }
    const [a, b] = this.frames;
    if (!b || this.position <= a.tick) return scene(a);
    this.between ??= transition(a, b);
    return this.between((this.position - a.tick) / (b.tick - a.tick));
  }
}
