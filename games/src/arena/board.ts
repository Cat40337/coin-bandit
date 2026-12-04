import { beginPath, recordPosition } from "./flight-path";
import { nextRandom } from "../core/random";
import { sweepBoard, type PinControl } from "./pin-contacts";
import { advanceFlights } from "./flight-world";
import type { Match, Team, Piece, Tower, Flight, Landing, Payout } from "../core/model";
import bedPhysics from "./bed";
import towerPhysics from "./towers";
import { legacyEarnedTowers, nextTowerScore, towerRules } from "../core/tower-rules";
const ArenaBoard = (() => {
  const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
  const LIP = 422;
  const engine = bedPhysics.engine;
  const bed = bedPhysics.createPieces;
  const blankCoin = (x: number, y: number) =>
    Object.assign(engine.piece(x, y, false), { origin: x * 1.7 + y });
  const makeTower = towerPhysics.make;

  // The renderer and the collision solver use the same pin centers and physical slot mouths.
  const leftWall = 10,
    rightWall = 446,
    span = rightWall - leftWall;
  const coinRadius = 8.15,
    pinRadius = 4,
    dividerRadius = 1.6;
  const slotTop = 326,
    scoreY = 350,
    drainY = 381;
  // Each rank is bolted to a short-stroke cam carrier. Staggering the crank angles
  // and gear ratios keeps successive contacts dependent on the actual drop time.
  const pinDrives = [
    [13, 4.7, 0.6],
    [14, 5.4, 3.1],
    [16, 4.2, 1.1],
    [13, 6.2, 4.8],
    [15, 5.1, 2.4],
    [14, 4.55, 5.7],
    [12, 6.7, 3.7],
  ].map(([stroke, period, phase]) => ({
    stroke,
    omega: (2 * Math.PI) / period,
    phase,
  }));
  const pinRows = pinDrives.map((_, row) => {
    const count = row % 2 ? 11 : 10;
    const pitch = 39.6;
    const x0 = leftWall + (span - (count - 1) * pitch) / 2;
    return Array.from({ length: count }, (_, i) => ({
      x: x0 + pitch * i,
      y: 65 + row * 36.8,
      r: pinRadius,
    }));
  });
  function samplePinRows(team: Team, time: number, poses: { x: number; vx: number }[]) {
    const clock = time + (team.pinEpoch ?? 0);
    for (let i = 0; i < pinDrives.length; i++) {
      const { stroke, omega, phase } = pinDrives[i];
      const angle = clock * omega + phase;
      poses[i].x = stroke * Math.sin(angle);
      poses[i].vx = stroke * omega * Math.cos(angle);
    }
    return poses;
  }
  const pinControls = new WeakMap<Team, PinControl>();
  const contactPoses = pinRows.map(() => ({ x: 0, vx: 0 }));
  const endPoses = pinRows.map(() => ({ x: 0, vx: 0 }));
  const edges = [0, 18, 23, 44, 56, 77, 82, 100].map((pct) => leftWall + (span * pct) / 100);
  const slots = [1, 25, 2, 10, 2, 25, 1].map((score, i) => ({
    left: edges[i],
    right: edges[i + 1],
    score,
  }));
  const RAIN_OUTLET = { x: 450, y: 135, air: 18 };
  const REWARD = 30,
    THRESHOLD = 100;
  const spoutX = (aim: number) => leftWall + 14 + ((span - 28) * clamp(aim, 0, 100)) / 100;

  function prepare(match: Match, pinEpoch = Math.random() * 180) {
    match.teams.forEach((team, index) => {
      if (match.wheel) team.cabinetMode = "solo";
      Object.assign(team, {
        boardVersion: 2,
        pinEpoch: pinEpoch + index * 1.7,
        charge: match.wheel ? 0 : 80,
        rainRemaining: 0,
        rainDelay: 0,
        rainCount: 0,
        chute: [],
        seed: 53127 + index * 347,
        events: [],
        flights: [],
        impacts: [],
        towers: match.wheel ? [] : [makeTower([156, 231, 146][index], 389, towerRules.teams.layers, "field")],
      });
      team.time = index * 0.72;
      for (const coin of team.pieces) {
        if (index === 1) coin.x = 500 - coin.x;
        if (coin.upper) coin.y += engine.extension(team.time);
      }
      bedPhysics.prepare(team);
    });
    return match;
  }

  function launchState(x: number, y: number, vx: number, vy: number, spin: number, heavy: boolean): Flight {
    return {
      x,
      y,
      prevX: x,
      prevY: y,
      vx,
      vy,
      angle: 0,
      prevAngle: 0,
      spin,
      age: 0,
      slot: null,
      pinHit: null,
      heavy,
    };
  }

  function resume(team: Team) {
    if (team.fixedOutlet && !team.cabinetMode) {
      // Keep towers already in motion. Reconcile outstanding orders from the old 200-point machine.
      const started = legacyEarnedTowers(team.score, "teams") - (team.pendingTowers ?? 0);
      team.pendingTowers = Math.max(0, legacyEarnedTowers(team.score, "solo") - started);
      team.cabinetMode = "solo";
    }
    // Old solo saves share one hopper queue for already-awarded rain and wheel prizes.
    // Retire their meter without discarding coins that are waiting for delivery.
    if (team.cabinetMode === "solo") team.charge = 0;
    bedPhysics.resume(team);
    towerPhysics.resume(team);
    team.chute ??= [];
    if (!Number.isFinite(team.pinEpoch)) team.pinEpoch = ((team.seed >>> 0) / 4294967296) * 180;
    if (team.boardVersion === 2) return;
    // Earlier saves may contain a paid coin halfway down the old 205-unit bumper board.
    // Put it at the same relative height in the pins and keep the team's earned charge.
    team.flights = team.flights.map((old) =>
      launchState(
        clamp(leftWall + (old.x / 480) * span, leftWall + coinRadius, rightWall - coinRadius),
        30 + clamp(old.y / 205, 0, 1) * (slotTop - 30),
        old.vx,
        old.vy,
        Number.isFinite(old.spin) ? old.spin : 0,
        !!old.heavy,
      ),
    );
    team.impacts = [];
    team.boardVersion = 2;
  }

  function creditSlot(team: Team, index: number) {
    const slot = slots[index];
    team.impacts.push({
      slot: index,
      x: (slot.left + slot.right) / 2,
      y: scoreY,
      value: slot.score,
      life: 0.65,
    });
    if (team.cabinetMode === "solo") {
      team.score += slot.score;
      return;
    }
    team.charge += slot.score;
    if (team.charge >= THRESHOLD) {
      team.charge -= THRESHOLD;
      team.rainRemaining += REWARD;
      team.rainCount++;
      team.events.push("金币雨 · 30 枚");
    }
  }

  function feed(team: Team, piece: Pick<Piece, "heavy">, aim: number, side: number) {
    // The guide releases the disc face-on. Lateral scatter changes its path; rim friction supplies spin.
    const scatter = nextRandom(team) - 0.5;
    const flight = launchState(spoutX(aim), 30, scatter * 35 + side * 64, 36, 0, !!piece.heavy);
    flight.queued = mouthBusy(team, flight);
    team.flights.push(flight);
  }

  function mouthBusy(team: Team, next: Flight) {
    return team.flights.some(
      (f) => f !== next && !f.queued && Math.hypot(next.x - f.x, next.y - f.y) < 2 * coinRadius + 0.5,
    );
  }

  const apron = { shelfX: (pinX: number) => clamp((pinX * 500) / 480, 21, 479), y: 110, air: 31 };
  function landOnShelf(team: Team, flight: Flight) {
    const coin = Object.assign(blankCoin(apron.shelfX(flight.x), apron.y), {
      upper: true,
      air: apron.air,
      vx: flight.vx * 0.12,
      // The curved apron redirects part of the exit speed along the shelf.
      vy: clamp(flight.vy * 0.6, 75, 165),
      vz: -10,
      flight: true,
      // The curved guide sets the exit inclination. Pinboard face spin is about a different axis.
      tilt: 0.92,
      omega: 0,
      fallX: 0,
      fallY: 1,
      injected: true,
      heavy: flight.heavy,
    });
    team.pieces.push(coin);
  }

  function advanceBoard(team: Team, dt: number) {
    for (let i = team.impacts.length - 1; i >= 0; i--) {
      team.impacts[i].life -= dt;
      if (team.impacts[i].life <= 0) team.impacts.splice(i, 1);
    }
    for (const flight of team.flights) {
      beginPath(flight);
      flight.prevX = flight.x;
      flight.prevY = flight.y;
      flight.prevAngle = flight.angle;
      flight.age += dt;
    }
    // Matter resolves coin pairs at its sampled positions. Bound the relative rim travel
    // of simultaneous throws separately from the continuous sweep against the metalwork.
    let lowX = Infinity,
      highX = -Infinity,
      lowY = Infinity,
      highY = -Infinity;
    for (const f of team.flights) {
      lowX = Math.min(lowX, f.vx);
      highX = Math.max(highX, f.vx);
      lowY = Math.min(lowY, f.vy);
      highY = Math.max(highY, f.vy);
    }
    const relativeSpeed = team.flights.length > 1 ? Math.hypot(highX - lowX, highY - lowY) : 0;
    const steps = Math.max(Math.ceil(dt * 240), Math.min(128, Math.ceil((dt * relativeSpeed) / coinRadius)));
    for (let sample = 0; sample < steps && team.flights.length; sample++) {
      const h = dt / steps;
      samplePinRows(team, team.time + sample * h, contactPoses);
      samplePinRows(team, team.time + (sample + 1) * h, endPoses);
      for (let i = 0; i < contactPoses.length; i++)
        contactPoses[i].vx = (endPoses[i].x - contactPoses[i].x) / h;
      for (const f of team.flights) {
        if (f.queued) {
          if (mouthBusy(team, f)) continue;
          f.queued = false;
        }
      }
      advanceFlights(team, coinRadius, h, (f, x, y) => {
        sweepBoard(
          f,
          x,
          y,
          h,
          coinRadius,
          pinRows,
          contactPoses,
          edges,
          slotTop,
          dividerRadius,
          (at, px, py) => recordPosition(f, (sample + at) / steps, px, py),
          pinControls.get(team), sample, steps,
        );
        recordPosition(f, (sample + 1) / steps, f.x, f.y);
      });
      for (let i = team.flights.length - 1; i >= 0; i--) {
        const flight = team.flights[i];
        if (flight.slot === null && flight.y >= scoreY) {
          flight.slot = slots.findIndex((slot) => flight.x < slot.right);
          creditSlot(team, flight.slot);
          pinControls.get(team)?.slot(flight.coinId, flight.slot, slots[flight.slot].score, flight.x, flight.y);
        }
        if (flight.slot !== null && flight.y > drainY) {
          landOnShelf(team, flight);
          team.flights.splice(i, 1);
        }
      }
    }
    if (team.rainRemaining) {
      team.rainDelay -= dt;
      while (team.rainRemaining && team.rainDelay <= 0) {
        team.chute.push({ progress: 0, spread: nextRandom(team) });
        team.rainRemaining--;
        team.rainDelay += 0.077;
      }
    } else team.rainDelay = 0;
    for (let i = team.chute.length - 1; i >= 0; i--) {
      const token = team.chute[i];
      token.progress += dt / 0.62;
      if (token.progress < 1) continue;
      team.chute.splice(i, 1);
      const p = Object.assign(blankCoin(RAIN_OUTLET.x, RAIN_OUTLET.y), {
        upper: true,
        air: RAIN_OUTLET.air,
        vx: -65 - token.spread * 360,
        vy: 24 + nextRandom(team) * 40,
        vz: 47,
        flight: true,
        tilt: 0.25 + token.spread * 0.55,
        omega: 0,
        fallX: -0.8,
        fallY: 0.6,
        injected: true,
        rain: true,
      });
      team.pieces.push(p);
    }
  }

  const physics = {
    sharedSpout: true,
    WIDTH: engine.WIDTH,
    THICKNESS: engine.THICKNESS,
    DEPTH_SCALE: engine.DEPTH_SCALE,
    DIAMETER: engine.DIAMETER,
    stackLimit: engine.stackLimit,
    launchCoin: (aim: number) => blankCoin(spoutX(aim), 0),
    feed,
    step(team: Team, dt: number, onLanding: Landing, onPayout: Payout) {
      advanceBoard(team, dt);
      bedPhysics.step(team, dt, onLanding, onPayout);
    },
    raiseTower: towerPhysics.raiseTower,
  };

  function towerStatus(team: Team) {
    const front = team.towers
      .filter((t) => t.phase === "field" || t.phase === "tip")
      .sort((a, b) => b.y - a.y)[0];
    const rear = team.towers.find((t) => ["build", "rise", "ready", "release"].includes(t.phase));
    let lead = "前场散币";
    if (front) {
      const distance = Math.max(
        0,
        -engine.towerBearing(
          front.y,
          front.layers * towerPhysics.layerHeight,
          towerPhysics.radius * towerPhysics.depthScale,
          engine.gateRise(team),
        ).overhang / 32,
      );
      lead =
        front.phase === "tip"
          ? "币塔倾倒"
          : distance < 1
            ? "前塔临边"
            : "距口 " + distance.toFixed(1) + " 币宽";
    }
    const next = nextTowerScore(team.score, team.cabinetMode ?? "teams");
    let back = team.pendingTowers ? "造塔排队中" : "下塔差 " + (next - team.score) + " 分";
    if (rear?.phase === "build")
      back = rear.deckLift && (rear.lid ?? 0) < 1 ? "升降口开启" : "叠塔 " + rear.layers + "/" + towerPhysics.targetLayers(rear) + " 层";
    if (rear?.phase === "rise") back = "币塔旋升";
    if (rear?.phase === "ready") back = "后塔已成";
    if (rear?.phase === "release") back = "后塔出仓";
    return { front: lead, rear: back };
  }
  return {
    extension: engine.extension,
    shelfHeight: engine.SHELF_HEIGHT,
    front: engine.FRONT,
    rampStart: engine.RAMP_START,
    rampHeight: engine.rampHeight,
    coinSlope: engine.coinSlope,
    renderRise: engine.renderRise,
    renderBottom: engine.renderBottom,
    gateRise: engine.gateRise,
    deckHeight: engine.deckHeight,
    towerDeckHeight: bedPhysics.towerDeckHeight,
    previousPose: engine.previousPose,
    layerOffset: engine.layerOffset,
    thickness: engine.THICKNESS,
    feedback: bedPhysics.feedback,
    pinRows,
    pinControls,
    pinStroke: (row: number) => pinDrives[row].stroke,
    samplePinRows,
    slots,
    slotTop,
    scoreY,
    drainY,
    apron,
    coinRadius,
    resume,
    spoutX,
    bed,
    physics,
    prepare,
    openingVersion: bedPhysics.openingVersion,
    towerStatus,
    RAIN_OUTLET,
    REWARD,
    THRESHOLD,
  };
})();
export default ArenaBoard;
