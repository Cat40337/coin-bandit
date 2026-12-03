export const useSilverCoins = process.env.COIN_METAL === "silver";

function surface(width: number, height = width) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

// Unproject the photographed die so the same relief can turn on the pinboard,
// lie on the shelf, or pitch toward the player as a stack falls.
export class SilverCoin {
  private readonly body: HTMLCanvasElement;
  private readonly die = surface(96);
  private readonly lamp = surface(256, 128);
  private readonly rim = surface(128);
  readonly medallion: string;

  constructor(photo: HTMLImageElement) {
    this.body = surface(photo.naturalWidth, photo.naturalHeight);
    const g = this.body.getContext("2d");
    g.drawImage(photo, 0, 0);
    const pixels = g.getImageData(0, 0, this.body.width, this.body.height);
    const rgba = pixels.data;
    for (let i = 0; i < rgba.length; i += 4) {
      const luma = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
      const value = Math.max(0, Math.min(255, (luma - 94) * 1.66 + 122));
      const shade = 1 - value / 255;
      rgba[i] = value - 13 * shade;
      rgba[i + 1] = value + 2 * shade;
      rgba[i + 2] = value + 18 * shade;
    }
    g.putImageData(pixels, 0, 0);
    const die = this.die.getContext("2d");
    die.imageSmoothingQuality = "high";
    die.drawImage(this.body, 3, 0, 194, 93, 0, 0, 96, 96);

    // Accentuate the narrow polished edges and the shadow under the reeds.
    // This is baked behind the face of every projected sprite.
    g.globalCompositeOperation = "source-atop";
    const edge = g.createLinearGradient(0, 0, this.body.width, 0);
    for (const [at, color] of [
      [0, "#14233396"], [0.12, "#b6ddeb44"], [0.24, "#35445738"],
      [0.46, "#25364891"], [0.67, "#e7f4fa40"], [0.77, "#57636a55"], [1, "#3237498c"],
    ] as const) edge.addColorStop(at, color);
    g.fillStyle = edge;
    g.fillRect(0, 0, this.body.width, this.body.height);
    const undercut = g.createLinearGradient(0, 91, 0, this.body.height);
    undercut.addColorStop(0, "#15202d00");
    undercut.addColorStop(1, "#101c2bb0");
    g.fillStyle = undercut;
    g.fillRect(0, 91, this.body.width, this.body.height - 91);

    // A broad strip lamp, a dark cabinet wall and a little warm spill from
    // the brass chassis. Slide this map across the die as its normal changes.
    const light = this.lamp.getContext("2d");
    const strip = light.createLinearGradient(29, 4, 224, 111);
    for (const [at, color] of [
      [0, "#34536785"], [0.22, "#92d3e74d"], [0.32, "#e1f4fc65"],
      [0.35, "#f8fdffc4"], [0.40, "#abc1cd32"], [0.52, "#4756681a"],
      [0.64, "#16233291"], [0.76, "#47536938"], [0.87, "#f2dbce60"], [1, "#859eac30"],
    ] as const) strip.addColorStop(at, color);
    light.fillStyle = strip;
    light.fillRect(0, 0, 256, 128);

    const rim = this.rim.getContext("2d");
    const bevel = rim.createLinearGradient(18, 4, 107, 118);
    for (const [at, color] of [
      [0, "#ffffff"], [0.26, "#c0e8f3"], [0.43, "#657587"],
      [0.64, "#35404d"], [0.83, "#e2d8cf"], [1, "#899baa"],
    ] as const) bevel.addColorStop(at, color);
    rim.strokeStyle = bevel;
    rim.lineWidth = 3.7;
    rim.beginPath();
    rim.arc(64, 64, 61.8, 0, 2 * Math.PI);
    rim.stroke();

    const icon = surface(128);
    const face = icon.getContext("2d");
    face.setTransform(64, 0, 0, 64, 64, 64);
    this.paintFace(face, 0, 1, 0);
    this.medallion = icon.toDataURL();
  }

  // Unit-radius disc. The relief turns with the coin; cabinet reflections
  // stay in the projected light direction when the die rotates in its plane.
  paintFace(g: CanvasRenderingContext2D, angle: number, exposure: number, reflection: number) {
    g.save();
    g.beginPath();
    g.arc(0, 0, 1, 0, 2 * Math.PI);
    g.clip();
    g.save();
    g.rotate(angle);
    g.drawImage(this.die, -1, -1, 2, 2);
    g.restore();
    g.drawImage(this.lamp, -2 + reflection, -1, 4, 2);
    g.drawImage(this.rim, -1, -1, 2, 2);
    g.globalAlpha *= Math.min(1, Math.abs(exposure - 1));
    g.fillStyle = exposure < 1 ? "#142030" : "#f3faff";
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  }

  projected(exposure: number, angle: number) {
    const sprite = surface(72, 41);
    const g = sprite.getContext("2d");
    g.scale(sprite.width / 96, sprite.height / 54);
    g.imageSmoothingQuality = "high";
    // Keep the actual photographed reeds on the exposed sidewall.
    g.drawImage(this.body, 0, 0, 96, 54);
    g.translate(48, 22.5);
    g.scale(46.7, 22.4);
    this.paintFace(g, angle, exposure, (exposure - 1) * 2.2);
    return sprite;
  }
}

export let silverCoin: SilverCoin;

export function prepareSilverCoin(photo: HTMLImageElement) {
  silverCoin = new SilverCoin(photo);
}
