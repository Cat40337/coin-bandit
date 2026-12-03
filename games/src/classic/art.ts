import { seeded as random } from "../core/random";
import { element } from "./elements";

export default function createArt(signal: AbortSignal) {
  const palette: Record<string, string | null> = {
    ".": null,
    k: "#191326",
    d: "#40374d",
    a: "#77758b",
    s: "#b1b3c3",
    c: "#ebe3db",
    w: "#fff3dc",
    p: "#ee8eaa",
    g: "#ffc651",
  };
  const raccoon = [
    "....kkk..............kkk....",
    "...kaask............ksaak...",
    "...kapssk..........ksspak...",
    "...kapdaskk.kk..kkkasdpak...",
    "...kaddasssassasssssaddak...",
    "....kassaaaassaaaaasssak....",
    "....kasssaassssaasssssak....",
    "...kassssaassssaasssssask...",
    "..kasscccassaaassacccsssak..",
    ".kassccwwwassssawwwcccsssak.",
    "..ksscddddcassaacddddcsssk..",
    ".ksscdkkkkdccaccdkkkkdcsssk.",
    "kasscdkwkkkdcccdkkkwkdcsssak",
    ".kascdkkkkdccwccdkkkkdcsak..",
    "..ksccdddccwwwwccdddccsk....",
    ".ksccwwccwwwkkwwwccwwccsk...",
    "..kccwwwwwwkkkkwwwwwwcck....",
    "...kkccwwwwwkkwwwwwcckk.....",
    ".....kkccwwwwwwwwcckk.......",
    ".......kkccwwwwcckk.........",
    ".........kkkkkkkk...........",
  ];
  const icons: Record<string, string> = {
    stats: '<path d="M3 19h18M5 16v-5h3v5m3 0V5h3v11m3 0V8h3v8"/>',
    chest: '<path d="M3 11V8l3-4h12l3 4v11H3v-8Zm0 0h18M8 4v7m8-7v7m-6 0v4h4v-4"/>',
    control: '<path d="M4 16h16v4H4zM10 16V9m-3-4 2-2h3l2 2v2l-2 2H9L7 7zM15 13h3"/>',
    heavy: '<ellipse cx="12" cy="13" rx="8" ry="3"/><path d="M4 13v4c0 4 16 4 16 0v-4M12 2v6m-3-3 3 3 3-3"/>',
    split:
      '<path d="M12 3v4c0 5-6 3-6 8m6-8c0 5 6 3 6 8m-15-3 3 3 3-3m6 0 3 3 3-3"/><ellipse cx="6" cy="20" rx="4" ry="1.5"/><ellipse cx="18" cy="20" rx="4" ry="1.5"/>',
    gate: '<path d="M3 5h18M5 5v15m14-15v15M4 17h16M12 7v7m-3-3 3 3 3-3"/>',
    sound: '<path d="M3 10h4l5-5v14l-5-5H3zM16 8c2 2 2 6 0 8m3-11c4 4 4 10 0 14"/>',
    mute: '<path d="M3 10h4l5-5v14l-5-5H3zM16 9l5 6m0-6-5 6"/>',
    help: '<path d="M7 3h10l4 4v10l-4 4H7l-4-4V7zM9 8l1-1h4l1 1v2l-3 3v1m0 2v1"/>',
    left: '<path d="m14 5-7 7 7 7"/>',
    right: '<path d="m10 5 7 7-7 7"/>',
    keyboard: '<path d="M2 6h20v13H2zM5 10h2m2 0h2m2 0h2m2 0h2M6 14h2m2 0h8"/>',
  };
  function icon(el: Element, name: string) {
    el.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">' +
      icons[name] +
      "</svg>";
  }
  function rect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }
  function poly(ctx: CanvasRenderingContext2D, points: number[][], color: string) {
    ctx.fillStyle = color;
    ctx.beginPath();
    points.forEach(([x, y], i: number) =>
      i ? ctx.lineTo(Math.round(x), Math.round(y)) : ctx.moveTo(Math.round(x), Math.round(y)),
    );
    ctx.closePath();
    ctx.fill();
  }
  function ellipse(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    rx: number,
    ry: number,
    color: string,
  ) {
    ctx.fillStyle = color;
    for (let j = -ry; j <= ry; j++) {
      const dx = Math.max(1, Math.round(rx * Math.sqrt(Math.max(0, 1 - (j / (ry + 0.4)) ** 2))));
      ctx.fillRect(Math.round(x) - dx, Math.round(y) + j, 2 * dx + 1, 1);
    }
  }
  function star(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string) {
    poly(
      ctx,
      [
        [x, y - s],
        [x + s * 0.25, y - s * 0.25],
        [x + s, y],
        [x + s * 0.25, y + s * 0.25],
        [x, y + s],
        [x - s * 0.25, y + s * 0.25],
        [x - s, y],
        [x - s * 0.25, y - s * 0.25],
      ],
      color,
    );
  }
  function newCanvas(w: number, h: number) {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    return canvas;
  }
  function makeCoin(tone: number) {
    const c = newCanvas(33, 24),
      g = c.getContext("2d"),
      x = 16,
      y = 9;
    const colors = tone
      ? ["#863b1c", "#d67d29", "#ffc352", "#ffdc75", "#fff3a1"]
      : ["#93451d", "#e3982f", "#ffcb51", "#ffe17c", "#fff6a5"];
    ellipse(g, x, y + 4, 14, 7, "#432235");
    ellipse(g, x, y + 3, 14, 7, colors[0]);
    ellipse(g, x, y + 2, 14, 7, colors[1]);
    for (let i = -10; i <= 10; i += 4) {
      const edge = 5 + Math.round(2 * (1 - (i / 11) ** 2));
      rect(g, x + i, y + edge, 1, 3, colors[0]);
    }
    ellipse(g, x, y, 14, 7, colors[3]);
    ellipse(g, x, y, 12, 6, colors[1]);
    ellipse(g, x, y - 1, 11, 5, colors[2]);
    rect(g, x - 8, y - 4, 8, 1, colors[4]);
    rect(g, x - 12, y - 2, 2, 2, colors[4]);
    rect(g, x + 4, y + 4, 4, 1, colors[3]);
    poly(
      g,
      [
        [x - 5, y],
        [x, y - 3],
        [x + 5, y],
        [x, y + 3],
      ],
      colors[1],
    );
    poly(
      g,
      [
        [x - 3, y - 1],
        [x, y - 3],
        [x + 3, y - 1],
        [x, y + 1],
      ],
      colors[4],
    );
    return c;
  }
  const gemColors = {
    jade: ["#0b504c", "#168f80", "#26d9a5", "#8bffcd", "#d2ffdf"],
    ruby: ["#6c203c", "#bb294d", "#f74c71", "#ff9d9b", "#ffe0b9"],
    crystal: ["#472274", "#7844b1", "#ac6df4", "#e1a4ff", "#ffe1ff"],
  };
  function makeGem(kind: "jade" | "ruby" | "crystal") {
    const c = newCanvas(30, 30),
      g = c.getContext("2d"),
      p = gemColors[kind];
    if (kind === "crystal") {
      poly(
        g,
        [
          [10, 11],
          [18, 2],
          [23, 7],
          [24, 19],
          [16, 28],
          [9, 23],
        ],
        p[0],
      );
      poly(
        g,
        [
          [11, 11],
          [18, 3],
          [21, 7],
          [20, 18],
          [15, 25],
          [11, 22],
        ],
        p[2],
      );
      poly(
        g,
        [
          [18, 3],
          [18, 12],
          [14, 21],
          [11, 22],
          [11, 11],
        ],
        p[3],
      );
      poly(
        g,
        [
          [18, 12],
          [21, 7],
          [22, 18],
          [16, 25],
        ],
        p[1],
      );
      rect(g, 15, 8, 2, 5, p[4]);
      poly(
        g,
        [
          [3, 17],
          [6, 12],
          [10, 15],
          [13, 26],
          [8, 26],
        ],
        p[1],
      );
      poly(
        g,
        [
          [4, 17],
          [6, 13],
          [9, 16],
          [10, 22],
        ],
        p[3],
      );
    } else {
      const pts =
        kind === "jade"
          ? [
              [8, 5],
              [20, 4],
              [26, 10],
              [24, 21],
              [16, 27],
              [6, 23],
              [3, 15],
            ]
          : [
              [8, 7],
              [21, 7],
              [28, 14],
              [16, 27],
              [3, 14],
            ];
      poly(g, pts, p[0]);
      if (kind === "jade") {
        poly(
          g,
          [
            [9, 6],
            [19, 5],
            [24, 10],
            [20, 20],
            [15, 25],
            [7, 22],
            [5, 15],
          ],
          p[2],
        );
        poly(
          g,
          [
            [9, 6],
            [19, 5],
            [15, 10],
            [8, 12],
            [5, 15],
          ],
          p[4],
        );
        poly(
          g,
          [
            [8, 12],
            [15, 10],
            [19, 13],
            [17, 19],
            [11, 20],
            [7, 17],
          ],
          p[3],
        );
        poly(
          g,
          [
            [19, 13],
            [24, 10],
            [22, 20],
            [15, 25],
            [17, 19],
          ],
          p[1],
        );
      } else {
        poly(
          g,
          [
            [8, 8],
            [20, 8],
            [26, 14],
            [15, 24],
            [5, 14],
          ],
          p[2],
        );
        poly(
          g,
          [
            [8, 8],
            [12, 8],
            [9, 14],
            [5, 14],
          ],
          p[4],
        );
        poly(
          g,
          [
            [12, 8],
            [18, 8],
            [21, 14],
            [9, 14],
          ],
          p[3],
        );
        poly(
          g,
          [
            [21, 14],
            [26, 14],
            [15, 24],
          ],
          p[1],
        );
        poly(
          g,
          [
            [9, 14],
            [21, 14],
            [15, 24],
          ],
          p[2],
        );
        rect(g, 11, 10, 5, 2, p[4]);
      }
    }
    return c;
  }
  const coins = [makeCoin(0), makeCoin(1)],
    sprites: Record<string, HTMLCanvasElement> = {};
  for (const type of Object.keys(gemColors) as (keyof typeof gemColors)[]) sprites[type] = makeGem(type);
  sprites.coin = newCanvas(22, 22);
  {
    const g = sprites.coin.getContext("2d");
    ellipse(g, 11, 11, 9, 9, "#9d551e");
    ellipse(g, 10, 10, 8, 9, "#ffe083");
    ellipse(g, 10, 10, 6, 7, "#d98b29");
    ellipse(g, 10, 10, 5, 6, "#ffc749");
    rect(g, 9, 6, 2, 8, "#fff1a0");
    rect(g, 5, 5, 3, 2, "#fff4bc");
  }
  sprites.star = newCanvas(22, 22);
  {
    const g = sprites.star.getContext("2d");
    poly(
      g,
      [
        [11, 1],
        [14, 7],
        [21, 8],
        [16, 13],
        [18, 21],
        [11, 17],
        [4, 21],
        [5, 13],
        [1, 8],
        [8, 7],
      ],
      "#e6a849",
    );
    poly(
      g,
      [
        [11, 2],
        [13, 8],
        [19, 9],
        [15, 12],
        [16, 17],
        [11, 15],
        [6, 18],
        [7, 12],
        [3, 9],
        [9, 8],
      ],
      "#ffe79a",
    );
  }
  const glyph: Record<string, string> = {
    A: "01110 10001 10001 11111 10001 10001 10001",
    B: "11110 10001 10001 11110 10001 10001 11110",
    C: "01111 10000 10000 10000 10000 10000 01111",
    D: "11110 10001 10001 10001 10001 10001 11110",
    E: "11111 10000 10000 11110 10000 10000 11111",
    I: "111 010 010 010 010 010 111",
    N: "10001 11001 11001 10101 10011 10011 10001",
    O: "01110 10001 10001 10001 10001 10001 01110",
    P: "11110 10001 10001 11110 10000 10000 10000",
    R: "11110 10001 10001 11110 10100 10010 10001",
    T: "11111 00100 00100 00100 00100 00100 00100",
    U: "10001 10001 10001 10001 10001 10001 01110",
    Y: "10001 10001 01010 00100 00100 00100 00100",
  };
  function word(canvas: HTMLCanvasElement, txt: string, color: string) {
    const letters = [...txt].map((c) => glyph[c]?.split(" ") || ["00"]);
    canvas.width = letters.reduce((n, l) => n + l[0].length + 2, 0) - 2;
    canvas.height = 7;
    const g = canvas.getContext("2d");
    let x = 0;
    for (const rows of letters) {
      rows.forEach((row, y: number) =>
        [...row].forEach((v, i) => {
          if (v === "1") rect(g, x + i, y, 1, 1, color);
        }),
      );
      x += rows[0].length + 2;
    }
  }
  function city() {
    const c = element("skyline"),
      w = Math.ceil(innerWidth / 2.4),
      h = Math.ceil(innerHeight / 2.4);
    c.width = w;
    c.height = h;
    const g = c.getContext("2d"),
      rnd = random(176);
    for (let i = 0; i < (w * h) / 300; i++) {
      const x = rnd() * w,
        y = rnd() * h;
      rect(g, x, y, 1, 1, rnd() > 0.6 ? "#463450" : "#2f263f");
      if (i % 29 === 0) {
        rect(g, x - 1, y, 3, 1, "#3f304e");
        rect(g, x, y - 1, 1, 3, "#3f304e");
      }
    }
    for (let layer = 0; layer < 2; layer++) {
      let x = -5;
      while (x < w) {
        const bw = 8 + Math.floor(rnd() * 17),
          bh = 5 + Math.floor(rnd() * (layer ? 19 : 33));
        rect(g, x, h - bh, bw, bh, layer ? "#151020" : "#1c1627");
        if (rnd() > 0.5) rect(g, x + 3, h - bh - 3, bw - 6, 3, layer ? "#151020" : "#1c1627");
        if (rnd() > 0.79) rect(g, x + bw * 0.6, h - bh - 9, 1, 10, "#231a2f");
        for (let j = x + 3; j < x + bw - 2; j += 4)
          for (let k = h - bh + 4; k < h; k += 5) {
            if (rnd() > 0.73) rect(g, j, k, 1, 2, layer ? "#312235" : "#382a40");
          }
        x += bw + Math.floor(rnd() * 3);
      }
    }
  }
  document.querySelectorAll<HTMLElement>("[data-icon]").forEach((el) => icon(el, el.dataset.icon));
  document
    .querySelectorAll<HTMLCanvasElement>("[data-word]")
    .forEach((el) => word(el, el.dataset.word, el.dataset.color));
  document.querySelectorAll<HTMLCanvasElement>("[data-sprite]").forEach((el) => {
    const s = sprites[el.dataset.sprite];
    el.width = s.width;
    el.height = s.height;
    el.getContext("2d").drawImage(s, 0, 0);
  });
  const face = document.querySelector<HTMLCanvasElement>(".raccoon"),
    fg = face.getContext("2d");
  raccoon.forEach((row, y) =>
    [...row].forEach((v, x) => {
      if (palette[v]) rect(fg, x + 2, y + 3, 1, 1, palette[v]);
    }),
  );
  city();
  let resizeTimer: ReturnType<typeof setTimeout>;
  window.addEventListener(
    "resize",
    () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(city, 120);
    },
    { signal },
  );
  signal.addEventListener("abort", () => clearTimeout(resizeTimer), { once: true });
  return { coins, sprites, icon, poly, rect, ellipse, star, newCanvas, random };
}
