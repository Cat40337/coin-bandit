import { test } from "node:test";
import assert from "node:assert/strict";
import board from "../src/arena/board";
import { arenaDeck } from "../src/arena/deck";
import bed from "../src/arena/bed";
import towers from "../src/arena/towers";
import makeTeamMatch from "../src/core/match";
import type { Team } from "../src/core/model";
import { availableSpins, finishWheelSpin, prizeAngle, startWheelSpin, wheelPrizes } from "../src/core/wheel";
import { atMouth } from "./fixtures";

const solo = makeTeamMatch(board.physics, () => [], () => 0.5, "solo");
const teams = makeTeamMatch(board.physics, () => []);
function start() {
  const match = board.prepare(solo.create(), 0);
  assert(solo.start(match));
  return match;
}

test("the solo opening moves existing coins forward, conserves the stock and stays supported at rest", () => {
  const arena = makeTeamMatch(board.physics, board.bed, () => 0.5, "solo");
  const match = arena.create(), [team] = match.teams;
  const coins = (pieces: Team["pieces"], minY = 0) => pieces.reduce(
    (count, piece) => count + (piece.kind === "coin" && piece.y >= minY ? piece.stack : 0), 0,
  );
  const gems = (pieces: Team["pieces"]) => pieces.filter(p => p.kind !== "coin");
  const original = board.bed();
  board.prepare(match, 0);
  assert.equal(coins(team.pieces), 308);
  assert.equal(coins(team.pieces), coins(original));
  assert.deepEqual(gems(team.pieces), gems(original));
  assert(coins(team.pieces, arenaDeck.RAMP_START) > coins(original, arenaDeck.RAMP_START));
  arena.start(match);
  for (let i = 0; i < 360; i++) arena.step(match, 1 / 60);
  assert.equal(team.players[0].wallet, 100);
  assert.equal(coins(team.pieces), 308);
  const saved = JSON.parse(JSON.stringify(team));
  saved.bedVersion = 3;
  const layout = structuredClone(saved.pieces);
  board.resume(saved);
  assert.deepEqual(saved.pieces, layout);
});

test("solo starts without cards and keeps the outlet stationary throughout a pusher cycle", () => {
  const match = start(), [team] = match.teams;
  assert.equal(match.teams.length, 1);
  assert.equal(team.players.length, 1);
  assert.deepEqual(match.loadout, []);
  assert.deepEqual(team.players[0].hand, []);
  const heights = new Set<number>();
  const table = teams.create().teams[0];
  for (let i = 0; i < 170; i++) {
    solo.step(match, 1 / 60);
    table.time = team.time;
    heights.add(board.gateRise(table));
    assert.equal(board.gateRise(team), 3);
    assert.equal(board.renderRise(team, 0.5), 3);
  }
  assert(heights.size > 100);
  assert.equal(team.players[0].drops, 0);
  assert(solo.valid(match));
  assert(!teams.valid(match) && !solo.valid(teams.create()));
});

test("a saved solo hand and armed split do not change the next paid drop", () => {
  const match = start(), [team] = match.teams, [player] = team.players;
  match.loadout = ["heavy", "split"];
  player.hand = [{ kind: "heavy", from: 0, used: false }, { kind: "split", from: 0, used: true }];
  player.armed = "split";
  team.found = ["jade"];
  assert(solo.valid(match));
  assert(solo.drop(match, team, player));
  assert.equal(team.flights.length, 1);
  assert.equal(player.wallet, 99);
  assert.equal(player.armed, null);
  assert.equal(solo.useCard(match, team, player, 0), false);
});

test("solo accepts the next coin at half a second and rejects earlier drops, including after reload", () => {
  const match = start(), [team] = match.teams, [player] = team.players;
  assert(solo.drop(match, team, player));
  match.elapsed = 0.499;
  const saved = JSON.parse(JSON.stringify(match));
  assert(solo.valid(saved));
  const home = saved.teams[0], me = home.players[0];
  assert.equal(solo.drop(saved, home, me), false);
  saved.elapsed = 0.5;
  assert(solo.drop(saved, home, me));
  assert.equal(solo.drop(saved, home, me), false);
  assert.equal(me.wallet, 98);
  assert.equal(me.readyAt, 1);
});

test("solo play, payouts and saved progress continue past three minutes", () => {
  const match = start(), [team] = match.teams;
  match.elapsed = 180 - 1 / 120;
  solo.step(match, 1 / 60);
  assert(match.elapsed > 180);
  assert.equal(match.phase, "playing");
  assert(solo.drop(match, team, team.players[0]));
  for (const [x, kind] of [[70, "ruby"], [200, "jade"], [350, "coin"]] as const) {
    team.pieces.push(arenaDeck.piece(x, board.front + 1, false, kind));
  }
  solo.step(match, 1 / 60);
  assert.equal(team.score, 0);
  assert.equal(team.players[0].wallet, 110);
  assert.deepEqual(team.found, []);
  assert.equal(team.spillRun.count, 1);
  assert.equal(availableSpins(match), 0);
  assert(solo.valid(JSON.parse(JSON.stringify(match))));
});

test("solo earns spins every 200 points and towers at 1000, 3000 and 5000", () => {
  const match = start(), [team] = match.teams;
  assert.equal(team.towers.length, 0);
  assert.equal(board.towerStatus(team).rear, "下塔差 1000 分");
  team.score = 190;
  assert.equal(startWheelSpin(match), null);
  atMouth(team, 3);
  solo.step(match, 1 / 60);
  assert.equal(team.score, 200);
  assert.equal(team.players[0].wallet, 100);
  assert.equal(availableSpins(match), 1);
  assert.equal(team.towers.length + team.pendingTowers, 0);
  team.score = 975;
  assert.equal(board.towerStatus(team).rear, "下塔差 25 分");
  atMouth(team, 1);
  solo.step(match, 1 / 60);
  assert.equal(availableSpins(match), 5);
  assert.equal(team.towers.length, 1);
  assert.equal(team.towers[0].phase, "build");
  assert.equal(team.towers[0].targetLayers, 20);
  for (const [milestone, pending] of [[2000, 0], [3000, 1], [4000, 1], [5000, 2]]) {
    team.score = milestone - 25;
    atMouth(team, 5);
    solo.step(match, 1 / 60);
    assert.equal(team.score, milestone);
    assert.equal(team.pendingTowers, pending);
    assert.equal(availableSpins(match), milestone / 200);
    for (let i = 0; i < 60; i++) solo.step(match, 1 / 60);
  }
  assert(solo.valid(JSON.parse(JSON.stringify(match))));
});

test("solo resumes previously earned thousand-point orders and shows the next milestone", () => {
  const match = start(), [team] = match.teams;
  team.bedVersion = 3;
  team.score = 2000;
  team.pendingTowers = 2;
  const saved = JSON.parse(JSON.stringify(match));
  assert(solo.valid(saved));
  const home = saved.teams[0];
  board.resume(home);
  assert.equal(home.pendingTowers, 2);
  solo.step(saved, 1 / 60);
  assert.equal(home.towers.length + home.pendingTowers, 2);
  home.towers = [];
  home.pendingTowers = 0;
  assert.equal(board.towerStatus(home).rear, "下塔差 1000 分");
  home.score = 2999;
  atMouth(home, 0);
  solo.step(saved, 1 / 60);
  assert.equal(home.towers.length + home.pendingTowers, 1);
  board.resume(home);
  solo.step(saved, 1 / 60);
  assert.equal(home.towers.length + home.pendingTowers, 1);
  home.towers = [];
  assert.equal(board.towerStatus(home).rear, "下塔差 2000 分");
});

test("crossing 100 in any solo slot scores once and puts only the played coin on the shelf", () => {
  for (const [index, slot] of board.slots.entries()) {
    const match = start(), [team] = match.teams;
    team.score = 99;
    // Resume a cabinet that still had progress toward the retired rain bonus.
    team.charge = 99;
    board.resume(team);
    atMouth(team, index);
    solo.step(match, 1 / 60);
    assert.equal(team.score, 99 + slot.score);
    assert.equal(team.charge, 0);
    assert.equal(team.rainCount, 0);
    assert.equal(team.rainRemaining + team.chute.length, 0);
    assert.equal(availableSpins(match), 0);
    const saved = JSON.parse(JSON.stringify(match));
    assert(solo.valid(saved));
    const restored = saved.teams[0];
    board.resume(restored);
    for (let i = 0; i < 185; i++) solo.step(saved, 1 / 60);
    assert.equal(restored.flights.length, 0);
    assert.equal(restored.score, 99 + slot.score);
    assert.equal(restored.pieces.reduce((n, p) => n + p.stack, 0), 1);
  }
});

test("a solo tower receives 120 coins, rises as 20 rings and sheds those same 120 coins at the lip", () => {
  const [team] = start().teams;
  assert(towers.raiseTower(team));
  let tower = team.towers[0];
  while (tower.placed < 100) towers.advance(team, 1 / 60);
  const copy: Team = JSON.parse(JSON.stringify(team));
  board.resume(copy);
  tower = copy.towers[0];
  assert.equal(board.towerStatus(copy).rear, "叠塔 16/20 层");
  while (tower.phase === "build") towers.advance(copy, 1 / 60);
  assert.equal(tower.phase, "rise");
  assert.equal(tower.placed, 120);
  assert.equal(towers.geometry(tower).courses.length, 20);
  assert.equal(towers.pistonZ(tower), -20 * towers.layerHeight);
  while (tower.phase === "rise") towers.advance(copy, 1 / 60);
  tower.y = board.front + 10;
  for (let i = 0; i < 600 && copy.towers.length; i++) towers.advance(copy, 1 / 60);
  assert.equal(copy.towers.length, 0);
  assert.equal(copy.pieces.filter(p => p.fromTower).length, 120);
});

test("the same pusher stroke through nine coins moves a loaded solo tower a shorter distance", () => {
  function push(single: boolean) {
    const [team] = (single ? start() : board.prepare(teams.create(), 0)).teams;
    team.fixedOutlet = true;
    const tower = towers.make(250, 287, single ? 20 : 16, "field");
    team.towers = [tower];
    for (let row = 0; row < 3; row++)
      for (let col = -1; col <= 1; col++)
        team.pieces.push(arenaDeck.piece(250 + 28 * col, 250.5 - 17.92 * row, false));
    for (let i = 0; i < 81; i++) bed.step(team, 1 / 60, () => {}, () => {});
    return tower.y - 287;
  }
  const soloTravel = push(true);
  assert(soloTravel > 0 && soloTravel < push(false) / 2);
});

test("legacy solo saves keep their in-progress tower and switch outstanding orders to the new milestones once", () => {
  const m = start(), [team] = m.teams;
  delete team.cabinetMode;
  team.score = 2100;
  team.pendingTowers = 9;
  const existing = towers.newLift(7);
  delete existing.targetLayers;
  team.towers = [existing];
  assert(solo.valid(m));
  board.resume(team);
  assert.equal(team.pendingTowers, 1);
  assert.equal(towers.targetLayers(existing), 16);
  assert.equal(existing.placed, 42);
  assert(solo.valid(m));
  board.resume(team);
  assert.equal(team.pendingTowers, 1);
});

test("each of the six winning sectors adds the exact prize to the shared hopper, including after the buzzer", () => {
  for (const [index, prize] of wheelPrizes.entries()) {
    const match = start(), [team] = match.teams;
    team.score = 200;
    team.rainRemaining = 30;
    match.phase = "finished";
    assert.equal(startWheelSpin(match, () => (index + 0.5) / 6), prize);
    assert.equal((index * 60 + prizeAngle(prize)) % 360, 0);
    assert.equal(team.rainRemaining, 30);
    assert.equal(finishWheelSpin(match), prize);
    assert.equal(team.rainRemaining, 30 + prize);
    assert.equal(team.players[0].wallet, 100);
    assert.equal(team.score, 200);
    assert.equal(team.charge, 0);
    assert.equal(team.rainCount, 0);
    const restored = JSON.parse(JSON.stringify(match));
    assert(solo.valid(restored));
    assert.equal(availableSpins(restored), 0);
    assert.equal(startWheelSpin(restored), null);
    assert.equal(finishWheelSpin(restored), null);
  }
});

test("crossing 200 pays only the wheel prize through the chute, including after a mid-delivery reload", () => {
  let match = start();
  match.teams[0].score = 190;
  atMouth(match.teams[0], 3);
  solo.step(match, 1 / 60);
  assert.equal(match.teams[0].score, 200);
  assert.equal(match.teams[0].rainRemaining + match.teams[0].chute.length, 0);
  startWheelSpin(match, () => 0);
  finishWheelSpin(match);
  solo.step(match, 1 / 60);
  assert.equal(match.teams[0].rainRemaining, 4);
  assert.equal(match.teams[0].chute.length, 1);
  match = JSON.parse(JSON.stringify(match));
  assert(solo.valid(match));
  const team = match.teams[0];
  board.resume(team);
  for (let i = 0; i < 75; i++) solo.step(match, 1 / 60);
  assert.equal(team.rainRemaining + team.chute.length, 0);
  assert.equal(team.pieces.filter((p) => p.rain).reduce((n, p) => n + p.stack, 0), 5);
  assert.equal(availableSpins(match), 0);
});

test("banked milestones from an older save run in order and an interrupted spin keeps its prize", () => {
  const match = start();
  match.teams[0].score = 600;
  match.wheel = { used: 1, lastPrize: 20 };
  assert(solo.valid(match));
  assert.equal(startWheelSpin(match, () => 0), 5);
  assert.equal(startWheelSpin(match), null);
  assert.equal(availableSpins(match), 1);
  const restored = JSON.parse(JSON.stringify(match));
  assert(solo.valid(restored));
  assert.equal(restored.wheel.pendingPrize, 5);
  assert.equal(finishWheelSpin(restored), 5);
  assert.equal(finishWheelSpin(restored), null);
  assert.equal(startWheelSpin(restored, () => 0.99), 100);
  assert.equal(finishWheelSpin(restored), 100);
  assert.equal(restored.teams[0].rainRemaining, 105);
  assert.equal(availableSpins(restored), 0);
});
