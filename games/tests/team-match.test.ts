import type { Kind, Team } from "../src/core/model";
import makeTeamMatch from "../src/core/match";
import physics from "../src/core/pusher";

import { test } from "node:test";
import assert from "node:assert/strict";

function setup() {
  let seed = 715;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const arena = makeTeamMatch(physics, () => [physics.piece(36, 200, false)], random);
  const match = arena.create();
  return { arena, match, team: match.teams[0], me: match.teams[0].players[0] };
}
test("six players share three separate boards and exchange one card around the three teams", () => {
  const { arena, match } = setup();
  assert.equal(arena.valid(match), true);
  assert.equal(new Set(match.teams.flatMap((t) => t.players.map((p) => p.name))).size, 6);
  assert.notEqual(match.teams[0].pieces[0], match.teams[1].pieces[0]);
  assert.ok(arena.start(match));
  assert.equal(arena.start(match), false);
  match.teams.forEach((t, i) =>
    t.players.forEach((p) => {
      assert.deepEqual(
        p.hand.map((c) => c.from),
        [i, (i + 2) % 3],
      );
      assert.ok(p.hand.every((c) => !c.used));
    }),
  );
  assert.equal(arena.valid(JSON.parse(JSON.stringify(match))), true);
});
test("a split belongs to its holder, cooldowns are independent, and the gate affects both seats", () => {
  const { arena, match, team, me } = setup();
  arena.start(match);
  me.hand = [
    { kind: "split", from: 0, used: false },
    { kind: "gate", from: 2, used: false },
  ];
  assert.ok(arena.useCard(match, team, me, 0));
  assert.equal(arena.useCard(match, team, me, 0), false);
  assert.ok(arena.drop(match, team, team.players[1]));
  assert.equal(team.pieces.length, 2);
  assert.equal(me.armed, "split");
  assert.ok(arena.drop(match, team, me));
  assert.equal(team.pieces.length, 4);
  const [left, right] = team.pieces.slice(-2);
  assert.equal(left.x, physics.outlet.x(me.aim));
  assert.equal(right.x, left.x);
  assert.ok(Math.abs(right.air - left.air - physics.THICKNESS) < 1e-9);
  assert.ok(left.vx < 0 && right.vx > 0);
  assert.equal(arena.drop(match, team, me), false);
  assert.deepEqual(
    team.players.map((p) => p.wallet),
    [99, 99],
  );
  assert.ok(arena.useCard(match, team, me, 1));
  for (let i = 0; i < 30; i++) arena.step(match, 1 / 60);
  assert.ok(physics.gateRise(team) < 3.01);
  assert.ok(physics.gateRise(match.teams[1]) > 3.01);
});
test("all drop inputs share a 0.7-second minimum per player, including after a reload", () => {
  const { arena, match, team, me } = setup();
  arena.start(match);
  assert(arena.drop(match, team, me));
  match.elapsed = 0.699;
  assert.equal(arena.drop(match, team, me), false);
  assert(arena.drop(match, team, team.players[1]));
  const saved = JSON.parse(JSON.stringify(match)) as typeof match;
  const home = saved.teams[0],
    player = home.players[0];
  assert.equal(arena.drop(saved, home, player), false);
  saved.elapsed = 0.7;
  assert(arena.drop(saved, home, player));
  assert.equal(player.wallet, 98);
  assert.equal(player.drops, 2);
  assert.equal(player.readyAt, 1.4);
});
test("five AI act on their boards, a payout credits once, and the result freezes all three teams", () => {
  const { arena, match, team } = setup();
  arena.start(match);
  team.pieces.push(physics.piece(180, physics.FRONT + 1, false, "ruby"));
  arena.step(match, 1 / 60);
  assert.equal(team.score, 100);
  assert.deepEqual(team.found, ["ruby"]);
  assert.deepEqual(
    team.players.map((p) => p.wallet),
    [103, 102],
  );
  for (let i = 0; i < 600; i++) arena.step(match, 1 / 60);
  const players = match.teams.flatMap((t) => t.players);
  assert.equal(players[0].drops, 0);
  assert.ok(players.slice(1).every((p) => p.drops > 0 && p.wallet < 105));
  match.elapsed = arena.duration - 1 / 60;
  arena.step(match, 1 / 60);
  assert.equal(match.phase, "finished");
  const snapshot = JSON.stringify(match);
  arena.step(match, 1 / 60);
  assert.equal(JSON.stringify(match), snapshot);
  assert.equal(arena.valid(JSON.parse(snapshot)), true);
});
test("spectating routes visual payouts to the selected machine and all teams score normally", () => {
  const { arena, match } = setup();
  arena.start(match);
  for (const [view, kind] of [
    [1, "ruby"],
    [2, "crystal"],
    [0, "jade"],
  ] as const) {
    const gems = ["jade", "ruby", "crystal"] as const;
    match.teams.forEach((team, i) => team.pieces.push(physics.piece(180, physics.FRONT + 1, false, gems[i])));
    const seen: Kind[] = [];
    arena.step(match, 1 / 60, undefined, (p) => seen.push(p.kind), view);
    assert.deepEqual(seen, [kind]);
  }
  assert.deepEqual(
    match.teams.map((t) => t.score),
    [300, 300, 300],
  );
});
test("each scoring station reports its new total once per step, including the final frame", () => {
  const { arena, match } = setup();
  arena.start(match);
  match.elapsed = arena.duration - 1 / 60;
  match.teams[1].pieces.push(
    physics.piece(80, physics.FRONT + 1, false, "ruby"),
    physics.piece(210, physics.FRONT + 1, false),
  );
  match.teams[2].pieces.push(physics.piece(190, physics.FRONT + 1, false));
  const scores: number[][] = [];
  const report = (index: number, total: number) => scores.push([index, total]);
  arena.step(match, 1 / 60, undefined, undefined, 0, report);
  assert.equal(match.phase, "finished");
  arena.step(match, 1 / 60, undefined, undefined, 1, report);
  assert.deepEqual(scores, [
    [1, 110],
    [2, 10],
  ]);
});

test("milestones belong to the scoring team and a blocked lift preserves every queued tower across a reload", () => {
  const { arena, match } = setup();
  arena.start(match);
  const [home, left, right] = match.teams;
  // A pre-tower save can already have passed a milestone.
  delete left.pendingTowers;
  left.score = 390;
  home.score = 190;
  right.score = 180;
  for (const team of match.teams) team.pieces.push(physics.piece(90, physics.FRONT + 1, false));
  for (let i = 0; i < 2; i++) left.pieces.push(physics.piece(150 + i * 40, physics.FRONT + 1, false, "ruby"));
  arena.step(match, 1 / 60, undefined, undefined, 2);
  const columns = (team: Team) => team.pieces.filter((p) => p.tower);
  assert.deepEqual(
    match.teams.map((t) => t.score),
    [200, 600, 190],
  );
  assert.deepEqual(
    match.teams.map((t) => columns(t).length),
    [6, 6, 0],
  );
  assert.equal(left.pendingTowers, 1);
  assert.ok(arena.drop(match, home, home.players[0]));
  for (let i = 0; i < 60; i++) arena.step(match, 1 / 60);
  const restored = JSON.parse(JSON.stringify(match));
  assert.ok(arena.valid(restored));
  for (let i = 0; i < 130; i++) arena.step(restored, 1 / 60);
  const resumed = restored.teams[1];
  assert.equal(resumed.pendingTowers, 1);
  assert.ok(columns(resumed).every((p) => !p.buried));
  columns(resumed).forEach((p) => {
    p.y += 85;
  });
  arena.step(restored, 1 / 60);
  assert.equal(resumed.pendingTowers, 0);
  assert.equal(columns(resumed).length, 12);
  assert.equal(resumed.score, 600);
  assert.ok(arena.valid(restored));
});

test("an older match resumes an existing straight tower at the original height and speed", () => {
  const { arena, match, team } = setup();
  arena.start(match);
  team.score = 400;
  const old = Object.assign(physics.piece(240, 134, false, "coin", 7), {
    tower: true,
    buried: 3 * physics.THICKNESS,
  });
  team.pieces.push(old);
  assert.ok(arena.valid(JSON.parse(JSON.stringify(match))));
  for (let i = 0; i < 45; i++) arena.step(match, 1 / 60);
  assert.ok(Math.abs(old.buried - 1.5 * physics.THICKNESS) < 1e-8);
  assert.equal(old.stack, 7);
});

test("a spill counts only coins crossing the team's own lip and survives a mid-wave reload", () => {
  const { arena, match } = setup();
  arena.start(match);
  const [home, rival] = match.teams;
  const exit = (team: Team, x: number, kind: Kind = "coin") =>
    team.pieces.push(physics.piece(x, physics.FRONT + 1, false, kind));
  exit(home, 60);
  exit(home, 120);
  exit(rival, 60, "ruby");
  arena.step(match, 1 / 60);
  assert.equal(arena.spillLabel(home), "连落 2 枚");
  assert.equal(arena.spillLabel(rival), "");
  const restored = JSON.parse(JSON.stringify(match));
  assert.ok(arena.valid(restored));
  const team = restored.teams[0];
  exit(team, 180);
  arena.step(restored, 1 / 60);
  assert.equal(arena.spillLabel(team), "连落 3 枚");
  for (let i = 0; i < 62; i++) arena.step(restored, 1 / 60);
  assert.equal(arena.spillLabel(team), "");
  assert.equal(team.score, 30);
});
