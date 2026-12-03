import type { Match, Team } from "../src/core/model";
import board from "../src/arena/board";
import bed from "../src/arena/bed";
import towerPhysics from "../src/arena/towers";
import makeTeamMatch from "../src/core/match";

import { test } from "node:test";
import assert from "node:assert/strict";

function setup() {
  const arena = makeTeamMatch(board.physics, board.bed, () => 0.5);
  const match = board.prepare(arena.create(), 0);
  arena.start(match);
  for (const team of match.teams) {
    team.pieces = [];
    team.towers = [];
    for (const p of team.players) p.cardAt = p.throwAt = p.thinkAt = 181;
  }
  return { arena, match, team: match.teams[0] };
}

function advance(arena: ReturnType<typeof makeTeamMatch>, match: Match, frames: number) {
  for (let i = 0; i < frames; i++) arena.step(match, 1 / 60);
}
const coinCount = (team: Team) => team.pieces.reduce((sum, p) => sum + p.stack, 0);

test("a disc can tumble in free flight, then loses its rotation on the face of another coin", () => {
  const { team } = setup();
  const base = bed.engine.piece(200, 310, false, "coin", bed.engine.MAX_STACK);
  const coin = Object.assign(bed.engine.piece(208, 310, false), { flight: true, air: 80, tilt: 0.45, omega: 3 });
  team.pieces = [base, coin];
  const step = () => bed.step(team, 1 / 60, () => {}, () => {});
  step();
  assert.equal(coin.omega, 3);
  assert(Math.abs(coin.tilt - 0.5) < 1e-10);
  coin.air = base.stack * bed.engine.THICKNESS + 0.01;
  coin.vz = -8;
  step();
  assert(coin.air > 0 && !coin.flight && coin.omega < 3);
  for (let i = 0; i < 150; i++) step();
  assert(team.pieces.includes(coin));
  assert.equal(coin.tilt, 0);
  assert.equal(coin.omega, 0);
});

test("the apron and reward chute release inclined coins without forcing them to flip", () => {
  const { team } = setup();
  const f = atMouth(team, 3);
  Object.assign(f, { y: board.drainY + 1, slot: 3, spin: 11 });
  team.chute.push({ progress: 1, spread: 0.4 });
  board.physics.step(team, 1 / 60, () => {}, () => {});
  assert.equal(team.pieces.length, 2);
  assert(team.pieces.every(p => p.air > 0 && p.tilt > 0 && p.omega === 0));
});

function atMouth(team: Team, index: number) {
  board.physics.feed(team, {}, 50, 0);
  const f = team.flights.at(-1),
    slot = board.slots[index];
  f.x = f.prevX = (slot.left + slot.right) / 2;
  f.y = f.prevY = board.scoreY - 0.4;
  f.vx = 0;
  f.vy = 100;
  return f;
}

test("a moving nozzle sets the launch position and only the exit slot awards charge", () => {
  const { arena, match, team } = setup();
  team.charge = 0;
  const player = team.players[0];
  player.aim = 21;
  assert(arena.drop(match, team, player));
  const coin = team.flights[0];
  assert.equal(coin.x, board.spoutX(21));
  assert.equal(player.wallet, 99);
  let hitPin = false;
  for (let i = 0; i < 420 && coin.slot === null; i++) {
    assert.equal(team.charge, 0);
    advance(arena, match, 1);
    if (coin.pinHit) hitPin = true;
  }
  assert(hitPin);
  assert.notEqual(coin.slot, null);
  assert.equal(team.charge, board.slots[coin.slot].score);
  assert.equal(team.pieces.length, 0);
  const credit = team.charge;
  advance(arena, match, 60);
  assert.equal(team.flights.length, 0);
  assert.equal(team.pieces.length, 1);
  assert.equal(team.charge, credit);
});

test("both seats feed the visible rail on their own machine", () => {
  const { arena, match } = setup();
  for (const t of match.teams) {
    t.players[0].aim = 23;
    t.players[1].aim = 87;
    assert(arena.drop(match, t, t.players[1]));
    assert.equal(t.flights[0].x, board.spoutX(23));
    assert.equal(t.players[1].wallet, 99);
  }
});

test("the forward stroke compresses touching coins in order and the return leaves the lower deck in place", () => {
  const { arena, match, team } = setup();
  const { engine } = bed;
  const [back, middle, front, isolated] = (team.pieces = [
    engine.piece(200, 209, false),
    engine.piece(201, 227, false),
    engine.piece(202, 245, false),
    engine.piece(200, 310, false),
  ]);
  let contactSound = false;
  for (let i = 0; i < 81; i++) {
    advance(arena, match, 1);
    if (board.feedback(team).strength > 0) contactSound = true;
  }
  assert(contactSound);
  assert(back.y > 240 && middle.y > 248 && front.y > 264);
  const peak = front.y;
  advance(arena, match, 81);
  assert(front.y >= peak - 0.1);
  assert.deepEqual([isolated.x, isolated.y], [200, 310]);
});

test("a landed disc moves the touching side of a standing tower and leaves a tower across a gap at rest", () => {
  const { arena, match, team } = setup();
  const { engine } = bed;
  const tower = towerPhysics;
  const near = tower.make(180, 289, 16, "field"),
    far = tower.make(350, 289, 16, "field");
  team.towers = [near, far];
  // The nearest seat of the staggered bottom ring points straight back.
  const p = engine.piece(near.x, near.y - (29.5 + 28.15) * engine.DEPTH_SCALE, false);
  p.vy = 85;
  team.pieces = [p];
  advance(arena, match, 32);
  assert(near.y > 289);
  assert.equal(far.y, 289);
  assert.equal(far.x, 350);
});

test("every mouth awards its engraved value exactly once, with carry and 30 real reward coins", () => {
  assert.deepEqual(
    board.slots.map((s) => s.score),
    [1, 25, 2, 10, 2, 25, 1],
  );
  for (const [i, slot] of board.slots.entries()) {
    const { arena, match, team } = setup();
    team.charge = 99;
    atMouth(team, i);
    advance(arena, match, 1);
    assert.equal(team.flights[0].slot, i);
    assert.equal(team.charge, slot.score - 1);
    assert.equal(team.rainCount, 1);
    assert.equal(team.rainRemaining, 29);
    const saved: Match = JSON.parse(JSON.stringify(match));
    saved.teams.forEach(board.resume);
    advance(arena, saved, 185);
    const home = saved.teams[0];
    assert.equal(home.charge, slot.score - 1);
    assert.equal(coinCount(home), 1 + 30);
    assert(home.pieces.some((p) => p.rain));
    assert.equal(home.rainRemaining, 0);
    assert.equal(home.chute.length, 0);
    assert.equal(home.players[0].wallet, 100);
    assert.equal(home.score, 0);
    assert(saved.teams.slice(1).every((t) => t.charge === 80 && !t.rainCount));
    assert(arena.valid(saved));
  }
});

test("a glancing approach bounces off the fin and stays on the reachable side when it scores", () => {
  const { arena, match, team } = setup();
  const edge = board.slots[1].left;
  const f = atMouth(team, 0);
  f.x = edge - board.coinRadius - 2;
  f.y = board.slotTop + 3;
  f.vx = 118;
  f.vy = 130;
  advance(arena, match, 1);
  assert(f.vx < 0);
  assert(f.x < edge - board.coinRadius);
  assert.equal(f.slot, null);
  advance(arena, match, 20);
  assert.equal(f.slot, 0);
});

test("left/right aiming shifts landings; narrow slots remain playable across the whole field", () => {
  const counts = Array(7).fill(0),
    sums = [0, 0],
    samples = [0, 0];
  for (let i = 0; i < 606; i++) {
    const { arena, match, team } = setup();
    team.charge = 0;
    team.seed = (i * 37681 + 10657) >>> 0;
    const aim = i % 101;
    board.physics.feed(team, {}, aim, 0);
    const f = team.flights[0];
    for (let n = 0; n < 430 && team.flights.length; n++) advance(arena, match, 1);
    assert.equal(team.flights.length, 0, "stuck coin from " + aim);
    assert(Number.isInteger(f.slot));
    counts[f.slot]++;
    if (aim < 25 || aim > 75) {
      const side = aim > 50 ? 1 : 0;
      sums[side] += f.x;
      samples[side]++;
    }
  }
  assert(sums[1] / samples[1] - sums[0] / samples[0] > 160);
  assert(counts.every((c) => c > 0));
  for (const narrow of [1, 5]) assert(counts[narrow] < Math.min(counts[narrow - 1], counts[narrow + 1]));
});

test("old bumper saves keep their paid flights, banked charge, and in-progress rain", () => {
  const { arena, match, team } = setup();
  delete team.boardVersion;
  team.charge = 73;
  team.rainRemaining = 5;
  Object.assign(team, {
    impacts: [{ x: 99, y: 72, value: 5, life: 0.2 }],
    flights: [{ x: 451, y: 185, vx: 9, vy: 135, age: 2.5, hits: 1, heavy: true }],
  });
  board.resume(team);
  const f = team.flights[0];
  assert.equal(team.impacts.length, 0);
  assert.equal(f.slot, null);
  assert.equal(f.prevX, f.x);
  assert.equal(f.prevY, f.y);
  assert(f.heavy);
  assert.equal(team.charge, 73);
  advance(arena, match, 150);
  assert.equal(team.flights.length, 0);
  assert.equal(coinCount(team), 1 + 5);
  assert.equal(team.rainCount, 0);
  assert.equal(team.charge, 73 + board.slots[f.slot].score);
});

test("a completed tower rests on the flush lift until pushed and blocks the next lift until clear", () => {
  const { arena, match, team } = setup();
  assert(board.physics.raiseTower(team));
  const t = team.towers[0];
  const from = t.y;
  for (let i = 0; i < 1500 && t.phase !== "field"; i++) advance(arena, match, 1);
  assert.equal(t.layers, 16);
  assert.equal(t.phase, "field");
  assert.equal(t.y, from);
  advance(arena, match, 180);
  assert.equal(t.y, from);
  assert.equal(board.physics.raiseTower(team), false);
  const { radius, depthScale } = towerPhysics;
  t.y += 2 * radius * depthScale + 1;
  assert(board.physics.raiseTower(team));
});

test("three loaded cabinets can cycle without awarding an unplayed coin or tower", () => {
  const arena = makeTeamMatch(board.physics, board.bed, () => 0.5);
  const match = board.prepare(arena.create(), 0);
  arena.start(match);
  for (const team of match.teams) for (const p of team.players) p.throwAt = p.cardAt = 181;
  const inventory = match.teams.map(coinCount);
  advance(arena, match, 420);
  assert.deepEqual(match.teams.map(coinCount), inventory);
  for (const t of match.teams) {
    assert.equal(t.score, 0);
    assert.equal(t.towers.length, 1);
    assert(Math.abs(t.towers[0].y - 389) < 0.5);
  }
});

test("the spout meters simultaneous drops and a moving rim transfers speed to another flight", () => {
  const { arena, match, team } = setup();
  for (const player of team.players) assert(arena.drop(match, team, player));
  const [a, b] = team.flights;
  assert(b.queued);
  advance(arena, match, 5);
  assert(b.queued);
  for (let i = 0; i < 60 && b.queued; i++) advance(arena, match, 1);
  assert(!b.queued);
  assert(Math.hypot(a.x - b.x, a.y - b.y) >= 2 * board.coinRadius - 0.01);
  Object.assign(a, { x: 205, y: 30, vx: 100, vy: 0 });
  Object.assign(b, { x: 225, y: 30, vx: 0, vy: 0 });
  advance(arena, match, 4);
  assert(b.vx > a.vx && a.vx > 0);
  assert(b.x - a.x >= 2 * board.coinRadius);
  for (let i = 0; i < 600 && team.flights.length; i++) advance(arena, match, 1);
  assert.equal(team.flights.length, 0);
  assert.equal(coinCount(team), 2);
});

test("the rotating lift carries a coin on a real top seat and leaves the bore clear across a reload", () => {
  const { arena, match, team } = setup();
  const towers = towerPhysics,
    { engine } = bed;
  board.physics.raiseTower(team);
  const t = team.towers[0];
  for (let i = 0; i < 1200 && t.phase === "build"; i++) advance(arena, match, 1);
  assert.equal(t.phase, "rise");
  const seat = towers.pose(t, 0, 0);
  team.pieces = [engine.piece(seat.x, seat.y, false), engine.piece(t.x, t.y, false)];
  const [rider, centre] = team.pieces;
  rider.air = towers.exposed(t) * towers.layerHeight;
  advance(arena, match, 70);
  assert(Math.abs(rider.air - towers.exposed(t) * towers.layerHeight) < 1e-8);
  assert(rider.y > seat.y + 1);
  assert.equal(centre.air, 0);
  const saved: Match = JSON.parse(JSON.stringify(match));
  saved.teams.forEach(board.resume);
  advance(arena, match, 90);
  advance(arena, saved, 90);
  assert.deepEqual(saved.teams[0].pieces, team.pieces);
  assert.deepEqual(saved.teams[0].towers, team.towers);
});

test("a pile crossing the open lip releases its upper coins separately and pays once for each", () => {
  const { arena, match, team } = setup();
  const { engine } = bed;
  const pile = engine.piece(180, board.front - 0.2, false, "coin", 3);
  pile.vy = 65;
  team.pieces = [pile];
  advance(arena, match, 1);
  assert.equal(team.score, 10);
  assert.equal(team.pieces.length, 2);
  assert(team.pieces.every((p) => p.air > 0 && p.stack === 1));
  advance(arena, match, 60);
  assert.equal(team.score, 30);
  assert.equal(team.pieces.length, 0);
});

test("a tipping 16-layer hollow tower breaks into 96 individual coins and starts a new tower from payouts", () => {
  const { arena, match, team } = setup();
  team.towers.push({
    x: 155,
    y: 425,
    layers: 16,
    phase: "field",
    progress: 0,
    tipping: 0,
    parcel: 0,
  });
  const falling = team.towers[0];
  let partialRelease = false;
  const payouts = [];
  for (let i = 0; i < 285; i++) {
    const scoreBefore = team.score;
    advance(arena, match, 1);
    if (team.score > scoreBefore) payouts.push(i);
    const detached = (falling.shed || []).reduce((n, mask) => {
      for (; mask; mask &= mask - 1) n++;
      return n;
    }, 0);
    assert.equal(coinCount(team) + team.score / 10, detached);
    if (detached > 0 && detached < 96 && falling.phase === "tip") partialRelease = true;
  }
  assert(partialRelease);
  assert(payouts.at(-1) - payouts[0] >= 55, "the spill should span several visible waves");
  assert(!team.towers.includes(falling));
  assert(team.score >= 200);
  assert.equal(team.score / 10 + coinCount(team), 96);
  assert(team.towers.some((t) => t.phase === "build" && t.layers > 0));
  assert.equal(match.teams[1].score, 0);
});
