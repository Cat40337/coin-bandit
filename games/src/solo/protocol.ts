import type { Match, Piece } from "../core/model";

export type Action = "aim" | "drop" | "autoOn" | "autoOff" | "restart" | "freshStart";
export interface Command {
  id: string;
  gameId: string;
  action: Action;
  aim?: number;
}
export interface Frame {
  gameId: string;
  tick: number;
  match: Match;
  racks: { x: number; vx: number }[];
  auto: boolean;
  tickets: number;
  angle: number;
  spinning: boolean;
  turns?: { coinId: number; tick: number; x: number; y: number }[];
  sounds: {
    kind: "insert" | "pin" | "slot" | "chute" | "spill" | "scatter" | "tower" | "rim" | "land" | "shelf";
    strength: number;
    pan: number;
  }[];
  message: string;
}

// Pieces are transmitted on first sight and when their visible pose changes.
// The ordered IDs also describe removals. Every connection starts with a full set.
export interface DisplayPacket {
  frame: Frame;
  order: number[];
  changed: Piece[];
}
