import { seeded } from "../core/random";
import makeTeamMatch from "../core/match";
import type { CardKind } from "../core/model";
import bed from "../arena/bed";
import towers from "../arena/towers";

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const spout = { x: (aim: number) => 40 + aim * 4.2, y: 116, air: 32 };
const sim = {
  ...bed.engine,
  launchCoin(aim: number) {
    return Object.assign(bed.engine.piece(spout.x(aim), spout.y, true), {
      air: spout.air,
      vz: -8,
      vy: 43,
      flight: true,
      injected: true,
      tilt: 0.82,
      omega: 0,
      fallX: 0,
      fallY: 1,
    });
  },
  step: bed.step,
  raiseTower: towers.raiseTower,
};
function openingBed() {
  const random = seeded(621);
  return bed.createPieces().filter((p) => {
    if (p.kind !== "coin") return p.kind === "ruby";
    // The late-game snapshot has an open rear shelf and banks of coins near the payout lip.
    const density = p.upper ? 0.23 : 0.28 + 0.5 * clamp((p.y - 280) / 130, 0, 1);
    return random() < density;
  });
}
export const arena = makeTeamMatch(sim, openingBed);
export function snapshot(useSnapshotCards = true) {
  const match = arena.create(["heavy", "split"]);
  arena.start(match);
  match.elapsed = arena.duration - 48;
  for (const [idx, t] of match.teams.entries()) {
    t.score = [1430, 1280, 1490][idx];
    t.time = idx * 0.61;
    t.events = [];
    t.seed = 801 + idx;
    t.towers = [
      towers.make([170, 216, 168][idx], [369, 350, 355][idx], 16, "field"),
      towers.newLift([3, 6, 9][idx]),
    ];
    for (const p of t.pieces) if (p.upper) p.y += bed.engine.extension(t.time);
    bed.prepare(t);
    for (const [seat, p] of t.players.entries()) {
      p.wallet = !idx && !seat ? 38 : 34 + seat * 4;
      p.aim = seat ? 68 : 32;
      p.target = p.aim;
      p.cardAt = match.elapsed + 9 + seat * 8 + idx * 3;
      p.throwAt = match.elapsed + 1 + idx * 0.51 + seat * 0.85;
      p.thinkAt = match.elapsed + 1 + idx;
      p.hand[1].used = true;
    }
  }
  // A reproducible first snapshot. The passing routine above is the original match routine.
  // Select the incoming card from the upstream pair; outgoing pairs stay legal (two different cards per seat).
  const cards: CardKind[][][] = [
    [
      ["heavy", "split"],
      ["gate", "heavy"],
    ],
    [
      ["gate", "heavy"],
      ["split", "gate"],
    ],
    [
      ["heavy", "gate"],
      ["split", "heavy"],
    ],
  ];
  if (!useSnapshotCards) return match;
  for (const [ti, team] of match.teams.entries())
    for (const [si, p] of team.players.entries()) {
      p.hand.forEach((c, ci) => {
        c.kind = cards[ti][si][ci];
        c.used = ti === 0 ? ci === 1 : ti === 1 ? si === 0 && ci === 0 : ci === 1;
      });
    }
  return match;
}
