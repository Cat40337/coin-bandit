import type { Piece } from "./model";

type Seat = { x: number; d: number };

// Only discs which actually overlap the passenger can exert a normal force.
// Their joint support can contain its centre even when no single face does.
export function rimContact(x: number, d: number, seats: Seat[], radius: number) {
  const contacts = seats.filter((s) => Math.hypot(x - s.x, d - s.d) < 2 * radius - 0.12);
  if (!contacts.length) return;
  let dx = x - contacts[0].x,
    dy = d - contacts[0].d;
  let distance = Math.hypot(dx, dy);
  for (const a of contacts) {
    for (const b of contacts) {
      const sx = b.x - a.x,
        sy = b.d - a.d;
      const along = Math.max(0, Math.min(1, ((x - a.x) * sx + (d - a.d) * sy) / (sx * sx + sy * sy || 1)));
      const rx = x - a.x - along * sx,
        ry = d - a.d - along * sy;
      const gap = Math.hypot(rx, ry);
      if (gap < distance) {
        dx = rx;
        dy = ry;
        distance = gap;
      }
    }
  }
  // For three or more contacts the load can also lie inside their hull.
  const inside =
    contacts.length >= 3 &&
    contacts.every((a) => contacts.some((b) => (a.x - x) * (b.d - d) - (a.d - d) * (b.x - x) > 0));
  const overhang = inside ? 0 : Math.max(0, distance - radius);
  return { dx: distance ? dx / distance : 0, dy: distance ? dy / distance : 0, overhang };
}

export function carryOnRim(
  p: Piece,
  contact: ReturnType<typeof rimContact>,
  vx: number,
  vy: number,
  depth: number,
  radius: number,
  dt: number,
) {
  const rx = vx - p.vx,
    ry = (vy - p.vy) / depth;
  const grip = Math.min(1, (240 * dt) / (Math.hypot(rx, ry) || 1));
  const slip = (960 * dt * contact.overhang) / radius;
  // Once the centre overhangs an edge, gravity rotates/slides the passenger off it.
  p.vx += (contact.overhang ? 0 : rx * grip) + contact.dx * slip;
  p.vy += ((contact.overhang ? 0 : ry * grip) + contact.dy * slip) * depth;
}

export function angularAcceleration(
  height: number,
  radius: number,
  offset: number,
  angle: number,
  omega: number,
) {
  const lever = offset * Math.cos(angle) + 0.5 * height * Math.sin(angle);
  const inertia = height ** 2 / 3 + radius ** 2 * 0.36 + offset ** 2;
  return (960 * lever) / inertia - 2.4 * omega * Math.abs(omega);
}

// Rocking displaces each course relative to the load-bearing footprint. The
// front rim runs out of support first; lower coins keep contact through a larger angle.
export function releaseAngle(height: number, radius: number, along: number, ringRadius: number) {
  const margin = radius + 0.45 * (ringRadius - along);
  return Math.atan2(margin, height + radius * 0.25);
}
