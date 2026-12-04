import { build } from "esbuild";
import { readFile, writeFile, rename } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";

export const games = fileURLToPath(new URL("../", import.meta.url));
const modes = {
  arena: {
    title: "浣熊推币机 · 三队金币雨对战",
    theme: "#21101e",
    pages: [
      { path: resolve(games, "index.html"), portable: false },
      { path: resolve(games, "浣熊推币机.html"), portable: true },
    ],
  },
  classic: {
    title: "浣熊推币机 · Bandit Arcade",
    theme: "#142323",
    pages: [{ path: resolve(games, "classic.html"), portable: false }],
  },
  solo: {
    title: "浣熊推币机 · 单人转盘版",
    theme: "#21101e",
    pages: [{ path: resolve(games, "浣熊推币机-单人转盘.html"), portable: true }],
  },
  prototype: {
    title: "中空币塔对战原型",
    theme: "#0b1011",
    pages: [{ path: resolve(games, "中空币塔对战原型.html"), portable: true }],
  },
};
type Mode = keyof typeof modes;
export const gamePages = Object.values(modes).flatMap(({ pages }) => pages);

function embedArt(text: string) {
  const cache = new Map<string, string>();
  return text.replace(/assets\/[\w./-]+\.(webp|jpg|png)\b/g, (path, ext) => {
    if (!cache.has(path))
      cache.set(
        path,
        `data:image/${ext === "jpg" ? "jpeg" : ext};base64,${readFileSync(resolve(games, path)).toString("base64")}`,
      );
    return cache.get(path);
  });
}
async function output(path: string, contents: string) {
  const temp = path + "." + process.pid + ".tmp";
  await writeFile(temp, contents);
  await rename(temp, path);
}
async function bundle(mode: Mode) {
  const { pages, title, theme } = modes[mode];
  const source = resolve(games, "src", mode);
  const [compiled, style, marqueeStyle, wheelStyle] = await Promise.all([
    build({
      entryPoints: [resolve(source, "entry.tsx")],
      bundle: true,
      minify: true,
      write: false,
      format: "iife",
      platform: "browser",
      loader: { ".wav": "binary" },
      target: "es2022",
      define: { "process.env.NODE_ENV": '"production"' },
      legalComments: "inline",
      charset: "utf8",
    }),
    readFile(resolve(games, "src", mode === "solo" ? "arena" : mode, "style.css"), "utf8"),
    readFile(resolve(games, "src/platform/tower-marquee.css"), "utf8"),
    mode === "solo" ? readFile(resolve(source, "style.css"), "utf8") : "",
  ]);
  const script = compiled.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
  const html = (portable: boolean) => {
    const attrs =
      mode === "classic" ? ' class="enamel-console" data-skin="photo"' : portable ? " data-portable" : "";
    const document = `<!doctype html>
<html lang="zh-CN"${attrs}><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="${theme}"><title>${title}</title>
<style>#root{display:contents}${style}
${marqueeStyle}${wheelStyle}</style>
</head><body><div id="root"></div><script>${script}</script></body></html>`;
    return portable ? embedArt(document) : document;
  };
  await Promise.all(pages.map(({ path, portable }) => output(path, html(portable))));
}
export async function buildGames() {
  await Promise.all((Object.keys(modes) as Mode[]).map(bundle));
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv[2] === "--solo") await bundle("solo");
  else await buildGames();
}
