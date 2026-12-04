import { stepLiftWell } from "../core/lift-well";
import { seeded } from "../core/random";
import type { Match, Team, Piece, Tower, Flight, Landing, Payout } from "../core/model";
import { arenaDeck } from "./deck";
import { carryOnRim, rimContact } from "../core/tower-contact";
import towers from "./towers";
// This cabinet runs the same local disc/stack contact solver as the classic table.
// Coordinates are world coordinates, including coins riding on the moving shelf.
const ArenaBed = (() => {
  const engine = arenaDeck;
  const depth = engine.DEPTH_SCALE,
    radius = engine.DIAMETER / 2,
    ringRadius = towers.radius - radius;
  const feedbackByTeam = new WeakMap<Team, { kind: string; strength: number; pan: number; load: number }>();
  const pose = engine.previousPose;
  const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x));

  function towerDeckHeight(t: Tower, rise: number) {
    if (t.phase === "tip" && t.pivotHeight !== undefined) return t.pivotHeight;
    if (t.phase === "field")
      return engine.towerBearing(t.y, t.layers * towers.layerHeight, towers.radius * depth, rise).base;
    if (t.deckLift) return engine.rampHeight(t.y, rise);
    if (t.phase === "build" || t.phase === "ready") return engine.SHELF_HEIGHT;
    if (t.phase === "release") {
      const u = clamp((t.y - 191) / 53, 0, 1);
      return engine.SHELF_HEIGHT * (1 - u * u * (3 - 2 * u));
    }
    return engine.rampHeight(t.y, rise);
  }

  function createPieces() {
    const unit = seeded(621);
    const pieces = [];
    // The lower bed is already packed at full stroke. Starting it in the
    // swept volume would pay out a whole row before the first coin lands.
    const fullStroke = engine.shelfEdge(1.35);
    for (let row = 0; row < 18; row++) {
      const upper = row < 6,
        y = upper ? 109 + row * 16.6 : fullStroke + radius * depth + 0.35 + (row - 6) * 16;
      for (let col = 0; col < 17; col++) {
        const x = 15 + col * 28.9 + (row % 2) * (upper ? 14.45 : 12.45) + (unit() - 0.5) * 1.2;
        if (x > 484 || unit() < (upper ? 0.045 : 0.016)) continue;
        const p = engine.piece(
          x,
          y + (unit() - 0.5) * 1.1,
          upper,
          "coin",
          unit() < 0.065 ? 2 : 1,
          unit() < 0.38 ? 1 : 0,
        );
        p.origin = p.x * 1.7 + p.y;
        pieces.push(p);
      }
    }
    for (const [kind, x, y] of [
      ["ruby", 343, 381],
      ["jade", 93, 303],
      ["crystal", 405, 249],
    ] as const) {
      let nearest = null,
        distance = Infinity;
      for (const p of pieces) {
        const d = (p.x - x) ** 2 + (p.y - y) ** 2;
        if (!p.upper && d < distance) {
          nearest = p;
          distance = d;
        }
      }
      nearest.kind = kind;
      nearest.stack = 1;
    }
    return pieces;
  }

  const openingVersion = (solo: boolean) => solo ? 4 : 3;

  function prepare(team: Team) {
    const solo = team.cabinetMode === "solo";
    team.bedVersion = openingVersion(solo);
    if (solo) {
      const front = team.pieces.filter(p => p.kind === "coin" && p.y >= engine.FRONT - radius && !p.upper);
      // Move spare upper layers, leaving their base coins in the contact chain.
      const donors = team.pieces.filter(p => p.kind === "coin" && p.stack > 1 && p.y < engine.RAMP_START);
      for (const [i, base] of front.entries()) {
        const donor = donors[i];
        if (!donor) break;
        donor.stack--;
        const tone = donor.layers?.pop()?.tone ?? donor.tone;
        base.layers ??= Array(base.stack - 1).fill(null);
        base.layers.push({ x: 0, y: 2, tone });
        base.stack++;
      }
    }
    // Give the opening tower its actual space in the packed array.
    const front = team.towers[0];
    if (!front) return;
    team.pieces = team.pieces.filter((p) => {
      if (p.upper || p.kind !== "coin") return true;
      // The exit ramp lifts the front coins into the next staggered course.
      return towers.ring.every((course) =>
        course.every(
          (seat) => Math.hypot(p.x - front.x - seat.x, (p.y - front.y) / depth - seat.d) >= 2 * radius,
        ),
      );
    });
  }
  function resume(team: Team) {
    if (team.bedVersion >= 2) return;
    for (const p of team.pieces) {
      // The previous build kept shelf-local y and a separate eased displacement.
      if (p.upper) p.y += 6.5 * (1 - Math.cos((2 * Math.PI * team.time) / 2.7));
      if (p.falling) {
        p.air = 0;
        p.y = engine.FRONT + 1;
      }
      delete p.push;
      delete p.flight;
    }
    team.bedVersion = 2;
  }

  function contactTowerPair(a: Tower, b: Tower) {
    if (a.phase !== "field" && b.phase !== "field") return;
    if (!towers.exposed(a) || !towers.exposed(b)) return;
    const dx = b.x - a.x,
      dy = (b.y - a.y) / depth;
    const distance = Math.hypot(dx, dy);
    if (distance >= 2 * towers.radius) return;
    const nx = distance ? dx / distance : 0,
      ny = distance ? dy / distance : 1;
    function extent(t: Tower, sign: number) {
      let furthest = -Infinity;
      // Three courses include both staggers even when the top ring is partial.
      for (const course of towers.geometry(t).courses.slice(0, 3)) {
        if (course.top <= 0) continue;
        for (const seat of course.seats) furthest = Math.max(furthest, sign * (seat.x * nx + seat.d * ny));
      }
      return furthest + radius;
    }
    const overlap = extent(a, 1) + extent(b, -1) - distance - 0.12;
    if (overlap <= 0) return;
    const share = a.phase !== "field" ? 0 : b.phase !== "field" ? 1 : 0.5;
    const correction = Math.min(3, overlap);
    a.x -= nx * correction * share;
    a.y -= ny * correction * share * depth;
    b.x += nx * correction * (1 - share);
    b.y += ny * correction * (1 - share) * depth;
    const closing = Math.max(
      0,
      ((a.vx || 0) - (b.vx || 0)) * nx + (((a.vy || 0) - (b.vy || 0)) * ny) / depth,
    );
    if (share > 0) {
      a.vx -= nx * closing * share;
      a.vy -= ny * closing * share * depth;
      a.x = clamp(a.x, towers.radius, engine.WIDTH - towers.radius);
    }
    if (share < 1) {
      b.vx += nx * closing * (1 - share);
      b.vy += ny * closing * (1 - share) * depth;
      b.x = clamp(b.x, towers.radius, engine.WIDTH - towers.radius);
    }
  }

  // Loose coins can land on the remaining faces while the ring is breaking
  // apart. Test the moving face at both ends of the tick, including its tilt.
  function tippingContacts(before: Tower, tower: Tower, rise: number) {
    const face = (t: Tower, i: number, slot: number) => {
      const seat = towers.pose(t, i, slot);
      const angle = t.phase === "field" ? t.pitch || 0 : t.tilt;
      const fx = t.fallX ?? 0,
        fy = t.fallY ?? 1,
        sin = Math.sin(angle),
        cos = Math.cos(angle);
      return {
        ...seat,
        fx,
        fy,
        sin,
        cos,
        x: seat.x + fx * sin * towers.layerHeight,
        d: seat.y / depth + fy * sin * towers.layerHeight,
        z: towerDeckHeight(t, rise) + seat.z + cos * towers.layerHeight,
      };
    };
    const faces: { old: ReturnType<typeof face>; now: ReturnType<typeof face> }[] = [];
    for (let i = 0; i < tower.layers; i++)
      for (let slot = 0; slot < towers.perRing; slot++) {
        if (!(tower.shed[i] & (1 << slot)))
          faces.push({ old: face(before, i, slot), now: face(tower, i, slot) });
      }
    return (p: Piece, dt: number) => {
      const start = pose(p);
      if (!start || p.upper || Math.abs(p.x - tower.x) > towers.radius * 2) return false;
      const floor = engine.deckHeight(p, rise);
      let highest = floor,
        surface;
      for (const { old, now } of faces) {
        if (now.cos <= 0.12) continue;
        const x = p.x - now.x,
          d = p.y / depth - now.d;
        if (Math.abs(x) >= 2 * radius || Math.abs(d) >= 2 * radius) continue;
        const along = x * now.fx + d * now.fy;
        if (Math.hypot(along / now.cos, x * now.fy - d * now.fx) >= 2 * radius - 0.12) continue;
        const z = now.z - (along * now.sin) / now.cos;
        if (z <= highest || floor + p.air > z + 0.12) continue;
        const oldAlong = (start.x - old.x) * old.fx + (start.y / depth - old.d) * old.fy;
        if (start.bottom < old.z - (oldAlong * old.sin) / old.cos - 0.15) continue;
        highest = z;
        surface = now;
      }
      if (!surface) return false;
      start.shadowZ = highest;
      p.air = highest - floor;
      p.vz = 0;
      const slide = 960 * surface.sin * dt;
      p.vx += (surface.vx - p.vx) * Math.min(1, 5 * dt) + slide * surface.fx;
      p.vy += (surface.vy - p.vy) * Math.min(1, 5 * dt) + slide * surface.fy * depth;
      return true;
    };
  }

  function step(team: Team, dt: number, onLanding: Landing, onPayout: Payout) {
    let feedback = feedbackByTeam.get(team);
    if (!feedback) {
      feedback = { kind: "rim", strength: 0, pan: 0, load: 0 };
      feedbackByTeam.set(team, feedback);
    }
    feedback.strength = 0;
    feedback.load = 0;
    function impact(kind: string, x: number, speed: number) {
      const intensity = clamp((speed - 4) / (kind === "land" ? 210 : 85), 0, 1);
      if (intensity > feedback.strength) {
        feedback.strength = intensity;
        feedback.kind = kind;
        feedback.pan = clamp((x - 250) / 245, -1, 1);
      }
    }
    // Credit already falling coins from an earlier save at the end of their existing drop.
    if (team.pieces.some((p) => p.falling)) {
      for (let i = team.pieces.length - 1; i >= 0; i--) {
        const p = team.pieces[i];
        if (p.falling) {
          team.pieces.splice(i, 1);
          onPayout(p);
        }
      }
    }
    for (const t of team.towers) {
      if (t.phase !== "field") continue;
      t.vx ??= 0;
      t.vy ??= 0;
      const speed = Math.hypot(t.vx, t.vy / depth);
      const keep = speed > 0 ? Math.max(0, 1 - (54 * dt) / speed) : 0;
      t.vx *= keep;
      t.vy *= keep;
      t.x += t.vx * dt;
      t.y += t.vy * dt;
    }
    // Move the piston before solving this frame's contacts. Passengers meet
    // its top face at the same height that will be drawn.
    const tops = new Map<Tower, { height: number; pitch: number; floor: number }>();
    const beforeTipping = new Map<Tower, Tower>();
    for (const t of team.towers) {
      if (t.phase === "tip" || (t.phase === "field" && t.y > engine.FRONT - radius * depth))
        beforeTipping.set(t, { ...t });
      if (t.phase !== "tip")
        tops.set(t, {
          height: towers.exposed(t) * towers.layerHeight,
          pitch: t.pitch || 0,
          floor: towerDeckHeight(t, engine.gateRise(team)),
        });
    }
    const rise = engine.gateRise(team);
    const lift = team.towers.find((t) => t.deckLift && (t.phase === "build" || t.phase === "rise"));
    const loading = team.towers.find((t) => t.phase === "build" && t.placed !== undefined);
    const placed = loading?.placed;
    towers.advance(team, dt, (y, loose) =>
      loose ? engine.supportHeight(y, rise, "coin") : engine.rampHeight(y, rise),
    );
    if (loading && loading.placed > placed) impact("land", loading.x, 48);
    const tipping = new Map<Tower, ReturnType<typeof tippingContacts>>();
    for (const t of team.towers)
      if (t.phase === "tip" && beforeTipping.has(t))
        tipping.set(t, tippingContacts(beforeTipping.get(t), t, rise));
    const passengers = new Set<Piece>();
    // Solo uses the mass of every coin in the stack. Team cabinets keep their lighter arcade tuning.
    const massPerTowerCoin = team.cabinetMode === "solo" ? 1 : 0.56 * engine.TOWER_PUSH_LOAD_SCALE;
    let loaded = 0;
    function contactTowers(state: Team, edge: number, deckSpeed: number, rise: number, pass: number) {
      for (let i = 1; i < state.towers.length; i++)
        for (let j = 0; j < i; j++) contactTowerPair(state.towers[j], state.towers[i]);
      for (const t of state.towers) {
        if (t.phase === "tip") {
          const contact = tipping.get(t);
          if (pass === 0 && contact) for (const p of state.pieces) if (contact(p, dt)) passengers.add(p);
          continue;
        }
        const isField = t.phase === "field",
          rear = t.phase === "build" || t.phase === "ready";
        const exposed = towers.exposed(t),
          activeHeight = exposed * towers.layerHeight;
        if (activeHeight <= 0) continue;
        const floor = towerDeckHeight(t, rise);
        const pitch = isField ? t.pitch || 0 : 0,
          sin = Math.sin(pitch),
          cos = Math.cos(pitch);
        const { courses, omega } = towers.geometry(t);
        // The lower face of the pusher can touch the feet of a finished tower.
        if (isField) {
          const back =
            edge + (radius - Math.min(...courses[courses.length - 1].seats.map((s) => s.d))) * depth;
          if (t.y < back) {
            t.y = back;
            t.vy = Math.max(0, deckSpeed, t.vy);
          }
        }
        for (const p of state.pieces) {
          if (Math.abs(p.x - t.x) > 60 || Math.abs(p.y - t.y) > 40 + activeHeight * Math.abs(sin) * depth)
            continue;
          if (rear && !t.deckLift && !p.upper) continue;
          const axial = (p.y - t.y) / depth;
          const worldBottom = engine.deckHeight(p, rise) + p.air - floor;
          const bottom = worldBottom * cos + axial * sin;
          const top = bottom + p.stack * engine.THICKNESS;
          const before = pose(p);
          const surfaceX = (t.vx || 0) - (omega * (p.y - t.y)) / depth;
          const surfaceY = (t.vy || 0) + omega * (p.x - t.x) * depth;
          let supported = false;
          // Until the ring is full, the preceding course is still uncovered
          // between the new seats. Only an actual coin face can carry a rider.
          const capCount = courses[0].seats.length < towers.perRing ? Math.min(2, courses.length) : 1;
          for (let i = 0; before && p.vz <= 0 && i < capCount; i++) {
            const cap = courses[i];
            const capZ = (cap.top - axial * sin) / cos;
            const old = tops.get(t);
            const oldZ = old
              ? old.floor +
                (old.height - ((before.y - t.y) / depth) * Math.sin(old.pitch)) / Math.cos(old.pitch)
              : floor;
            if (cap.top <= 0 || bottom > cap.top || before.bottom < Math.min(oldZ, floor + capZ) - 0.15)
              continue;
            const contact = rimContact(p.x - t.x, (axial - cap.top * sin) / cos, cap.seats, radius);
            if (contact) {
              passengers.add(p);
              before.shadowZ = Math.max(before.shadowZ ?? floor, floor + capZ);
              p.air = Math.max(0, floor + capZ - engine.deckHeight(p, rise));
              p.vz = 0;
              if (pass === 0) carryOnRim(p, contact, surfaceX, surfaceY, depth, radius, dt);
              supported = true;
              break;
            }
          }
          if (supported || bottom >= activeHeight || top <= 0) continue;
          // Alternate courses are turned by thirty degrees. A coin on the
          // floor touches only the bottom course, including around the bore.
          const first = Math.max(0, Math.floor(exposed - top / towers.layerHeight));
          const last = Math.min(Math.ceil(exposed) - 1, Math.ceil(exposed - bottom / towers.layerHeight) - 1);
          let best = Infinity,
            dx = 0,
            dy = 0;
          for (let course = first; course <= Math.min(last, first + 1); course++) {
            for (const seat of courses[course].seats) {
              const sx = p.x - t.x - seat.x,
                sy = axial * cos - worldBottom * sin - seat.d,
                d = sx * sx + sy * sy;
              if (d < best) {
                best = d;
                dx = sx;
                dy = sy;
              }
            }
          }
          const reach = 2 * radius;
          if (best >= reach * reach) continue;
          const d = Math.sqrt(best),
            nx = d ? dx / d : 0,
            ny = d ? dy / d : 1;
          const weight = 1 / p.stack,
            towerWeight = isField
              ? 1 / (towers.perRing * Math.max(1, t.layers) * massPerTowerCoin)
              : 0;
          const share = towerWeight / (weight + towerWeight);
          const overlap = Math.min(5, reach - d - 0.06);
          if (overlap <= 0) continue;
          p.x += nx * overlap * (1 - share);
          p.y += ny * overlap * (1 - share) * depth;
          p.quiet = 0;
          if (isField) {
            t.x -= nx * overlap * share;
            t.y -= ny * overlap * share * depth;
          }
          const carrier = p.upper && p.air === 0 ? deckSpeed : 0;
          const closing = -(p.vx - surfaceX) * nx - ((p.vy + carrier - surfaceY) * ny) / depth;
          if (closing > 0) {
            const j = 1.06 * closing;
            p.vx += nx * j * (1 - share);
            p.vy += ny * j * (1 - share) * depth;
            if (isField) {
              t.vx -= nx * j * share;
              t.vy -= ny * j * share * depth;
              if (ny < -0.45 && closing > 8) t.contactOffset = clamp((t.x - p.x) / towers.radius, -1, 1);
            }
            if (pass === 0 && closing > 10) impact("rim", p.x, closing);
          }
          // A grounded tower cannot be squeezed through the side rail.
          t.x = clamp(t.x, 45, 455);
        }
      }
      if (pass === 0 && deckSpeed > 1) {
        const face = edge + radius * depth;
        const previousFace = face - deckSpeed * dt;
        for (const p of state.pieces) {
          if (p.upper || p.air > 0 || Math.abs(p.y - face) >= 1.6) continue;
          loaded++;
          const before = engine.previousPose(p);
          if (before && before.y > previousFace + 0.18 && p.y <= face + 0.12) {
            impact("shelf", p.x, (deckSpeed * dt - (p.y - before.y)) / (dt * depth));
          }
        }
        feedback.load = clamp(loaded / 9, 0, 1) * clamp(deckSpeed / 38, 0, 1);
      }
    }
    const discharged = (team.discharged ??= []);
    const fallCount = discharged.length;
    const restoreWell = stepLiftWell(
      team,
      lift,
      lift ? towers.pistonZ(lift) : 0,
      ringRadius - 2 * radius,
      depth,
      engine.THICKNESS,
      dt,
    );
    engine.step(
      team,
      dt,
      onLanding,
      (p) => {
        discharged.push({
          ...engine.startDischarge(p, engine.gateRise(team), dt),
          kind: p.kind,
          stack: p.stack,
          tone: p.tone,
          tilt: p.tilt,
          omega: p.omega,
          fallX: p.fallX,
          fallY: p.fallY,
          origin: p.origin ?? p.x * 1.7 + p.y,
          fromTower: p.fromTower,
        });
        impact("spill", p.x, Math.max(35, p.vy));
        onPayout(p);
      },
      impact,
      contactTowers,
    );
    for (const p of team.pieces) {
      p.origin ??= p.x * 1.7 + p.y;
      const supported = p.air <= 0 || passengers.has(p) || !!pose(p)?.restingOnPiece;
      if (supported && p.flight) p.flight = false;
      if (p.tilt || p.omega) towers.spinPiece(p, dt, supported);
    }
    restoreWell?.();
    for (let i = fallCount - 1; i >= 0; i--) {
      engine.advanceDischarge(discharged[i], dt, rise);
      if (discharged[i].z < -80) discharged.splice(i, 1);
    }
  }
  return {
    engine,
    step,
    prepare,
    resume,
    createPieces,
    openingVersion,
    towerDeckHeight,
    feedback: (team: Team) => feedbackByTeam.get(team),
    previousPose: pose,
  };
})();
export default ArenaBed;
