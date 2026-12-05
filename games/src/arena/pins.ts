import { flightPosition } from "./flight-path";
import { frameScene } from "../platform/scene";
import type { Team, Flight } from "../core/model";
import ArenaBoard from "./board";
export default (() => {
  const width = 480,
    height = 386;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const art: Record<string, HTMLImageElement> = {};
  const ready = Promise.all(
    Object.entries({
      board: "assets/bumpers/board.webp",
      hardware: "assets/bumpers/hardware.webp",
    }).map(
      ([name, source]) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => {
            art[name] = img;
            resolve();
          };
          img.onerror = () => resolve();
          img.src = source;
        }),
    ),
  );

  const cache = new WeakMap<
    HTMLCanvasElement,
    {
      plate: HTMLCanvasElement;
      strips: HTMLCanvasElement[];
      w: number;
      h: number;
      board: HTMLImageElement;
      hardware: HTMLImageElement;
    }
  >();
  const plates = new WeakMap<HTMLCanvasElement, HTMLImageElement>();
  const plateImages = new Map<string, HTMLImageElement>();
  function setPlate(canvas: HTMLCanvasElement, source?: string) {
    if (!source) {
      plates.delete(canvas);
      return;
    }
    let image = plateImages.get(source);
    if (!image) {
      image = new Image();
      image.src = source;
      plateImages.set(source, image);
    }
    plates.set(canvas, image);
  }
  const sizes = new WeakMap<Element, DOMRectReadOnly>();
  const poses = ArenaBoard.pinRows.map(() => ({ x: 0, vx: 0 }));
  const observer =
    typeof ResizeObserver === "function"
      ? new ResizeObserver((entries) => {
          for (const { target, contentRect } of entries) sizes.set(target, contentRect);
        })
      : null;

  const aimRail = [ArenaBoard.spoutX(0) / width, ArenaBoard.spoutX(100) / width] as const;

  function drawPin(g: CanvasRenderingContext2D, pin: (typeof ArenaBoard.pinRows)[number][number]) {
    const r = pin.r;
    const shadow = g.createRadialGradient(pin.x + 2, pin.y + 4, 0.7, pin.x + 2.8, pin.y + 4.6, r * 1.65);
    shadow.addColorStop(0, "#0c060cbd");
    shadow.addColorStop(1, "#140b1500");
    g.fillStyle = shadow;
    g.fillRect(pin.x - 6, pin.y - 3, 17, 15);
    g.beginPath();
    g.moveTo(pin.x - r, pin.y);
    g.arc(pin.x, pin.y, r, Math.PI, 0);
    g.arc(pin.x + 0.8, pin.y + 2.1, r, 0, Math.PI);
    g.fillStyle = "#724720";
    g.fill();
    const cap = g.createRadialGradient(pin.x - r * 0.41, pin.y - r * 0.52, 0, pin.x, pin.y, r * 1.12);
    cap.addColorStop(0, "#fff6d1");
    cap.addColorStop(0.31, "#ffe29a");
    cap.addColorStop(0.72, "#d6a15b");
    cap.addColorStop(1, "#85512f");
    g.fillStyle = cap;
    g.beginPath();
    g.arc(pin.x, pin.y, r, 0, Math.PI * 2);
    g.fill();
  }

  function slotFace(
    g: CanvasRenderingContext2D,
    slot: (typeof ArenaBoard.slots)[number],
    index: number,
    board: typeof ArenaBoard,
  ) {
    const w = slot.right - slot.left;
    const rim = board.scoreY + 4;
    if (art.hardware) {
      const tileX = index * 128;
      g.drawImage(art.hardware, tileX, 0, 128, 77, slot.left, board.slotTop, w, rim - board.slotTop);
      g.drawImage(art.hardware, tileX, 77, 128, 63, slot.left, rim, w, height - rim);
    } else {
      g.fillStyle = "#d29a56";
      g.fillRect(slot.left, board.slotTop, 2, rim - board.slotTop);
      g.fillStyle = slot.score === 25 ? "#603523" : "#443027";
      g.fillRect(slot.left, rim, w, height - rim);
      g.strokeStyle = "#cb995c";
      g.strokeRect(slot.left + 0.5, rim + 0.5, w - 1, height - rim - 1);
      g.fillStyle = "#ffe0a0";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = "bold 16px system-ui";
      g.fillText(String(slot.score), slot.left + w / 2, (height + rim) / 2, w - 2);
    }
  }

  function paintPlate(g: CanvasRenderingContext2D, board: typeof ArenaBoard, image: HTMLImageElement) {
    if (image) g.drawImage(image, 0, 0, width, height);
    else {
      g.fillStyle = "#291d2d";
      g.fillRect(0, 0, width, height);
      g.fillStyle = "#ad9a88";
      g.fillRect(10, 12, 435, 4);
    }
    g.save();
    g.beginPath();
    g.rect(11, 29, 434, board.slotTop - 29);
    g.clip();
    const enamel = g.createLinearGradient(0, 30, 45, board.slotTop);
    enamel.addColorStop(0, "rgba(242,191,143,.09)");
    enamel.addColorStop(0.45, "rgba(54,35,55,.10)");
    enamel.addColorStop(1, "rgba(8,7,16,.24)");
    g.fillStyle = enamel;
    g.fillRect(10, 29, 436, board.slotTop);
    g.restore();
    // Thin apertures in the backplate reveal the horizontal travel of each stud.
    g.save();
    g.lineCap = "round";
    for (const [i, row] of board.pinRows.entries()) {
      const stroke = board.pinStroke(i);
      for (const pin of row) {
        const channel = (offset: number, width: number, color: string) => {
          g.beginPath();
          g.moveTo(pin.x - stroke, pin.y + offset);
          g.lineTo(pin.x + stroke, pin.y + offset);
          g.lineWidth = width;
          g.strokeStyle = color;
          g.stroke();
        };
        channel(1.45, 3, "#674c48");
        channel(0, 3.4, "#17121c");
        channel(-1.1, 0.8, "#392d38");
      }
    }
    g.restore();
    board.slots.forEach((slot: (typeof ArenaBoard.slots)[number], i: number) => slotFace(g, slot, i, board));
  }

  function pinStrip(row: (typeof ArenaBoard.pinRows)[number], w: number, h: number) {
    const strip = document.createElement("canvas");
    strip.width = w;
    strip.height = Math.ceil((19 * h) / height);
    const g = strip.getContext("2d");
    g.setTransform(w / width, 0, 0, h / height, 0, 0);
    g.translate(0, 7 - row[0].y);
    for (const pin of row) drawPin(g, pin);
    return strip;
  }

  function backing(canvas: HTMLCanvasElement, board: typeof ArenaBoard) {
    let box = sizes.get(canvas);
    if (!box || !observer) {
      box = canvas.getBoundingClientRect();
      if (observer) {
        sizes.set(canvas, box);
        observer.observe(canvas);
      }
    }
    const scale = Math.min(2.5, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(box.width * scale)),
      h = Math.max(1, Math.round(box.height * scale));
    let entry = cache.get(canvas);
    const override = plates.get(canvas);
    const image = override?.naturalWidth ? override : art.board;
    if (entry?.w === w && entry.h === h && entry.board === image && entry.hardware === art.hardware)
      return entry;
    canvas.width = w;
    canvas.height = h;
    const plate = document.createElement("canvas");
    plate.width = w;
    plate.height = h;
    const pg = plate.getContext("2d");
    pg.setTransform(w / width, 0, 0, h / height, 0, 0);
    paintPlate(pg, board, image);
    // The two stagger patterns repeat. Only these two narrow sprites move.
    const strips = board.pinRows
      .slice(0, 2)
      .map((row: (typeof ArenaBoard.pinRows)[number]) => pinStrip(row, w, h));
    entry = { plate, strips, w, h, board: image, hardware: art.hardware };
    cache.set(canvas, entry);
    return entry;
  }

  function token(
    g: CanvasRenderingContext2D,
    x: number,
    y: number,
    angle: number,
    diameter: number,
    heavy = false,
  ) {
    const r = diameter / 2;
    g.save();
    g.translate(x, y);
    g.fillStyle = "rgba(20,10,15,.48)";
    g.beginPath();
    g.ellipse(2.1, 3.6, r * 1.05, r * 0.94, 0, 0, 2 * Math.PI);
    g.fill();
    g.scale(1, 0.95);
    const brass = g.createLinearGradient(-r, -r, r * 0.6, r);
    brass.addColorStop(0, "#fff1ac");
    brass.addColorStop(0.42, heavy ? "#ffc378" : "#ffd568");
    brass.addColorStop(1, heavy ? "#a9602d" : "#aa6e29");
    g.fillStyle = "#815224";
    g.beginPath();
    g.arc(0, 0.9, r, 0, 2 * Math.PI);
    g.fill();
    g.fillStyle = brass;
    g.beginPath();
    g.arc(0, -0.3, r - 0.45, 0, 2 * Math.PI);
    g.fill();
    g.strokeStyle = "#fff1b1";
    g.lineWidth = 0.9;
    g.beginPath();
    g.arc(0, -0.3, r - 0.8, 2.9, 5.15);
    g.stroke();
    g.strokeStyle = "#9c642c";
    g.lineWidth = heavy ? 1.4 : 0.75;
    g.beginPath();
    g.arc(0, 0, r * 0.72, 0, 2 * Math.PI);
    g.stroke();
    // The stamped diamond turns with the rigid body; the overhead rim highlight stays fixed.
    g.rotate(angle);
    g.fillStyle = "#a96d2e";
    g.beginPath();
    g.moveTo(0, -r * 0.52);
    g.lineTo(r * 0.29, 0);
    g.lineTo(0, r * 0.52);
    g.lineTo(-r * 0.29, 0);
    g.closePath();
    g.fill();
    g.restore();
  }

  function showFlight(g: CanvasRenderingContext2D, flight: Flight, alpha: number, r: number) {
    const { x, y } = flightPosition(flight, alpha);
    const angle = flight.prevAngle + (flight.angle - flight.prevAngle) * alpha;
    const hit = flight.pinHit;
    const age = hit && hit.age - (1 - alpha) / 60;
    if (!reduced.matches && hit && age >= 0 && age < 0.115) {
      const cx = hit.baseX === undefined ? hit.x : hit.baseX + poses[hit.row].x;
      const normal = Math.atan2(hit.ny ?? -1, hit.nx ?? 0);
      const reach = ArenaBoard.pinRows[hit.row]?.[0].r ?? 4;
      g.save();
      g.globalAlpha = (1 - age / 0.115) * Math.min(1, hit.speed / 95);
      g.strokeStyle = "#fff0ba";
      g.lineWidth = 1.45;
      g.beginPath();
      g.arc(cx, hit.y, reach + 0.8, normal - 0.68, normal + 0.68);
      g.stroke();
      g.restore();
    }
    token(g, x, y, angle, 2 * r, flight.heavy);
  }

  function showScore(g: CanvasRenderingContext2D, hit: Team["impacts"][number], board: typeof ArenaBoard) {
    const slot = board.slots[hit.slot];
    if (!slot) return;
    const t = Math.min(1, Math.max(0, 1 - hit.life / 0.65));
    const w = slot.right - slot.left,
      cx = slot.left + w / 2;
    const rim = board.scoreY + 4;
    g.save();
    g.globalAlpha = 0.5 * (1 - t);
    g.fillStyle = "#ffce60";
    g.fillRect(slot.left + 1, rim, w - 2, 2);
    g.globalAlpha = Math.min(1, (1 - t) * 3);
    g.font = "800 13px system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "bottom";
    g.lineJoin = "round";
    g.lineWidth = 2.6;
    g.strokeStyle = "#28161c";
    g.fillStyle = "#ffdf86";
    const text = "+" + slot.score,
      y = board.slotTop - 3 - 12 * t;
    g.strokeText(text, cx, y);
    g.fillText(text, cx, y);
    g.restore();
  }

  function draw(canvas: HTMLCanvasElement, team: Team, alpha = 1, racks?: typeof poses, aim?: number) {
    const board = ArenaBoard;
    if (!canvas || !team || !board) return;
    const layer = backing(canvas, board);
    const scene = frameScene(canvas, width, height);
    scene.sprite(layer.plate, 0, 0, width, height);
    if (racks) racks.forEach((rack, i) => Object.assign(poses[i], rack));
    else board.samplePinRows(team, team.time - (1 - alpha) / 60, poses);
    for (let i = 0; i < poses.length; i++) {
      const strip = layer.strips[i % 2];
      scene.sprite(strip, poses[i].x, board.pinRows[i][0].y - 7, width, (strip.height * height) / layer.h);
    }
    scene.layer((g) => {
      for (const coin of team.chute) {
        const u = coin.progress / 0.78;
        if (u <= 1) {
          const x = 437 + 24 * Math.min(1, u * 5) - 13 * Math.max(0, (u - 0.91) / 0.09);
          token(g, x, u * height, coin.spread * 2 * Math.PI, 8);
        }
      }
      let belowRim = false;
      for (const flight of team.flights) {
        if (flight.queued) continue;
        showFlight(g, flight, alpha, board.coinRadius);
        if (flight.y + board.coinRadius > board.scoreY + 4) belowRim = true;
      }
      if (belowRim) {
        // Hide the token behind the retaining lip as it passes through to the shelf.
        const top = Math.floor(((board.scoreY + 4) * layer.h) / height);
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.drawImage(layer.plate, 0, top, layer.w, layer.h - top, 0, top, layer.w, layer.h - top);
        g.setTransform(layer.w / width, 0, 0, layer.h / height, 0, 0);
      }
      const x = board.spoutX(aim ?? team.players[0].aim);
      if (art.hardware) g.drawImage(art.hardware, 0, 151, 146, 107, x - 27, -1, 54, 38);
      else {
        g.fillStyle = "#c59050";
        g.fillRect(x - 15, 4, 30, 19);
        g.fillRect(x - 7, 15, 14, 17);
      }
      for (const hit of team.impacts) showScore(g, hit, board);
    });
    scene.render();
  }
  function detach(canvas: HTMLCanvasElement) {
    observer?.unobserve(canvas);
    sizes.delete(canvas);
  }
  return { draw, ready, detach, aimRail, setPlate };
})();
