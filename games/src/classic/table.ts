import { stepLiftWell } from "../core/lift-well";
import { carryOnRim, rimContact } from "../core/tower-contact";
import liftDrive from "../arena/towers";
import engine from "../core/pusher";
import type { Landing, Payout, Piece, Team, Tower } from "../core/model";

const lift = engine.lift;
const xyScale = lift.radius / Math.hypot(liftDrive.ring[0][0].x, liftDrive.ring[0][0].d);
const zScale = engine.THICKNESS / liftDrive.layerHeight;
function scaleDelivery(t: Tower, p: { x: number; y: number; z: number }) {
  return { x: t.x + (p.x - t.x) * xyScale, y: t.y + (p.y - t.y) * xyScale, z: p.z * zScale };
}
export function deliveryMouth(t: Tower) {
  return scaleDelivery(t, liftDrive.feeder(t));
}
export function deliveryCoins(t: Tower) {
  return liftDrive.incoming(t).map((p) => scaleDelivery(t, p));
}

export function validAssembly(team: Team) {
  const driven = team.pieces.filter((p) => p.driveAngle !== undefined);
  const t = team.classicLift;
  if (!t) return !driven.length;
  if (
    !["build", "rise"].includes(t.phase) ||
    t.x !== lift.x ||
    (t.y !== lift.y && t.y !== lift.legacyY) ||
    !Number.isSafeInteger(t.ringId) ||
    t.ringId < 1 ||
    !Number.isInteger(t.placed) ||
    t.placed < 0 ||
    t.placed > engine.RING_SIZE * engine.TOWER_LAYERS ||
    !Number.isFinite(t.progress) ||
    t.progress < 0 ||
    !(t.lid >= 0 && t.lid <= 1) ||
    (t.phase === "rise" && t.placed !== engine.RING_SIZE * engine.TOWER_LAYERS)
  )
    return false;
  const courses = Math.floor(t.placed / engine.RING_SIZE),
    partial = t.placed % engine.RING_SIZE;
  const slots = new Set(driven.map((p) => p.ringSlot));
  return (
    slots.size === driven.length &&
    driven.length === Math.min(t.placed, engine.RING_SIZE) &&
    driven.every(
      (p) =>
        p.ringId === t.ringId &&
        Number.isFinite(p.driveAngle) &&
        p.stack === courses + Number((p.ringSlot + (courses % 2)) % engine.RING_SIZE < partial),
    )
  );
}
function startAssembly(team: Team) {
  if (team.classicLift || team.pieces.some((p) => p.tower && engine.overlapsLift(p, lift.y))) return false;
  const ringId = 1 + team.pieces.reduce((id, p) => Math.max(id, p.ringId || 0), 0);
  team.classicLift = { ...liftDrive.newLift(), x: lift.x, y: lift.y, ringId };
  return true;
}
function stepShelf(team: Team, dt: number, landing: Landing, payout: Payout) {
  const t = team.classicLift;
  if (!t) return engine.step(team, dt, landing, payout);
  const placed = t.placed;
  const oldTop = liftDrive.exposed(t) * engine.THICKNESS;
  liftDrive.advanceLift(t, dt);
  for (let serial = placed; serial < t.placed; serial++) {
    const course = Math.floor(serial / engine.RING_SIZE);
    // The odd course ends one sector ahead of the even course.
    const slot = ((serial % engine.RING_SIZE) - (course % 2) + engine.RING_SIZE) % engine.RING_SIZE;
    if (course === 0) {
      const seat = engine.ringSeat(slot);
      team.pieces.push({
        ...engine.piece(t.x + seat.x, t.y + seat.y, false, "coin", 1, 1),
        tower: true,
        driveAngle: 0,
        ringId: t.ringId,
        ringSlot: slot,
      });
    } else {
      const column = team.pieces.find((p) => p.ringId === t.ringId && p.ringSlot === slot);
      column.stack++;
    }
  }
  const buried = -liftDrive.pistonZ(t) * zScale;
  const { angle, omega } = liftDrive.geometry(t);
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  const courses = liftDrive
    .geometry(t)
    .courses.slice(0, 2)
    .map((course) => ({
      top: course.top * zScale,
      seats: course.seats.map((s) => ({ x: s.x * xyScale, d: s.d * xyScale })),
    }));
  const restoreWell = stepLiftWell(
    team,
    t,
    -buried,
    lift.radius - engine.DIAMETER,
    engine.DEPTH_SCALE,
    engine.THICKNESS,
    dt,
  );
  engine.step(
    team,
    dt,
    landing,
    payout,
    undefined,
    undefined,
    (p: Piece) => {
      const seat = engine.ringSeat(p.ringSlot);
      const x = seat.x * cos - (seat.y / engine.DEPTH_SCALE) * sin;
      const y = seat.x * sin * engine.DEPTH_SCALE + seat.y * cos;
      p.x = t.x + x;
      p.y = t.y + y;
      p.vx = (-omega * y) / engine.DEPTH_SCALE;
      p.vy = omega * x * engine.DEPTH_SCALE;
      p.buried = buried;
      p.driveAngle = angle;
      if (t.phase === "field") {
        delete p.driveAngle;
        delete p.buried;
      }
    },
    (p, before, rise) => {
      const x = p.x - t.x,
        d = (p.y - t.y) / engine.DEPTH_SCALE;
      if (Math.hypot(x, d) > lift.radius + engine.DIAMETER) return false;
      for (const cap of courses) {
        const floor = engine.deckHeight(p, rise);
        if (
          cap.top <= 0 ||
          before.bottom < Math.min(oldTop, cap.top) - 0.12 ||
          floor + p.air > cap.top ||
          p.vz > 0
        )
          continue;
        const support = rimContact(x, d, cap.seats, engine.DIAMETER / 2);
        if (!support) continue;
        p.air = cap.top - floor;
        p.vz = 0;
        before.shadowZ = cap.top;
        carryOnRim(
          p,
          support,
          -omega * d,
          omega * x * engine.DEPTH_SCALE,
          engine.DEPTH_SCALE,
          engine.DIAMETER / 2,
          dt,
        );
        return true;
      }
      return false;
    },
  );
  restoreWell?.();
  if (t.phase === "field") delete team.classicLift;
}
export function advanceFalls(team: Team, dt: number, count = team.classicFalls?.length ?? 0) {
  for (let i = count - 1; i >= 0; i--) {
    const fall = team.classicFalls[i];
    engine.advanceDischarge(fall, dt, engine.gateRise(team));
    if (fall.z < -80) team.classicFalls.splice(i, 1);
  }
}
function step(team: Team, dt: number, landing: Landing, payout: Payout) {
  const count = team.classicFalls?.length ?? 0;
  stepShelf(team, dt, landing, (p) => {
    (team.classicFalls ??= []).push({
      ...engine.startDischarge(p, engine.gateRise(team), dt),
      kind: p.kind,
      piece: p,
    });
    payout(p);
  });
  for (const p of team.pieces)
    if (p.tilt || p.omega) liftDrive.spinPiece(p, dt, p.air <= 0 || !!engine.previousPose(p)?.restingOnPiece);
  advanceFalls(team, dt, count);
}
export const classicTable = { ...engine, step, raiseTower: startAssembly };
