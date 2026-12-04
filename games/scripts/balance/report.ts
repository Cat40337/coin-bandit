import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { Observations } from "../../src/solo/observations";

import { outcome, type Plan, type Outcome } from "./records";

const root = fileURLToPath(new URL("../../../data/solo/batches/", import.meta.url));
const { values } = parseArgs({ options: {
  batch: { type: "string" }, compare: { type: "string" }, play: { type: "string" },
} });

async function readBatch(name: string) {
  if (!name || !/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(name)) throw Error("Specify --batch NAME or --play FILE");
  const path = join(root, name);
  const plan: Plan = JSON.parse(await readFile(join(path, "manifest.json"), "utf8"));
  const rows: Outcome[] = [];
  for (const file of await readdir(path)) {
    if (!/^seed-\d+-aim-\d+\.json$/.test(file)) continue;
    const row = JSON.parse(await readFile(join(path, file), "utf8"));
    if (file !== "seed-" + row.seed + "-aim-" + row.aim + ".json") throw Error("Unexpected record in " + file);
    rows.push(outcome(row, plan));
  }
  return { plan, rows };
}
function interval(hits: number, n: number) {
  const z = 1.96, p = hits / n, scale = 1 + z * z / n;
  const center = (p + z * z / (2 * n)) / scale;
  const radius = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / scale;
  return [center - radius, center + radius].map(x => Math.round(x * 100) + "%").join("～");
}
function describe(rows: Outcome[], horizon: number) {
  const times = rows.map(r => r.dryAt ?? Infinity).sort((a, b) => a - b);
  const median = times[Math.ceil(times.length / 2) - 1];
  const wallets = rows.map(r => r.finalWallet).sort((a, b) => a - b);
  const growth = horizon > 300 ? rows.filter(r => r.finalWallet > r.walletAt5).length : null;
  return { 局数: rows.length, 首次断币中位秒: Number.isFinite(median) ? Math.round(median) : "超过观察期",
    前五分钟断币局数: horizon >= 300 ? times.filter(t => t <= 300 + 1e-7).length : null,
    观察期内断币局数: times.filter(Number.isFinite).length,
    期末有币局数: wallets.filter(n => n > 0).length, 后段余额增长局数: growth,
    期末余额P50: wallets[Math.ceil(rows.length * 0.5) - 1],
    期末余额P90: wallets[Math.ceil(rows.length * 0.9) - 1] };
}
async function reportBatch(name: string) {
  const { plan, rows } = await readBatch(name);
  const planned = (plan.lastSeed - plan.firstSeed + 1) * plan.aims.length;
  console.log(name, "已完成", rows.length + "/" + planned, "局，观察", plan.seconds, "秒");
  if (!rows.length) return { rows, plan };
  console.table(plan.aims.flatMap(aim => {
    const group = rows.filter(r => r.aim === aim);
    if (!group.length) return [];
    const stats = describe(group, plan.seconds);
    return [{ 落点: aim, ...stats, 期末有币率Wilson95: interval(stats.期末有币局数, group.length) }];
  }));
  console.log("合计", JSON.stringify(describe(rows, plan.seconds)));
  return { rows, plan };
}
async function reportPlay(path: string) {
  const bySegment = new Map<string, { gameId: string; observations: Observations }>();
  for (const line of (await readFile(path, "utf8")).split(/\r?\n/).filter(Boolean)) {
    const row = JSON.parse(line);
    if (row.source !== "local-play" || row.schema !== 1 || !row.gameId || !row.segmentId || !row.observations)
      throw Error("Expected a solo local-play export");
    const previous = bySegment.get(row.segmentId);
    if (!previous || previous.observations.end.seconds <= row.observations.end.seconds) bySegment.set(row.segmentId, row);
  }
  const segments = [...bySegment.values()];
  console.log("游戏局数", new Set(segments.map(s => s.gameId)).size, "观察段数", segments.length);
  console.table(segments.map(({ gameId, observations: o }) => ({
    对局: gameId, 起始秒: Math.round(o.start.seconds), 截止秒: Math.round(o.end.seconds),
    投币: o.end.drops - o.start.drops, 自动投币: o.autoDrops, 回钱包: o.returned,
    截止余额: o.end.wallet, 本段首次断币秒: o.firstDry30At === null ? "未观察到" : Math.round(o.firstDry30At),
  })));
}

if (values.play) {
  if (values.batch || values.compare) throw Error("Use --play or --batch");
  await reportPlay(values.play);
} else {
  const current = await reportBatch(values.batch);
  if (values.compare) {
    const other = await reportBatch(values.compare);
    if (current.plan.seconds !== other.plan.seconds) throw Error("Paired comparisons require equal observation times");
    const index = new Map(other.rows.map(r => [r.seed + "/" + r.aim, r]));
    let pairs = 0, gained = 0, lost = 0;
    for (const r of current.rows) {
      const baseline = index.get(r.seed + "/" + r.aim);
      if (!baseline) continue;
      pairs++;
      if (r.finalWallet > 0 && !baseline.finalWallet) gained++;
      if (!r.finalWallet && baseline.finalWallet > 0) lost++;
    }
    console.log("相同种子及落点配对", pairs, "期末由零变有币", gained, "由有币变零", lost);
  }
}
