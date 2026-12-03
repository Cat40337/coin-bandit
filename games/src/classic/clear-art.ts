import type createArt from "./art";
export default function createClearArt(Art: ReturnType<typeof createArt>) {
  // Sprites are drawn once at high resolution and shared by the field and the controls.
  function sprite(w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void) {
    const canvas = Art.newCanvas(w * 4, h * 4);
    const g = canvas.getContext("2d");
    g.scale(4, 4);
    paint(g);
    return canvas;
  }
  function gradient(
    g: CanvasRenderingContext2D,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    stops: [number, string][],
  ) {
    const fill = g.createLinearGradient(x1, y1, x2, y2);
    stops.forEach(([at, color]) => fill.addColorStop(at, color));
    return fill;
  }
  function oval(
    g: CanvasRenderingContext2D,
    x: number,
    y: number,
    rx: number,
    ry: number,
    fill: string | CanvasGradient,
  ) {
    g.beginPath();
    g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    g.fillStyle = fill;
    g.fill();
  }
  function shape(g: CanvasRenderingContext2D, points: number[][], fill: string | CanvasGradient) {
    g.beginPath();
    points.forEach(([x, y], i: number) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.fillStyle = fill;
    g.fill();
  }
  const rimDepth = 5.8,
    coinWidth = 30,
    capHeight = 16;
  const stackArt = [new Map<number, HTMLCanvasElement>(), new Map<number, HTMLCanvasElement>()];
  function makeStack(tone: number, count: number) {
    return sprite(coinWidth, Math.ceil(capHeight + count * rimDepth + 2), (g: CanvasRenderingContext2D) => {
      const side = gradient(g, 2, 0, 28, 0, [
        [0, "#624021"],
        [0.16, "#bc862e"],
        [0.33, "#f5c768"],
        [0.47, "#cb9340"],
        [0.78, "#8f5925"],
        [1, "#513719"],
      ]);
      // Each curved wall has a bright upper bevel and a dark contact seam.
      for (let layer = count - 1; layer >= 0; layer--) {
        const x = 15 + (layer % 2) * 0.65,
          y = 8 + layer * rimDepth;
        g.beginPath();
        g.ellipse(x, y, 12.7, 6.6, 0, Math.PI, 2 * Math.PI);
        g.lineTo(x + 12.7, y + rimDepth);
        g.ellipse(x, y + rimDepth, 12.7, 6.6, 0, 0, Math.PI);
        g.closePath();
        g.fillStyle = side;
        g.fill();
        for (let a = 0.16; a < Math.PI; a += 0.25) {
          const dx = x + 12.2 * Math.cos(a),
            dy = y + 6.6 * Math.sin(a);
          g.fillStyle = "#63421d9c";
          g.fillRect(dx, dy + 1.4, 0.65, rimDepth - 2.6);
        }
        for (const [offset, color, weight] of [
          [0.4, "#ffe594", 1],
          [rimDepth - 0.35, "#55381d", 1.35],
        ] as const) {
          g.beginPath();
          g.ellipse(x, y + offset, 12.7, 6.6, 0, 0, Math.PI);
          g.strokeStyle = color;
          g.lineWidth = weight;
          g.stroke();
        }
      }
      oval(
        g,
        15,
        8,
        12.8,
        6.65,
        gradient(g, 6, 4, 21, 13, [
          [0, "#fffbce"],
          [0.44, "#ffe493"],
          [1, "#bb7e2e"],
        ]),
      );
      oval(
        g,
        15,
        8,
        10.85,
        5.45,
        gradient(g, 6, 4, 24, 11, [
          [0, tone ? "#f0bd58" : "#f9d27a"],
          [0.33, "#fff0aa"],
          [0.59, "#e1a447"],
          [1, "#f6cb70"],
        ]),
      );
      shape(
        g,
        [
          [15, 4.9],
          [16.5, 7.1],
          [19.9, 8],
          [16.5, 9.2],
          [15, 11.3],
          [13.4, 9.2],
          [10.1, 8],
          [13.4, 7.1],
        ],
        "#af742d",
      );
      shape(
        g,
        [
          [15, 4.9],
          [15, 8],
          [10.1, 8],
          [13.4, 7.1],
        ],
        "#fff9d6",
      );
    });
  }
  function drawCoinStack(
    g: CanvasRenderingContext2D,
    tone: number,
    count: number,
    x: number,
    baseY: number,
    scale: number,
    tilt: number,
  ) {
    const variants = stackArt[tone];
    if (!variants.has(count)) variants.set(count, makeStack(tone, count));
    const height = (capHeight + 2) * tilt + count * rimDepth;
    g.drawImage(
      variants.get(count),
      x - (coinWidth * scale) / 2,
      baseY + (8 * tilt - height) * scale,
      coinWidth * scale,
      height * scale,
    );
  }
  const sprites: Record<string, HTMLCanvasElement> = {
    coin: sprite(28, 28, (g: CanvasRenderingContext2D) => {
      oval(g, 14.6, 14.5, 11.3, 12, "#ad6b23");
      oval(g, 13.6, 13.4, 11, 11.6, "#fff0a6");
      oval(
        g,
        13.6,
        13.4,
        9.2,
        9.9,
        gradient(g, 6, 5, 21, 23, [
          [0, "#fff3ae"],
          [0.52, "#ffd165"],
          [1, "#dda13d"],
        ]),
      );
      shape(
        g,
        [
          [14, 6.8],
          [15.7, 11.7],
          [20, 13.1],
          [15.6, 15],
          [13.4, 20],
          [11.9, 15],
          [7.4, 13.4],
          [12, 11.8],
        ],
        "#af7428",
      );
    }),
    star: sprite(28, 28, (g: CanvasRenderingContext2D) => {
      const points = Array.from({ length: 10 }, (_, i) => {
        const a = (i / 5 - 0.5) * Math.PI,
          r = i % 2 ? 5.5 : 12;
        return [14 + r * Math.cos(a), 14 + r * Math.sin(a)];
      });
      shape(g, points, "#dc9b31");
    }),
  };
  function jewel(kind: "jade" | "ruby" | "crystal", colors: string[]) {
    return sprite(32, 32, (g: CanvasRenderingContext2D) => {
      const outlines: Record<typeof kind, [number, number][]> = {
        jade: [
          [5, 8],
          [18, 3],
          [27, 8],
          [28, 19],
          [20, 28],
          [8, 27],
          [3, 18],
        ],
        ruby: [
          [3, 12],
          [8, 6],
          [22, 5],
          [29, 12],
          [16, 28],
        ],
        crystal: [
          [9, 11],
          [21, 2],
          [26, 9],
          [24, 21],
          [14, 30],
          [7, 23],
        ],
      };
      const pts = outlines[kind];
      // A small raised table catches the overhead strip light; the surrounding facets slope away.
      const center = kind === "ruby" ? [15, 10] : [14, 12];
      const table = pts.map(([x, y]) => [
        center[0] + (x - center[0]) * 0.47,
        center[1] + (y - center[1]) * 0.39,
      ]);
      pts.forEach((point, i: number) => {
        const next = (i + 1) % pts.length;
        const facet = gradient(g, table[i][0], table[i][1], point[0], point[1], [
          [0, colors[i % colors.length]],
          [1, colors[next % colors.length]],
        ]);
        shape(g, [point, pts[next], table[next], table[i]], facet);
      });
      shape(
        g,
        table,
        gradient(g, 10, 7, 18, 16, [
          [0, "#fff5de"],
          [0.25, colors[0]],
          [1, colors[1]],
        ]),
      );
      g.beginPath();
      g.moveTo(...pts[0]);
      g.lineTo(...pts[1]);
      g.lineTo(...pts[2]);
      g.strokeStyle = "#fff4debd";
      g.lineWidth = 0.8;
      g.stroke();
    });
  }
  sprites.jade = jewel("jade", ["#baffeb", "#59e7c5", "#17b798", "#006b63", "#118c75", "#26bfa5", "#78f4d0"]);
  sprites.ruby = jewel("ruby", ["#ffcfc9", "#ff9390", "#fc535f", "#aa2a48", "#cf385d"]);
  sprites.crystal = jewel("crystal", ["#efdaff", "#cfadff", "#ae7def", "#704bb5", "#a36fe8", "#dcbbff"]);

  return { drawCoinStack, sprites };
}
