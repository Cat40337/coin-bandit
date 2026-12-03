import { castShadow } from "../platform/cabinet-light";
import { frameScene, type CabinetScene } from "../platform/scene";
import type { Team, Piece, Tower, Discharge } from "../core/model";
import { flightPosition } from "./flight-path";
import ArenaBoard from "./board";
import ArenaTowers from "./towers";
import { prepareSilverCoin, silverCoin, useSilverCoins } from "./silver-coin";
type Camera = { height: number; mini: boolean; y: (value: number) => number; alpha: number; rise: number };
type RearPanel = (
  g: CanvasRenderingContext2D,
  back: number,
  outlet: (x: number, y: number, z: number) => { x: number; y: number },
  plate: HTMLImageElement,
) => void;
type TrayOptions = { mini?: boolean; alpha?: number; rearPanel?: RearPanel };
type RenderedCoin = Pick<Piece, "kind" | "x" | "y" | "stack" | "tone"> & Partial<Piece>;
export default (() => {
  const WORLD_WIDTH = 500;
  const BACK = 95;
  const BOTTOM = 478;
  const EDGE = ArenaBoard.front;
  const tableScale = (y: number) =>
    1 - (2 * (8 + 48 * Math.max(0, Math.min(1, (EDGE - y) / (EDGE - BACK))))) / WORLD_WIDTH;
  const tableX = (x: number, y: number) => WORLD_WIDTH / 2 + (x - WORLD_WIDTH / 2) * tableScale(y);
  const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
  const readyArt: Record<string, HTMLImageElement> = {};
  const coinFinishes: HTMLCanvasElement[][] = [];
  const towerFaces: HTMLCanvasElement[] = [];
  let towerEdge: HTMLCanvasElement;
  const frameSizes = new WeakMap<Element, DOMRectReadOnly>();
  const floorCache = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();
  const lipLight = new Float32Array(12);
  const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
  const base = new URL(".", document.baseURI);
  const files = {
    plate: "assets/arena/plate.webp",
    coin: "assets/photo/coin.webp",
    ruby: "assets/arena/ruby.webp",
    jade: "assets/photo/jade.webp",
    crystal: "assets/photo/crystal.webp",
  };

  function canvasOf(width: number, height: number) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }

  // Rotate the struck centre in the plane of the disc. The reeded edge keeps
  // its highlights facing the cabinet lamps as the coin slides across the tray.
  function metalFace(image: HTMLImageElement, light: number, angle: number) {
    const width = 96,
      height = 54;
    const canvas = canvasOf(width, height),
      g = canvas.getContext("2d");
    g.filter = "saturate(1.08) brightness(" + light + ")";
    g.drawImage(image, 0, 0, width, height);
    g.translate(width * 0.5, height * 0.413);
    g.scale(width * 0.397, height * 0.302);
    g.beginPath();
    g.arc(0, 0, 1, 0, 2 * Math.PI);
    g.clip();
    g.rotate(angle);
    g.drawImage(image, -0.5 / 0.397, -0.413 / 0.302, 1 / 0.397, 1 / 0.302);
    return canvas;
  }

  const ready = Promise.all(
    Object.entries(files).map(
      ([name, path]) =>
        new Promise<void>((resolve, reject) => {
          const image = new Image();
          image.onload = () => {
            readyArt[name] = image;
            resolve();
          };
          image.onerror = () => reject(new Error("机台图像加载失败：" + path));
          image.src = new URL(path, base).href;
        }),
    ),
  ).then(() => {
    if (useSilverCoins) prepareSilverCoin(readyArt.coin);
    for (const light of [0.88, 1, 1.12, 1.26]) {
      coinFinishes.push([0, 0.8, 2.35, 3.6, 5.1].map((angle) =>
        useSilverCoins ? silverCoin.projected(light, angle) : metalFace(readyArt.coin, light, angle),
      ));
    }
  });

  function finishBrassFaces() {
    for (const bright of [0.68, 0.96, 1.21]) {
      const face = canvasOf(84, 84),
        g = face.getContext("2d");
      g.filter = "saturate(1.10) brightness(" + bright + ")";
      g.beginPath();
      g.arc(42, 42, 41, 0, 2 * Math.PI);
      g.clip();
      // Unproject the photographed face, omitting its already-projected sidewall.
      g.drawImage(readyArt.coin, 4, 1, 192, 92, 0, 0, 84, 84);
      g.filter = "none";
      g.globalCompositeOperation = "source-atop";
      const light = g.createLinearGradient(11, 0, 69, 84);
      light.addColorStop(0, "rgba(255,227,139,.23)");
      light.addColorStop(0.41, "rgba(248,205,110,.04)");
      light.addColorStop(1, "rgba(117,64,9,.26)");
      g.fillStyle = light;
      g.fillRect(0, 0, 84, 84);
      towerFaces.push(face);
    }
  }

  function finishTowerMetal() {
    if (towerEdge) return;
    towerEdge = canvasOf(84, 84);
    const g = towerEdge.getContext("2d");
    if (useSilverCoins) {
      g.beginPath();
      g.arc(42, 42, 41.5, 0, 2 * Math.PI);
      g.fill();
    } else {
      finishBrassFaces();
      g.drawImage(towerFaces[0], 0, 0);
    }
    g.globalCompositeOperation = "source-atop";
    const metal = g.createLinearGradient(0, 2, 84, 67);
    metal.addColorStop(0, useSilverCoins ? "#3b4a5a" : "#6a431e");
    metal.addColorStop(0.35, useSilverCoins ? "#d4e4eb" : "#d4ae61");
    metal.addColorStop(0.62, useSilverCoins ? "#5c6875" : "#725024");
    metal.addColorStop(1, useSilverCoins ? "#2c343e" : "#402d1e");
    g.fillStyle = metal;
    g.fillRect(0, 0, 84, 84);
    g.strokeStyle = useSilverCoins ? "#f0f9ff88" : "rgba(255,228,134,.34)";
    g.lineWidth = 1.1;
    for (let x = 2; x < 94; x += 3.8) {
      g.beginPath();
      g.moveTo(x, 3);
      g.lineTo(x - 7, 83);
      g.stroke();
    }
  }

  const observer =
    typeof ResizeObserver === "function"
      ? new ResizeObserver((entries) => {
          for (const entry of entries) frameSizes.set(entry.target, entry.contentRect);
        })
      : null;

  function viewport(canvas: HTMLCanvasElement) {
    let box = frameSizes.get(canvas);
    if (!observer || !box) {
      box = canvas.getBoundingClientRect();
      if (observer) {
        frameSizes.set(canvas, box);
        observer.observe(canvas);
      }
    }
    if (!box.width || !box.height) return null;
    const density = Math.min(window.devicePixelRatio || 1, 2.5);
    const width = Math.max(1, Math.round(box.width * density));
    const height = Math.max(1, Math.round(box.height * density));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    return (WORLD_WIDTH * height) / width;
  }

  function plateStrip(
    ctx: CanvasRenderingContext2D,
    srcTop: number,
    srcBottom: number,
    dstTop: number,
    dstBottom: number,
  ) {
    const image = readyArt.plate;
    const scale = image.height / WORLD_WIDTH;
    ctx.drawImage(
      image,
      0,
      srcTop * scale,
      image.width,
      (srcBottom - srcTop) * scale,
      0,
      dstTop,
      WORLD_WIDTH,
      dstBottom - dstTop,
    );
  }

  function floorImage(canvas: HTMLCanvasElement, { height, y }: Camera) {
    let floor = floorCache.get(canvas);
    if (floor && floor.width === canvas.width && floor.height === canvas.height) return floor;
    floor = canvasOf(canvas.width, canvas.height);
    const ctx = floor.getContext("2d"),
      scale = floor.width / WORLD_WIDTH;
    ctx.scale(scale, scale);
    plateStrip(ctx, 79, BACK, 0, y(BACK));
    plateStrip(ctx, BACK, BOTTOM, y(BACK), height);

    // The source deck has an offset lift opening. Continue its brushed brass
    // across the entire tower lane, right up to the moving shelf edge.
    const photo = readyArt.plate,
      texel = photo.height / WORLD_WIDTH;
    ctx.beginPath();
    ctx.moveTo(74, y(94));
    ctx.lineTo(425, y(94));
    ctx.lineTo(394, y(170));
    ctx.lineTo(107, y(170));
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(photo, 74 * texel, 94 * texel, 351 * texel, 27 * texel, 74, y(94), 351, y(170) - y(94));
    floorCache.set(canvas, floor);
    return floor;
  }

  function drawFloor(ctx: CanvasRenderingContext2D, camera: Camera, team: Team, travel: number) {
    const { height, y } = camera;
    ctx.drawImage(floorImage(ctx.canvas, camera), 0, 0, WORLD_WIDTH, height);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(46, y(162));
    ctx.lineTo(453, y(162));
    ctx.lineTo(462, y(202 + travel));
    ctx.lineTo(38, y(202 + travel));
    ctx.closePath();
    ctx.clip();
    plateStrip(ctx, 166, 172, y(161), y(172 + travel));
    plateStrip(ctx, 172, 203, y(172 + travel), y(203 + travel));
    ctx.restore();
    const scale = zScale(camera);
    for (let i = 0; i < 4; i++) {
      const back = ArenaBoard.rampStart + ((EDGE - ArenaBoard.rampStart) * i) / 4;
      const front = ArenaBoard.rampStart + ((EDGE - ArenaBoard.rampStart) * (i + 1)) / 4;
      const top = y(back) - ArenaBoard.rampHeight(back, camera.rise) * scale;
      const bottom = y(front) - ArenaBoard.rampHeight(front, camera.rise) * scale;
      if (bottom > top) plateStrip(ctx, back, front, top, bottom);
    }
  }

  function drawGateFace(ctx: CanvasRenderingContext2D, camera: Camera, team: Team) {
    const top = camera.y(EDGE) - camera.rise * zScale(camera),
      foot = camera.y(441);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(8, top);
    ctx.lineTo(492, top);
    ctx.lineTo(500, foot);
    ctx.lineTo(0, foot);
    ctx.closePath();
    ctx.clip();
    plateStrip(ctx, 421, 441, top, foot);
    if (team.gateBlend > 0.02) {
      ctx.save();
      ctx.globalAlpha = team.gateBlend;
      ctx.strokeStyle = "#a4ffdc";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(8, top + 1);
      ctx.lineTo(492, top + 1);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  function drawApron(g: CanvasRenderingContext2D, camera: Camera, team: Team) {
    const { apron, slots, scoreY, drainY } = ArenaBoard;
    const end = camera.y(apron.y) - (apron.air + ArenaBoard.shelfHeight) * zScale(camera);
    const inlet = (x: number) => (x * WORLD_WIDTH) / 480;
    const outlet = (x: number) => tableX(apron.shelfX(x), apron.y);
    const first = slots[0].left,
      last = slots.at(-1).right;
    g.save();
    g.beginPath();
    g.moveTo(inlet(first), 0);
    g.lineTo(inlet(last), 0);
    g.lineTo(outlet(last), end);
    g.lineTo(outlet(first), end);
    g.closePath();
    g.clip();
    const metal = g.createLinearGradient(0, 0, 0, end);
    metal.addColorStop(0, "#211c1ce6");
    metal.addColorStop(0.4, "#706051bd");
    metal.addColorStop(0.84, "#463b34cb");
    metal.addColorStop(1, "#ad9473bf");
    g.fillStyle = metal;
    g.fillRect(0, 0, WORLD_WIDTH, end);
    for (const slot of slots) {
      const edge = slot.left;
      g.beginPath();
      g.moveTo(inlet(edge), 0);
      g.lineTo(outlet(edge), end);
      g.lineWidth = 2;
      g.strokeStyle = "#382e29";
      g.stroke();
      g.translate(0.8, 0);
      g.lineWidth = 0.8;
      g.strokeStyle = "#b39a7a";
      g.stroke();
      g.translate(-0.8, 0);
    }
    g.restore();
    for (const f of team.flights) {
      if (f.slot === null || f.queued) continue;
      const pos = flightPosition(f, camera.alpha);
      const u = (pos.y - scoreY - 8) / (drainY - scoreY - 8);
      if (u <= 0) continue;
      const x = inlet(pos.x) + (outlet(pos.x) - inlet(pos.x)) * u;
      const w = ArenaBoard.coinRadius * 2 + u * 3;
      const h = w * (1 - 0.39 * u);
      g.save();
      g.beginPath();
      g.rect(0, 0, WORLD_WIDTH, camera.height);
      g.clip();
      g.drawImage(coinFinishes[f.heavy ? 3 : 2][0], x - w / 2, end * u - h / 2, w, h);
      g.restore();
    }
  }

  function drawOutlet(ctx: CanvasRenderingContext2D, camera: Camera, team: Team, travel: number) {
    const { height, y } = camera;
    const outlet = ArenaBoard.RAIN_OUTLET;
    const end = y(outlet.y) - (outlet.air + 22) * clamp(height / 330, 0.36, 0.94);
    const startX = (448 / 480) * WORLD_WIDTH,
      endX = tableX(outlet.x, outlet.y),
      radius = 10;
    ctx.save();
    // The tube continues from the glass above and opens over the moving coin shelf.
    ctx.transform(1, 0, (endX - startX) / end, 1, startX, 0);
    const glass = ctx.createLinearGradient(-radius, 0, radius, 0);
    for (const [offset, color] of [
      [0, "#b3c7d2"],
      [0.1, "#486670c9"],
      [0.24, "#d7faffab"],
      [0.38, "#587d9135"],
      [0.73, "#b8d8e22e"],
      [0.89, "#e8fbffaa"],
      [1, "#507683"],
    ] as const)
      glass.addColorStop(offset, color);
    ctx.fillStyle = glass;
    ctx.fillRect(-radius, -1, radius * 2, end + 1);
    for (const token of team.chute) {
      if (token.progress < 0.78) continue;
      const amount = (token.progress - 0.78) / 0.22;
      ctx.drawImage(coinFinishes[2][0], -3.5, amount * end - 4, 7, 10);
    }
    ctx.beginPath();
    ctx.ellipse(0, end, radius, 3.4, 0, 0, Math.PI * 2);
    ctx.strokeStyle = "#c7e0e2";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
  }

  // Every layer uses the same interpolated pose. The sort key is the camera-space
  // depth, while the shadow lands at the support plane reported by the solver.
  type CoinPose = { x: number; y: number; bottom: number; floor: number; support: number };
  const coinPoses = new WeakMap<Piece, CoinPose>();
  const depths = new WeakMap<Tower | Piece, number>();
  function updatePoses(team: Team, camera: Camera) {
    const slope = ((camera.y(101) - camera.y(100)) * ArenaTowers.depthScale ** 2) / zScale(camera);
    for (const t of team.towers) depths.set(t, t.y + ArenaBoard.towerDeckHeight(t, camera.rise) * slope);
    for (const p of team.pieces) {
      const old = ArenaBoard.previousPose(p);
      let pose = coinPoses.get(p);
      if (!pose) coinPoses.set(p, (pose = { x: 0, y: 0, bottom: 0, support: 0, floor: 0 }));
      pose.x = p.x + ((old?.x ?? p.x) - p.x) * (1 - camera.alpha);
      pose.y = p.y + ((old?.y ?? p.y) - p.y) * (1 - camera.alpha);
      pose.bottom = ArenaBoard.renderBottom(p, pose.y, camera.rise, camera.alpha);
      pose.floor = ArenaBoard.deckHeight(p, camera.rise);
      pose.support = Math.min(pose.bottom, Math.max(pose.floor, old?.shadowZ ?? 0));
      let depth = pose.y + pose.bottom * slope;
      if (pose.support > pose.floor + 0.5) {
        for (const t of team.towers) {
          const top =
            ArenaBoard.towerDeckHeight(t, camera.rise) + ArenaTowers.exposed(t) * ArenaTowers.layerHeight;
          if (
            Math.abs(pose.support - top) < ArenaTowers.layerHeight + 0.2 &&
            Math.hypot(pose.x - t.x, (pose.y - t.y) / ArenaTowers.depthScale) <
              ArenaTowers.radius + ArenaBoard.physics.DIAMETER / 2
          )
            depth = Math.max(depth, depths.get(t) + 0.001);
        }
      }
      depths.set(p, depth);
    }
  }
  function coinShadow(ctx: CanvasRenderingContext2D, camera: Camera, pose: CoinPose) {
    const diameter = ArenaBoard.physics.DIAMETER;
    castShadow(
      ctx,
      tableX(pose.x, pose.y),
      camera.y(pose.y) - pose.support * zScale(camera),
      diameter * tableScale(pose.y) * 1.12,
      diameter * ArenaTowers.depthScale * (camera.y(101) - camera.y(100)) + 2,
      (pose.bottom - pose.support) * zScale(camera),
    );
  }
  function drawPiece(camera: Camera, p: Piece, scene: CabinetScene) {
    const pose = coinPoses.get(p);
    if (pose.support > pose.floor + 0.5) scene.layer((ctx) => coinShadow(ctx, camera, pose));
    const grade = p.upper ? 0 : ArenaBoard.coinSlope(pose.y, camera.rise, pose.bottom);
    paintPiece(
      null,
      camera,
      p,
      pose.x,
      pose.y,
      pose.bottom,
      grade,
      p.tilt,
      ArenaBoard.previousPose(p)?.glint,
      scene,
    );
  }

  function paintPiece(
    ctx: CanvasRenderingContext2D,
    camera: Camera,
    p: RenderedCoin,
    worldX: number,
    py: number,
    z: number,
    grade: number,
    tilt: number,
    glint: number,
    scene?: CabinetScene,
  ) {
    const image = (
      source: HTMLCanvasElement | HTMLImageElement,
      x: number,
      y: number,
      w: number,
      h: number,
    ) => (scene ? scene.sprite(source, x, y, w, h) : ctx.drawImage(source, x, y, w, h));
    const effect = (paint: (ctx: CanvasRenderingContext2D) => void) =>
      scene ? scene.layer(paint) : paint(ctx);
    const { y } = camera,
      airScale = zScale(camera);
    const x = tableX(worldX, py),
      scale = tableScale(py);
    const diameter = ArenaBoard.physics.DIAMETER,
      width = diameter * scale;
    const pos = y(py) - z * airScale;
    if (p.kind !== "coin" && readyArt[p.kind]) {
      image(readyArt[p.kind], x - width * 0.54, pos - width * 0.69, width * 1.08, width * 0.82);
      return;
    }
    if (p.rain && p.air > 1 && p.vz < 0) {
      effect((ctx) => {
        ctx.strokeStyle = useSilverCoins ? "#c7e4f361" : "rgba(255,210,107,.38)";
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(x - p.vx * scale * 0.016, pos + p.vz * 0.016 * airScale);
        ctx.lineTo(x, pos);
        ctx.stroke();
      });
    }
    if (tilt !== undefined && p.stack === 1 && (p.air > 0.02 || Math.abs(tilt) > 0.015) && grade <= 0) {
      effect((ctx) => {
        ctx.save();
        ctx.translate(x, 0);
        ctx.scale(scale, 1);
        drawTowerDisc(
          ctx,
          camera,
          0,
          y(py),
          z,
          diameter,
          1 + p.tone,
          tilt,
          p.fallX || 0,
          p.fallY ?? 1,
          ArenaBoard.thickness,
        );
        ctx.restore();
      });
      return;
    }
    // Project the same footprint used for rim contacts at this canvas size.
    // A shallow monitor compresses depth, while the struck sidewall stays visible.
    const faceDepth = Math.max(0.5, diameter * ArenaTowers.depthScale * (y(101) - y(100) - grade * airScale));
    const sidewall = ArenaBoard.thickness * airScale;
    const h = faceDepth + sidewall;
    const variant = Math.floor(Math.abs(p.origin ?? 0));
    const lamp = Math.max(0, 1 - Math.min(Math.abs(x - 110), Math.abs(x - 369)) / 105);
    for (let i = 0; i < (p.stack || 1); i++) {
      const offset = ArenaBoard.layerOffset(p, i);
      const finish = Math.min(3, Math.round(2 * lamp * lamp) + (offset.tone ?? p.tone));
      const coin = coinFinishes[finish][(variant + 2 * i) % 5];
      image(
        coin,
        tableX(worldX + offset.x, py + offset.y) - width / 2,
        y(py + offset.y) -
          (z + i * ArenaBoard.thickness + grade * offset.y) * airScale -
          faceDepth / 2 -
          sidewall,
        width,
        h,
      );
    }
    if (!camera.mini && !motionPreference.matches && p.stack === 1 && glint > 0.1) {
      effect((ctx) => {
        ctx.strokeStyle = (useSilverCoins ? "rgba(226,248,255," : "rgba(255,242,193,") + glint * 0.8 + ")";
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.ellipse(x, pos - h * 0.16, width * 0.44, h * 0.38, 0, 3.3, 4.9);
        ctx.stroke();
      });
    }
  }

  function drawDischarge(ctx: CanvasRenderingContext2D, camera: Camera, p: Discharge) {
    const mix = (old: number, now: number) => now + ((old ?? now) - now) * (1 - camera.alpha);
    const tilt = p.tilt === undefined ? undefined : p.tilt + p.age * (p.omega || 0);
    paintPiece(
      ctx,
      camera,
      p,
      mix(p.oldX, p.x),
      mix(p.oldY, p.y),
      mix(p.oldZ, p.z ?? camera.rise),
      p.grade ?? 0,
      tilt,
      0,
    );
  }

  function zScale(camera: Camera) {
    return clamp(camera.height / 330, 0.36, 0.94);
  }

  function drawTowerDisc(
    ctx: CanvasRenderingContext2D,
    camera: Camera,
    x: number,
    groundY: number,
    z: number,
    width: number,
    material: number,
    tilt = 0,
    fallX = 0,
    fallY = 1,
    thickness = ArenaTowers.layerHeight,
    yaw = 0,
  ) {
    // Project a circular coin in its own tilted plane. The cast edge remains
    // visible even when the face is almost edge-on.
    const heightScale = zScale(camera);
    const depthProjection = (camera.y(101) - camera.y(100)) * ArenaTowers.depthScale;
    const cos = Math.cos(tilt),
      sin = Math.sin(tilt);
    const faceY = groundY - z * heightScale;
    const x1 = 1 + (cos - 1) * fallX * fallX;
    const x2 = (cos - 1) * fallX * fallY;
    const y1 = depthProjection * x2 + heightScale * fallX * sin;
    const y2 = depthProjection * (1 + (cos - 1) * fallY * fallY) + heightScale * fallY * sin;
    finishTowerMetal();
    const dx = fallX * sin * thickness;
    const dy = (depthProjection * fallY * sin - heightScale * cos) * thickness;
    for (let k = 0; k <= 2; k++) {
      ctx.save();
      ctx.translate(x + dx * k * 0.5, faceY + dy * k * 0.5);
      ctx.transform(x1, y1, x2, y2, 0, 0);
      if (useSilverCoins && k === 2) {
        ctx.scale(width / 2, width / 2);
        const normalToLamp = sin * (0.82 * fallX + 0.57 * fallY);
        silverCoin.paintFace(ctx, yaw, 0.76 + (material % 3) * 0.17, normalToLamp * 0.95);
      } else {
        if (k === 2 && yaw) ctx.rotate(yaw);
        const img = k === 2 ? towerFaces[material % 3] : towerEdge;
        ctx.drawImage(img, -width / 2, -width / 2, width, width);
      }
      ctx.restore();
    }
  }

  function drawBore(
    g: CanvasRenderingContext2D,
    camera: Camera,
    x: number,
    groundY: number,
    z: number,
    tilt = 0,
    fx = 0,
    fy = 1,
  ) {
    const q = (camera.y(101) - camera.y(100)) * ArenaTowers.depthScale;
    const s = Math.sin(tilt),
      c = Math.cos(tilt),
      az = zScale(camera),
      h = ArenaTowers.layerHeight;
    const xy = (c - 1) * fx * fy;
    g.save();
    g.translate(x + h * fx * s, groundY - z * az + h * (q * fy * s - az * c));
    g.transform(
      1 + (c - 1) * fx * fx,
      q * xy + az * fx * s,
      xy,
      q * (1 + (c - 1) * fy * fy) + az * fy * s,
      0,
      0,
    );
    const shade = g.createRadialGradient(1, 2, 2, 0, 0, 14);
    shade.addColorStop(0, "rgba(48,38,23,0.06)");
    shade.addColorStop(0.67, "rgba(42,31,19,0.22)");
    shade.addColorStop(1, "rgba(64,44,23,0.54)");
    g.fillStyle = shade;
    g.beginPath();
    g.arc(0, 0, 14, 0, 2 * Math.PI);
    g.fill();
    g.restore();
  }

  const bodies = new WeakMap<
    HTMLCanvasElement,
    {
      width: number;
      height: number;
      parts: { sprite: HTMLCanvasElement; w: number; h: number; cx: number; base: number }[];
    }
  >();
  const towerCoinWidth = ArenaBoard.physics.DIAMETER;
  const discSprites = new WeakMap<
    HTMLCanvasElement,
    { width: number; height: number; parts: HTMLCanvasElement[] }
  >();

  function uprightDisc(
    ctx: CanvasRenderingContext2D,
    camera: Camera,
    x: number,
    y: number,
    z: number,
    material: number,
    angle: number,
  ) {
    // Lighting on the edge stays fixed as the struck face rotates. Reuse a
    // projected token for all seats instead of repainting 96 milled rims.
    let cache = discSprites.get(ctx.canvas);
    if (!cache || cache.width !== ctx.canvas.width || cache.height !== ctx.canvas.height) {
      cache = { width: ctx.canvas.width, height: ctx.canvas.height, parts: [] };
      discSprites.set(ctx.canvas, cache);
    }
    const facing = Math.round((angle * 16) / Math.PI) % 32;
    const key = 32 * material + facing;
    let image = cache.parts[key];
    const w = towerCoinWidth + 4;
    const foot = Math.ceil((w * ArenaTowers.depthScale * (camera.y(101) - camera.y(100))) / 2) + 2;
    const base = foot + Math.ceil(ArenaTowers.layerHeight * zScale(camera));
    const h = foot + base;
    if (!image) {
      const density = clamp(ctx.canvas.width / WORLD_WIDTH, 1, 3);
      image = canvasOf(Math.ceil(w * density), Math.ceil(h * density));
      const g = image.getContext("2d");
      g.scale(image.width / w, image.height / h);
      drawTowerDisc(
        g,
        camera,
        w / 2,
        base,
        0,
        towerCoinWidth,
        material,
        0,
        0,
        1,
        ArenaTowers.layerHeight,
        (facing * Math.PI) / 16,
      );
      cache.parts[key] = image;
    }
    ctx.drawImage(image, x - w / 2, y - z * zScale(camera) - base, w, h);
  }

  // The outer wall falls into shade as it turns away from the upper-left lamp.
  function ringFinish(x: number, d: number, onTop: boolean) {
    const light = (-0.84 * x - 0.54 * d) / 29.5;
    return onTop ? (light < -0.65 ? 1 : 2) : light > 0.45 ? 2 : light < -0.12 ? 0 : 1;
  }

  function drawAssembly(ctx: CanvasRenderingContext2D, camera: Camera, tower: Tower, inside: boolean) {
    const { courses, angle } = ArenaTowers.geometry(tower);
    const order: {
      x: number;
      y: number;
      z: number;
      thickness: number;
      index: number;
      slot: number;
      depth: number;
      tilt?: number;
    }[] = [];
    const slope = ((camera.y(101) - camera.y(100)) * ArenaTowers.depthScale ** 2) / zScale(camera);
    for (const course of courses) {
      if (inside ? course.bottom >= 0 : course.top <= 0) continue;
      const z = inside ? course.bottom : Math.max(0, course.bottom);
      for (let slot = 0; slot < course.seats.length; slot++) {
        const at = course.seats[slot];
        const y = tower.y + at.d * ArenaTowers.depthScale;
        order.push({
          x: tower.x + at.x,
          y,
          z,
          thickness: course.top - z,
          index: course.index,
          slot,
          depth: y + z * slope,
        });
      }
    }
    if (!inside) {
      for (const p of ArenaTowers.incoming(tower)) {
        order.push({ ...p, thickness: ArenaTowers.layerHeight, depth: p.y + p.z * slope });
      }
    }
    order.sort((a, b) => a.depth - b.depth);
    for (const p of order) {
      const material = ringFinish(
        p.x - tower.x,
        (p.y - tower.y) / ArenaTowers.depthScale,
        p.z >= courses[0]?.bottom,
      );
      if (p.tilt || p.thickness < ArenaTowers.layerHeight - 0.001)
        drawTowerDisc(
          ctx,
          camera,
          p.x,
          camera.y(p.y),
          p.z,
          towerCoinWidth,
          material,
          p.tilt || 0,
          0,
          1,
          p.thickness,
          angle,
        );
      else uprightDisc(ctx, camera, p.x, camera.y(p.y), p.z, material, angle);
    }
    if (!inside && courses.length > 1) {
      const infill = courses[0].seats.length / ArenaTowers.perRing;
      ctx.save();
      ctx.globalAlpha *= Math.min(1, ArenaTowers.exposed(tower) / 4);
      drawBore(
        ctx,
        camera,
        tower.x,
        camera.y(tower.y),
        courses[0].bottom - (1 - infill) * ArenaTowers.layerHeight,
      );
      ctx.restore();
    }
  }

  function standingBody(ctx: CanvasRenderingContext2D, camera: Camera, count: number) {
    let cache = bodies.get(ctx.canvas);
    if (!cache || cache.width !== ctx.canvas.width || cache.height !== ctx.canvas.height) {
      cache = { width: ctx.canvas.width, height: ctx.canvas.height, parts: [] };
      bodies.set(ctx.canvas, cache);
    }
    if (cache.parts[count]) return cache.parts[count];
    // Only the course count and camera projection affect an upright silhouette.
    // Each finished body is rendered once with correct per-coin depth ordering.
    const w = 104,
      h = Math.ceil(count * ArenaTowers.layerHeight * zScale(camera) +
        ArenaTowers.radius * ArenaTowers.depthScale * (camera.y(101) - camera.y(100))) + 25,
      cx = w / 2,
      base = h - 21;
    const density = clamp(ctx.canvas.width / WORLD_WIDTH, 1, 3);
    const sprite = canvasOf(Math.ceil(w * density), Math.ceil(h * density)),
      g = sprite.getContext("2d");
    g.scale(sprite.width / w, sprite.height / h);
    const slope = camera.y(101) - camera.y(100);
    const items = [];
    for (let i = 0; i < count; i++)
      for (let j = 0; j < 6; j++) {
        const at = ArenaTowers.ring[i % 2][j],
          z = (count - 1 - i) * ArenaTowers.layerHeight;
        const dy = at.d * ArenaTowers.depthScale;
        items.push({
          x: cx + at.x,
          y: base + dy * slope,
          z,
          material: ringFinish(at.x, at.d, i === 0),
          depth: dy + (z * slope * ArenaTowers.depthScale ** 2) / zScale(camera),
        });
      }
    items.sort((a, b) => a.depth - b.depth);
    for (const p of items) drawTowerDisc(g, camera, p.x, p.y, p.z, towerCoinWidth, p.material);
    if (count > 1) drawBore(g, camera, cx, base, (count - 1) * ArenaTowers.layerHeight);
    const body = { sprite, w, h, cx, base };
    cache.parts[count] = body;
    return body;
  }

  function drawLift(ctx: CanvasRenderingContext2D, camera: Camera, tower: Tower, base: number) {
    const height = ArenaTowers.exposed(tower),
      frac = height - Math.floor(height);
    const rx = 42,
      ry = Math.max(4, (camera.y(101) - camera.y(100)) * ArenaTowers.depthScale * rx);
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(tower.x, base, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = "#aa8a53";
    ctx.fill();
    ctx.strokeStyle = "#cfb382";
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(tower.x, base, rx - 3, Math.max(1, ry - 2), 0, 0.02, Math.PI - 0.02);
    ctx.strokeStyle = "rgba(255,220,148," + (0.29 + Math.sin(frac * Math.PI) * 0.37) + ")";
    ctx.stroke();
    ctx.restore();
  }

  function drawDeckLift(ctx: CanvasRenderingContext2D, camera: Camera, team: Team) {
    const tower = team.towers.find((t) => t.deckLift && (t.phase === "build" || t.phase === "rise"));
    const { x, y } = tower ?? ArenaTowers.lift;
    const base = camera.y(y),
      rx = ArenaTowers.radius + 2;
    const ry = rx * ArenaTowers.depthScale * (camera.y(101) - camera.y(100));
    // Two flush steel shutters expose the top of the magazine before its
    // piston starts. The brass collar stays bolted to the deck.
    let open = tower?.phase === "rise" ? 1 : (tower?.lid ?? 0);
    for (const t of team.towers) {
      if (t.deckLift && t.phase === "field")
        open = Math.max(open, 1 - Math.hypot(t.x - x, (t.y - y) / ArenaTowers.depthScale) / (2 * rx));
    }
    ctx.save();
    ctx.translate(tableX(x, y), base);
    ctx.scale(tableScale(y), 1);
    function ellipse(a: number, b: number, fill: string) {
      ctx.beginPath();
      ctx.ellipse(0, 0, a, b, 0, 0, 2 * Math.PI);
      ctx.fillStyle = fill;
      ctx.fill();
    }
    ellipse(rx + 3, ry + 2.2, "#533e28");
    ellipse(rx + 2, ry + 1.2, "#bc9d6d");
    ellipse(rx, ry, "#342820");
    ctx.clip();
    if (tower && open > 0) {
      const piston = -ArenaTowers.pistonZ(tower) * zScale(camera);
      const { angle } = ArenaTowers.geometry(tower);
      ctx.save();
      ctx.translate(0, piston);
      ellipse(rx - 1.5, ry - 0.8, "#897353");
      ellipse(rx - 5, ry * 0.83, "#443a30");
      ctx.beginPath();
      ctx.moveTo((rx - 9) * Math.cos(angle), (ry - 2) * Math.sin(angle));
      ctx.lineTo((rx - 2) * Math.cos(angle), ry * Math.sin(angle));
      ctx.strokeStyle = "#e0b76e";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
      ctx.save();
      ctx.translate(-x, -base);
      for (const p of team.pieces)
        if (p.wellZ !== undefined) {
          for (let i = 0; i < p.stack; i++)
            drawTowerDisc(
              ctx,
              camera,
              p.x,
              camera.y(p.y),
              p.wellZ + i * ArenaBoard.thickness,
              towerCoinWidth,
              p.tone,
              0,
              0,
              1,
              ArenaBoard.thickness,
            );
        }
      drawAssembly(ctx, camera, tower, true);
      ctx.restore();
    }
    const metal = ctx.createLinearGradient(0, -ry, 0, ry);
    metal.addColorStop(0, "#7c6c56");
    metal.addColorStop(0.38, "#c6b18c");
    metal.addColorStop(0.48, "#b09b76");
    metal.addColorStop(1, "#847156");
    ctx.fillStyle = metal;
    const gap = rx * open;
    ctx.fillRect(-2 * rx - gap, -ry, 2 * rx, 2 * ry);
    ctx.fillRect(gap + 1, -ry, 2 * rx, 2 * ry);
    ctx.restore();
    ctx.save();
    ctx.translate(tableX(0, y), 0);
    ctx.scale(tableScale(y), 1);
    drawFeeder(ctx, camera, tower || ArenaTowers.lift);
    ctx.restore();
  }

  function drawFeeder(
    ctx: CanvasRenderingContext2D,
    camera: Camera,
    tower: Pick<Tower, "x" | "y"> & Partial<Tower>,
  ) {
    const mouth = ArenaTowers.feeder(tower);
    const x = mouth.x,
      foot = camera.y(mouth.y),
      head = foot - mouth.z * zScale(camera);
    ctx.save();
    ctx.fillStyle = "#483e36";
    ctx.fillRect(x + 10, head - 2, 7, foot - head + 3);
    ctx.fillStyle = "#b9aea0";
    ctx.fillRect(x + 11, head, 2, foot - head);
    ctx.fillStyle = "#8b7962";
    ctx.beginPath();
    ctx.moveTo(x - 15, head - 2);
    ctx.lineTo(x - 9, head - 9);
    ctx.lineTo(x + 22, head - 9);
    ctx.lineTo(x + 15, head - 2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#d7c3a4";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = "#2f2823";
    ctx.fillRect(x - 15, head - 2, 30, 3);
    ctx.fillStyle = "#d0ac72";
    ctx.fillRect(x - 15, head + 1, 30, 1);
    ctx.restore();
  }

  function drawTower(ctx: CanvasRenderingContext2D, camera: Camera, tower: Tower) {
    const deck = ArenaBoard.towerDeckHeight(tower, camera.rise);
    const base = camera.y(tower.y) - deck * zScale(camera),
      e = ArenaTowers.exposed(tower);
    if ((tower.phase === "build" && tower.placed !== undefined) || tower.phase === "rise") {
      drawAssembly(ctx, camera, tower, false);
      return;
    }
    if (!tower.deckLift && (tower.phase === "build" || tower.phase === "ready"))
      drawLift(ctx, camera, tower, base);
    if (tower.phase !== "tip" && !(tower.phase === "field" && Math.abs(tower.pitch || 0) > 0.006)) {
      const courses = Math.floor(e),
        frac = e - courses;
      if (frac > 0) {
        ctx.save();
        const ring = ArenaTowers.ring[courses % 2].slice().sort((a, b) => a.d - b.d);
        for (const at of ring)
          drawTowerDisc(
            ctx,
            camera,
            tower.x + at.x,
            base + (camera.y(tower.y + at.d * ArenaTowers.depthScale) - camera.y(tower.y)),
            0,
            towerCoinWidth,
            1,
            0,
            0,
            1,
            frac * ArenaTowers.layerHeight,
          );
        ctx.restore();
      }
      if (courses) {
        const body = standingBody(ctx, camera, courses);
        ctx.drawImage(
          body.sprite,
          tower.x - body.cx,
          base - body.base - frac * ArenaTowers.layerHeight * zScale(camera),
          body.w,
          body.h,
        );
      }
      return;
    }
    const items = [];
    const slope = ((camera.y(101) - camera.y(100)) * ArenaTowers.depthScale ** 2) / zScale(camera);
    for (let i = 0; i < tower.layers; i++)
      for (let j = 0; j < 6; j++) {
        if (tower.shed?.[i] & (1 << j)) continue;
        const p = ArenaTowers.pose(tower, i, j);
        items.push({ ...p, material: (i + j) % 3 === 0 ? 2 : 1, depth: p.y + p.z * slope });
      }
    items.sort((a, b) => a.depth - b.depth);
    for (const p of items)
      drawTowerDisc(
        ctx,
        camera,
        p.x,
        camera.y(p.y),
        deck + p.z,
        towerCoinWidth,
        p.material,
        tower.tilt ?? tower.pitch,
        tower.fallX ?? 0,
        tower.fallY ?? 1,
      );
    const lean = tower.tilt ?? tower.pitch ?? 0;
    if (!tower.shed?.[0] && lean < 0.4) {
      const a = ArenaTowers.pose(tower, 0, 0),
        b = ArenaTowers.pose(tower, 0, 3);
      ctx.save();
      ctx.globalAlpha = clamp((0.4 - lean) / 0.2, 0, 1);
      drawBore(
        ctx,
        camera,
        (a.x + b.x) * 0.5,
        camera.y((a.y + b.y) * 0.5),
        deck + (a.z + b.z) * 0.5,
        tower.tilt ?? tower.pitch,
        tower.fallX ?? 0,
        tower.fallY ?? 1,
      );
      ctx.restore();
    }
  }

  const drawOrder: (Tower | Piece)[] = [];
  const beyondGate: Piece[] = [];
  function draw(
    canvas: HTMLCanvasElement,
    team: Team,
    { mini = false, alpha = 1, rearPanel }: TrayOptions = {},
  ) {
    if (!coinFinishes.length || !team || !canvas) return false;
    const height = viewport(canvas);
    if (!height) return false;
    const scene = frameScene(canvas, WORLD_WIDTH, height);
    const back = rearPanel ? height * 0.22 : height * 0.28;
    const y = (value: number) => back + ((value - BACK) * (height - back)) / (BOTTOM - BACK);
    const camera = { height, mini, y, alpha, rise: ArenaBoard.renderRise(team, alpha) };

    updatePoses(team, camera);
    const travel = ArenaBoard.extension(Math.max(0, team.time - (1 - alpha) / 60));
    scene.layer((ctx) => {
      drawFloor(ctx, camera, team, travel);
      drawDeckLift(ctx, camera, team);
      if (rearPanel)
        rearPanel(
          ctx,
          back,
          (x, py, z) => ({ x: tableX(x, py), y: y(py) - z * zScale(camera) }),
          readyArt.plate,
        );
      else if (!mini) {
        drawApron(ctx, camera, team);
        drawOutlet(ctx, camera, team, travel);
      }
      for (const tower of team.towers) {
        const exposed = ArenaTowers.exposed(tower);
        if (exposed <= 0) continue;
        const width = 2 * ArenaTowers.radius * tableScale(tower.y);
        const floor = y(tower.y) - ArenaBoard.towerDeckHeight(tower, camera.rise) * zScale(camera);
        const height = width * ArenaTowers.depthScale * (y(101) - y(100));
        // A tall stack blocks the lamp beyond its base, even when its foot is touching the deck.
        castShadow(
          ctx,
          tableX(tower.x, tower.y),
          floor,
          width * 1.08,
          height,
          exposed * ArenaTowers.layerHeight * zScale(camera) * 0.55,
        );
        castShadow(ctx, tableX(tower.x, tower.y), floor, width * 0.99, height * 0.89, 0);
      }
      for (const p of team.pieces) {
        const pose = coinPoses.get(p);
        if (p.wellZ === undefined && pose.support <= pose.floor + 0.5) coinShadow(ctx, camera, pose);
      }
    });
    drawOrder.length = 0;
    drawOrder.push(...team.towers, ...team.pieces);
    drawOrder.sort((a, b) => depths.get(a) - depths.get(b));
    beyondGate.length = 0;
    for (const item of drawOrder) {
      if ("phase" in item) {
        scene.layer((ctx) => {
          ctx.translate(tableX(0, item.y), 0);
          ctx.scale(tableScale(item.y), 1);
          drawTower(ctx, camera, item);
        });
      } else {
        if (item.wellZ !== undefined) continue;
        if (coinPoses.get(item).y > EDGE) beyondGate.push(item);
        else drawPiece(camera, item, scene);
      }
    }
    const falls = team.discharged;
    const overEdge = (p: Discharge) => p.y + ((p.oldY ?? p.y) - p.y) * (1 - alpha) > EDGE;
    scene.layer((ctx) => {
      if (falls) for (const p of falls) if (!overEdge(p)) drawDischarge(ctx, camera, p);
      drawGateFace(ctx, camera, team);
    });
    for (const item of beyondGate) drawPiece(camera, item, scene);
    if (team.discharged?.length)
      scene.layer((ctx) => {
        ctx.save();
        ctx.beginPath();
        ctx.rect(8, 0, 484, y(464));
        ctx.clip();
        if (!mini && !motionPreference.matches) {
          // One fading reflection per section of the brass lip, even when a
          // whole course falls together. Each light follows an actual exit.
          lipLight.fill(0);
          for (const coin of team.discharged) {
            const i = clamp(
              Math.floor((tableX(coin.x, EDGE) / WORLD_WIDTH) * lipLight.length),
              0,
              lipLight.length - 1,
            );
            lipLight[i] = Math.min(1, lipLight[i] + 0.38 * Math.max(0, 1 - coin.age / 0.26));
          }
          ctx.fillStyle = "#ffdb89";
          const span = WORLD_WIDTH / lipLight.length;
          for (let i = 0; i < lipLight.length; i++) {
            if (!lipLight[i]) continue;
            ctx.globalAlpha = lipLight[i] * 0.78;
            ctx.fillRect(i * span + 3, y(EDGE + 10) - camera.rise * zScale(camera), span - 6, 1.5);
          }
          ctx.globalAlpha = 1;
        }
        for (const p of team.discharged) if (overEdge(p)) drawDischarge(ctx, camera, p);
        ctx.restore();
      });
    scene.render();
    return true;
  }

  function detach(canvas: HTMLCanvasElement) {
    observer?.unobserve(canvas);
    frameSizes.delete(canvas);
  }
  return { draw, ready, detach, xFraction: (x: number, y: number) => tableX(x, y) / WORLD_WIDTH };
})();
