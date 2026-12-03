import { flightPosition } from "../src/arena/flight-path";

import board from "../src/arena/board";
import makeTeamMatch from "../src/core/match";

import { test } from "node:test";
import assert from "node:assert/strict";

const arena = makeTeamMatch(
  board.physics,
  () => [],
  () => 0.5,
);
const poses = () => board.pinRows.map(() => ({ x: 0, vx: 0 }));
const idle = () => {};

test("the nozzle imparts no face spin, and opposite glancing contacts turn the disc in opposite directions", () => {
  const turns = [-1, 1].map((side) => {
    const team = cabinet(0);
    board.physics.feed(team, {}, 50, 0);
    const f = team.flights[0];
    for (let i = 0; i < 5; i++) board.physics.step(team, 1 / 60, idle, idle);
    assert.equal(f.spin, 0);
    assert.equal(f.angle, 0);
    const pin = board.pinRows[0][4];
    const rack = board.samplePinRows(team, team.time, poses())[0];
    Object.assign(f, { x: pin.x + rack.x + side * 8, y: pin.y - 14, vx: rack.vx, vy: 180 });
    for (let i = 0; i < 6 && !f.pinHit; i++) board.physics.step(team, 1 / 60, idle, idle);
    assert(f.pinHit && Math.abs(f.spin) > 0.1);
    return f.spin;
  });
  assert(turns[0] * turns[1] < 0);
});

function cabinet(epoch: number) {
  const team = board.prepare(arena.create(), epoch).teams[0];
  team.towers = [];
  return team;
}

test("the visual pin travel stays inside the cabinet and its derivative is the contact surface velocity", () => {
  const team = cabinet(11.2);
  const left = board.slots[0].left,
    right = board.slots.at(-1).right;
  const before = poses(),
    after = poses(),
    current = poses();
  for (let t = 0; t < 30; t += 0.17) {
    board.samplePinRows(team, t, current);
    board.samplePinRows(team, t - 0.0001, before);
    board.samplePinRows(team, t + 0.0001, after);
    board.pinRows.forEach((row, i) => {
      const slope = (after[i].x - before[i].x) / 0.0002;
      assert(Math.abs(slope - current[i].vx) < 0.000001);
      assert(row[0].x + current[i].x - row[0].r >= left);
      assert(row.at(-1).x + current[i].x + row.at(-1).r <= right);
    });
  }
});

test("a translating brass pin imparts momentum to a stationary coin touching its flank", () => {
  const team = cabinet(0),
    h = 1 / 240;
  const row = 2,
    pin = board.pinRows[row][4],
    sample = poses();
  while (board.samplePinRows(team, team.time, sample)[row].vx < 15) team.time += 0.1;
  const pose = sample[row];
  board.physics.feed(team, {}, 50, 0);
  const f = team.flights[0];
  Object.assign(f, {
    x: pin.x + pose.x + pin.r + board.coinRadius - 0.01,
    y: pin.y,
    vx: 0,
    vy: 0,
  });
  board.physics.step(team, h, idle, idle);
  assert(f.vx > 15 && f.vx < 40, "the moving flank transfers a bounded lateral impulse");
  assert(f.x > pin.x + pose.x + pin.r + board.coinRadius);
});

test("a save mid-flight resumes the same moving pins and the same score slot", () => {
  const team = cabinet(33.75);
  board.physics.feed(team, {}, 81, 0);
  for (let i = 0; i < 17; i++) board.physics.step(team, 1 / 60, idle, idle);
  const restored = JSON.parse(JSON.stringify(team));
  board.resume(restored);
  const f = team.flights[0],
    savedCoin = restored.flights[0];
  for (let i = 0; i < 600 && f.slot === null; i++) {
    board.physics.step(team, 1 / 60, idle, idle);
    board.physics.step(restored, 1 / 60, idle, idle);
    assert.equal(savedCoin.x, f.x);
    assert.equal(savedCoin.y, f.y);
  }
  assert.notEqual(f.slot, null);
  assert.equal(savedCoin.slot, f.slot);
});

test("all 101 fixed aim settings encounter different outlets over the match, with identical launch spin and speed", () => {
  const team = cabinet(0);
  const all = new Set<number>();
  for (let aim = 0; aim <= 100; aim++) {
    const landed = new Set<number>();
    for (let sample = 0; sample < 24; sample++) {
      team.time = sample * 7.483 + 0.11;
      team.charge = 0;
      team.flights.length = 0;
      board.physics.feed(team, {}, aim, 0);
      const f = team.flights[0];
      f.vx = 0;
      f.spin = 1.5;
      for (let i = 0; i < 720 && f.slot === null; i++) board.physics.step(team, 1 / 60, idle, idle);
      assert.notEqual(f.slot, null, "unobstructed exit at aim " + aim);
      landed.add(f.slot);
      all.add(f.slot);
    }
    assert(landed.size > 1, "aim " + aim + " should not map to a single slot");
    assert([...landed].some((i) => board.slots[i].score < 25));
  }
  assert.equal(all.size, 7);
});

test("Matter worlds stay separate and restore both coins at the frame of a rim collision", () => {
  const home = cabinet(0),
    rival = cabinet(0);
  for (const t of [home, rival]) {
    board.physics.feed(t, {}, 50, 0);
    board.physics.feed(t, { heavy: true }, 50, 0);
    Object.assign(t.flights[0], { x: 200, y: 30, vx: 120, vy: 0, queued: false });
    Object.assign(t.flights[1], { x: 223, y: 30, vx: 0, vy: 0, queued: false });
  }
  const original = JSON.stringify(rival.flights);
  for (let i = 0; i < 10 && !home.flights[1].vx; i++) board.physics.step(home, 1 / 60, idle, idle);
  assert(home.flights[1].vx > 0);
  assert.equal(JSON.stringify(rival.flights), original);
  const restored = JSON.parse(JSON.stringify(home)) as typeof home;
  board.resume(restored);
  for (let i = 0; i < 8; i++) for (const t of [home, restored]) board.physics.step(t, 1 / 60, idle, idle);
  for (const [i, flight] of home.flights.entries()) {
    assert(Math.abs(flight.x - restored.flights[i].x) < 1e-7);
    assert(Math.abs(flight.vx - restored.flights[i].vx) < 1e-7);
  }
  assert(home.flights[1].vx > 0);
});

test("a fast drop rebounds at the moving stud even when both free endpoints clear its rim", () => {
  const team = cabinet(0),
    h = 1 / 240;
  const pin = board.pinRows[0][4],
    rack = board.samplePinRows(team, 0, poses())[0];
  board.physics.feed(team, {}, 50, 0);
  const f = team.flights[0];
  Object.assign(f, { x: pin.x + rack.x, y: pin.y - 24, vx: 0, vy: 14000 });
  board.physics.step(team, h, idle, idle);
  assert(f.pinHit?.row === 0 && f.pinHit.ny < -0.99);
  assert(f.vy < 0 && f.y < pin.y - pin.r - board.coinRadius);
  // Between the two displayed frames the rim reaches the stud and then turns.
  let lowest = -Infinity;
  for (let i = 0; i <= 100; i++) {
    const sample = flightPosition(f, i / 100);
    assert(sample.y <= pin.y - pin.r - board.coinRadius + 0.01);
    lowest = Math.max(lowest, sample.y);
  }
  assert(lowest > pin.y - pin.r - board.coinRadius - 0.2);
});

test("a fast coin inside a slot cannot cross the entire brass divider in a single substep", () => {
  const team = cabinet(0),
    slot = board.slots[2];
  board.physics.feed(team, {}, 50, 0);
  const f = team.flights[0];
  Object.assign(f, { x: slot.right - 18, y: board.slotTop + 7, vx: 14000, vy: 50 });
  board.physics.step(team, 1 / 240, idle, idle);
  assert(f.x <= slot.right - board.coinRadius && f.vx < 0);
  const restored = JSON.parse(JSON.stringify(team)) as typeof team;
  board.resume(restored);
  for (const t of [team, restored]) {
    while (t.flights.length && t.time < 2) board.physics.step(t, 1 / 60, idle, idle);
    assert.equal(t.flights.length, 0);
    assert.equal(t.charge, 80 + slot.score);
    assert.equal(t.pieces.length, 1);
  }
});

test("two fast opposing Matter coins make rim contact before they exchange sides", () => {
  const team = cabinet(0);
  for (let i = 0; i < 2; i++) board.physics.feed(team, {}, 50, 0);
  const [a, b] = team.flights;
  Object.assign(a, { x: 150, y: 30, vx: 14000, vy: 0, queued: false });
  Object.assign(b, { x: 215, y: 30, vx: -14000, vy: 0, queued: false });
  board.physics.step(team, 1 / 240, idle, idle);
  assert(a.x < b.x && b.x - a.x >= 2 * board.coinRadius - 0.3);
  assert(a.vx < 200 && b.vx > -200);
});
