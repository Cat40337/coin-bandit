import { DatabaseSync } from "node:sqlite";
import { newGame, Machine, type State } from "./machine.mts";
import type { Command } from "../../games/src/solo/protocol.ts";

export class Store {
  readonly db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS games (id TEXT PRIMARY KEY, player TEXT NOT NULL, active INTEGER NOT NULL,
        state TEXT NOT NULL, created TEXT DEFAULT CURRENT_TIMESTAMP);
      CREATE UNIQUE INDEX IF NOT EXISTS active_player ON games(player) WHERE active=1;
      CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY, game TEXT NOT NULL, tick INTEGER NOT NULL, kind TEXT NOT NULL, value TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS game_events ON events(game,seq);
      CREATE TABLE IF NOT EXISTS receipts (player TEXT NOT NULL, id TEXT NOT NULL, game TEXT NOT NULL, accepted INTEGER NOT NULL, PRIMARY KEY(player,id));`);
  }
  transaction<T>(fn: () => T) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      this.db.exec("COMMIT");
      return result;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  create(player: string, wallet?: number, tickets?: number) {
    const s = newGame(wallet, tickets);
    this.db
      .prepare("INSERT INTO games(id,player,active,state) VALUES(?,?,1,?)")
      .run(s.gameId, player, JSON.stringify(s));
    return new Machine(s);
  }
  load(player: string) {
    const row = this.db.prepare("SELECT state FROM games WHERE player=? AND active=1").get(player);
    return row && new Machine(JSON.parse(String(row.state)) as State);
  }
  save(m: Machine) {
    const s = m.state;
    this.db.prepare("UPDATE games SET state=? WHERE id=?").run(JSON.stringify(s), s.gameId);
    const insert = this.db.prepare("INSERT INTO events(game,tick,kind,value) VALUES(?,?,?,?)");
    for (const e of m.rows) insert.run(s.gameId, e.tick, e.kind, JSON.stringify(e.value));
  }
  command(player: string, m: Machine, cmd: Command) {
    const existing = this.db
      .prepare("SELECT game,accepted FROM receipts WHERE player=? AND id=?")
      .get(player, cmd.id);
    if (existing && existing.game === cmd.gameId) return { machine: m, accepted: !!existing.accepted };
    if (existing || cmd.gameId !== m.state.gameId)
      throw Object.assign(Error("对局已切换，请刷新"), { status: 409 });
    return this.transaction(() => {
      let next = m,
        accepted = true;
      m.log("command", cmd);
      if (cmd.action === "restart" || cmd.action === "freshStart") {
        this.save(m);
        this.db.prepare("UPDATE games SET active=0 WHERE id=?").run(cmd.gameId);
        next = cmd.action === "freshStart"
          ? this.create(player)
          : this.create(player, m.state.match.teams[0].players[0].wallet, m.state.tickets);
      } else {
        accepted = m.command(cmd);
        this.save(m);
      }
      this.db
        .prepare("INSERT INTO receipts VALUES(?,?,?,?)")
        .run(player, cmd.id, cmd.gameId, Number(accepted));
      m.rows.length = 0;
      return { machine: next, accepted };
    });
  }
}
