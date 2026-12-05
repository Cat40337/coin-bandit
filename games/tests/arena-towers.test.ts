import { table } from "./fixtures";
import type { Tower, Team } from "../src/core/model";
import towers from "../src/arena/towers";

import { test } from "node:test";
import assert from "node:assert/strict";
const scene = (t: Tower): Team => ({
  ...table(),
  towers: [t],
  pieces: [],
  events: [],
});
const tick = (team: Team, n = 1) => {
  for (let i = 0; i < n; i++) towers.advance(team, 1 / 120);
};

test("the solo feeder extends before launch and retracts between the last landing and the piston stroke", () => {
  const tower = towers.newLift(0, 20);
  assert.equal(towers.feederExtension(tower), 0);
  towers.advanceLift(tower, 0.24);
  assert.equal(towers.feederExtension(tower), 0.5);
  assert.equal(towers.incoming(tower).length, 0);
  towers.advanceLift(tower, 0.24);
  const [first] = towers.incoming(tower);
  assert.deepEqual({ x: first.x, y: first.y, z: first.z }, towers.feeder(tower));
  while (tower.phase === "build") {
    assert.equal(towers.feederExtension(tower), 1);
    towers.advanceLift(tower, 1 / 60);
  }
  assert.equal(tower.placed, 120);
  assert.equal(towers.incoming(tower).length, 0);
  const resting = towers.pistonZ(tower);
  towers.advanceLift(tower, 0.1);
  const extension = towers.feederExtension(tower);
  assert(extension > 0 && extension < 1);
  assert.equal(towers.pistonZ(tower), resting);
  const restored = scene(JSON.parse(JSON.stringify(tower)));
  towers.resume(restored);
  assert.equal(towers.feederExtension(restored.towers[0]), extension);
  while (tower.phase === "rise") {
    if (towers.pistonZ(tower) > resting) assert.equal(towers.feederExtension(tower), 0);
    towers.advanceLift(tower, 1 / 60);
  }
  assert.equal(towers.feederExtension(tower), 0);
});

test("each delivered coin reaches its own seat before the layer counts; the full tower rises through one turn", () => {
  const t = towers.newLift(),
    team = scene(t);
  let arrived = 0;
  while (t.phase === "build") {
    const incoming = towers.incoming(t);
    tick(team);
    const courses = towers.geometry(t).courses;
    assert.equal(t.layers, Math.floor(t.placed / towers.perRing));
    assert.equal(
      courses.reduce((count, c) => count + c.seats.length, 0),
      t.placed,
    );
    if (t.placed === arrived) continue;
    assert.equal(t.placed, ++arrived);
    const flight = incoming[0],
      cap = courses[0];
    assert.equal(flight.index, cap.index);
    assert.equal(flight.slot, (arrived - 1) % towers.perRing);
    const seat = towers.pose(t, 0, flight.slot);
    assert(Math.hypot(flight.x - seat.x, flight.y - seat.y, flight.z - seat.z) < 4);
  }
  assert.equal(arrived, 96);
  assert.equal(t.phase, "rise");
  const radius = Math.hypot(towers.ring[0][0].x, towers.ring[0][0].d);
  let height = towers.pistonZ(t),
    turn = 0;
  assert(height < -30);
  while (t.phase === "rise") {
    const { angle } = towers.geometry(t);
    const p = towers.pose(t, 0, 0);
    assert.equal(p.x, t.x + radius * Math.cos(angle));
    assert(Math.abs(p.y - (t.y + radius * Math.sin(angle) * towers.depthScale)) < 1e-8);
    assert(towers.pistonZ(t) >= height && angle >= turn);
    [height, turn] = [towers.pistonZ(t), angle];
    tick(team);
  }
  assert.equal(t.phase, "field");
  assert(turn > 2 * Math.PI - 0.001 && height > -0.01);
  assert.equal(towers.pistonZ(t), 0);
  assert.equal(team.pieces.length, 0);
});

test("a save between deliveries keeps its incoming coins, and an older rising tower keeps its visible height", () => {
  const t = towers.newLift(),
    team = scene(t);
  while (t.placed !== 11 || towers.incoming(t).length < 2) tick(team);
  const restored = JSON.parse(JSON.stringify(team));
  towers.resume(restored);
  assert.deepEqual(towers.incoming(restored.towers[0]), towers.incoming(t));
  tick(team, 300);
  tick(restored, 300);
  assert.deepEqual(restored, team);
  const old = { ...towers.make(342, 266, 7, "build"), deckLift: true, lid: 1, progress: 0.28 };
  const oldTeam = scene(old),
    before = towers.exposed(old);
  towers.resume(oldTeam);
  assert.equal(old.phase, "rise");
  assert(Math.abs(towers.exposed(old) - before) < 1e-8);
  assert.equal(oldTeam.events.length, 0);
});

test("the lift moves existing courses continuously from the first fraction and carries a finished tower forward", () => {
  const t = towers.make(342, 145, 0, "build"),
    team = scene(t);
  tick(team, 30);
  assert.equal(t.layers, 0);
  assert(towers.exposed(t) > 0 && towers.exposed(t) < 1);
  tick(team, 45);
  const a = towers.pose(t, 0, 0);
  tick(team, 48);
  const b = towers.pose(t, 0, 0);
  assert.equal(t.layers, 1);
  assert(b.z > a.z);
  for (let i = 0; i < 30; i++) {
    const z = towers.pose(t, 0, 0).z;
    tick(team);
    assert(Math.abs(towers.pose(t, 0, 0).z - z) < 0.2, "a course jumped a whole layer");
  }
  while (t.phase === "build") tick(team);
  assert.equal(t.layers, 16);
  while (t.phase !== "field") tick(team);
  assert.equal(t.y, 266);
  assert(team.events.includes("后场成塔"));
});

test("torque about the supporting lip accelerates and releases the unsupported sectors in sequence", () => {
  const t = towers.make(155, 434, 16, "field"),
    team = scene(t);
  t.vy = 4;
  t.contactOffset = 0.8;
  tick(team);
  assert.equal(t.phase, "tip");
  const early = t.omega,
    held = new Set<number>();
  let progressSeen = false,
    prev = 0,
    first;
  for (let i = 0; i < 500 && team.towers.length; i++) {
    tick(team);
    if (t.shed)
      for (let k = 0; k < 16; k++) for (let j = 0; j < 6; j++) if (t.shed[k] & (1 << j)) held.add(k * 6 + j);
    assert.equal(held.size, team.pieces.length);
    assert(team.pieces.length - prev <= 8, "the entire tower burst in one tick");
    prev = team.pieces.length;
    if (!first && prev) {
      const pair = [...held][0],
        p = team.pieces[0];
      const contact = towers.pose(t, Math.floor(pair / 6), pair % 6);
      assert(Math.abs(p.x - contact.x) < 1e-8 && Math.abs(p.y - contact.y) < 1e-8);
      assert.equal(p.vx, contact.vx);
      assert.equal(p.vz, contact.vz);
      assert(p.vz < 0 && p.vy > 0);
      first = p;
    }
    if (prev >= 12 && prev <= 80 && team.towers.length) progressSeen = true;
  }
  assert(progressSeen);
  assert(t.omega > early * 2);
  assert.equal(team.pieces.length, 96);
  assert.equal(team.towers.length, 0);
  assert(
    team.pieces.every(
      (p) => p.fromTower && p.stack === 1 && [p.x, p.y, p.air, p.vx, p.vy, p.vz].every(Number.isFinite),
    ),
  );
});

test("an interrupted partly shed tower resumes with the same launch poses and conserves all 96 coins", () => {
  const team = scene(towers.make(120, 434, 16, "field"));
  while (team.pieces.length < 14) tick(team);
  const saved = JSON.parse(JSON.stringify(team));
  towers.resume(saved);
  for (let i = 0; i < 200; i++) {
    tick(team);
    tick(saved);
  }
  assert.deepEqual(saved.pieces, team.pieces);
  assert.equal(saved.pieces.length, 96);
  assert.deepEqual(saved.events, team.events);
});

test("a mid-slide or mid-tip legacy save resumes without a position jump or lost coins", () => {
  const team = scene({
    x: 342,
    y: 190,
    layers: 16,
    progress: 0.62,
    tipping: 0,
    phase: "release",
  });
  towers.resume(team);
  tick(team);
  assert(Math.abs(team.towers[0].y - 190) < 0.1);
  const tip = scene({
    x: 160,
    y: 410,
    layers: 16,
    progress: 0,
    tipping: 0.3,
    phase: "tip",
  });
  towers.resume(tip);
  assert.equal(tip.events.length, 0);
  tick(tip, 300);
  assert.equal(tip.towers.length, 0);
  assert.equal(tip.pieces.length, 96);
});
