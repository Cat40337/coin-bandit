import type { Tower, TowerPhase, Team, Piece } from "../core/model";

import { towerRules } from "../core/tower-rules";
import { arenaDeck } from "./deck";
import { angularAcceleration, releaseAngle } from "../core/tower-contact";

const ArenaTowers = (() => {
  const perRing = 6;
  const ringRadius = 29.5,
    radius = ringRadius + 14;
  const depthScale = 0.64,
    layerHeight = 5.4;
  const layerSeconds = 0.56,
    releaseSeconds = 1.8;
  const rearY = 145,
    fieldY = 266;
  const lift = Object.freeze({ x: 342, y: arenaDeck.shelfEdge(1.35) + (radius + 42) * depthScale });
  const targetLayers = (t: Partial<Tower>) => t.targetLayers ?? towerRules.teams.layers;
  const capacity = (t: Partial<Tower>) => targetLayers(t) * perRing;
  const feedBeat = 0.16,
    ringPause = 0.11,
    flightTime = 0.34;
  // Existing saves keep the piston stroke and rotation speed from that delivery.
  const legacyTravel = 7 * layerHeight,
    legacyRiseSeconds = 2.65,
    seatPause = 0.22;
  const launchTime = (serial: number) => serial * feedBeat + Math.floor(serial / perRing) * ringPause;
  const lastLanding = (t: Partial<Tower>) => launchTime(capacity(t) - 1) + flightTime;
  const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
  const ease = (t: number) => t * t * (3 - 2 * t);

  const ring = [0, 1].map((parity) =>
    Array.from({ length: perRing }, (_, s) => {
      const a = ((s + parity * 0.5) * Math.PI) / 3;
      return { x: ringRadius * Math.cos(a), d: ringRadius * Math.sin(a) };
    }),
  );

  function make(x: number, y: number, layers: number, phase: TowerPhase): Tower {
    return { x, y, layers, phase, progress: 0, tipping: 0, vx: 0, vy: 0 };
  }

  function newLift(layers = 0, goal: number = towerRules.teams.layers): Tower {
    const placed = layers * perRing;
    return {
      ...make(lift.x, lift.y, layers, "build"),
      deckLift: true,
      placed,
      targetLayers: goal,
      liftDepth: goal * layerHeight,
      riseSeconds: 6.5 * goal / towerRules.teams.layers,
      lid: placed ? 1 : 0,
      progress: placed ? launchTime(placed - 1) + flightTime : 0,
    };
  }
  function raiseTower(team: Team) {
    if (
      team.towers.some(
        (t) =>
          ["build", "rise", "ready", "release"].includes(t.phase) ||
          Math.hypot(t.x - lift.x, (t.y - lift.y) / depthScale) < 2 * radius,
      )
    )
      return false;
    team.towers.push(newLift(0, towerRules[team.cabinetMode ?? "teams"].layers));
    return true;
  }

  function riseFraction(t: Partial<Pick<Tower, "progress" | "riseSeconds">>) {
    return clamp((t.progress - seatPause) / (t.riseSeconds ?? legacyRiseSeconds), 0, 1);
  }

  function loadingDepth(time: number, t: Partial<Tower>) {
    if (t.riseSeconds)
      return (
        -layerHeight -
        (t.liftDepth - layerHeight) * clamp((time - flightTime) / launchTime(capacity(t) - perRing), 0, 1)
      );
    return -legacyTravel * clamp((time - flightTime) / (lastLanding(t) - flightTime), 0, 1);
  }

  function pistonZ(t: Tower) {
    if (t.phase === "rise") return -(t.liftDepth ?? legacyTravel) * (1 - ease(riseFraction(t)));
    if (t.phase === "build" && t.placed !== undefined) return loadingDepth(t.progress, t);
    return 0;
  }

  function exposed(t: Tower) {
    if (t.phase === "rise" || (t.phase === "build" && t.placed !== undefined))
      return Math.max(0, Math.ceil(t.placed / perRing) + pistonZ(t) / layerHeight);
    if (t.phase !== "build") return t.layers;
    if (t.deckLift) return Math.min(targetLayers(t), t.layers + t.progress / layerSeconds);
    return Math.min(targetLayers(t), t.layers + ease(clamp(t.progress / layerSeconds, 0, 1)));
  }

  // Courses run from the top down. A partial course contains only the seats
  // whose coins have landed. The tray renderer and contact solver share them.
  interface Course {
    index: number;
    top: number;
    bottom: number;
    seats: { x: number; d: number }[];
  }
  interface Geometry {
    phase: TowerPhase;
    progress: number;
    placed?: number;
    layers: number;
    angle: number;
    omega: number;
    courses: Course[];
  }
  const courseCache = new WeakMap<Tower, Geometry>();
  function geometry(t: Tower) {
    const cached = courseCache.get(t);
    if (
      cached &&
      cached.phase === t.phase &&
      cached.progress === t.progress &&
      cached.layers === t.layers &&
      cached.placed === t.placed
    )
      return cached;
    const building = t.phase === "build" && t.placed !== undefined;
    const u = t.phase === "rise" ? riseFraction(t) : 0;
    const angle = 2 * Math.PI * ease(u);
    const omega = (2 * Math.PI * 6 * u * (1 - u)) / (t.riseSeconds ?? legacyRiseSeconds);
    const cos = Math.cos(angle),
      sin = Math.sin(angle);
    const seats = angle
      ? ring.map((row) => row.map(({ x, d }) => ({ x: x * cos - d * sin, d: x * sin + d * cos })))
      : ring;
    const height = exposed(t);
    const count = building
      ? Math.ceil(t.placed / perRing)
      : t.phase === "rise"
        ? targetLayers(t)
        : Math.ceil(height);
    const courses = [];
    for (let i = 0; i < count; i++) {
      const level = count - 1 - i;
      const index = building ? targetLayers(t) - 1 - level : i;
      const top =
        building || t.phase === "rise" ? (level + 1) * layerHeight + pistonZ(t) : (height - i) * layerHeight;
      const row = seats[index % 2];
      const n = building ? Math.min(perRing, t.placed - level * perRing) : perRing;
      courses.push({ index, top, bottom: top - layerHeight, seats: n === perRing ? row : row.slice(0, n) });
    }
    const shape = {
      phase: t.phase,
      progress: t.progress,
      placed: t.placed,
      layers: t.layers,
      angle,
      omega,
      courses,
    };
    courseCache.set(t, shape);
    return shape;
  }

  function feederExtension(t: Tower) {
    if (t.phase === "build") return ease(clamp(t.lid ?? 0, 0, 1));
    if (t.phase === "rise") return 1 - ease(clamp(t.progress / seatPause, 0, 1));
    return 0;
  }

  // The delivery shoe follows the rising work surface. A coin leaves the
  // mouth at full size and reaches its own seat precisely at the landing tick.
  function feeder(t: Pick<Tower, "x" | "y"> & Partial<Tower>, time?: number) {
    time ??= t.phase === "rise" ? lastLanding(t) * (1 - ease(riseFraction(t))) : t.progress || 0;
    const level = clamp(time / (perRing * feedBeat + ringPause), 0, targetLayers(t) - 1);
    return { x: t.x + 51, y: t.y - 17, z: level * layerHeight + loadingDepth(time, t) + 28 };
  }
  function incoming(t: Tower) {
    const flights: { x: number; y: number; z: number; tilt: number; index: number; slot: number }[] = [];
    if (t.phase !== "build" || t.placed === undefined || (t.lid ?? 0) < 1) return flights;
    for (let serial = t.placed; serial < capacity(t); serial++) {
      const u = (t.progress - launchTime(serial)) / flightTime;
      if (u < 0) break;
      const level = Math.floor(serial / perRing),
        slot = serial % perRing;
      const index = targetLayers(t) - 1 - level,
        seat = ring[index % 2][slot];
      const mouth = feeder(t, launchTime(serial));
      const endZ = level * layerHeight + pistonZ(t);
      flights.push({
        x: mouth.x * (1 - u) + (t.x + seat.x) * u,
        y: mouth.y * (1 - u) + (t.y + seat.d * depthScale) * u,
        z: mouth.z * (1 - u * u) + endZ * u * u,
        tilt: 0.36 * (1 - u),
        index,
        slot,
      });
    }
    return flights;
  }

  function beginTip(team: Team, t: Tower) {
    const bearing = arenaDeck.towerBearing(
      t.y,
      t.layers * layerHeight,
      radius * depthScale,
      arenaDeck.gateRise(team),
    );
    t.phase = "tip";
    t.tipping = 0;
    t.tilt = t.pitch ?? bearing.angle;
    const sideways = clamp((t.vx || 0) * 0.012 + (t.contactOffset || 0) * 0.3, -0.48, 0.48);
    t.fallX = sideways;
    t.fallY = Math.sqrt(1 - sideways * sideways);
    t.pivotY = arenaDeck.FRONT;
    t.pivotHeight = arenaDeck.gateRise(team);
    t.offset = (t.y - t.pivotY) / (depthScale * t.fallY * Math.cos(t.tilt));
    t.pivotX = t.x - t.fallX * t.offset * Math.cos(t.tilt);
    t.omega = Math.max(0, (t.vy || 0) / (depthScale * t.layers * layerHeight));
    t.shed = Array(t.layers).fill(0);
    team.events.push("前塔开始倾斜");
  }

  function resume(team: Team) {
    for (const t of team.towers) {
      t.vx ??= 0;
      t.vy ??= 0;
      if (t.phase === "build" && t.placed === undefined) {
        t.progress = clamp(t.progress || 0, 0, layerSeconds);
        if (t.deckLift) {
          const visible = exposed(t);
          if (!visible) t.placed = 0;
          else {
            // An old save already partway out of its magazine keeps its
            // exposed height. Start the rotary drive from that position.
            t.liftDepth = (targetLayers(t) - visible) * layerHeight;
            t.placed = capacity(t);
            t.layers = targetLayers(t);
            t.phase = "rise";
            t.progress = 0;
          }
        }
      }
      if (t.phase === "release") {
        // Map a partially released old lift to the same physical position.
        if (t.releaseAt == null) {
          t.releaseAt = t.y;
          t.progress = 0;
        }
      }
      if (t.phase === "tip" && !Array.isArray(t.shed)) {
        const elapsed = t.tipping || 0;
        beginTip(team, t);
        t.offset = Math.max(0, t.offset);
        t.omega = Math.max(0.3, t.omega);
        team.events.pop();
        t.tilt = Math.min(0.25, elapsed * 0.4);
      }
    }
  }

  function specimen(t: Tower, index: number, slot: number) {
    const at = ring[index % 2][slot];
    const along = at.x * t.fallX + at.d * t.fallY;
    const across = at.x * t.fallY - at.d * t.fallX;
    const limit = releaseAngle((t.layers - 1 - index) * layerHeight, 14, along, ringRadius);
    return { along, across, limit };
  }

  function pose(t: Tower, index: number, slot: number) {
    if ((t.phase === "build" && t.placed !== undefined) || t.phase === "rise") {
      const { courses, omega } = geometry(t);
      const course = courses[index],
        seat = course?.seats[slot];
      if (!seat) return null;
      return {
        x: t.x + seat.x,
        y: t.y + seat.d * depthScale,
        z: course.bottom,
        vx: -seat.d * omega,
        vy: seat.x * omega * depthScale,
        vz: pistonVelocity(t),
      };
    }
    const at = ring[index % 2][slot];
    const z = (exposed(t) - 1 - index) * layerHeight;
    if (t.phase !== "tip") {
      const tilt = t.phase === "field" ? t.pitch || 0 : 0;
      return {
        x: t.x + at.x,
        y: t.y + (at.d * Math.cos(tilt) + z * Math.sin(tilt)) * depthScale,
        z: Math.max(0, z) * Math.cos(tilt) - at.d * Math.sin(tilt),
        vx: t.vx || 0,
        vy: t.vy || 0,
        vz: 0,
      };
    }
    const { along, across, limit } = specimen(t, index, slot);
    const slip = clamp((t.tilt - limit + 0.15) / 0.15, 0, 1);
    const slide = 3.4 * slip * slip,
      slideSpeed = (6.8 * slip * t.omega) / 0.15;
    const sin = Math.sin(t.tilt),
      cos = Math.cos(t.tilt);
    const q = (t.offset + along + slide) * cos + z * sin;
    const vertical = z * cos - (t.offset + along + slide) * sin;
    const dq = vertical * t.omega + slideSpeed * cos;
    return {
      x: t.pivotX + q * t.fallX + across * t.fallY,
      y: t.pivotY + (q * t.fallY - across * t.fallX) * depthScale,
      z: vertical,
      vx: dq * t.fallX,
      vy: dq * t.fallY * depthScale,
      vz: -q * t.omega - slideSpeed * sin,
    };
  }

  function pistonVelocity(t: Tower) {
    if (t.phase === "rise") {
      const u = riseFraction(t);
      return ((t.liftDepth ?? legacyTravel) * 6 * u * (1 - u)) / (t.riseSeconds ?? legacyRiseSeconds);
    }
    if (t.phase !== "build" || t.progress <= flightTime) return 0;
    if (t.riseSeconds)
      return t.progress < launchTime(capacity(t) - perRing) + flightTime
        ? -(t.liftDepth - layerHeight) / launchTime(capacity(t) - perRing)
        : 0;
    return -legacyTravel / (lastLanding(t) - flightTime);
  }

  function detach(
    team: Team,
    t: Tower,
    i: number,
    s: number,
    groundHeight: (y: number, loose?: boolean) => number,
  ) {
    const p = pose(t, i, s);
    // Bottom of disc rather than its centre, in the tray solver's convention.
    team.pieces.push({
      x: p.x,
      y: p.y,
      origin: t.y,
      upper: false,
      air: Math.max(
        0,
        p.z + (groundHeight ? (t.pivotHeight ?? groundHeight(t.y)) - groundHeight(p.y, true) : 0),
      ),
      vx: p.vx,
      vy: p.vy,
      vz: p.vz,
      flight: true,
      kind: "coin",
      stack: 1,
      tone: (i + s) % 3 === 0 ? 1 : 0,
      fromTower: true,
      tilt: t.tilt,
      omega: t.omega,
      fallX: t.fallX,
      fallY: t.fallY,
    });
    t.shed[i] |= 1 << s;
  }

  function topple(team: Team, t: Tower, dt: number, groundHeight: (y: number, loose?: boolean) => number) {
    if (!Array.isArray(t.shed)) beginTip(team, t);
    t.tipping += dt;
    if (t.pivotHeight !== undefined) t.pivotHeight = arenaDeck.gateRise(team);
    const h = t.layers * layerHeight;
    t.omega += angularAcceleration(h, radius, t.offset, t.tilt, t.omega) * dt;
    t.tilt += t.omega * dt;
    if (t.pivotHeight !== undefined) {
      const bearing = arenaDeck.towerBearing(t.y, h, radius * depthScale, t.pivotHeight);
      if (t.tilt < bearing.angle) {
        t.omega = Math.max(0, t.omega + (bearing.angle - t.tilt) / dt);
        t.tilt = bearing.angle;
      }
    }
    let attached = 0;
    for (let i = 0; i < t.layers; i++) {
      for (let s = 0; s < perRing; s++) {
        if (t.shed[i] & (1 << s)) continue;
        if (t.tilt >= specimen(t, i, s).limit) detach(team, t, i, s, groundHeight);
        else attached++;
      }
    }
    if (!attached) {
      t.phase = "gone";
      team.events.push("币塔倾倒");
    }
  }

  function advanceLift(t: Tower, dt: number) {
    if (t.phase === "rise") {
      t.progress += dt;
      if (t.progress >= seatPause + (t.riseSeconds ?? legacyRiseSeconds)) {
        t.phase = "field";
        t.progress = 0;
      }
      return;
    }
    t.lid ??= 0;
    if (t.lid < 1) {
      const opening = Math.min(dt, (1 - t.lid) * 0.48);
      t.lid = Math.min(1, t.lid + opening / 0.48);
      dt -= opening;
    }
    t.progress += dt;
    while (t.placed < capacity(t) && t.progress >= launchTime(t.placed) + flightTime) t.placed++;
    t.layers = Math.floor(t.placed / perRing);
    if (t.placed === capacity(t)) {
      t.phase = "rise";
      t.progress -= lastLanding(t);
    }
  }

  function advance(team: Team, dt: number, groundHeight?: (y: number, loose?: boolean) => number) {
    for (const t of team.towers) {
      switch (t.phase) {
        case "build":
          if (t.placed !== undefined) {
            advanceLift(t, dt);
            if (t.placed === capacity(t)) team.events.push("后场成塔");
            break;
          }
          if (t.deckLift && (t.lid ?? 0) < 1) {
            t.lid = Math.min(1, (t.lid ?? 0) + dt / 0.48);
            break;
          }
          t.progress += dt;
          while (t.progress >= layerSeconds && t.layers < targetLayers(t)) {
            t.progress -= layerSeconds;
            t.layers++;
          }
          if (t.layers === targetLayers(t)) {
            // The lower-deck piston stops flush with the tray. Once released,
            // only a contacting body or the moving shelf can translate the tower.
            t.phase = t.deckLift ? "field" : "ready";
            t.progress = 0;
            team.events.push("后场成塔");
          }
          break;
        case "rise":
          advanceLift(t, dt);
          break;
        case "ready":
          if (
            !team.towers.some(
              (other) =>
                other !== t &&
                Math.abs(other.x - t.x) < 2 * radius &&
                other.y < fieldY + 2 * radius * depthScale,
            )
          ) {
            t.phase = "release";
            t.progress = 0;
            t.releaseAt = t.y;
          }
          break;
        case "release": {
          const start = t.releaseAt ?? rearY;
          const a = t.progress;
          t.progress = Math.min(1, a + dt / releaseSeconds);
          t.y = start + (fieldY - start) * ease(t.progress);
          t.vy = ((fieldY - start) * 6 * t.progress * (1 - t.progress)) / releaseSeconds;
          if (t.progress >= 1) {
            t.phase = "field";
            t.progress = 0;
            t.vy = 0;
          }
          break;
        }
        case "field":
          {
            const bearing = arenaDeck.towerBearing(
              t.y,
              t.layers * layerHeight,
              radius * depthScale,
              arenaDeck.gateRise(team),
            );
            t.pitch = bearing.angle;
            if (bearing.overhang > 0) beginTip(team, t);
          }
          break;
        case "tip":
          topple(team, t, dt, groundHeight);
          break;
      }
    }
    for (let i = team.towers.length - 1; i >= 0; i--)
      if (team.towers[i].phase === "gone") team.towers.splice(i, 1);
  }

  function spinPiece(p: Piece, dt: number, supported = p.air <= 0) {
    p.omega ??= 0;
    p.tilt ??= 0;
    if (!supported) {
      p.tilt += p.omega * dt;
    } else {
      // Its edge chatters against the shelf, losing energy until it lies flat.
      p.tilt = Math.atan2(Math.sin(2 * p.tilt), Math.cos(2 * p.tilt)) * 0.5;
      p.omega += (-210 * p.tilt - 18 * p.omega) * dt;
      p.tilt += p.omega * dt;
      if (Math.abs(p.tilt) < 0.008 && Math.abs(p.omega) < 0.09) {
        p.tilt = 0;
        p.omega = 0;
      }
    }
  }

  return {
    make,
    newLift,
    raiseTower,
    geometry,
    incoming,
    feeder,
    feederExtension,
    pistonZ,
    lift,
    advance,
    advanceLift,
    resume,
    pose,
    exposed,
    spinPiece,
    radius,
    depthScale,
    layerHeight,
    perRing,
    targetLayers,
    ring,
  };
})();
export default ArenaTowers;
