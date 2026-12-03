import type { Flight } from "../core/model";

// Keep this frame's actual turns. Interpolating only its endpoints cuts across the stud on a rebound.
type Sample = { t: number; x: number; y: number };
const paths = new WeakMap<Flight, Sample[]>();
export function beginPath(f: Flight) {
  let path = paths.get(f);
  if (!path) paths.set(f, (path = []));
  path.length = 0;
  path.push({ t: 0, x: f.x, y: f.y });
}
export function recordPosition(f: Flight, t: number, x: number, y: number) {
  paths.get(f)?.push({ t, x, y });
}
export function flightPosition(f: Flight, alpha: number) {
  const path = paths.get(f);
  let x = f.prevX,
    y = f.prevY,
    t = 0;
  if (path) {
    for (const next of path) {
      if (next.t > alpha) {
        const u = (alpha - t) / (next.t - t);
        return { x: x + (next.x - x) * u, y: y + (next.y - y) * u };
      }
      ({ x, y, t } = next);
    }
  }
  const u = t < 1 ? (alpha - t) / (1 - t) : 1;
  return { x: x + (f.x - x) * u, y: y + (f.y - y) * u };
}
