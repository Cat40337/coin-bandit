import type { Piece, Team } from "../src/core/model";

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
