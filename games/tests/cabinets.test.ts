import { table } from "./fixtures";
import { towerAnnouncement } from "../src/platform/TowerMarquee";
import { test } from "node:test";
import assert from "node:assert/strict";
import { classicTable, deliveryCoins, validAssembly } from "../src/classic/table";
import makeTeamMatch from "../src/core/match";
import { arena as prototype, snapshot, spout } from "../src/prototype/rules";
import bed from "../src/arena/bed";
import towers from "../src/arena/towers";
import type { Team } from "../src/core/model";

const idle = () => {};
const stepClassic = (t: Team) => classicTable.step(t, 1 / 60, idle, idle);
test("classic awards insert one coin at a time, keep their hole and resume the rotating columns", () => {
  const arena = makeTeamMatch(classicTable, () => []),
    match = arena.create(),
    team = match.teams[0];
  assert(classicTable.raiseTower(team));
  assert.equal(team.pieces.length, 0);
  assert.equal(classicTable.raiseTower(team), false);
  let last = 0,
    sawFlight = false,
    reloaded = false;
  const count = (t: Team) => t.pieces.reduce((n, p) => n + p.stack, 0);
  for (let i = 0; i < 1550 && team.classicLift; i++) {
    stepClassic(team);
    assert(count(team) >= last && count(team) <= last + 1);
    last = count(team);
    if (!team.classicLift) break;
    const t = team.classicLift;
    sawFlight ||= deliveryCoins(t).length > 0;
    if (t.placed === 13 || (t.phase === "rise" && t.progress > 1.4 && !reloaded)) {
      const saved = JSON.parse(JSON.stringify(match));
      assert(arena.valid(saved) && validAssembly(saved.teams[0]));
      const copy = saved.teams[0] as Team;
      if (t.phase === "rise") {
        const p = team.pieces[0];
        assert(p.driveAngle > 0.1 && p.buried > 0);
        assert(Math.abs(p.x - t.x - classicTable.ringSeat(p.ringSlot).x) > 1);
        reloaded = true;
      }
      stepClassic(copy);
      stepClassic(team);
      assert.deepEqual(copy.pieces, team.pieces);
      last = count(team);
    }
  }
  assert(sawFlight && reloaded);
  assert.equal(team.classicLift, undefined);
  assert.equal(count(team), 96);
  assert(team.pieces.every((p) => p.stack === 16 && p.driveAngle === undefined && !p.buried));
});
test("the 48-second cabinet dispenses at its own nozzle and a free coin cannot shove a tower across a gap", () => {
  const m = snapshot(),
    t = m.teams[0],
    p = t.players[0];
  assert.equal(prototype.duration - m.elapsed, 48);
  assert.deepEqual(
    m.teams.map((t) => t.towers[1].placed),
    [18, 36, 54],
  );
  t.pieces.length = 0;
  const front = t.towers[0];
  p.aim = 80;
  assert(prototype.drop(m, t, p));
  const coin = t.pieces[0];
  assert.equal(coin.x, spout.x(80));
  assert.equal(coin.y, spout.y);
  assert.equal(coin.air, spout.air);
  for (const team of m.teams)
    for (const player of team.players) player.thinkAt = player.cardAt = player.throwAt = 181;
  for (let i = 0; i < 180; i++) prototype.step(m, 1 / 60);
  assert(coin.air === 0 && front.y === 369);
  assert(t.towers[1].placed > 18 && towers.incoming(t.towers[1]).length > 0);
});
test("the last partial simulation step ends exactly at the buzzer", () => {
  const m = snapshot();
  m.elapsed = prototype.duration - 0.002;
  const t = m.teams[0],
    before = t.time;
  t.towers = [];
  t.pieces = [Object.assign(bed.engine.piece(210, 421.8, false), { vy: 22 })];
  const score = t.score;
  prototype.step(m, 0.1);
  assert.equal(m.phase, "finished");
  assert(Math.abs(t.time - before - 0.002) < 1e-9);
  assert.equal(t.score, score);
  prototype.step(m, 0.1);
  assert.equal(t.pieces.length, 1);
});

test("a classic payout keeps falling below the lip across a save and credits its owner only once", () => {
  const arena = makeTeamMatch(classicTable, () => []),
    m = arena.create();
  arena.start(m);
  const t = m.teams[0];
  for (const tm of m.teams) for (const p of tm.players) p.throwAt = p.cardAt = p.thinkAt = 999;
  t.pieces.push(Object.assign(classicTable.piece(100, classicTable.FRONT + 0.05, false), { vy: 45 }));
  arena.step(m, 1 / 60);
  assert.equal(t.classicFalls.length, 1);
  assert.equal(t.score, 10);
  const restored = JSON.parse(JSON.stringify(m));
  assert(arena.valid(restored));
  const f = restored.teams[0].classicFalls[0];
  arena.step(restored, 1 / 60);
  assert(f.age > 0);
  for (let i = 0; i < 100; i++) arena.step(restored, 1 / 60);
  assert.equal(restored.teams[0].classicFalls.length, 0);
  assert.equal(restored.teams[0].score, 10);
});

test("an older empty lift with no lid position opens before dispatching a coin", () => {
  const m = snapshot(),
    t = m.teams[0];
  const lift = towers.newLift();
  delete lift.lid;
  t.towers = [lift];
  towers.resume(t);
  assert.equal(towers.incoming(lift).length, 0);
  towers.advance(t, 0.24);
  assert.equal(lift.lid, 0.5);
  assert.equal(lift.progress, 0);
  assert.equal(towers.incoming(lift).length, 0);
  towers.advance(t, 0.34);
  assert.equal(lift.lid, 1);
  assert(Math.abs(lift.progress - 0.1) < 1e-8);
  assert.equal(towers.incoming(lift).length, 1);
});

for (const mode of ["classic", "arena"] as const) {
  test(
    mode +
      " raises existing tray coins, lets an unbalanced rim coin slide, and returns bore coins on the piston",
    () => {
      const classic = mode === "classic";
      const team = { ...table(), towers: [], events: [] } as Team;
      const cabinet = classic ? classicTable : bed;
      const engine = classic ? classicTable : bed.engine;
      const radius = engine.DIAMETER / 2,
        ring = classic ? classicTable.lift.radius : towers.radius - radius;
      (classic ? classicTable : towers).raiseTower(team);
      const lift = team.classicLift ?? team.towers[0];
      const { x, y } = lift;
      const rider = engine.piece(x + ring, y, false),
        bore = engine.piece(x, y, false);
      const edge = engine.piece(x - ring - radius - 4, y, false);
      team.pieces.push(rider, bore, edge);
      const tick = (state = team) => cabinet.step(state, 1 / 60, idle, idle);
      for (let i = 0; i < 1200 && lift.phase === "build"; i++) tick();
      assert.equal(lift.phase, "rise");
      assert(Math.abs(towers.exposed(lift)) < 0.001);
      assert(bore.wellZ < -55 && rider.air < 0.01);
      assert(
        y - (ring + radius) * engine.DEPTH_SCALE - engine.shelfEdge(classic ? 1.9 : 1.35) >
          engine.DIAMETER * engine.DEPTH_SCALE,
      );
      const saved = JSON.parse(JSON.stringify(team)) as Team;
      for (let i = 0; i < 100; i++) {
        tick();
        tick(saved);
      }
      assert.deepEqual(saved, team);
      assert(rider.air > 5 && rider.y > y + 4);
      assert(edge.air === 0 && edge.x < x - ring - 2 * radius);
      assert(bore.wellZ < 0 && bore.x === x && bore.y === y);
      const incoming = engine.piece(x, y, false);
      incoming.air = rider.air + 32;
      // Keep the existing passenger on the piston. The second coin must fall
      // through the rotating tower, then meet the first coin instead of passing through it.
      team.pieces.push(incoming);
      for (let i = 0; i < 45; i++) tick();
      assert(Math.abs(incoming.wellZ - bore.wellZ - engine.THICKNESS) < 0.01);
      let frames = 145;
      while (lift.phase === "rise" && frames++ < 500) tick();
      assert(frames > 375 && frames < 420);
      assert.equal(lift.phase, "field");
      assert.equal(bore.wellZ, undefined);
      assert.equal(incoming.wellZ, undefined);
      assert.equal(
        team.pieces.reduce((n, p) => n + p.stack, 0),
        classic ? 100 : 4,
      );
      assert.equal(team.score, 0);
    },
  );
}

test("a cycling lip destabilises an overhanging tower without a push, while a tower farther back remains supported", () => {
  for (const mode of ["classic", "arena"] as const) {
    const classic = mode === "classic",
      engine = classic ? classicTable : bed.engine;
    const team = { ...table(), towers: [], events: [] } as Team;
    const testY = engine.FRONT + (classic ? 8 : 4);
    const tower = towers.make(160, testY, 16, "field");
    if (classic) {
      team.pieces = classicTable.openingBoard([]);
      const centre = team.pieces.reduce((n, p) => n + p.y, 0) / team.pieces.length;
      team.pieces.forEach((p) => {
        p.y += testY - centre;
        p.quiet = 16;
      });
    } else {
      team.towers = [tower, towers.make(340, engine.FRONT - 18, 16, "field")];
    }
    const motion = classic ? classicTable : bed;
    const tipping = () =>
      classic ? team.pieces.some((p) => p.tipTime !== undefined) : tower.phase === "tip";
    motion.step(team, 1 / 60, idle, idle);
    assert(!tipping());
    for (let i = 0; i < 120 && !tipping(); i++) motion.step(team, 1 / 60, idle, idle);
    assert(tipping(), mode);
    if (!classic) assert.equal(team.towers[1].phase, "field");
  }
});

test("tower announcements persist across a blocked queue, construction, rotation and consecutive rewards", () => {
  const team = { ...table(), towers: [], events: [] } as Team;
  const message = () => towerAnnouncement(team, "playing");
  assert.equal(message(), "");
  team.pendingTowers = 1;
  assert.equal(message(), "金币塔即将升起");
  const lift = towers.newLift();
  team.towers.push(lift);
  team.pendingTowers = 0;
  assert.equal(message(), "金币塔即将升起");
  lift.phase = "rise";
  assert.equal(message(), "金币塔正在升起");
  team.pendingTowers++;
  lift.phase = "field";
  assert.equal(message(), "金币塔即将升起");
  assert.equal(towerAnnouncement(team, "finished"), "");
  team.pendingTowers = 0;
  assert.equal(message(), "");
});
