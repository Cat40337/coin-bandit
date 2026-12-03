import tray from "../arena/tray";
import type { Team } from "../core/model";
import bed from "../arena/bed";
import { spout } from "./rules";

function load(src: string) {
  const img = new Image();
  img.src = src;
  return img.decode().then(() => img);
}
const nozzle = load("assets/photo/spout.webp");

export function createRenderer(canvas: HTMLCanvasElement) {
  let metal: HTMLImageElement;
  const lamp = "#f5b143";
  async function loadArt() {
    [metal] = await Promise.all([nozzle, tray.ready]);
  }
  const segments = ["abcedf", "bc", "abdeg", "abcdg", "bcfg", "acdfg", "acdefg", "abc", "abcdefg", "abcdfg"];
  function digits(g: CanvasRenderingContext2D, value: number) {
    const text = String(value),
      sz = Math.min(1, 6 / text.length),
      span = (text.length * 14 - 3) * sz;
    g.save();
    g.translate(250 - span / 2, 35);
    g.scale(sz, sz);
    const sides = {
      a: [1.5, 0, 10, 0],
      b: [11, 1.8, 11, 9],
      c: [11, 12, 11, 19.5],
      d: [1.5, 21, 10, 21],
      e: [0, 12, 0, 19.5],
      f: [0, 1.8, 0, 9],
      g: [1.5, 10.5, 10, 10.5],
    };
    g.lineWidth = 2.1;
    g.lineCap = "round";
    for (const char of text) {
      for (const [key, coords] of Object.entries(sides)) {
        const on = segments[Number(char)].includes(key);
        g.strokeStyle = on ? lamp : "#342719";
        g.shadowBlur = on ? 3 : 0;
        g.shadowColor = "#ffb43d";
        g.beginPath();
        g.moveTo(coords[0], coords[1]);
        g.lineTo(coords[2], coords[3]);
        g.stroke();
      }
      g.translate(14, 0);
    }
    g.restore();
  }
  function drawCabinet(team: Team, own: boolean, alpha = 1) {
    tray.draw(canvas, team, {
      alpha,
      rearPanel(g, back, project, plate) {
        g.drawImage(plate, 0, 0, plate.width, (plate.height * 95) / 500, 0, 0, 500, back);
        g.save();
        g.scale(1, back / 95);
        digits(g, team.score);
        g.restore();
        for (const [seat, player] of team.players.entries()) {
          const mouth = project(spout.x(player.aim), spout.y, spout.air + bed.engine.SHELF_HEIGHT);
          g.drawImage(metal, mouth.x - 7, mouth.y - 22, 14, 25);
          g.fillStyle = own && seat === 0 ? "#a4e7d1" : "#aaa17c";
          g.fillRect(mouth.x - 3.5, mouth.y - 1, 7, 1.4);
        }
      },
    });
  }
  const aimRail = [tray.xFraction(spout.x(0), spout.y), tray.xFraction(spout.x(100), spout.y)] as const;
  return { drawCabinet, loadArt, aimRail, detach: () => tray.detach(canvas) };
}
