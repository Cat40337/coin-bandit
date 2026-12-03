import type { Piece, Team } from "../src/core/model";
import board from "../src/arena/board";

export function atMouth(team: Team, index: number) {
  board.physics.feed(team, {}, 50, 0);
  const f = team.flights.at(-1),
    slot = board.slots[index];
  f.x = f.prevX = (slot.left + slot.right) / 2;
  f.y = f.prevY = board.scoreY - 0.4;
  f.vx = 0;
  f.vy = 100;
  return f;
}

export function table(...pieces: Piece[]): Team {
  return {
    name: "青柚队",
    time: 0,
    pieces,
    score: 0,
    found: [],
    players: [],
    gateRemaining: 0,
    gateBlend: 0,
    pendingTowers: 0,
    nextRecipient: 0,
    lastAction: "",
  };
}
