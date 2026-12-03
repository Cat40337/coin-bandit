import type createArt from "./art";
import { element } from "./elements";

export default function createMascot(Art: ReturnType<typeof createArt>, signal: AbortSignal) {
  const canvas = element("marquee-mascot");
  const cabinet = canvas.closest<HTMLElement>(".cabinet");
  const g = canvas.getContext("2d");
  const atlases: Record<string, HTMLImageElement> = {
    clear: element("mascot-clear-atlas"),
    pixel: element("mascot-pixel-atlas"),
  };
  function paintBrand() {
    const badge = element("brand-mascot");
    const atlas = atlases.clear;
    if (!atlas.naturalWidth) return;
    const cell = atlas.naturalWidth / 4;
    // The first pose also supplies the portrait stamped on the cabinet's control panel.
    badge
      .getContext("2d")
      .drawImage(atlas, cell * 0.1, 0, cell * 0.8, cell * 0.8, 0, 0, badge.width, badge.height);
  }
  atlases.clear.addEventListener("load", paintBrand, { once: true, signal });
  paintBrand();
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const random = Art.random(6073);
  // Each pair gives the end time and atlas cell for one hand-drawn pose.
  // Cells 0 and 1 are the open/closed eyes; cell 7 is the independently hinged tail.
  const gestures = {
    coin: [
      [0.16, 2],
      [0.55, 3],
      [0.82, 2],
      [1.08, 0],
    ],
    treasure: [
      [0.18, 4],
      [0.48, 5],
      [1.0, 6],
      [1.29, 5],
      [1.49, 4],
    ],
  };
  let skin = document.documentElement.dataset.skin;
  let idleTime = 0,
    nextBlink = 2.1,
    nextWag = 1.05;
  let action: keyof typeof gestures = null,
    elapsed = 0,
    queued: keyof typeof gestures = null;
  let lastPose = -1,
    lastAngle = NaN;

  function paint() {
    const atlas = atlases[skin];
    if (!atlas || !atlas.complete || !atlas.naturalWidth) return;
    const still = reducedMotion.matches;
    let pose = !still && idleTime >= nextBlink ? 1 : 0;
    let angle = 0;
    if (action) {
      const steps = gestures[action];
      pose = still ? (action === "coin" ? 3 : 5) : steps.find(([end]) => elapsed < end)[1];
    }
    const wag = (idleTime - nextWag) / 1.25;
    if (!still && wag > 0 && wag < 1) {
      angle = Math.round(18 * Math.sin(wag * Math.PI) * Math.sin(wag * Math.PI * 3));
    }
    if (lastPose === pose && lastAngle === angle) return;
    lastPose = pose;
    lastAngle = angle;
    const cell = atlas.naturalWidth / 4;
    function drawCell(index: number, x: number, y: number) {
      g.drawImage(atlas, (index % 4) * cell, Math.floor(index / 4) * cell, cell, cell, x, y, 400, 400);
    }
    g.clearRect(0, 0, 400, 400);
    g.imageSmoothingEnabled = skin === "clear";
    g.save();
    const bodyOffset = skin === "clear" ? 24 : 37;
    g.translate(147, 341 + bodyOffset);
    g.rotate((angle * Math.PI) / 180);
    g.scale(0.65, 0.72);
    drawCell(7, -292, -358);
    g.restore();
    drawCell(pose, 0, bodyOffset);
  }

  function begin(kind: keyof typeof gestures) {
    action = kind;
    elapsed = 0;
    queued = null;
    if (kind) cabinet.dataset.payout = kind;
    else delete cabinet.dataset.payout;
  }
  function react(kind: keyof typeof gestures) {
    if (!action || (kind === "treasure" && action === "coin")) {
      begin(kind);
    } else if (elapsed > 0.25 && queued !== "treasure") {
      // Coalesce a burst. A late coin can wave after the current lift finishes.
      queued = kind;
    }
  }
  function step(dt: number) {
    idleTime += dt;
    if (idleTime >= nextBlink + 0.16) nextBlink = idleTime + 2.7 + random() * 3.1;
    if (idleTime >= nextWag + 1.25) nextWag = idleTime + 2.2 + random() * 2.8;
    if (action) {
      elapsed += dt;
      const steps = gestures[action];
      if (elapsed >= steps[steps.length - 1][0]) begin(queued);
    }
    paint();
  }
  function setSkin(value: string) {
    skin = value;
    lastPose = -1;
    g.clearRect(0, 0, 400, 400);
    paint();
  }
  for (const atlas of Object.values(atlases)) atlas.addEventListener("load", paint, { signal });
  reducedMotion.addEventListener("change", paint, { signal });
  return {
    react,
    step,
    setSkin,
    clearReaction: () => {
      begin(null);
      paint();
    },
  };
}
