import type { Match } from "../core/model";

export type Action = "aim" | "drop" | "autoOn" | "autoOff" | "restart";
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
  sounds: {
    kind: "insert" | "pin" | "slot" | "chute" | "spill" | "scatter" | "tower" | "rim" | "land" | "shelf";
    strength: number;
    pan: number;
  }[];
  message: string;
}
