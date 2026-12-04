import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { basename, extname, join, sep } from "node:path";
import type { RunParams } from "../../games/src/simulator/model.ts";
import { batchIds, batches, data, optionalJSON, readBatch, readJSON, root, validId } from "./archive.mts";

function reject(status: number, message: string): never { throw Object.assign(Error(message), { status }); }
function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}
function parameters(v: RunParams) {
  const int = (n: number, max: number, min = 1) => Number.isSafeInteger(n) && n >= min && n <= max;
  if (!v || !["current", "2026-12-03-before"].includes(v.engine) || !int(v.seed, 1e6, 0) || !int(v.count, 100) ||
    v.seed + v.count - 1 > 1e6 || !int(v.seconds, 3600) || !Array.isArray(v.aims) || !v.aims.length ||
    v.aims.length > 10 || !v.aims.every(a => int(a, 100, 0))) reject(400, "请检查种子、落点和观察时长");
  return { engine: v.engine, seed: v.seed, count: v.count, seconds: v.seconds, aims: [...new Set(v.aims)].sort((a, b) => a - b) };
}
async function requestParams(req: IncomingMessage) {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 4096) reject(413, "参数过长");
  }
  let input: RunParams;
  try { input = JSON.parse(body); } catch { reject(400, "参数格式有误"); }
  return parameters(input);
}

export async function startSimulator(build: { path: string; contents: Uint8Array }[]) {
  const assets = new Map(build.map(f => ["/" + basename(f.path), f.contents]));
  assets.set("/", await readFile(join(root, "games/src/simulator/index.html")));
  assets.set("/coin.webp", await readFile(join(root, "games/assets/brass-token.webp")));
  const types: Record<string, string> = { "": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".webp": "image/webp",
    ".json": "application/json", ".jsonl": "application/x-ndjson", ".gz": "application/gzip", ".md": "text/plain; charset=utf-8" };
  const failures = new Map<string, string>();
  let active = "", child: ChildProcess;
  async function run(id: string, params: RunParams, resume: boolean) {
    if (active) reject(409, "另一组模拟正在运行，请等它完成后再开始");
    active = id;
    try {
      const dir = join(batches, id);
      if (!resume) {
        await mkdir(dir);
        await writeFile(join(dir, "request.json"), JSON.stringify(params, null, 2) + "\n", { flag: "wx" });
      }
      const manifest = resume ? await optionalJSON(join(dir, "manifest.json")) : null;
      const engine = params.engine === "current" && manifest ? manifest.engine : params.engine;
      failures.delete(id);
      child = spawn(process.execPath, ["--import", "tsx", "scripts/balance/run.ts", "--batch", id, "--engine", engine,
        "--seeds", params.seed + "-" + (params.seed + params.count - 1), "--aims", params.aims.join(","), "--seconds", String(params.seconds),
        "--jobs", "2"], { cwd: join(root, "games"), stdio: ["ignore", "ignore", "pipe"] });
      let stderr = "";
      child.stderr.on("data", chunk => { stderr = (stderr + chunk).slice(-2000); });
      child.once("error", e => { failures.set(id, e.message); });
      child.once("close", code => {
        if (code !== 0 && !failures.has(id)) failures.set(id, stderr.trim() || "计算已中断，可继续未完成的局");
        active = "";
        child = undefined;
      });
    } catch (e) { active = ""; throw e; }
  }
  const port = Number(process.env.COIN_SIM_PORT ?? 4175);
  const server = createServer(async (req, res) => {
    try {
      if (!["127.0.0.1:" + port, "localhost:" + port].includes(req.headers.host)) reject(403, "请从本机打开模拟器");
      const base = "http://" + req.headers.host;
      const path = new URL(req.url, base).pathname;
      if (req.method === "POST") {
        if (req.headers.origin && req.headers.origin !== base || req.headers["content-type"]?.split(";")[0] !== "application/json") reject(403, "请从本机页面运行模拟");
        if (path === "/api/runs") {
          const params = await requestParams(req);
          const id = "run-" + new Date().toISOString().replace(/[-:.]/g, "").toLowerCase() + "-" + randomUUID().slice(0, 6);
          await run(id, params, false);
          return json(res, 202, { id });
        }
        const resume = /^\/api\/runs\/([a-z0-9_-]+)\/resume$/i.exec(path);
        if (resume && validId.test(resume[1])) {
          const id = resume[1], info = await readBatch(id, false, active);
          if (!info.resumable) reject(409, "这组模拟无需续跑");
          await run(id, parameters(await readJSON(join(batches, id, "request.json"))), true);
          return json(res, 202, { id });
        }
      }
      if (req.method !== "GET") reject(405, "不支持此请求");
      if (path === "/api/batches") {
        const ids = await batchIds();
        // A request can arrive between making a new directory and publishing its request file.
        const all = await Promise.all(ids.map(async id => {
          try { return await readBatch(id, false, active, failures.get(id)); }
          catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; return null; }
        }));
        return json(res, 200, all.filter(Boolean));
      }
      if (path.startsWith("/api/batches/")) {
        const id = path.slice("/api/batches/".length);
        if (!validId.test(id)) reject(400, "无效的批次名");
        return json(res, 200, await readBatch(id, true, active, failures.get(id)));
      }
      if (path.startsWith("/data/solo/")) {
        const file = await realpath(join(data, decodeURIComponent(path.slice("/data/solo/".length))));
        if (!file.startsWith(data + sep) || !types[extname(file)]) reject(404, "没有这个数据文件");
        res.setHeader("Content-Type", types[extname(file)]);
        return res.end(await readFile(file));
      }
      if (!assets.has(path)) reject(404, "没有这个页面");
      res.setHeader("Content-Type", types[extname(path)]);
      res.end(assets.get(path));
    } catch (e) {
      const err = e as Error & { status?: number; code?: string };
      json(res, err.status || (err.code === "ENOENT" ? 404 : 500), { error: err.message });
    }
  });
  server.listen(port, "127.0.0.1", () => console.log("单人转盘模拟器  http://127.0.0.1:" + port));
  for (const signal of ["SIGTERM", "SIGINT"] as const) process.once(signal, () => {
    child?.kill("SIGTERM");
    server.close();
    server.closeAllConnections();
  });
}
