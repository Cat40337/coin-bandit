import type { Plan, TrialResult } from "../../scripts/balance/records";
import { outcome } from "../../scripts/balance/records";

export interface Reading { seconds: number; wallet: number; drops: number; score: number }
export interface TrialView {
  seed: number; aim: number; dryAt: number | null; readings: Reading[];
  returned: number; raw: string;
  awards?: { slots: number[]; prizes: number[]; towers: number };
}
export interface RunParams { engine: "current" | "2026-12-03-before"; seed: number; count: number; aims: number[]; seconds: number }
export interface BatchInfo {
  id: string; name: string; plan: Plan; completed: number; total: number;
  status: "running" | "complete" | "partial" | "failed"; error?: string; resumable: boolean;
}
export interface Batch extends BatchInfo { rows: TrialView[] }

export function trialView(row: TrialResult, plan: Plan, raw: string): TrialView {
  const { seed, aim, dryAt } = outcome(row, plan);
  const obs = row.observations;
  const readings = obs ? [obs.start, ...obs.samples.filter(s => s.seconds < obs.end.seconds - 0.00001), obs.end]
    : [{ seconds: 0, wallet: 100, drops: 0, score: 0 }, ...row.record.marks.map(m => ({ seconds: m[0], drops: m[1], wallet: m[2], score: m[4] }))];
  const end = readings.at(-1);
  return { seed, aim, dryAt, readings: readings.map(r => ({ ...r, seconds: Math.round(r.seconds) })),
    returned: end.wallet - readings[0].wallet + end.drops - readings[0].drops, raw,
    awards: obs ? { slots: obs.slotHits, prizes: obs.wheelPayouts, towers: obs.towerOrders } : undefined };
}

export function percentile(values: number[], p: number) {
  if (!values.length) return null;
  return [...values].sort((a, b) => a - b)[Math.ceil(p * values.length) - 1];
}
export function summarize(rows: TrialView[]) {
  const end = rows.map(row => row.readings.at(-1).wallet);
  return { positive: end.filter(n => n > 0).length, dry: percentile(rows.map(r => r.dryAt ?? Infinity), .5),
    p90: percentile(end, .9) };
}
export function pairedRows(left: Batch, right: Batch) {
  if (!left || !right || left.plan.seconds !== right.plan.seconds) return [];
  const keyed = new Map(right.rows.map(r => [r.seed + "/" + r.aim, r]));
  return left.rows.flatMap(r => {
    const match = keyed.get(r.seed + "/" + r.aim);
    return match ? [{ left: r, right: match }] : [];
  });
}
export function timeLabel(seconds: number) {
  if (seconds === null || !Number.isFinite(seconds)) return "观察期内未达到";
  const n = Math.round(seconds);
  return Math.floor(n / 60) + "分" + String(n % 60).padStart(2, "0") + "秒";
}
