import Matter from "matter-js";
import type { Piece, Point } from "./model";

/** Matter queries swept XY bounds. The cabinet's narrow phase also checks height,
 * deck, individual stack offsets and the continuous time of contact. */
export class DeckIndex {
  private bodies = new WeakMap<Piece, Matter.Body>();
  private pieces = new WeakMap<Matter.Body, Piece>();
  private active: Matter.Body[] = [];
  constructor(
    private radius: number,
    private depthScale: number,
  ) {}

  rebuild(pieces: Piece[], previous: WeakMap<Piece, Point>) {
    this.active.length = 0;
    for (const p of pieces) {
      let body = this.bodies.get(p);
      if (!body) {
        body = Matter.Bodies.rectangle(p.x, p.y, 2 * this.radius, 2 * this.radius * this.depthScale, {
          isSensor: true,
        });
        this.bodies.set(p, body);
        this.pieces.set(body, p);
      }
      const start = previous.get(p),
        { min, max } = body.bounds;
      min.x = Math.min(start.x, p.x) - this.radius;
      max.x = Math.max(start.x, p.x) + this.radius;
      min.y = Math.min(start.y, p.y) - this.radius * this.depthScale;
      max.y = Math.max(start.y, p.y) + this.radius * this.depthScale;
      this.active.push(body);
    }
  }
  nearby(p: Piece, start: Point, reach: number, out: Piece[]) {
    const bounds = {
      min: { x: Math.min(start.x, p.x) - reach, y: Math.min(start.y, p.y) - reach * this.depthScale },
      max: { x: Math.max(start.x, p.x) + reach, y: Math.max(start.y, p.y) + reach * this.depthScale },
    };
    out.length = 0;
    for (const body of Matter.Query.region(this.active, bounds)) {
      const other = this.pieces.get(body);
      if (other !== p) out.push(other);
    }
  }
}
