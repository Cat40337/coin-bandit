import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Store } from "../../server/solo/store.mts";
import { Machine, newGame } from "../../server/solo/machine.mts";
import board from "../src/arena/board";
import towers from "../src/arena/towers";
import type { PinImpact } from "../src/arena/pin-contacts";
import { DisplayStream } from "../../server/solo/display.mts";
import { BoardPlayback, DisplayReader } from "../src/solo/playback";

test("server resumes the same wallet, queued award and in-flight coin, including after a command retry", () => {
  const dir = mkdtempSync(join(tmpdir(), "coin-solo-test-"));
  let store = new Store(join(dir, "matches.sqlite"));
  try {
    let m = store.create("guest");
    const gameId = m.state.gameId;
    const drop = { id: "first-drop", gameId, action: "drop" as const, aim: 37 };
    assert(store.command("guest", m, drop).accepted);
    for (let i = 0; i < 20; i++) m.step();
    m.state.match.teams[0].rainRemaining = 18;
    store.transaction(() => store.save(m));
    const expected = JSON.stringify(m.state);
    store.db.close();
    store = new Store(join(dir, "matches.sqlite"));
    m = store.load("guest");
    assert.equal(JSON.stringify(m.state), expected);
    assert(store.command("guest", m, drop).accepted);
    assert.equal(m.state.match.teams[0].players[0].wallet, 99);
    const cmd = { id: "restart-original", gameId, action: "restart" as const };
    const next = store.command("guest", m, cmd).machine;
    assert.notEqual(next.state.gameId, gameId);
    assert.equal(store.command("guest", next, cmd).machine.state.gameId, next.state.gameId);
    assert.throws(() => store.command("guest", next, { ...drop, id: "stale-action" }));
    assert.equal(next.state.match.teams[0].players[0].wallet, 99);
    assert.equal(store.db.prepare("SELECT count(*) AS n FROM games").get().n, 2);
  } finally {
    store.db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("one pin override changes the measured reflection at that pin; every contact keeps its coin identity", () => {
  const state = newGame(),
    original = new Machine(state);
  original.drop();
  const starting = JSON.stringify(state);
  const hits = (m: Machine) => m.rows.filter((r) => r.kind === "pin").map((r) => r.value as PinImpact);
  for (let i = 0; i < 300 && !hits(original).length; i++) original.step();
  const first = hits(original)[0];
  assert.equal(first.coinId, 1);
  const changed = JSON.parse(starting);
  changed.rules.pins[first.row + "." + first.column] = { rebound: 0.9, softRebound: 0.9 };
  const other = new Machine(changed);
  for (let i = 0; i < 300 && !hits(other).length; i++) other.step();
  const hit = hits(other)[0];
  assert.equal(hit.restitution, 0.9);
  assert.deepEqual(hit.incoming, first.incoming);
  assert.notDeepEqual(hit.outgoing, first.outgoing);
  assert.ok(hit.fraction >= 0 && hit.fraction <= 1);
});

test("authority credits tickets exactly once for an exit and never refunds that coin to the wallet", () => {
  const m = new Machine(newGame());
  m.drop();
  const team = m.state.match.teams[0];
  team.pieces = [{ ...board.bed()[0], kind: "coin", stack: 3, falling: 1 }];
  m.step();
  m.step();
  assert.equal(m.state.tickets, 3);
  assert.equal(team.players[0].wallet, 99);
  assert.equal(m.rows.filter((r) => r.kind === "payout").length, 1);
});

test("a fresh start at zero archives the old wallet and tickets exactly once", () => {
  const store = new Store(":memory:");
  try {
    const old = store.create("guest", 0, 37);
    old.state.auto = true;
    const cmd = { id: "fresh-start-1", gameId: old.state.gameId, action: "freshStart" as const };
    const next = store.command("guest", old, cmd).machine;
    assert.equal(next.state.match.teams[0].players[0].wallet, 100);
    assert.equal(next.state.tickets, 0);
    assert.equal(next.state.auto, false);
    assert.equal(store.command("guest", next, cmd).machine.state.gameId, next.state.gameId);
    assert.equal(store.load("guest").state.gameId, next.state.gameId);
    const archived = store.db.prepare("SELECT state FROM games WHERE active=0").all();
    assert.equal(archived.length, 1);
    assert.equal(JSON.parse(String(archived[0].state)).tickets, 37);
    assert(next.drop());
  } finally { store.db.close(); }
});

test("display deltas preserve piece identity across removal, new tabs and reconnects", () => {
  const m = new Machine(newGame()), stream = new DisplayStream(), first = new DisplayReader(), second = new DisplayReader();
  const read = (reader: DisplayReader, full = false) => reader.read(structuredClone(stream.packet(m.frame(), full))).match.teams[0].pieces;
  const initial = read(first);
  assert.equal(stream.packet(m.frame()).changed.length, 0);
  const team = m.state.match.teams[0];
  team.pieces.shift();
  team.pieces[1].x += 3;
  const joined = read(second, true);
  const next = read(first);
  assert.deepEqual(joined, next);
  assert.equal(initial[1], next[0]);
  assert.notEqual(initial[2], next[1]);
  assert.equal(next[1].viewId, initial[2].viewId);
  assert.deepEqual(read(second), next);
});

test("playback draws intermediate positions through the server impact and snaps after stalls or game changes", () => {
  const m = new Machine(newGame()), playback = new BoardPlayback();
  m.drop();
  const a = structuredClone(m.frame()), b = structuredClone(a);
  a.tick = 10; b.tick = 14;
  const left = a.match.teams[0].flights[0], right = b.match.teams[0].flights[0];
  left.x = right.x = 20;
  b.turns = [{ coinId: left.coinId, tick: 12, x: 30, y: left.y }];
  playback.push(a, 0);
  playback.push(b, 66);
  const positions = [70, 90, 110, 130, 150, 180, 260].map(t => playback.sample(t).team.flights[0].x);
  assert(Math.max(...positions) > 27);
  assert.equal(positions.at(-1), 20);
  assert.equal(left.x, 20);
  b.tick = 80; right.x = 210;
  playback.push(b, 2000);
  assert.equal(playback.sample(2000).team.flights[0].x, 210);
  const fresh = new Machine(newGame()).frame();
  playback.push(fresh, 2010);
  assert.equal(playback.sample(2010).team.flights.length, 0);
});

test("playback keeps the last delivery in place across the reset of the tower clock", () => {
  const m = new Machine(newGame()), playback = new BoardPlayback();
  const tower = towers.newLift(19, 20);
  while (tower.placed < 119) towers.advanceLift(tower, 1 / 60);
  tower.viewId = 1;
  m.state.match.teams[0].towers = [tower];
  const before = structuredClone(m.frame());
  while (tower.phase === "build") towers.advanceLift(tower, 1 / 60);
  const after = structuredClone(m.frame());
  after.tick = before.tick + 4;
  playback.push(before, 0);
  playback.push(after, 66);
  const sampled = playback.sample(110).team.towers[0];
  assert.equal(sampled.phase, "build");
  assert.equal(sampled.progress, before.match.teams[0].towers[0].progress);
  assert.deepEqual(playback.sample(220).team.towers[0], after.match.teams[0].towers[0]);
});
