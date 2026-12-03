import type { Piece, Team, Tower } from "./model";

// The bore ends on the moving piston. Below deck height its occupants are
// isolated from tray contacts until the piston delivers them back to the tray.
export function stepLiftWell(
  team: Team,
  lift: Tower | undefined,
  piston: number,
  clearance: number,
  depth: number,
  thickness: number,
  dt: number,
) {
  if (!lift) return;
  const recessed = team.pieces.filter(
    (p) =>
      p.wellZ !== undefined ||
      (piston < 0 &&
        lift.lid >= 0.98 &&
        !p.upper &&
        !p.tower &&
        p.vz <= 0 &&
        p.air + (p.vz - 960 * dt) * dt <= 0 &&
        Math.hypot(p.x - lift.x, (p.y - lift.y) / depth) <= clearance),
  );
  if (!recessed.length) return;
  recessed.sort((a, b) => (a.wellZ ?? a.air) - (b.wellZ ?? b.air));
  const inside = new Set<Piece>();
  let floor = piston;
  for (const p of recessed) {
    const z = p.wellZ ?? p.air;
    p.vz -= 960 * dt;
    const next = Math.max(floor, z + p.vz * dt);
    if (next === floor) p.vz = 0;
    const x = p.x - lift.x + p.vx * dt,
      d = (p.y - lift.y + p.vy * dt) / depth;
    const distance = Math.hypot(x, d);
    const keep = distance > clearance ? clearance / distance : 1;
    if (keep < 1 || next === floor) p.vx = p.vy = 0;
    p.x = lift.x + x * keep;
    p.y = lift.y + d * keep * depth;
    floor = next + p.stack * thickness;
    if (piston >= 0) {
      delete p.wellZ;
      p.air = Math.max(0, next);
    } else {
      p.wellZ = next;
      p.air = 0;
      inside.add(p);
    }
  }
  if (inside.size) {
    team.pieces = team.pieces.filter((p) => !inside.has(p));
    return () => {
      for (const p of inside) team.pieces.push(p);
    };
  }
}
