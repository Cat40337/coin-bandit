import type { Flight, Point } from "../core/model";

type Peg = Point & { r: number };
type RowPose = { x: number; vx: number };
type Hit = {
  at: number;
  nx: number;
  ny: number;
  depth: number;
  wall: boolean;
  vx: number;
  row: number;
  peg?: Peg;
};
export interface PinMaterial { rebound: number; softRebound: number; friction: number }
export interface PinImpact {
  row: number; column: number; coinId: number; fraction: number;
  x: number; y: number; pegX: number; pegY: number; pegVx: number; nx: number; ny: number;
  incoming: number[]; outgoing: number[]; normalImpulse: number; tangentImpulse: number;
  restitution: number; friction: number;
}
export interface PinControl {
  material(row: number, column: number): PinMaterial;
  impact(hit: PinImpact): void;
  slot(coinId: number, slot: number, score: number, x: number, y: number): void;
}
const skin = 0.0001;

/** Sweep the coin rim relative to the moving racks. Matter supplies the free endpoint
 * and the coin/coin impulse. Only the remaining time travels at the reflected velocity. */
export function sweepBoard(
  f: Flight,
  startX: number,
  startY: number,
  dt: number,
  radius: number,
  rows: Peg[][],
  poses: RowPose[],
  edges: number[],
  finY: number,
  finRadius: number,
  contact?: (fraction: number, x: number, y: number) => void,
  control?: PinControl,
  substep = 0, steps = 1,
) {
  let dx = f.x - startX,
    dy = f.y - startY,
    x = startX,
    y = startY,
    remaining = dt;
  if (f.pinHit && (f.pinHit.age += dt) > 0.14) f.pinHit = null;

  for (let count = 0; count < 8 && remaining > 0; count++) {
    let hit: Hit | undefined;
    function consider(
      at: number,
      nx: number,
      ny: number,
      depth: number,
      wall = false,
      vx = 0,
      row = -1,
      peg?: Peg,
    ) {
      if (at >= 0 && at <= 1 && (!hit || at < hit.at || (at === hit.at && depth > hit.depth)))
        hit = { at, nx, ny, depth, wall, vx, row, peg };
    }
    function circle(cx: number, cy: number, reach: number, vx: number, row: number, peg?: Peg) {
      const sx = x - cx,
        sy = y - cy,
        rx = dx - vx * remaining;
      if (Math.min(sx, sx + rx) > reach || Math.max(sx, sx + rx) < -reach) return;
      const c = sx * sx + sy * sy - reach * reach;
      const dot = sx * rx + sy * dy;
      let at = 0;
      if (c >= 0) {
        if (dot >= 0) return;
        const a = rx * rx + dy * dy,
          disc = dot * dot - a * c;
        if (disc < 0) return;
        at = c / (-dot + Math.sqrt(disc));
        if (at > 1) return;
      }
      const px = sx + rx * at,
        py = sy + dy * at,
        distance = Math.hypot(px, py);
      // The upper hemisphere caps the vertical guide. Its stem supplies the side contact below.
      if (!peg && py > 0) return;
      consider(
        at,
        distance ? px / distance : 0,
        distance ? py / distance : -1,
        Math.max(0, reach - distance),
        false,
        vx,
        row,
        peg,
      );
    }

    const left = edges[0] + radius,
      right = edges[edges.length - 1] - radius;
    if (x < left) consider(0, 1, 0, left - x, true);
    else if (x + dx < left) consider((left - x) / dx, 1, 0, 0, true);
    if (x > right) consider(0, -1, 0, x - right, true);
    else if (x + dx > right) consider((right - x) / dx, -1, 0, 0, true);

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i],
        reach = radius + row[0].r;
      if (row[0].y < Math.min(y, y + dy) - reach || row[0].y > Math.max(y, y + dy) + reach) continue;
      const rack = poses[i],
        offset = rack.x + rack.vx * (dt - remaining);
      for (const peg of row) circle(peg.x + offset, peg.y, reach, rack.vx, i, peg);
    }
    const reach = finRadius + radius;
    if (Math.max(y, y + dy) >= finY - reach) {
      for (let i = 1; i < edges.length - 1; i++) {
        const cx = edges[i];
        circle(cx, finY, reach, 0, -1);
        const side = x < cx ? -1 : 1,
          gap = Math.abs(x - cx) - reach;
        if (gap < 0 && y >= finY) consider(0, side, 0, -gap);
        else if (gap >= 0 && dx * side < 0) {
          const at = -gap / (dx * side);
          if (y + dy * at >= finY) consider(at, side, 0, 0);
        }
      }
    }
    if (!hit) {
      x += dx;
      y += dy;
      break;
    }
    const { at, nx, ny, depth, vx, wall, peg, row } = hit;
    x += dx * at + nx * (depth + skin);
    y += dy * at + ny * (depth + skin);
    remaining *= 1 - at;
    const approach = (f.vx - vx) * nx + f.vy * ny;
    if (approach < 0) {
      const column = control && peg ? rows[row].indexOf(peg) : -1;
      const material = column >= 0 ? control.material(row, column) : undefined;
      const incoming = material && [f.vx, f.vy, f.spin];
      const restitution = wall ? .55 : approach < -32 ? material?.rebound ?? .42 : material?.softRebound ?? .06;
      const coefficient = wall ? 0 : material?.friction ?? .18;
      const impulse = -approach * (1 + restitution);
      const slip = -ny * (f.vx - vx) + nx * f.vy - f.spin * radius;
      const friction = Math.max(-coefficient * impulse, Math.min(coefficient * impulse, -slip / 3));
      f.vx += nx * impulse - ny * friction;
      f.vy += ny * impulse + nx * friction;
      const spinChange = -(2 * friction) / radius;
      f.spin += spinChange;
      f.angle += spinChange * remaining;
      if (material) control.impact({
        row, column, coinId: f.coinId, fraction: (substep + 1 - remaining / dt) / steps, x, y,
        pegX: peg.x + poses[row].x + vx * (dt - remaining), pegY: peg.y, pegVx: vx, nx, ny,
        incoming, outgoing: [f.vx, f.vy, f.spin], normalImpulse: impulse, tangentImpulse: friction,
        restitution, friction: coefficient,
      });
      if (peg && approach < -32)
        f.pinHit = {
          x: x - nx * radius,
          y: peg.y,
          row,
          baseX: peg.x,
          nx,
          ny,
          age: remaining,
          speed: -approach,
        };
    }
    contact?.(1 - remaining / dt, x, y);
    dx = f.vx * remaining;
    dy = f.vy * remaining;
  }
  f.x = x;
  f.y = y;
}
