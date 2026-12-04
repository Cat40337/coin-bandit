import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Store } from "../../server/solo/store.mts";
import { Machine, newGame } from "../../server/solo/machine.mts";
import board from "../src/arena/board";
import type { PinImpact } from "../src/arena/pin-contacts";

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
