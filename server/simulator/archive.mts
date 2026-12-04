import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { trialView, type BatchInfo, type RunParams } from "../../games/src/simulator/model.ts";
import type { LegacyRecord, Plan, TrialResult } from "../../games/scripts/balance/records.ts";

export const root = fileURLToPath(new URL("../../", import.meta.url));
export const data = join(root, "data/solo");
export const batches = join(data, "batches");
export const validId = /^[a-z0-9][a-z0-9_-]{0,79}$/i;
const rowFile = /^seed-(\d+)-aim-(\d+)\.json$/;
const oldIds = ["2026-12-03-before", "2026-12-03-after"];
const names: Record<string, string> = {
  "2026-12-04-holdout": "12 月 4 日 · 调整后复测", "2026-12-04-baseline": "12 月 4 日 · 调整前对照",
  "2026-12-03-before": "12 月 3 日 · 初测调整前", "2026-12-03-after": "12 月 3 日 · 初测调整后",
};
export const readJSON = async (path: string) => JSON.parse(await readFile(path, "utf8"));
export async function optionalJSON(path: string) {
  try { return await readJSON(path); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; return null; }
}
export async function batchIds() {
  return [...(await readdir(batches, { withFileTypes: true })).filter(d => d.isDirectory() && validId.test(d.name)).map(d => d.name), ...oldIds].sort().reverse();
}
interface Source { plan: Plan; files: string[]; early?: string; params?: RunParams }
async function source(id: string): Promise<Source> {
  if (oldIds.includes(id)) {
    const variant = id.split("-").at(-1);
    const m = await readJSON(join(data, "2026-12-03/manifest.json"));
    return { plan: { engine: m.variants[variant].originalBundleSHA256, ruleset: variant === "before" ? "solo-original-towers1000-v1" : "2026-12-03-after",
      firstSeed: Math.min(...m.seeds), lastSeed: Math.max(...m.seeds), aims: m.aims, seconds: m.seconds },
      files: Array(m.variants[variant].rows).fill(variant + ".jsonl"), early: variant };
  }
  const dir = join(batches, id);
  const params: RunParams = await optionalJSON(join(dir, "request.json"));
  const manifest: Plan = await optionalJSON(join(dir, "manifest.json"));
  if (!params && !manifest) throw Object.assign(Error("找不到这组模拟"), { code: "ENOENT" });
  const plan = manifest ?? { engine: "", ruleset: params.engine, firstSeed: params.seed, lastSeed: params.seed + params.count - 1, aims: params.aims, seconds: params.seconds };
  return { plan, params, files: (await readdir(dir)).filter(f => rowFile.test(f)) };
}
export async function readBatch(id: string, withRows: boolean, active: string, failure?: string) {
  const s = await source(id);
  const { plan } = s, total = (plan.lastSeed - plan.firstSeed + 1) * plan.aims.length;
  const completed = s.files.length;
  const stamp = /^run-(\d{4})(\d{2})(\d{2})t(\d{2})(\d{2})(\d{2})(\d{3})z-/.exec(id);
  const created = stamp && new Date(stamp.slice(1,4).join("-") + "T" + stamp.slice(4,7).join(":") + "." + stamp[7] + "Z");
  const name = names[id] ?? (created && s.params ? created.toLocaleString("zh-CN", { hour12: false }) + " · 种子 " + s.params.seed : id);
  const info: BatchInfo = { id, name, plan, completed, total,
    status: completed === total ? "complete" : failure ? "failed" : active === id ? "running" : "partial",
    resumable: Boolean(s.params) && completed < total && active !== id, error: failure };
  if (!withRows) return info;
  let rows;
  if (s.early) {
    const relative = "/data/solo/2026-12-03/" + s.early + ".jsonl";
    const lines = await readFile(join(root, relative), "utf8");
    rows = lines.trim().split(/\r?\n/).map(line => {
      const record: LegacyRecord = JSON.parse(line);
      return trialView({ schema: 1, source: "simulation", engine: plan.engine, ruleset: plan.ruleset, seed: record.seed,
        aim: record.aim, seconds: record.seconds, record }, plan, relative);
    });
  } else {
    rows = await Promise.all(s.files.map(async file => {
      const row: TrialResult = await readJSON(join(batches, id, file));
      if (file !== 'seed-' + row.seed + '-aim-' + row.aim + '.json') throw Error("局记录和文件名不符");
      return trialView(row, plan, "/data/solo/batches/" + id + "/" + file);
    }));
  }
  return { ...info, rows: rows.sort((a, b) => a.seed - b.seed || a.aim - b.aim) };
}
