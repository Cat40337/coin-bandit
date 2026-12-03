import { angularAcceleration, releaseAngle } from "./tower-contact";
import { DeckIndex } from "./footprints";
import type { Piece, Layer, Kind, Team, Landing, Payout, Impact, Discharge } from "../core/model";

// Positions are in table coordinates. Air is the height of the bottom of a piece
// above its current deck. A settled pile moves as one body and retains each disc's offset.
interface PreviousPose {
  x: number;
  y: number;
  air: number;
  upper: boolean;
  kind: Kind;
  bottom?: number;
  buried?: number;
  bearingZ?: number;
  shadowZ?: number;
  restingOnPiece?: boolean;
  nextRise?: number;
  glint?: number;
  supported?: boolean;
  airIndex?: number;
  near?: Piece[];
  beforeContactX?: number;
  beforeContactY?: number;
  merged?: boolean;
}
interface CabinetOptions {
  width?: number;
  front?: number;
  period?: number;
  back?: number;
  radius?: number;
  thickness?: number;
  shelfHeight?: number;
  stroke?: number;
  edge?: number;
  lipTravel?: number;
  spillStacks?: boolean;
  continuousClock?: boolean;
}
function createPusherPhysics(cabinet: CabinetOptions = {}) {
  const WIDTH = cabinet.width ?? 480,
    FRONT = cabinet.front ?? 291,
    PERIOD = cabinet.period ?? 3.8,
    BACK = cabinet.back ?? 0;
  const RADIUS = cabinet.radius ?? 12,
    DIAMETER = 2 * RADIUS,
    THICKNESS = cabinet.thickness ?? 3.8,
    MAX_STACK = 4;
  // A small contact allowance keeps tangent discs from correcting round-off on every pass.
  const CONTACT_SLOP = 0.12,
    REST_TICKS = 16;
  // The calibrated table uses different units across its width and depth.
  // Resolve horizontal contacts in disc units; store and project y in table units.
  const DEPTH_SCALE = 0.64,
    DEPTH_RADIUS = RADIUS * DEPTH_SCALE;
  const RING_SIZE = 6,
    TOWER_LAYERS = 16,
    TOWER_HEIGHT = TOWER_LAYERS * THICKNESS;
  const TOWER_RISE_SECONDS = 3;
  const TOWER_PUSH_LOAD_SCALE = 0.5;
  // A little clearance lets a centred token travel all the way down the bore.
  const ringRadius = DIAMETER + 1;
  const ring = Array.from({ length: RING_SIZE }, (_, slot) => {
    const angle = ((slot * 2 + 1) * Math.PI) / RING_SIZE;
    const next = angle + Math.PI / RING_SIZE;
    const x = ringRadius * Math.cos(angle),
      y = ringRadius * Math.sin(angle) * DEPTH_SCALE;
    return {
      x,
      y,
      stagger: { x: ringRadius * Math.cos(next) - x, y: ringRadius * Math.sin(next) * DEPTH_SCALE - y },
    };
  });
  const previous = new WeakMap<Piece, PreviousPose>();
  const previousRises = new WeakMap<Team, number>();
  const atRest = (p: Piece) => p.quiet >= REST_TICKS;
  const staticFriction = (p: Piece) => (p.stack > 1 ? 64 : 33);
  const RAMP_START = FRONT - 32;
  const SHELF_HEIGHT = cabinet.shelfHeight ?? 24;
  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
  const drivePhase = (time: number) => (1 - Math.cos((time * 2 * Math.PI) / PERIOD)) / 2;
  const extension = (time: number) => (cabinet.stroke ?? 46) * drivePhase(time);
  const shelfEdge = (time: number) => (cabinet.edge ?? 79) + extension(time);
  const towerY = shelfEdge(PERIOD / 2) + DEPTH_RADIUS + ringRadius * DEPTH_SCALE + 0.5;
  // The gate reaches its lowest point as the pusher finishes its forward stroke.
  const lipRise = (time: number) => 3 + (cabinet.lipTravel ?? 24) * (1 - drivePhase(time));
  const gateRise = (state: Team) =>
    state.fixedOutlet ? 3 : lipRise(state.time) * (1 - (state.gateBlend || 0)) + 3 * (state.gateBlend || 0);
  const rampFraction = (y: number) => clamp((y - RAMP_START) / (FRONT - RAMP_START), 0, 1);
  function rampHeight(y: number, rise: number) {
    const u = rampFraction(y);
    return u * (rise - 3 + 3 * u);
  }
  // A rigid base bridges the convex gate ramp between its rearmost contact
  // and the last metal at the crest. Project its mass centre onto that chord.
  function towerBearing(y: number, height: number, reach: number, rise: number) {
    const back = Math.min(FRONT, y - reach),
      front = Math.min(FRONT, y + reach);
    const grade =
      front > back ? ((rampHeight(front, rise) - rampHeight(back, rise)) * DEPTH_SCALE) / (front - back) : 0;
    const angle = -Math.atan(grade);
    return {
      angle,
      overhang: y + height * 0.5 * Math.sin(angle) * DEPTH_SCALE - FRONT,
      base: rampHeight(front, rise) + ((y - front) * grade) / DEPTH_SCALE,
    };
  }
  function rampSlope(y: number, rise: number) {
    if (y <= RAMP_START) return 0;
    return (rise - 3 + 6 * rampFraction(y)) / (FRONT - RAMP_START);
  }
  // The underside of a disc rests on a chord of the curved ramp. At the
  // hinge or crest its centre alone does not describe the supported surface.
  function supportSlope(y: number, rise: number) {
    if (y + DEPTH_RADIUS <= RAMP_START || y - DEPTH_RADIUS >= FRONT) return 0;
    const back = y - DEPTH_RADIUS,
      front = Math.min(y + DEPTH_RADIUS, FRONT);
    return (rampHeight(front, rise) - rampHeight(back, rise)) / (front - back);
  }
  function supportHeight(y: number, rise: number, kind?: Kind) {
    if (y + DEPTH_RADIUS <= RAMP_START) return 0;
    if (y >= FRONT) return rise;
    const front = Math.min(y + DEPTH_RADIUS, FRONT);
    const high = rampHeight(front, rise);
    // Gems stay upright. Their flat foot meets the uphill side first.
    return kind && kind !== "coin" ? high : high - (front - y) * supportSlope(y, rise);
  }
  const deckHeight = (p: Pick<Piece, "upper" | "y" | "kind" | "buried" | "bearingZ">, rise: number) =>
    (p.bearingZ ?? (p.upper ? SHELF_HEIGHT : supportHeight(p.y, rise, p.kind))) - (p.buried || 0);
  function coinSlope(y: number, rise: number, bottom: number) {
    if (y + DEPTH_RADIUS <= RAMP_START || y > FRONT) return 0;
    const clearance = Math.max(0, bottom - supportHeight(y, rise, "coin"));
    const uphill = Math.min(DEPTH_RADIUS, FRONT - y);
    return Math.max(0, supportSlope(y, rise) - clearance / Math.max(0.001, uphill));
  }
  function renderRise(state: Team, alpha: number) {
    const now = gateRise(state),
      before = previousRises.get(state) ?? now;
    return before + (now - before) * alpha;
  }
  function renderBottom(p: Piece, y: number, rise: number, alpha: number) {
    const old = previous.get(p);
    if (!old) return deckHeight(p, rise) + p.air;
    if (old.bearingZ !== undefined || p.bearingZ !== undefined)
      return old.bottom + (deckHeight(p, rise) + p.air - old.bottom) * alpha;
    const buried = old.buried + ((p.buried || 0) - old.buried) * alpha;
    const base = (p.upper ? SHELF_HEIGHT : supportHeight(y, rise, p.kind)) - buried;
    if (old.upper === p.upper && old.air === 0 && p.air === 0) return base;
    const now = deckHeight(p, old.nextRise) + p.air;
    const z = old.bottom + (now - old.bottom) * alpha;
    return !old.upper && !p.upper ? Math.max(base, z) : z;
  }
  function startDischarge(p: Piece, rise: number, dt: number) {
    const old = previous.get(p),
      z = deckHeight(p, rise);
    const grade = p.kind === "coin" ? supportSlope(FRONT, rise) : 0;
    const vz = old ? (z - old.bottom) / dt : p.vy * grade;
    return {
      x: p.x,
      y: p.y,
      z,
      oldX: old?.x ?? p.x,
      oldY: old?.y ?? p.y,
      oldZ: old?.bottom ?? z,
      vx: p.vx,
      vy: Math.max(0, p.vy),
      vz,
      grade,
      startGrade: grade,
      age: 0,
    };
  }
  function advanceDischarge(f: Omit<Discharge, "stack" | "tone">, dt: number, rise: number) {
    f.oldX = f.x;
    f.oldY = f.y;
    f.oldZ = f.z ?? rise;
    f.age += dt;
    // The centre has tipped past the crest, but the trailing rim still
    // touches metal. Only after that rim clears can the whole base free-fall.
    if (f.y - DEPTH_RADIUS < FRONT) f.vy += GRAVITY * DEPTH_SCALE * 0.45 * dt;
    f.x += f.vx * dt;
    f.y += f.vy * dt;
    f.vz = (f.vz ?? 0) - GRAVITY * dt;
    f.z = f.oldZ + f.vz * dt;
    const overhang = Math.max(0, f.y - FRONT);
    if (overhang < DEPTH_RADIUS) {
      const fraction = overhang / DEPTH_RADIUS;
      f.grade = f.kind === "coin" ? (f.startGrade ?? 0) * (1 - fraction) - fraction : 0;
      const supported = rise + overhang * f.grade;
      if (f.z < supported) {
        f.z = supported;
        f.vz = (f.z - f.oldZ) / dt;
      }
    }
  }
  // Towers already present in older saves have six straight layers.
  const towerLayers = (p: Piece) => (p.ringSlot === undefined ? 6 : TOWER_LAYERS);
  const stackLimit = (p: Piece) => (p.tower ? towerLayers(p) + MAX_STACK : MAX_STACK);

  function piece(
    x: number,
    y: number,
    upper: boolean,
    kind: Kind = "coin",
    stack: number = 1,
    tone: number = 0,
  ): Piece {
    return { x, y, upper, kind, stack, tone, vx: 0, vy: 0, air: 0, vz: 0 };
  }

  function overlapsLift(p: Piece, y = towerY) {
    if (p.upper) return false;
    const r = Math.hypot(p.x - WIDTH / 2, (p.y - y) / DEPTH_SCALE);
    // Reserve the whole lift for another tower. Loose coins in the bore stay on the floor.
    if (p.tower) return r < ringRadius + DIAMETER + RADIUS;
    return Math.abs(r - ringRadius) < DIAMETER;
  }

  function raiseTower(team: Team) {
    if (team.pieces.some((p) => p.tower && overlapsLift(p))) return false;
    // The first rising face meets loose pieces exactly at floor level. Let the
    // ordinary landing solver decide which balance on it and which slide away.
    for (const p of team.pieces) {
      if (p.air === 0 && overlapsLift(p)) {
        p.air = CONTACT_SLOP / 2;
        p.quiet = 0;
      }
    }
    const id = team.pieces.reduce((max, p) => Math.max(max, p.ringId || 0), 0) + 1;
    team.pieces.push(...makeRing(WIDTH / 2, towerY, id, TOWER_HEIGHT));
    return true;
  }

  function makeRing(x: number, y: number, id: number, buried: number) {
    return ring.map((seat, slot) => {
      const column = piece(x + seat.x, y + seat.y, false, "coin", TOWER_LAYERS, 1);
      column.tower = true;
      column.ringSlot = slot;
      column.ringId = id;
      if (buried) column.buried = buried;
      return column;
    });
  }

  function openingBoard(pieces: Piece[]) {
    const x = WIDTH * 0.34,
      y = FRONT - ringRadius * DEPTH_SCALE - DEPTH_RADIUS;
    const tower = makeRing(x, y, 1, 0);
    const clear = pieces.filter(
      (p) =>
        p.upper ||
        !tower.some((column) => {
          const dx = p.x - column.x,
            dy = p.y - column.y;
          if (Math.hypot(dx, dy / DEPTH_SCALE) < DIAMETER) return true;
          const stagger = ring[column.ringSlot].stagger;
          return p.stack > 1 && Math.hypot(dx - stagger.x, (dy - stagger.y) / DEPTH_SCALE) < DIAMETER;
        }),
    );
    return clear.concat(tower);
  }

  const outlet = {
    x: (aim: number) => 19 + (aim / 100) * (WIDTH - 38),
    y: 12,
    air: 49,
  };
  function launchCoin(aim: number, time: number, scatter = Math.random()) {
    const coin = piece(outlet.x(aim), outlet.y, true);
    coin.air = outlet.air;
    coin.vz = -8;
    coin.vx = (scatter - 0.5) * 13;
    coin.vy = 24 + extension(time) * 0.28;
    return coin;
  }

  // A clear drop from the spout takes about 0.31 s at the game's scale.
  const GRAVITY = 960;
  const BALANCE_RADIUS = RADIUS * 0.85;
  const centered: Layer = Object.freeze({ x: 0, y: 0 });
  const tipAngle = (p: Pick<Piece, "tipTime" | "tipAngle">) =>
    p.tipAngle ?? Math.min(1.24, p.tipTime * (0.4 + 0.36 * p.tipTime));
  function layerOffset(
    p: Pick<Piece, "ringSlot" | "layers" | "tipTime" | "tipAngle" | "bearingAngle" | "driveAngle">,
    layer: number,
  ): Layer {
    const offset: Layer =
      p.layers?.[layer - 1] ||
      (p.ringSlot !== undefined && layer < TOWER_LAYERS && layer % 2 ? ring[p.ringSlot].stagger : centered);
    if (p.driveAngle && offset !== centered) {
      const cos = Math.cos(p.driveAngle),
        sin = Math.sin(p.driveAngle);
      return {
        x: offset.x * cos - (offset.y / DEPTH_SCALE) * sin,
        y: offset.x * sin * DEPTH_SCALE + offset.y * cos,
        tone: offset.tone,
      };
    }
    const tilt = p.tipTime === undefined ? p.bearingAngle : tipAngle(p);
    if (!tilt || !layer) return offset;
    return { ...offset, y: offset.y * Math.cos(tilt) + layer * THICKNESS * Math.sin(tilt) * DEPTH_SCALE };
  }
  function layerHeight(p: Piece, layer: number) {
    const tilt = p.tipTime === undefined ? p.bearingAngle : tipAngle(p);
    if (!tilt) return layer * THICKNESS;
    const seat =
      p.layers?.[layer - 1] ?? (p.ringSlot !== undefined && layer % 2 ? ring[p.ringSlot].stagger : centered);
    return layer * THICKNESS * Math.cos(tilt) - (seat.y / DEPTH_SCALE) * Math.sin(tilt);
  }

  function shedTower(p: Piece, pieces: Piece[], rise: number, dt: number) {
    p.tipTime += dt;
    if (p.tipAngle !== undefined) {
      p.tipOmega +=
        angularAcceleration(
          p.tipLayers * THICKNESS,
          ringRadius + RADIUS,
          p.tipOffset,
          p.tipAngle,
          p.tipOmega,
        ) * dt;
      p.tipAngle += p.tipOmega * dt;
      const y = FRONT + p.tipOffset * DEPTH_SCALE;
      const supported = towerBearing(y, p.tipLayers * THICKNESS, (ringRadius + RADIUS) * DEPTH_SCALE, rise);
      if (p.tipAngle < supported.angle) {
        p.tipOmega = Math.max(0, p.tipOmega + (supported.angle - p.tipAngle) / dt);
        p.tipAngle = supported.angle;
      }
      p.y = FRONT + p.tipBase * Math.cos(p.tipAngle) * DEPTH_SCALE;
      p.bearingZ = rise - p.tipBase * Math.sin(p.tipAngle);
    }
    const slot = ring[p.ringSlot];
    const lag = slot ? 0.07 * (1 - slot.y / (ringRadius * DEPTH_SCALE)) : 0;
    // Courses share a release window. Loose coins start at their visible
    // positions and can still land on the table or on one another.
    while (p.stack > 1) {
      const layer = p.stack - 1,
        depth = p.tipLayers - p.stack;
      const along = (slot?.y || 0) / DEPTH_SCALE;
      if (
        p.tipAngle !== undefined
          ? p.tipAngle < releaseAngle(layer * THICKNESS, RADIUS, along, ringRadius)
          : p.tipTime < 0.3 + lag + Math.floor(depth / 4) * 0.32 + (depth % 4) * 0.035
      )
        break;
      const offset = layerOffset(p, layer);
      const disc = piece(p.x + offset.x, p.y + offset.y, false, "coin", 1, offset.tone ?? p.tone);
      disc.air = Math.max(0.01, deckHeight(p, rise) + layerHeight(p, layer) - deckHeight(disc, rise));
      disc.vx = p.vx;
      if (p.tipBase !== undefined) {
        // The departing disc inherits the tangent velocity about the real gate pivot.
        disc.vy = p.tipOmega * (p.bearingZ + layerHeight(p, layer) - rise) * DEPTH_SCALE;
        disc.vz = (-p.tipOmega * (disc.y - FRONT)) / DEPTH_SCALE;
        disc.tilt = p.tipAngle;
        disc.omega = p.tipOmega;
      } else {
        disc.vx += slot ? (slot.x / ringRadius) * 8 : 0;
        disc.vy = p.vy + Math.sqrt(2 * GRAVITY * layer * THICKNESS) * DEPTH_SCALE * 0.82;
        disc.vz = -layer * THICKNESS * Math.sin(tipAngle(p)) * 0.5;
      }
      pieces.push(disc);
      p.stack--;
      p.layers?.pop();
    }
    if (p.stack === 1) {
      if (p.tipBase !== undefined) {
        p.air = Math.max(0, p.bearingZ - supportHeight(p.y, rise, "coin"));
        p.tilt = p.tipAngle;
        p.omega = p.tipOmega;
        p.vy = -p.tipOmega * p.tipBase * Math.sin(p.tipAngle) * DEPTH_SCALE;
        p.vz = -p.tipOmega * p.tipBase * Math.cos(p.tipAngle);
      }
      delete p.tipBase;
      delete p.bearingZ;
      delete p.bearingAngle;
      delete p.layers;
      delete p.tower;
      delete p.ringId;
      delete p.ringSlot;
      delete p.tipTime;
      delete p.tipLayers;
      delete p.tipAngle;
      delete p.tipOmega;
      delete p.tipOffset;
    }
  }

  // Time at which a descending flat bottom crosses a horizontal cap. Coordinates
  // at impact, rather than the end of the step, decide whether the discs overlap.
  function capTime(oldGap: number, newGap: number) {
    if (oldGap < -CONTACT_SLOP || newGap > 0) return null;
    return oldGap > 0 ? oldGap / (oldGap - newGap) : 0;
  }

  function settleLanding(
    coin: Piece,
    pieces: Piece[],
    oldBottom: number,
    previousRise: number,
    rise: number,
    deckSpeed: number,
    edge: number,
    dt: number,
  ) {
    const floor = deckHeight(coin, rise),
      bottom = floor + coin.air;
    const start = previous.get(coin);
    let support,
      layer,
      first = Infinity,
      distance = Infinity;
    for (const other of start.near) {
      if (other.air !== 0 || previous.get(other).merged) continue;
      const from = previous.get(other) || other;
      for (let i = other.stack - 1; i >= 0; i--) {
        const cap = layerHeight(other, i) + THICKNESS,
          top = deckHeight(other, rise) + cap;
        if (top <= floor) break;
        const offset = layerOffset(other, i);
        if (
          top <= oldBottom + CONTACT_SLOP &&
          (other.x + offset.x - coin.x) ** 2 + ((other.y + offset.y - coin.y) / DEPTH_SCALE) ** 2 <=
            RADIUS * RADIUS
        )
          start.shadowZ = Math.max(start.shadowZ, top);
        const t = capTime(oldBottom - deckHeight(from, previousRise) - cap, bottom - top);
        if (t === null || t > first) continue;
        const dx = start.x - from.x + (coin.x - start.x - (other.x - from.x)) * t - offset.x;
        const dy = start.y - from.y + (coin.y - start.y - (other.y - from.y)) * t - offset.y;
        const d = Math.hypot(dx, dy / DEPTH_SCALE);
        if (d >= DIAMETER - CONTACT_SLOP || (t === first && d >= distance)) continue;
        support = other;
        layer = i;
        first = t;
        distance = d;
        break;
      }
    }
    if (!support) {
      if (coin.air > 0) return null;
      if (!coin.upper && !start.upper && start.y <= FRONT && coin.y > FRONT) {
        // Sweep the base against the moving ramp up to its real edge. Landing
        // at the end of a fast step can otherwise place a token inside the
        // metal and award it on the far side in the very same tick.
        const dy = coin.y - start.y;
        let lo = 0,
          hi = (FRONT - start.y) / dy;
        const gap = (t: number) =>
          oldBottom +
          (bottom - oldBottom) * t -
          supportHeight(start.y + dy * t, previousRise + (rise - previousRise) * t, coin.kind);
        if (gap(hi) <= 0) {
          for (let i = 0; i < 10; i++) {
            const mid = (lo + hi) / 2;
            if (gap(mid) > 0) lo = mid;
            else hi = mid;
          }
          coin.x = start.x + (coin.x - start.x) * hi;
          coin.y = start.y + dy * hi;
          const grade = supportSlope(coin.y, rise);
          const lift =
            (supportHeight(coin.y, rise, coin.kind) - supportHeight(coin.y, previousRise, coin.kind)) / dt;
          const into = Math.min(0, coin.vz - lift - coin.vy * grade);
          coin.vy += (into * grade * DEPTH_SCALE ** 2) / (1 + (grade * DEPTH_SCALE) ** 2);
        }
      }
      coin.air = coin.vz = 0;
      if (coin.upper) coin.vy -= deckSpeed;
      return coin;
    }

    const offset = layerOffset(support, layer);
    const dx = coin.x - support.x - offset.x,
      dy = (coin.y - support.y - offset.y) / DEPTH_SCALE;
    const d = Math.hypot(dx, dy);
    const carrier = support.upper ? deckSpeed : 0;
    const relX = coin.vx - support.vx,
      relY = (coin.vy - support.vy - carrier) / DEPTH_SCALE;
    const speed = Math.hypot(relX, relY);
    if (
      coin.kind === "coin" &&
      support.kind === "coin" &&
      support.tipTime === undefined &&
      support.driveAngle === undefined &&
      layer === support.stack - 1 &&
      support.stack + coin.stack <= stackLimit(support) &&
      d <= BALANCE_RADIUS &&
      speed < 55 &&
      Math.hypot(coin.x - support.x, (coin.y - support.y) / DEPTH_SCALE) <=
        (support.ringSlot === undefined ? RADIUS : DIAMETER)
    ) {
      // Keep each disc where it actually came to rest, including its face.
      support.layers ??= [];
      while (support.layers.length < support.stack - 1) support.layers.push(null);
      for (let i = 0; i < coin.stack; i++) {
        const disc = layerOffset(coin, i);
        support.layers[support.stack - 1 + i] = {
          x: coin.x - support.x + disc.x,
          y: coin.y - support.y + disc.y,
          tone: disc.tone ?? coin.tone,
        };
      }
      const share = coin.stack / (support.stack + coin.stack);
      if (!support.buried) {
        support.vx += relX * share;
        support.vy += relY * share * DEPTH_SCALE;
      }
      support.quiet = 0;
      support.stack += coin.stack;
      return support;
    }

    const nx = d > 0.01 ? dx / d : speed > 0.01 ? relX / speed : 0;
    const ny = d > 0.01 ? dy / d : speed > 0.01 ? relY / speed : 1;
    const impact = Math.max(0, -coin.vz);
    if (
      support.kind === "coin" &&
      layer === support.stack - 1 &&
      support.driveAngle === undefined &&
      support.stack > (support.buried ? towerLayers(support) : 1) &&
      distance > BALANCE_RADIUS &&
      impact * impact > 2 * GRAVITY * 6
    ) {
      // Lift the actual top disc from its current pose. Its launch velocity carries it clear.
      support.stack--;
      const loose = piece(
        support.x + offset.x,
        support.y + offset.y,
        support.upper,
        "coin",
        1,
        offset.tone ?? support.tone,
      );
      support.layers?.pop();
      loose.air = Math.max(
        0.01,
        deckHeight(support, rise) + layerHeight(support, layer) - deckHeight(loose, rise),
      );
      const kick = clamp(impact * 0.72, 58, 90);
      loose.vx = support.vx - nx * kick;
      loose.vy = support.vy + carrier - ny * kick * DEPTH_SCALE;
      loose.vz = 6;
      pieces.push(loose);
    }
    // The flat cap carries the whole footprint until it slides clear. Impact
    // transfers a short impulse; gravity then tips an off-centre disc toward the free edge.
    let rollX = nx,
      rollY = ny;
    if ((nx < 0 && coin.x <= RADIUS + CONTACT_SLOP) || (nx > 0 && coin.x >= WIDTH - RADIUS - CONTACT_SLOP)) {
      rollX = 0;
      if (Math.abs(rollY) < 0.25) rollY = 1;
    }
    if (rollY < 0 && coin.y <= (coin.upper ? BACK : edge) + DEPTH_RADIUS + CONTACT_SLOP) {
      rollY = 0;
      if (Math.abs(rollX) < 0.25) rollX = coin.x < WIDTH / 2 ? 1 : -1;
    }
    const len = Math.hypot(rollX, rollY);
    rollX /= len;
    rollY /= len;
    const outward = relX * rollX + relY * rollY;
    const kick = Math.max(0, impact * 0.12 - outward) + (outward < 65 ? 98 * dt : 0);
    coin.vx += kick * rollX;
    coin.vy += kick * rollY * DEPTH_SCALE;
    if (!support.buried) {
      support.vx -= (kick * rollX) / (support.stack * 2);
      support.vy -= (kick * rollY * DEPTH_SCALE) / (support.stack * 2);
    }
    support.quiet = 0;
    coin.air = Math.max(0, deckHeight(support, rise) + layerHeight(support, layer) + THICKNESS - floor);
    coin.vz = 0;
    start.restingOnPiece = true;
    return coin;
  }

  // Check the swept rims in the horizontal plane, then test their vertical
  // intervals at that same instant. Objects separated in height can pass freely.
  function airContact(a: Piece, b: Piece, oldRise: number, rise: number, deckSpeed: number) {
    const sa = previous.get(a),
      sb = previous.get(b);
    if (!sa || !sb) return;
    const dx = sa.x - sb.x,
      dy = (sa.y - sb.y) / DEPTH_SCALE;
    const mx = a.x - b.x - dx,
      my = (a.y - b.y) / DEPTH_SCALE - dy;
    const reach = DIAMETER + (b.ringSlot !== undefined ? DIAMETER : b.layers ? RADIUS : 0);
    if (Math.abs(dx) > reach + Math.abs(mx) || Math.abs(dy) > reach + Math.abs(my)) return;
    const za = deckHeight(sa, oldRise) + sa.air,
      zb = deckHeight(sb, oldRise) + sb.air;
    const endA = deckHeight(a, rise) + a.air,
      endB = deckHeight(b, rise) + b.air;
    // Two flying discs can catch one another vertically, before either reaches a deck.
    if (a.air > 0 && b.air > 0) {
      const above = za >= zb ? a : b,
        below = above === a ? b : a;
      const gap = Math.abs(za - zb) - below.stack * THICKNESS;
      const endGap = (above === a ? endA - endB : endB - endA) - below.stack * THICKNESS;
      const t = capTime(gap, endGap);
      if (t !== null && Math.hypot(dx + mx * t, dy + my * t) < DIAMETER - CONTACT_SLOP) {
        const share = below.stack / (above.stack + below.stack);
        const lowerMove = Math.min(below.air, -endGap * (1 - share));
        below.air -= lowerMove;
        above.air += -endGap - lowerMove;
        const vz = above.vz * (1 - share) + below.vz * share;
        above.vz = vz;
        below.vz = below.air > 0 ? vz : 0;
        return;
      }
    }
    for (let i = 0; i < b.stack; i++) {
      const off = layerOffset(b, i),
        x = dx - off.x,
        y = dy - off.y / DEPTH_SCALE;
      const c = x * x + y * y - DIAMETER * DIAMETER,
        dot = x * mx + y * my;
      let t = 0;
      if (c > 0) {
        const v2 = mx * mx + my * my,
          disc = dot * dot - v2 * c;
        if (dot >= 0 || disc < 0) continue;
        t = c / (-dot + Math.sqrt(disc));
        if (t > 1) continue;
      }
      const z = za - zb + (endA - endB - (za - zb)) * t - layerHeight(b, i);
      if (z >= THICKNESS - CONTACT_SLOP || z + a.stack * THICKNESS <= CONTACT_SLOP) continue;
      const hx = x + mx * t,
        hy = y + my * t,
        distance = Math.hypot(hx, hy);
      const nx = distance > 0.001 ? hx / distance : 1,
        ny = distance > 0.001 ? hy / distance : 0;
      const aCarrier = a.air === 0 && a.upper ? deckSpeed : 0;
      const bCarrier = b.air === 0 && b.upper ? deckSpeed : 0;
      const closing = (b.vx - a.vx) * nx + ((b.vy + bCarrier - a.vy - aCarrier) * ny) / DEPTH_SCALE;
      const correction = Math.max(0, DIAMETER - CONTACT_SLOP - (x + mx) * nx - (y + my) * ny);
      if (closing <= 0 && correction <= 0) return;
      const share = b.buried || b.driveAngle !== undefined ? 1 : b.stack / (a.stack + b.stack);
      a.x += nx * correction * share;
      a.y += ny * correction * share * DEPTH_SCALE;
      b.x -= nx * correction * (1 - share);
      b.y -= ny * correction * (1 - share) * DEPTH_SCALE;
      if (closing > 0) {
        a.vx += nx * closing * share;
        a.vy += ny * closing * share * DEPTH_SCALE;
        b.vx -= nx * closing * (1 - share);
        b.vy -= ny * closing * (1 - share) * DEPTH_SCALE;
      }
      a.quiet = b.quiet = 0;
      return;
    }
  }

  function mobility(p: Piece, forward: number, rise: number) {
    if (p.driveAngle !== undefined || p.buried || atRest(p)) return 0;
    const grade = !p.upper && forward > 0 ? rampSlope(p.y, rise) : 0;
    const load = p.tower ? p.stack * TOWER_PUSH_LOAD_SCALE : p.stack * p.stack;
    return 1 / (load * (1 + 5 * grade));
  }

  function freeNormalY(p: Piece, direction: number, edge: number) {
    const back = p.upper ? BACK + DEPTH_RADIUS : edge + DEPTH_RADIUS;
    if (direction < 0 && p.y <= back + CONTACT_SLOP) return 0;
    const stop = FRONT - DEPTH_RADIUS * 0.45;
    if (
      !cabinet.spillStacks &&
      !p.upper &&
      !p.tower &&
      direction > 0 &&
      p.stack > 1 &&
      p.y >= stop - CONTACT_SLOP
    )
      return 0;
    return direction;
  }

  function contact(a: Piece, b: Piece, edge: number, rise: number, impact: Impact) {
    const baseX = a.x - b.x,
      baseY = (a.y - b.y) / DEPTH_SCALE;
    let dx = baseX,
      dy = baseY,
      squared = dx * dx + dy * dy;
    if (a.ringSlot !== undefined || b.ringSlot !== undefined) {
      if (squared > (DIAMETER * 3) ** 2) return;
      // A buried layer cannot shove coins at floor height. Compare only discs
      // whose vertical intervals actually overlap, including the stagger.
      squared = Infinity;
      const za = deckHeight(a, rise),
        zb = deckHeight(b, rise);
      const floor = Math.max(za + (a.buried || 0), zb + (b.buried || 0));
      for (let i = 0; i < a.stack; i++) {
        const z = za + layerHeight(a, i);
        if (z + THICKNESS <= floor + CONTACT_SLOP) continue;
        const u = layerOffset(a, i);
        for (let j = 0; j < b.stack; j++) {
          const otherZ = zb + layerHeight(b, j);
          if (
            otherZ + THICKNESS <= Math.max(floor, z) + CONTACT_SLOP ||
            otherZ >= z + THICKNESS - CONTACT_SLOP
          )
            continue;
          const v = layerOffset(b, j);
          const x = baseX + u.x - v.x,
            y = baseY + (u.y - v.y) / DEPTH_SCALE,
            d = x * x + y * y;
          if (d < squared) {
            dx = x;
            dy = y;
            squared = d;
          }
        }
      }
    } else if (a.layers || b.layers) {
      for (let i = 1; i < Math.min(a.stack, b.stack); i++) {
        const left = layerOffset(a, i),
          right = layerOffset(b, i);
        const x = baseX + left.x - right.x,
          y = baseY + (left.y - right.y) / DEPTH_SCALE,
          d = x * x + y * y;
        if (d < squared) {
          dx = x;
          dy = y;
          squared = d;
        }
      }
    }
    if (squared > (DIAMETER + CONTACT_SLOP) ** 2) return;
    const distance = Math.sqrt(squared);
    const nx = distance > 0 ? dx / distance : 0,
      ny = distance > 0 ? dy / distance : 1;
    if (!a.upper) {
      if (ny > 0.45) previous.get(a).supported = true;
      if (ny < -0.45) previous.get(b).supported = true;
    }
    const overlap = DIAMETER - distance;
    if (overlap <= 0 || (atRest(a) && atRest(b))) return;
    const closing = (b.vx - a.vx) * nx + ((b.vy - a.vy) * ny) / DEPTH_SCALE;
    // A sleeping contact supports light loads. Wake it when another piece
    // actually impacts it or the advancing mechanism compresses the gap.
    if (overlap > 0.65 || (closing > 5 && overlap > CONTACT_SLOP)) {
      if (atRest(a)) a.quiet = 0;
      if (atRest(b)) b.quiet = 0;
    }
    const wa = mobility(a, ny, rise),
      wb = mobility(b, -ny, rise);
    // Remove the parts of the normal blocked by a rail or ledge. Otherwise the
    // solver separates into a wall and the following pass moves the coin back.
    const ax = (nx < 0 ? a.x <= RADIUS + CONTACT_SLOP : a.x >= WIDTH - RADIUS - CONTACT_SLOP) ? 0 : nx;
    const bx = (nx > 0 ? b.x <= RADIUS + CONTACT_SLOP : b.x >= WIDTH - RADIUS - CONTACT_SLOP) ? 0 : -nx;
    const ay = freeNormalY(a, ny, edge),
      by = freeNormalY(b, -ny, edge);
    const effective = wa * (ax * nx + ay * ny) - wb * (bx * nx + by * ny);
    if (effective <= 0) return;
    const inverse = 1 / Math.max(effective, (wa + wb) * 0.25);
    const separation = Math.min(2.5, Math.max(0, overlap - CONTACT_SLOP)) * 0.8 * inverse;
    a.x += ax * separation * wa;
    a.y += ay * separation * wa * DEPTH_SCALE;
    b.x += bx * separation * wb;
    b.y += by * separation * wb * DEPTH_SCALE;
    if (closing > 0) {
      if (impact && closing > 8) impact("rim", a.x, closing);
      // A fast strike between loose rims rebounds a little. Slow compression
      // and piles remain in contact through the pusher stroke.
      const rebound = a.stack === 1 && b.stack === 1 && closing > 22 ? 0.18 : 0;
      const impulse = (1 + rebound) * closing * inverse;
      if (closing > 16) {
        const strength = clamp((closing - 12) / 65, 0, 1);
        const pa = previous.get(a),
          pb = previous.get(b);
        pa.glint = Math.max(pa.glint, strength);
        pb.glint = Math.max(pb.glint, strength);
      }
      a.vx += ax * impulse * wa;
      a.vy += ay * impulse * wa * DEPTH_SCALE;
      b.vx += bx * impulse * wb;
      b.vy += by * impulse * wb * DEPTH_SCALE;
    }
  }

  function walls(p: Piece, edge: number, deckSpeed: number) {
    let left = RADIUS,
      right = WIDTH - RADIUS;
    if (p.ringSlot !== undefined && p.stack > 1) {
      const offset = ring[p.ringSlot].stagger.x;
      left = Math.max(left, RADIUS - offset);
      right = Math.min(right, WIDTH - RADIUS - offset);
    }
    if (p.layers) {
      for (const disc of p.layers) {
        if (!disc) continue;
        left = Math.max(left, RADIUS - disc.x);
        right = Math.min(right, WIDTH - RADIUS - disc.x);
      }
    }
    p.x = clamp(p.x, left, right);
    if (p.air > 0) return;
    const back = p.upper ? BACK + DEPTH_RADIUS : edge + DEPTH_RADIUS;
    if (p.y < back) {
      if (!atRest(p) || back - p.y > CONTACT_SLOP) {
        p.quiet = 0;
        p.vy = Math.max(p.vy, p.upper ? -deckSpeed : deckSpeed, 0);
      }
      p.y = back;
    }
    // A pile braces on the ledge. Its upper coins must be dislodged before
    // the last, now single, coin can tip off this shelf.
    if (!cabinet.spillStacks && !p.upper && !p.tower && p.stack > 1) {
      const stop = FRONT - DEPTH_RADIUS * 0.45;
      if (p.y > stop) {
        p.y = stop;
        p.vy = Math.min(0, p.vy);
      }
    }
  }

  // A grid reused across solver passes keeps each phone-frame local to touching discs.
  const cellWidth = DIAMETER + 2 * RADIUS;
  const cols = Math.ceil(WIDTH / cellWidth) + 2,
    rows = Math.ceil(FRONT / cellWidth) + 3;
  const cells = Array.from({ length: 2 * cols * rows }, (): Piece[] => []);
  const occupied: Piece[][] = [];
  const flightIndex = new DeckIndex(RADIUS, DEPTH_SCALE);
  function flightNeighbors(pieces: Piece[], airborne: Piece[]) {
    flightIndex.rebuild(pieces, previous);
    for (const piece of airborne) {
      const pose = previous.get(piece);
      flightIndex.nearby(piece, pose, DIAMETER + RADIUS, (pose.near ??= []));
    }
  }
  function solveContacts(
    pieces: Piece[],
    edge: number,
    deckSpeed: number,
    rise: number,
    rings: Map<number, Piece[]>,
    impact: Impact,
  ) {
    for (const cell of occupied) cell.length = 0;
    occupied.length = 0;
    for (const p of pieces) {
      walls(p, edge, deckSpeed);
      if (p.air > 0) continue;
      const col = clamp(Math.floor(p.x / cellWidth) + 1, 1, cols - 2);
      const row = clamp(Math.floor(p.y / cellWidth) + 1, 1, rows - 2);
      const key = (p.upper ? cols * rows : 0) + row * cols + col;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          for (const neighbor of cells[key + j * cols + i]) {
            // alignRing already holds these sectors together. Separating their
            // interlocked courses on a slope would push the whole tower uphill or back.
            if (p.ringId && p.ringId === neighbor.ringId && rings.get(p.ringId).length === RING_SIZE)
              continue;
            contact(p, neighbor, edge, rise, impact);
          }
        }
      }
      if (!cells[key].length) occupied.push(cells[key]);
      cells[key].push(p);
    }
  }

  // Staggered courses bridge the six sectors. Share horizontal motion while
  // the ring is intact; when a leading sector tips, the others can separate.
  function alignRing(sectors: Piece[]) {
    if (
      sectors.length !== RING_SIZE ||
      sectors.some((p) => p.tipTime !== undefined) ||
      sectors[0].buried ||
      sectors[0].driveAngle !== undefined
    )
      return;
    let x = 0,
      y = 0,
      vx = 0,
      vy = 0;
    for (const p of sectors) {
      const seat = ring[p.ringSlot];
      x += p.x - seat.x;
      y += p.y - seat.y;
      vx += p.vx;
      vy += p.vy;
    }
    for (const p of sectors) {
      const seat = ring[p.ringSlot];
      p.x = x / RING_SIZE + seat.x;
      p.y = y / RING_SIZE + seat.y;
      p.vx = vx / RING_SIZE;
      p.vy = vy / RING_SIZE;
    }
  }

  function step(
    state: Team,
    dt: number,
    onLanding: Landing,
    onPayout: Payout,
    impact?: Impact,
    obstacles?: (team: Team, edge: number, speed: number, rise: number, pass: number) => void,
    driveColumn?: (p: Piece) => void,
    liftPassenger?: (p: Piece, before: PreviousPose, rise: number) => boolean,
  ) {
    const before = extension(state.time);
    const previousRise = gateRise(state);
    previousRises.set(state, previousRise);
    if (state.gateRemaining > 0 || state.gateBlend > 0) {
      state.gateRemaining = Math.max(0, state.gateRemaining - dt);
      const target = state.gateRemaining > 0 ? 1 : 0;
      state.gateBlend += clamp(target - state.gateBlend, -3 * dt, 3 * dt);
    }
    state.time = cabinet.continuousClock ? state.time + dt : (state.time + dt) % PERIOD;
    const rise = gateRise(state);
    const after = extension(state.time),
      travel = after - before,
      deckSpeed = travel / dt,
      edge = shelfEdge(state.time);
    const pieces = state.pieces;
    let rings: Map<number, Piece[]>;
    for (const p of pieces) {
      if (p.ringId) {
        rings ??= new Map();
        if (!rings.has(p.ringId)) rings.set(p.ringId, []);
        rings.get(p.ringId).push(p);
      }
      let start = previous.get(p);
      if (!start) previous.set(p, (start = { x: p.x, y: p.y, air: p.air, upper: p.upper, kind: p.kind }));
      start.x = p.x;
      start.y = p.y;
      start.air = p.air;
      start.buried = p.buried || 0;
      start.bearingZ = p.bearingZ;
      start.kind = p.kind;
      start.nextRise = rise;
      start.shadowZ = deckHeight(p, previousRise);
      start.bottom = start.shadowZ + p.air;
      start.upper = p.upper;
      start.supported = false;
      start.restingOnPiece = false;
      start.glint = Math.max(0, (start.glint || 0) - 5 * dt);
      if (p.driveAngle !== undefined && driveColumn) {
        driveColumn(p);
        continue;
      }
      if (p.buried) {
        p.buried -= (towerLayers(p) * THICKNESS * dt) / TOWER_RISE_SECONDS;
        if (p.buried < 1e-8) delete p.buried;
        continue;
      }
      if (p.air > 0) continue;
      if (p.upper) p.y += travel;
      if (atRest(p)) continue;
      const pull = p.upper ? 0 : 115 * rampSlope(p.y, rise);
      const grip = staticFriction(p);
      if (Math.hypot(p.vx, p.vy) < 0.8 && pull <= grip) {
        p.vx = 0;
        p.vy = 0;
      } else {
        p.vy -= pull * dt;
        const speed = Math.hypot(p.vx, p.vy);
        const drag = Math.exp(-(p.stack > 1 ? 6 : 2.3) * dt);
        const retained = speed ? Math.max(0, drag - (grip * 0.72 * dt) / speed) : 0;
        p.vx *= retained;
        p.vy *= retained;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    const airborne = [];
    for (const p of pieces) {
      if (p.air <= 0) continue;
      previous.get(p).airIndex = airborne.length;
      airborne.push(p);
      const oldBottom = deckHeight(p, previousRise) + p.air;
      const nextX = p.x + p.vx * dt;
      p.x = clamp(nextX, RADIUS, WIDTH - RADIUS);
      if (p.x !== nextX) p.vx = 0;
      p.y += p.vy * dt;
      if (p.y < BACK + DEPTH_RADIUS) {
        p.y = BACK + DEPTH_RADIUS;
        p.vy = Math.max(0, p.vy);
      }
      p.vz -= GRAVITY * dt;
      const bottom = oldBottom + p.vz * dt;
      // An airborne piece changes reference surface without gaining height or
      // restarting its fall. Only the area actually covered by the shelf can catch it.
      if (oldBottom >= SHELF_HEIGHT && bottom < SHELF_HEIGHT) {
        const t = (oldBottom - SHELF_HEIGHT) / (oldBottom - bottom);
        const oldY = previous.get(p).y;
        p.upper = oldY + (p.y - oldY) * t <= edge - travel * (1 - t);
      } else if (bottom >= SHELF_HEIGHT) {
        p.upper = p.y <= edge;
      }
      if (!p.upper && bottom < SHELF_HEIGHT) {
        // As the disc tips past the rounded nose, its side progressively meets
        // the vertical pusher face. This also prevents a moving face swallowing it in mid-air.
        const depth = clamp(SHELF_HEIGHT - bottom, 0, RADIUS);
        const back = edge + DEPTH_SCALE * Math.sqrt(depth * (2 * RADIUS - depth));
        if (p.y < back) {
          p.y = back;
          p.vy = Math.max(p.vy, deckSpeed);
        }
      }
      p.air = bottom - deckHeight(p, rise);
    }
    if (liftPassenger) {
      for (const p of pieces) {
        if (p.tower || p.upper) continue;
        const start = previous.get(p);
        if (liftPassenger(p, start, rise)) start.restingOnPiece = true;
      }
      for (let i = airborne.length - 1; i >= 0; i--)
        if (previous.get(airborne[i]).restingOnPiece) airborne.splice(i, 1);
      for (let i = 0; i < airborne.length; i++) previous.get(airborne[i]).airIndex = i;
    }
    // Advance every trajectory before testing pairs so input order cannot cause a missed crossing.
    if (airborne.length) flightNeighbors(pieces, airborne);
    for (let i = 0; i < airborne.length; i++) {
      const p = airborne[i];
      for (const other of previous.get(p).near) {
        const old = previous.get(other);
        if (old.air > 0 && old.airIndex >= i) continue;
        airContact(p, other, previousRise, rise, deckSpeed);
      }
    }
    airborne.sort((a, b) => deckHeight(a, rise) + a.air - (deckHeight(b, rise) + b.air));
    for (const p of airborne) {
      if (p.vz > 0 && p.air > 0) continue;
      const start = previous.get(p);
      const oldBottom = deckHeight(start, previousRise) + start.air;
      const landingSpeed = -p.vz;
      const hit = settleLanding(p, pieces, oldBottom, previousRise, rise, deckSpeed, edge, dt);
      if (impact && hit && landingSpeed > 18) impact("land", p.x, landingSpeed);
      if (p.heavy && hit) {
        for (const near of pieces) {
          if (near === p || near.upper !== p.upper || near.air > 0 || near.buried) continue;
          const dx = near.x - p.x,
            dy = near.y - p.y;
          const distance = Math.hypot(dx, dy);
          if (distance >= 47) continue;
          const push = ((1 - distance / 47) * 120) / near.stack;
          near.quiet = 0;
          near.vx += (push * dx) / Math.max(1, distance);
          near.vy += push * (0.75 + (0.25 * dy) / Math.max(1, distance));
        }
        delete p.heavy;
      }
      if (hit && hit !== p) {
        start.merged = true;
        pieces.splice(pieces.indexOf(p), 1);
        onLanding(hit, true);
      } else if (p.air === 0) {
        onLanding(p, false);
      }
    }
    for (const p of airborne) previous.get(p).near.length = 0;
    for (const p of pieces) {
      if (p.air > 0) continue;
      const pose = previous.get(p);
      pose.beforeContactX = p.vx;
      pose.beforeContactY = p.vy;
    }
    for (let pass = 0; pass < 4; pass++) {
      solveContacts(pieces, edge, deckSpeed, rise, rings, impact);
      if (obstacles) obstacles(state, edge, deckSpeed, rise, pass);
      if (rings) for (const sectors of rings.values()) alignRing(sectors);
    }
    if (rings)
      for (const sectors of rings.values()) {
        if (
          sectors.length !== RING_SIZE ||
          sectors.some((p) => p.buried || p.driveAngle !== undefined || p.tipTime !== undefined)
        )
          continue;
        const y = sectors.reduce((n, p) => n + p.y, 0) / sectors.length;
        const height = (THICKNESS * sectors.reduce((n, p) => n + p.stack, 0)) / sectors.length;
        const bearing = towerBearing(y, height, (ringRadius + RADIUS) * DEPTH_SCALE, rise);
        for (const p of sectors) {
          p.bearingAngle = bearing.angle;
          p.bearingZ = bearing.base - ((p.y - y) / DEPTH_SCALE) * Math.tan(bearing.angle);
        }
        if (bearing.overhang > 0) {
          for (const p of sectors) {
            p.tipTime = 0;
            p.tipLayers = p.stack;
            p.tipAngle = bearing.angle;
            p.tipOffset = (y - FRONT) / (DEPTH_SCALE * Math.cos(bearing.angle));
            p.tipBase = (p.y - FRONT) / (DEPTH_SCALE * Math.cos(bearing.angle));
            p.tipOmega = Math.max(0, p.vy / (height * DEPTH_SCALE));
          }
        }
      }
    for (let i = pieces.length - 1; i >= 0; i--) {
      const p = pieces[i];
      walls(p, edge, deckSpeed);
      if (p.air > 0) continue;
      const start = previous.get(p);
      const carried = p.upper ? travel : 0;
      const dx = p.x - start.x,
        dy = p.y - start.y - carried;
      // Only the velocity present during integration can have been blocked.
      // An impulse received at the end of this tick travels on the next one.
      const speed = Math.hypot(p.vx, p.vy);
      if (speed > 0) {
        const before = clamp((start.beforeContactX * p.vx + start.beforeContactY * p.vy) / speed, 0, speed);
        const travelled = Math.max(0, (dx * p.vx + dy * p.vy) / (dt * speed));
        const keep = 1 - Math.max(0, before - travelled) / speed;
        p.vx *= keep;
        p.vy *= keep;
      }
      const supported = p.upper || 115 * rampSlope(p.y, rise) <= staticFriction(p) || start.supported;
      // At maximum compression the drive reverses. A supported, slow group can
      // stay packed in this pose instead of springing back into the retreating wall.
      const cycle = state.time % PERIOD;
      const unloading = p.upper ? cycle < dt : cycle >= PERIOD / 2 && cycle < PERIOD / 2 + dt;
      if (unloading && supported && Math.hypot(p.vx, p.vy) < 3 && Math.hypot(dx, dy) < 0.22) {
        p.quiet = REST_TICKS;
        p.vx = p.vy = 0;
      } else if (supported && Math.hypot(dx, dy) < 0.035 && Math.hypot(p.vx, p.vy) < 1.8) {
        p.quiet = Math.min(REST_TICKS, (p.quiet || 0) + 1);
        if (atRest(p)) p.vx = p.vy = 0;
      } else p.quiet = 0;
      if (p.upper && p.y > edge) {
        // The upper shelf ends in a plain step. When the base loses support,
        // release the other discs at their own positions and absolute heights.
        for (let layer = 1; layer < p.stack; layer++) {
          const offset = layerOffset(p, layer),
            x = p.x + offset.x,
            y = p.y + offset.y;
          const loose = piece(x, y, y <= edge, "coin", 1, offset.tone ?? p.tone);
          loose.air = SHELF_HEIGHT + layer * THICKNESS - deckHeight(loose, rise);
          loose.vx = p.vx;
          loose.vy = p.vy + deckSpeed;
          pieces.push(loose);
        }
        p.stack = 1;
        delete p.layers;
        p.upper = false;
        p.quiet = 0;
        p.air = SHELF_HEIGHT - rampHeight(p.y, rise);
        p.vz = 0;
        p.vy += deckSpeed;
      } else if (p.tower && (p.tipTime !== undefined || (!p.ringId && p.y > FRONT - DEPTH_RADIUS * 0.45))) {
        p.tipTime ??= 0;
        p.tipLayers ??= p.stack;
        shedTower(p, pieces, rise, dt);
      }
      if (!p.upper && !p.tower && p.air === 0 && p.y > FRONT) {
        // At a free lip the bottom token leaves first. The discs above it
        // retain their own positions and fall from the height they occupied.
        if (p.stack > 1) {
          for (let layer = 1; layer < p.stack; layer++) {
            const off = layerOffset(p, layer);
            const loose = piece(p.x + off.x, p.y + off.y, false, "coin", 1, off.tone ?? p.tone);
            loose.air = Math.max(0.01, deckHeight(p, rise) + layer * THICKNESS - deckHeight(loose, rise));
            loose.vx = p.vx;
            loose.vy = p.vy;
            pieces.push(loose);
          }
          p.stack = 1;
          delete p.layers;
        }
        pieces.splice(i, 1);
        onPayout(p);
      }
    }
  }

  return {
    create: createPusherPhysics,
    WIDTH,
    FRONT,
    DIAMETER,
    DEPTH_SCALE,
    THICKNESS,
    GRAVITY,
    SHELF_HEIGHT,
    MAX_STACK,
    TOWER_HEIGHT,
    TOWER_LAYERS,
    TOWER_PUSH_LOAD_SCALE,
    RING_SIZE,
    ringSeat: (slot: number) => ring[slot],
    lift: { x: WIDTH / 2, y: towerY + DIAMETER * DEPTH_SCALE * 1.5, legacyY: towerY, radius: ringRadius },
    towerBearing,
    overlapsLift,
    towerLayers,
    stackLimit,
    raiseTower,
    openingBoard,
    RAMP_START,
    extension,
    shelfEdge,
    deckHeight,
    supportHeight,
    supportSlope,
    coinSlope,
    renderRise,
    renderBottom,
    startDischarge,
    advanceDischarge,
    layerOffset,
    layerHeight,
    lipRise,
    gateRise,
    rampHeight,
    rampSlope,
    piece,
    outlet,
    launchCoin,
    previousPose: (p: Piece) => previous.get(p),
    step,
  };
}
const PusherPhysics = createPusherPhysics();

export default PusherPhysics;
