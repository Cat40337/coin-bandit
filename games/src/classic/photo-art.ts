import type { Piece } from "../core/model";
import type createArt from "./art";
import { element } from "./elements";

export default function createPhotoArt(Art: ReturnType<typeof createArt>, signal: AbortSignal) {
  const sprites = Object.fromEntries(
    Array.from(document.querySelectorAll<HTMLImageElement>("[data-photo-sprite]"), (img) => [
      img.dataset.photoSprite,
      img,
    ]),
  );
  const plate = element("photo-plate");
  const spout = element("photo-spout");
  const grip = element("photo-grip");
  document.documentElement.style.setProperty("--photo-grip", 'url("' + grip.src + '")');

  const faces: HTMLCanvasElement[][] = [];
  const orientations = new WeakMap<Piece, number>();
  function prepareFaces() {
    if (!sprites.coin.naturalWidth || faces.length) return;
    // Rotate only the struck centre in the plane of the coin. The reeded edge
    // and the highlight on its near rim stay lit from the cabinet lamps.
    const coin = sprites.coin;
    const width = 96,
      height = Math.round((width * coin.naturalHeight) / coin.naturalWidth);
    for (let level = 0; level < 7; level++) {
      const brightness = 0.86 + 0.047 * level;
      const row = [];
      for (const angle of [0, 0.8, 2.35, 3.6, 5.1]) {
        const face = Art.newCanvas(width, height),
          g = face.getContext("2d");
        g.imageSmoothingQuality = "high";
        g.filter = "brightness(" + brightness + ")";
        g.drawImage(coin, 0, 0, width, height);
        g.translate(width * 0.5, height * 0.413);
        g.scale(width * 0.397, height * 0.302);
        g.beginPath();
        g.arc(0, 0, 1, 0, 2 * Math.PI);
        g.clip();
        g.rotate(angle);
        g.drawImage(coin, -0.5 / 0.397, -0.413 / 0.302, 1 / 0.397, 1 / 0.302);
        row.push(face);
      }
      faces.push(row);
    }
  }
  sprites.coin.addEventListener("load", prepareFaces, { once: true, signal });
  prepareFaces();

  function disc(piece: Piece, layer: number, tone: number, laneFraction: number) {
    if (!faces.length) return null;
    let orientation = orientations.get(piece);
    if (orientation === undefined) {
      orientation = Math.abs(Math.round(piece.x * 17 + piece.y * 31)) % faces[0].length;
      orientations.set(piece, orientation);
    }
    const distance = Math.min(Math.abs(laneFraction - 0.24), Math.abs(laneFraction - 0.76));
    const light = Math.max(0, 1 - distance / 0.25);
    return faces[Math.round(5 * light * light) + tone][(orientation + layer * 2) % faces[0].length];
  }
  return { plate, sprites, spout, disc };
}
