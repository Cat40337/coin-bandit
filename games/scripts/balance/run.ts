import { build } from "esbuild";
import { createHash, randomUUID } from "node:crypto";
import { link, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { Worker } from "node:worker_threads";
import { gzipSync, gunzipSync } from "node:zlib";
import { soloRuleset } from "../../src/solo/observations";
import type { Observations } from "../../src/solo/observations";
import type { Trial } from "./worker";
import { outcome, type LegacyRecord } from "./records";

const games = fileURLToPath(new URL("../../", import.meta.url));
const { values } = parseArgs({ options: {
  engine: { type: "string", default: "current" }, batch: { type: "string" }, seeds: { type: "string", default: "4-13" },
  aims: { type: "string", default: "0,20,50,80,100" }, seconds: { type: "string", default: "600" },
  jobs: { type: "string", default: String(Math.min(4, availableParallelism())) },
} });
function integer(value: string, min: number, max: number) {
  const n = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(n) || n < min || n > max) throw Error("Invalid integer: " + value);
  return n;
}
if (!values.batch || !/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(values.batch))
  throw Error("Use --batch NAME [--seeds 4-13 --aims 0,20,50,80,100 --seconds 600 --jobs 4]");
const range = values.seeds.split("-");
if (range.length > 2) throw Error("Use a seed or inclusive seed range");
const first = integer(range[0], 0, 1000000), last = integer(range.at(-1), first, 1000000);
const aims = [...new Set(values.aims.split(",").map(a => integer(a, 0, 100)))].sort((a, b) => a - b);
const seconds = integer(values.seconds, 1, 86400), jobs = integer(values.jobs, 1, 64);
const root = join(games, "../data/solo"), dir = join(root, "batches", values.batch);
const legacy = values.engine === "2026-12-03-before";
const pinned = /^[a-f0-9]{64}$/.test(values.engine);
if (!legacy && !pinned && values.engine !== "current") throw Error("Unknown engine: " + values.engine);
const bundle = legacy
  ? gunzipSync(await readFile(join(root, "2026-12-03/before.cjs.gz"))).toString()
  : pinned ? gunzipSync(await readFile(join(root, "engines", values.engine + ".cjs.gz"))).toString()
  : (await build({ absWorkingDir: games, entryPoints: ["scripts/balance/worker.ts"],
      bundle: true, platform: "node", format: "cjs", write: false })).outputFiles[0].text;
const engine = createHash("sha256").update(bundle).digest("hex");
if (pinned && engine !== values.engine) throw Error("Engine checksum mismatch");
const metadata = join(root, "engines", engine + ".json");
const ruleset: string = pinned ? JSON.parse(await readFile(metadata, "utf8")).ruleset
  : legacy ? "solo-original-towers1000-v1" : soloRuleset;
await mkdir(dir, { recursive: true });
await mkdir(join(root, "engines"), { recursive: true });

// Publish complete files without replacing a row produced by another process.
async function publish(path: string, bytes: Buffer | string) {
  const temp = path + "." + randomUUID() + ".tmp";
  await writeFile(temp, bytes, { flag: "wx" });
  try { await link(temp, path); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
  finally { await unlink(temp); }
}
if (!legacy) {
  await publish(join(root, "engines", engine + ".cjs.gz"), gzipSync(bundle));
  await publish(metadata, JSON.stringify({ engine, ruleset }, null, 2) + "\n");
} else {
  const old = JSON.parse(await readFile(join(root, "2026-12-03/manifest.json"), "utf8"));
  if (engine !== old.variants.before.originalBundleSHA256) throw Error("Archived baseline checksum mismatch");
}
const manifest = { schema: 1, source: "simulation", ruleset, engine, node: process.version,
  strategy: "fixed-aim-auto", tickHz: 60, seconds, firstSeed: first, lastSeed: last, aims };
const manifestPath = join(dir, "manifest.json");
await publish(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
if (JSON.stringify(JSON.parse(await readFile(manifestPath, "utf8"))) !== JSON.stringify(manifest))
  throw Error("This batch has another plan, runtime or engine. Choose a new --batch name.");
const pending: Trial[] = [];
const filename = (t: Trial) => join(dir, "seed-" + t.seed + "-aim-" + t.aim + ".json");
for (let seed = first; seed <= last; seed++) for (const aim of aims) {
  const t = { seed, aim, seconds };
  try {
    const row = JSON.parse(await readFile(filename(t), "utf8"));
    if (row.seed !== seed || row.aim !== aim) throw Error("Unexpected record in " + filename(t));
    outcome(row, manifest);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    pending.push(t);
  }
}
const total = (last - first + 1) * aims.length;
console.log(values.batch, "completed", total - pending.length, "/", total);
async function runArchived(trial: Trial) {
  const args = [trial.aim, trial.seconds, trial.seed].map(String);
  const worker = new Worker(bundle, { eval: true, argv: args, stdout: true, env: { ...process.env, SHORT: "0" } });
  let output = "";
  worker.stdout.setEncoding("utf8").on("data", chunk => { output += chunk; });
  await new Promise<void>((resolve, reject) => {
    worker.once("error", reject);
    worker.once("exit", code => code === 0 ? resolve() : reject(Error("Archived worker exited: " + code)));
  });
  const record: LegacyRecord = JSON.parse(output);
  if (record.seed !== trial.seed || record.aim !== trial.aim || record.marks.at(-1)[0] !== seconds)
    throw Error("Incomplete archived trial");
  return { record };
}

async function runCurrent(trial: Trial) {
  const worker = new Worker(bundle, { eval: true });
  try {
    const observations = await new Promise<Observations>((resolve, reject) => {
      worker.once("message", resolve);
      worker.once("error", reject);
      worker.once("exit", code => reject(Error("Simulation worker exited: " + code)));
      worker.postMessage(trial);
    });
    return { observations };
  } finally { await worker.terminate(); }
}

async function simulateQueue() {
  while (pending.length) {
    const trial = pending.shift();
    const result = legacy ? await runArchived(trial) : await runCurrent(trial);
    const row = { schema: 1, source: "simulation", ruleset, engine, ...trial, ...result };
    outcome(row, manifest);
    await publish(filename(trial), JSON.stringify(row) + "\n");
    console.log("saved seed", trial.seed, "aim", trial.aim);
  }
}
await Promise.all(Array.from({ length: Math.min(jobs, pending.length) }, simulateQueue));
