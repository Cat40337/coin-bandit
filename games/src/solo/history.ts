import type { Match, Piece } from "../core/model";
import { beginObservations, observePrize, soloRuleset } from "./observations";

interface Link { gameId: string; segmentId: string }
export type RecordedMatch = Match & { observationLink?: Link };

const prefix = "coin-bandit.solo.observations.v1.";
function segment(match: RecordedMatch) {
  const id = typeof crypto.randomUUID === "function" ? crypto.randomUUID()
    : Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, "0")).join("");
  const parent = match.observationLink;
  const gameId = parent?.gameId ?? id;
  match.observationLink = { gameId, segmentId: id };
  return {
    schema: 1, source: "local-play" as const, ruleset: soloRuleset,
    gameId, segmentId: id, parentSegmentId: parent?.segmentId ?? null,
    startedAt: new Date().toISOString(), restarted: false,
    bedVersion: match.teams[0].bedVersion ?? null, pinEpoch: match.teams[0].pinEpoch ?? null,
    payouts: { coins: 0, gems: 0, towerCoins: 0 },
    wheelAwards: [] as { seconds: number; coins: number }[],
    observations: beginObservations(match),
  };
}

// One key per observed segment. A reload or another tab can continue the same game
// without rewriting the evidence recorded before the branch.
export class PlayHistory {
  private live: ReturnType<typeof segment>;
  private pending = new Map<string, string>();
  storageFailed = false;
  constructor(private getStore: () => Storage) {}

  observe(match: RecordedMatch) {
    this.live ??= segment(match);
    return this.live.observations;
  }
  payout = (piece: Piece) => {
    const totals = this.live.payouts;
    if (piece.kind !== "coin") totals.gems++;
    else {
      totals.coins += piece.stack;
      if (piece.fromTower) totals.towerCoins += piece.stack;
    }
  };
  prize(match: RecordedMatch, coins: number) {
    observePrize(this.observe(match), coins);
    this.live.wheelAwards.push({ seconds: match.elapsed, coins });
  }
  save() {
    if (this.live) this.pending.set(this.live.segmentId, JSON.stringify(this.live));
    if (!this.pending.size) return;
    try {
      const store = this.getStore();
      for (const [id, row] of this.pending) {
        store.setItem(prefix + id, row);
        this.pending.delete(id);
      }
      this.storageFailed = false;
    } catch {
      this.storageFailed = true;
    }
  }
  restart() {
    if (this.live) this.live.restarted = true;
    this.save();
    this.live = undefined;
  }
  exportLines() {
    this.save();
    const rows = new Map<string, string>();
    try {
      const store = this.getStore();
      for (let i = 0; i < store.length; i++) {
        const key = store.key(i);
        if (!key?.startsWith(prefix)) continue;
        const row = store.getItem(key);
        if (row) rows.set(key.slice(prefix.length), row);
      }
    } catch {
      this.storageFailed = true;
    }
    for (const [id, row] of this.pending) rows.set(id, row);
    return Array.from(rows.values()).join("\n") + (rows.size ? "\n" : "");
  }
}
