import test from "node:test";
import assert from "node:assert/strict";
import { readBatch } from "../../server/simulator/archive.mts";
import { pairedRows, summarize, type Batch } from "../src/simulator/model";

async function load(id: string) { return await readBatch(id, true, "") as Batch; }

test("both stored formats give the paired 10-minute results and preserve censored dry spells", async () => {
  const [current, older] = await Promise.all([load("2026-12-04-holdout"), load("2026-12-04-baseline")]);
  assert.equal(pairedRows(current, older).length, 50);
  const stats = summarize(current.rows);
  assert.deepEqual([stats.positive, Math.round(stats.dry), stats.p90], [13, 183, 832]);
  assert.equal(summarize(older.rows).positive, 11);
  for (const b of [current, older]) for (const r of b.rows) {
    assert.deepEqual(r.readings.map(p => p.seconds), Array.from({ length: 11 }, (_, i) => i * 60));
    assert.equal(r.readings.at(-1).wallet, 100 + r.returned - r.readings.at(-1).drops);
  }
  const winner = current.rows.find(r => r.dryAt === null);
  assert.equal(summarize([winner]).dry, Infinity);
  assert.equal(pairedRows(current, { ...older, plan: { ...older.plan, seconds: 120 } }).length, 0);
});

test("the two initial formal archives are available as 15 separate trials per rule", async () => {
  const [left, right] = await Promise.all([load("2026-12-03-before"), load("2026-12-03-after")]);
  assert.equal(pairedRows(left, right).length, 15);
  assert.ok(right.rows.every(r => r.raw.endsWith("after.jsonl")));
});
