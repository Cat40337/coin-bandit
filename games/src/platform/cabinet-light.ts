let shade: HTMLCanvasElement;
function penumbra() {
  if (shade) return shade;
  shade = document.createElement("canvas");
  shade.width = 64;
  shade.height = 32;
  const g = shade.getContext("2d");
  g.scale(32, 16);
  const fade = g.createRadialGradient(1, 1, 0.16, 1, 1, 1);
  fade.addColorStop(0, "rgba(32,17,11,.80)");
  fade.addColorStop(0.61, "rgba(38,21,13,.55)");
  fade.addColorStop(1, "rgba(30,18,15,0)");
  g.fillStyle = fade;
  g.fillRect(0, 0, 2, 2);
  return shade;
}

/** Screen-space projection from the upper-left cabinet lamp onto the supporting surface. */
export function castShadow(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  gap: number,
  pixel = false,
) {
  const lift = Math.max(0, gap);
  const spread = Math.min(width * 0.44, lift * 0.19);
  const w = width + spread,
    h = height + spread * 0.65;
  const cx = x + width * 0.045 + lift * 0.24,
    cy = y + height * 0.12 + lift * 0.14;
  if (!lift && !pixel) {
    g.drawImage(penumbra(), cx - w / 2, cy - h / 2, w, h);
    return;
  }
  g.save();
  g.globalAlpha *= 1 / (1 + lift * 0.023);
  if (pixel) {
    g.fillStyle = "#3b283f";
    g.beginPath();
    g.ellipse(Math.round(cx), Math.round(cy), w * 0.43, h * 0.42, 0, 0, Math.PI * 2);
    g.fill();
  } else {
    g.drawImage(penumbra(), cx - w / 2, cy - h / 2, w, h);
  }
  g.restore();
}
