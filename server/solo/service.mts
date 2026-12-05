import { createServer, type ServerResponse } from "node:http";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { createGzip, constants } from "node:zlib";
import { Store } from "./store.mts";
import { DisplayStream } from "./display.mts";
import type { Machine } from "./machine.mts";
import type { Command } from "../../games/src/solo/protocol.ts";
import type { PinImpact } from "../../games/src/arena/pin-contacts.ts";

const dir = process.env.COIN_SOLO_DATA ?? fileURLToPath(new URL("../../data/solo/live/", import.meta.url));
mkdirSync(dir, { recursive: true });
const store = new Store(join(dir, "matches.sqlite"));
type Client = { display: boolean; send: (data: string) => void; close: () => void };
type Room = { machine: Machine; display: DisplayStream; clients: Set<Client>; last: number; idle: number };
const rooms = new Map<string, Room>();
function fail(status: number, message: string): never {
  throw Object.assign(Error(message), { status });
}
function roomFor(player: string, create = false) {
  let room = rooms.get(player);
  if (!room) {
    const machine = store.load(player) ?? (create ? store.create(player) : fail(401, "找不到原机台身份"));
    room = { machine, display: new DisplayStream(), clients: new Set(), last: performance.now(), idle: performance.now() };
    rooms.set(player, room);
  }
  room.idle = performance.now();
  return room;
}
function broadcast(room: Room) {
  if (room.clients.size) {
    const frame = room.machine.frame();
    frame.turns = room.machine.rows.filter(row => row.kind === "pin").map(row => {
      const { coinId, fraction, x, y } = row.value as PinImpact;
      return { coinId, tick: row.tick - 1 + fraction, x, y };
    });
    let snapshot: string, delta: string;
    for (const client of room.clients) {
      if (client.display) client.send(delta ??= "data: " + JSON.stringify(room.display.packet(frame)) + "\n\n");
      else client.send(snapshot ??= "data: " + JSON.stringify(frame) + "\n\n");
    }
  }
  room.machine.sounds.length = 0;
  room.machine.message = "";
}
function recover(player: string, room: Room) {
  rooms.delete(player);
  for (const client of room.clients) client.close();
}
setInterval(() => {
  const now = performance.now();
  for (const [player, room] of rooms) {
    if (!room.clients.size) {
      if (now - room.idle > 30000) rooms.delete(player);
      continue;
    }
    const n = Math.min(9, Math.floor(((now - room.last) * 60) / 1000));
    if (!n) continue;
    room.last = Math.max(now - 150, room.last + (n * 1000) / 60);
    try {
      for (let i = 0; i < n; i++) room.machine.step();
      store.transaction(() => store.save(room.machine));
      broadcast(room);
      room.machine.rows.length = 0;
    } catch (e) {
      console.error(e);
      recover(player, room);
    }
  }
}, 60).unref();
function reply(res: ServerResponse, status: number, value: unknown) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(value));
}
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    const cookie = /\bsolo_player=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie ?? "");
    let player = cookie?.[1];
    if (
      req.method === "POST" &&
      (req.headers["content-type"]?.split(";")[0] !== "application/json" ||
        req.headers["sec-fetch-site"] === "cross-site")
    )
      fail(403, "请从机台页面操作");
    if (req.method === "POST" && url.pathname === "/api/solo/open") {
      if (!player) player = randomBytes(32).toString("hex");
      const room = roomFor(player, !cookie);
      if (!cookie)
        res.setHeader(
          "set-cookie",
          "solo_player=" + player + "; Path=/api/solo; HttpOnly; SameSite=Strict; Max-Age=31536000",
        );
      return reply(res, 200, room.machine.frame());
    }
    if (!player) fail(401, "请先打开机台");
    const room = roomFor(player);
    if (req.method === "GET" && url.pathname === "/api/solo/stream") {
      const compressed = /\bgzip\b/.test(req.headers["accept-encoding"] ?? "");
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-store",
        "x-accel-buffering": "no",
        ...(compressed ? { "content-encoding": "gzip" } : {}),
      });
      const zip = compressed ? createGzip({ level: 1, flush: constants.Z_SYNC_FLUSH }) : null;
      if (zip) zip.pipe(res);
      const sink = zip ?? res;
      const client: Client = {
        display: url.searchParams.get("view") === "2",
        send: (s) => {
          if (res.writableLength > 512000 || sink.writableLength > 512000) client.close();
          else sink.write(s);
        },
        close: () => res.destroy(),
      };
      if (!room.clients.size) room.last = performance.now();
      if (client.display && ![...room.clients].some(c => c.display)) room.display = new DisplayStream();
      room.clients.add(client);
      const initial = room.machine.frame();
      client.send("retry: 800\ndata: " + JSON.stringify(client.display ? room.display.packet(initial, true) : initial) + "\n\n");
      res.once("close", () => {
        room.clients.delete(client);
        zip?.destroy();
        room.idle = performance.now();
      });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/solo/history") {
      res.writeHead(200, {
        "content-type": "application/x-ndjson",
        "content-disposition": 'attachment; filename="solo-server.jsonl"',
        "cache-control": "no-store",
      });
      const write = async (row: unknown) => {
        if (res.destroyed) throw Error("下载已关闭");
        if (!res.write(JSON.stringify(row) + "\n")) {
          await new Promise<void>((resolve, reject) => {
            const done = () => {
              res.off("close", closed);
              resolve();
            };
            const closed = () => {
              res.off("drain", done);
              reject(Error("下载已关闭"));
            };
            res.once("drain", done);
            res.once("close", closed);
          });
        }
      };
      // Bound the export at the same instant as the snapshots, even if play continues.
      const until = Number(store.db.prepare("SELECT max(seq) AS seq FROM events").get().seq ?? 0);
      const games = store.db
        .prepare("SELECT id,active,state FROM games WHERE player=? ORDER BY rowid")
        .all(player);
      for (const row of games) {
        const { gameId, tick, match, rules, tickets } = JSON.parse(String(row.state));
        delete match.teams[0].seed;
        await write({ kind: "snapshot", gameId, tick, active: !!row.active, match, rules, tickets });
        let cursor = 0;
        while (cursor < until) {
          const events = store.db
            .prepare(
              "SELECT seq,tick,kind,value FROM events WHERE game=? AND seq>? AND seq<=? ORDER BY seq LIMIT 256",
            )
            .all(row.id, cursor, until);
          if (!events.length) break;
          for (const e of events)
            await write({
              gameId,
              seq: e.seq,
              tick: e.tick,
              kind: e.kind,
              value: JSON.parse(String(e.value)),
            });
          cursor = Number(events.at(-1).seq);
        }
      }
      return res.end();
    }
    if (req.method !== "POST" || url.pathname !== "/api/solo/command") fail(404, "没有这个接口");
    let text = "";
    for await (const chunk of req) {
      text += chunk;
      if (text.length > 1024) fail(413, "操作过长");
    }
    let cmd: Command;
    try {
      cmd = JSON.parse(text);
    } catch {
      fail(400, "操作格式错误");
    }
    if (
      !cmd ||
      !/^[a-zA-Z0-9-]{8,80}$/.test(cmd.id ?? "") ||
      typeof cmd.gameId !== "string" ||
      !["drop", "aim", "autoOn", "autoOff", "restart", "freshStart"].includes(cmd.action) ||
      Object.keys(cmd).some((k) => !["id", "gameId", "action", "aim"].includes(k)) ||
      (cmd.action === "aim" && cmd.aim === undefined) ||
      (cmd.aim !== undefined && (!Number.isFinite(cmd.aim) || cmd.aim < 0 || cmd.aim > 100))
    )
      fail(400, "无效的机台操作");
    // The room may have advanced while the request body was arriving.
    const live = roomFor(player);
    try {
      const result = store.command(player, live.machine, cmd);
      live.machine = result.machine;
      broadcast(live);
      const reset = cmd.action === "restart" || cmd.action === "freshStart";
      return reply(res, 200, { accepted: result.accepted, gameId: live.machine.state.gameId,
        frame: reset ? live.machine.frame() : undefined });
    } catch (e) {
      if (!(e as { status?: number }).status) recover(player, live);
      throw e;
    }
  } catch (e) {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    const status = (e as { status?: number }).status ?? 500;
    if (status === 500) console.error(e);
    reply(res, status, { error: status === 500 ? "机台存储暂时不可用，请重连" : (e as Error).message });
  }
});
server.listen(process.argv[2]);
