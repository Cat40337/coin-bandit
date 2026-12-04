import type { Observations } from "../../src/solo/observations";
import type { Trial } from "./worker";

export interface LegacyRecord extends Trial {
  marks: number[][];
  firstDry30: number | null;
}
export interface TrialResult extends Trial {
  schema: number;
  source: string;
  engine: string;
  ruleset: string;
  observations?: Observations;
  record?: LegacyRecord;
}
export interface Plan {
  engine: string;
  ruleset: string;
  seconds: number;
  firstSeed: number;
  lastSeed: number;
  aims: number[];
}

export function outcome(row: TrialResult, plan: Plan) {
  function check(ok: boolean) {
    if (!ok) throw Error("Invalid trial for seed " + row.seed + ", aim " + row.aim);
  }
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-5;
  const count = (n: number) => Number.isSafeInteger(n) && n >= 0;
  check(row.schema === 1 && row.source === "simulation" && row.engine === plan.engine && row.ruleset === plan.ruleset);
  check(count(row.seed) && row.seed >= plan.firstSeed && row.seed <= plan.lastSeed && plan.aims.includes(row.aim));
  check(row.seconds === plan.seconds && Boolean(row.observations) !== Boolean(row.record));

  let finalWallet: number, dryAt: number | null, walletAt5: number | null;
  if (row.observations) {
    const { start, end, samples, returned, firstDry30At, paidByAim } = row.observations;
    check(near(end.seconds, plan.seconds) && start.seconds === 0 && count(end.wallet) && count(returned));
    check(end.wallet === start.wallet + returned - (end.drops - start.drops));
    check(paidByAim.every(count) && paidByAim.reduce((sum, n) => sum + n, 0) === end.drops - start.drops);
    check(samples.length === Math.floor(plan.seconds / 60) &&
      samples.every((s, i) => near(s.seconds, (i + 1) * 60) && count(s.wallet)));
    finalWallet = end.wallet;
    dryAt = firstDry30At;
    walletAt5 = samples[4]?.wallet ?? null;
  } else {
    const { marks, firstDry30, seed, aim, seconds } = row.record;
    check(seed === row.seed && aim === row.aim && seconds === plan.seconds);
    check(marks.length === Math.ceil(seconds / 60) && marks.every((m, i) =>
      m.length === 10 && m[0] === Math.min((i + 1) * 60, seconds) &&
      count(m[2]) && m[2] === 100 - m[1] + m[7] + 5 * m[8]));
    finalWallet = marks.at(-1)[2];
    dryAt = firstDry30;
    walletAt5 = seconds >= 300 ? marks[4][2] : null;
  }
  check(dryAt === null || (Number.isFinite(dryAt) && dryAt >= 30 - 1e-5 && dryAt <= plan.seconds + 1e-5));
  return { aim: row.aim, seed: row.seed, dryAt, finalWallet, walletAt5 };
}
export type Outcome = ReturnType<typeof outcome>;
