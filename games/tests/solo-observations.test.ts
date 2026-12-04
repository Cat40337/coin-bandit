import { test } from "node:test";
import assert from "node:assert/strict";
import board from "../src/arena/board";
import { arenaDeck } from "../src/arena/deck";
import makeMatch from "../src/core/match";
import { PlayHistory, type RecordedMatch } from "../src/solo/history";
import { beginObservations, observeDrop, observePrize, observeStep, sampleMinute } from "../src/solo/observations";
import { atMouth } from "./fixtures";

function game() {
  const arena = makeMatch(board.physics, () => [], () => 0.5, "solo");
  const match: RecordedMatch = board.prepare(arena.create(), 0);
  arena.start(match);
  return { match, arena, team: match.teams[0], player: match.teams[0].players[0] };
}

test("observations account for same-tick payouts and spending, slots, wheels and queued towers", () => {
  const { match, arena, team, player } = game();
  player.wallet = 0;
  team.score = 990;
  const log = beginObservations(match);
  atMouth(team, 3);
  team.pieces.push(arenaDeck.piece(50, board.front + 1, false));
  arena.step(match, 1 / 60);
  observeStep(log, match, undefined);
  assert.deepEqual(log.slotHits, [0, 0, 0, 1, 0, 0, 0]);
  assert.equal(log.towerOrders, 1);
  assert.equal(log.returned, 1);
  assert(arena.drop(match, team, player));
  observeDrop(log, match, true);
  assert.equal(log.end.wallet, 0);
  assert.equal(log.paidByAim[5], 1);
  assert.equal(log.autoDrops, 1);
  observePrize(log, 100);
  assert.equal(log.wheelPayouts[5], 1);
  assert.equal(log.returned, 1);
  match.elapsed += 29.99;
  observeStep(log, match, team.impacts.at(-1));
  assert.equal(log.firstDry30At, null);
  match.elapsed += 0.01;
  observeStep(log, match, team.impacts.at(-1));
  assert.equal(log.firstDry30At, match.elapsed);
  match.elapsed = 60;
  observeStep(log, match, team.impacts.at(-1));
  sampleMinute(log);
  sampleMinute(log);
  assert.deepEqual(log.samples, [log.end]);
});

test("a storage failure retains a restarted segment for retry and exported reloads share a game ID", () => {
  const records = new Map<string, string>();
  let full = true;
  const store = {
    get length() { return records.size; },
    key: (index: number) => [...records.keys()][index],
    getItem: (key: string) => records.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (full) throw Error("quota");
      records.set(key, value);
    },
  } as Storage;
  const h = new PlayHistory(() => store), m = game().match;
  h.observe(m);
  const saved = structuredClone(m);
  h.restart();
  assert(h.storageFailed);
  assert.equal(JSON.parse(h.exportLines()).restarted, true);
  full = false;
  h.save();
  assert.equal(h.storageFailed, false);
  const resumed = new PlayHistory(() => store);
  resumed.observe(saved);
  resumed.save();
  const rows = resumed.exportLines().trim().split("\n").map(s => JSON.parse(s));
  assert.equal(rows.length, 2);
  assert.equal(rows[0].gameId, rows[1].gameId);
  assert.equal(rows[1].parentSegmentId, rows[0].segmentId);
  const other = game().match;
  resumed.restart();
  resumed.observe(other);
  resumed.save();
  assert.notEqual(other.observationLink.gameId, saved.observationLink.gameId);
});

test("batch summaries reject truncated trials and inconsistent cash totals", async () => {
  const { outcome } = await import("../scripts/balance/records");
  const { match } = game(), observations = beginObservations(match);
  const plan = { engine: "fixed", ruleset: "test", seconds: 60, aims: [50], firstSeed: 4, lastSeed: 4 };
  const row = { schema: 1, source: "simulation", engine: plan.engine, ruleset: plan.ruleset,
    aim: 50, seed: 4, seconds: 60, observations };
  observations.end.seconds = 60;
  assert.throws(() => outcome(row, plan));
  sampleMinute(observations);
  const result = outcome(row, plan);
  assert.equal(result.dryAt, null);
  assert.equal(result.walletAt5, null);
  observations.end.wallet++;
  assert.throws(() => outcome(row, plan));
});

test("a pre-recording save starts at its observed balance and preserves reward provenance", () => {
  const { match, player, team } = game();
  match.elapsed = 120;
  player.wallet = 17;
  player.drops = 200;
  team.score = 990;
  const history = new PlayHistory(() => { throw Error("offline storage unavailable"); });
  const log = history.observe(match);
  const towerCoin = arenaDeck.piece(50, board.front + 1, false);
  towerCoin.fromTower = true;
  history.payout(towerCoin);
  history.payout(arenaDeck.piece(100, board.front + 1, false, "jade"));
  player.wallet += 6;
  observeStep(log, match, undefined);
  history.prize(match, 20);
  const row = JSON.parse(history.exportLines());
  assert.deepEqual(row.observations.start, { seconds: 120, score: 990, wallet: 17, drops: 200 });
  assert.equal(row.parentSegmentId, null);
  assert.equal(row.observations.returned, 6);
  assert.deepEqual(row.payouts, { coins: 1, gems: 1, towerCoins: 1 });
  assert.deepEqual(row.wheelAwards, [{ seconds: 120, coins: 20 }]);
});
