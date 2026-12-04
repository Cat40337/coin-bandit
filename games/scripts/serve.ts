import { createServer } from "node:http";
import { watch } from "node:fs";
import { readFile, realpath } from "node:fs/promises";
import { basename, extname, resolve, sep } from "node:path";
import { isIPv4 } from "node:net";
import { parseArgs } from "node:util";
import { buildGames, gamePages, games } from "./build";
const { values } = parseArgs({
  options: { bind: { type: "string", default: "127.0.0.1" }, port: { type: "string", default: "4173" } },
});
const host = values.bind,
  port = Number(values.port);
if (!isIPv4(host) || !/^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host))
  throw Error("请选择本机或局域网 IPv4 地址");
const entries = new Map(gamePages.map(({ path }) => [basename(path), path]));
const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".png": "image/png",
};
await buildGames();
const assets = await realpath(resolve(games, "assets"));
const server = createServer(async (req, res) => {
  try {
    if (req.method !== "HEAD" && req.method !== "GET") {
      res.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }
    const path = decodeURIComponent(new URL(req.url, "http://localhost").pathname.slice(1)) || "index.html";
    if (path === "solo") {
      const url = new URL("/solo", "http://" + req.headers.host);
      url.port = "4174";
      res.writeHead(302, { Location: url.href }).end();
      return;
    }
    let file = entries.get(path);
    if (!file && path.startsWith("assets/")) {
      const target = await realpath(resolve(games, path));
      if (target.startsWith(assets + sep) && extname(target) in types) file = target;
    }
    if (!file) throw Error();
    const data = await readFile(file);
    res.writeHead(200, {
      "Content-Type": types[extname(file)],
      "Content-Length": data.length,
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(req.method === "HEAD" ? undefined : data);
  } catch {
    res.writeHead(404).end();
  }
});
server.listen(port, host, () => {
  const address = server.address();
  if (address && typeof address === "object") console.log(`游戏地址 http://${host}:${address.port}/`);
});
let timer: ReturnType<typeof setTimeout>,
  building = false,
  pending = false;
async function rebuild() {
  if (building) {
    pending = true;
    return;
  }
  building = true;
  try {
    await buildGames();
    console.log("已重新构建，刷新页面即可。");
  } catch (error) {
    console.error(error);
  } finally {
    building = false;
    if (pending) {
      pending = false;
      void rebuild();
    }
  }
}
function changed() {
  clearTimeout(timer);
  timer = setTimeout(rebuild, 120);
}
for (const folder of ["src", "assets"]) watch(resolve(games, folder), { recursive: true }, changed);
