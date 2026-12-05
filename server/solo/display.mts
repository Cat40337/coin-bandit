import type { DisplayPacket, Frame } from "../../games/src/solo/protocol.ts";
import type { Piece, Team } from "../../games/src/core/model.ts";

const pixel = (n: number) => Math.round(n * 16) / 16;

export class DisplayStream {
  private ids = new WeakMap<object, number>();
  private nextId = 1;
  private previous = new Map<number, string>();

  private id(object: object) {
    let id = this.ids.get(object);
    if (id === undefined) this.ids.set(object, (id = this.nextId++));
    return id;
  }

  packet(frame: Frame, full = false): DisplayPacket {
    const team = frame.match.teams[0];
    const next = new Map<number, string>();
    const changed: DisplayPacket["changed"] = [];
    for (const piece of team.pieces) {
      const viewId = this.id(piece);
      const pose: Piece = { ...piece, viewId, x: pixel(piece.x), y: pixel(piece.y), air: pixel(piece.air),
        quiet: undefined, vx: piece.rain ? pixel(piece.vx) : 0, vy: 0, vz: piece.rain ? pixel(piece.vz) : 0 };
      const signature = JSON.stringify(pose);
      next.set(viewId, signature);
      if (full || signature !== this.previous.get(viewId)) changed.push(pose);
    }
    // A joining tab gets its own keyframe without changing other tabs' baseline.
    if (!full || !this.previous.size) this.previous = next;
    const visible: Team = { ...team, pieces: [],
      towers: team.towers.map(t => ({ ...t, viewId: this.id(t) })),
      discharged: team.discharged?.map(p => ({ ...p, viewId: this.id(p) })) };
    return { frame: { ...frame, match: { ...frame.match, teams: [visible] } }, order: [...next.keys()], changed };
  }
}
