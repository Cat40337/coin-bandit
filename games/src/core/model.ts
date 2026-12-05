/** Serializable state. Renderer resources and Matter bodies live outside the saved match. */
export type Kind = "coin" | "ruby" | "jade" | "crystal";
export type CardKind = "heavy" | "split" | "gate";
export interface Point {
  x: number;
  y: number;
  /** Present only on objects projected into a network display frame. */
  viewId?: number;
}
export interface Layer extends Point {
  tone?: number;
}
export interface Piece extends Point {
  kind: Kind;
  stack: number;
  tone: number;
  upper: boolean;
  vx: number;
  vy: number;
  vz: number;
  air: number;
  layers?: (Layer | null)[];
  origin?: number;
  quiet?: number;
  buried?: number;
  ringSlot?: number;
  ringId?: number;
  driveAngle?: number;
  tower?: boolean;
  tipTime?: number;
  tipLayers?: number;
  tipAngle?: number;
  tipOmega?: number;
  tipOffset?: number;
  tipBase?: number;
  bearingZ?: number;
  bearingAngle?: number;
  wellZ?: number;
  heavy?: boolean;
  split?: boolean;
  falling?: number;
  flight?: boolean;
  fromTower?: boolean;
  tilt?: number;
  omega?: number;
  fallX?: number;
  fallY?: number;
  push?: number;
  rain?: boolean;
  injected?: boolean;
  outletOffset?: number;
}
export type TowerPhase = "build" | "ready" | "release" | "rise" | "field" | "tip" | "gone";
export interface Tower extends Point {
  phase: TowerPhase;
  layers: number;
  targetLayers?: number;
  progress: number;
  tipping: number;
  vx?: number;
  vy?: number;
  placed?: number;
  deckLift?: boolean;
  lid?: number;
  tilt?: number;
  fallX?: number;
  fallY?: number;
  omega?: number;
  shed?: number[];
  liftDepth?: number;
  riseSeconds?: number;
  pitch?: number;
  pivotHeight?: number;
  offset?: number;
  pivotX?: number;
  pivotY?: number;
  parcel?: number; // Legacy tower saves.
  releaseAt?: number;
  contactOffset?: number;
}
export interface Flight extends Point {
  coinId?: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  angle: number;
  prevAngle: number;
  spin: number;
  heavy: boolean;
  age: number;
  slot: number | null;
  queued?: boolean;
  pinHit:
    (Point & { age: number; row: number; baseX: number; nx?: number; ny?: number; speed: number }) | null;
}
export interface Discharge extends Point {
  oldX: number;
  oldY: number;
  oldZ: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  grade: number;
  startGrade: number;
  kind: Kind;
  stack: number;
  tone: number;
  tilt?: number;
  omega?: number;
  fallX?: number;
  fallY?: number;
  origin?: number;
  fromTower?: boolean;
}
export type ClassicFall = Omit<Discharge, "stack" | "tone"> & { piece: Piece };
export interface Card {
  kind: CardKind;
  from: number;
  used: boolean;
  usedAt?: number;
}
export interface Player {
  name: string;
  wallet: number;
  aim: number;
  target: number;
  readyAt: number;
  thinkAt: number;
  throwAt: number;
  cardAt: number;
  drops: number;
  armed: CardKind | null;
  hand: Card[];
}
export interface Team {
  name: string;
  time: number;
  pieces: Piece[];
  score: number;
  found: Kind[];
  players: Player[];
  gateRemaining: number;
  gateBlend: number;
  fixedOutlet?: boolean;
  cabinetMode?: "solo";
  pendingTowers: number;
  nextRecipient: number;
  lastAction: string;
  spillRun?: { count: number; at: number };
  towers?: Tower[];
  classicFalls?: ClassicFall[];
  classicLift?: Tower & { ringId: number };
  flights?: Flight[];
  discharged?: Discharge[];
  events?: string[];
  chute?: { progress: number; spread: number }[];
  impacts?: (Point & { slot: number; value: number; life: number })[];
  boardVersion?: number;
  bedVersion?: number;
  charge?: number;
  rainRemaining?: number;
  rainCount?: number;
  rainDelay?: number;
  pinEpoch?: number;
  seed?: number;
}
export interface Match {
  version: number;
  phase: "ready" | "playing" | "finished";
  elapsed: number;
  teams: Team[];
  loadout: CardKind[];
  sound: boolean;
  wheel?: { used: number; lastPrize: number | null; pendingPrize?: number };
}
export type Landing = (piece: Piece, stacked: boolean) => void;
export type Payout = (piece: Piece) => void;
export type Impact = (kind: string, x: number, speed: number) => void;
export interface MachinePhysics {
  WIDTH: number;
  THICKNESS: number;
  DEPTH_SCALE: number;
  DIAMETER: number;
  sharedSpout?: boolean;
  launchCoin(aim: number, time: number, scatter: number): Piece;
  feed?(team: Team, piece: Piece, aim: number, side: number): void;
  step(team: Team, dt: number, land: Landing, payout: Payout): void;
  raiseTower(team: Team): boolean;
  RING_SIZE?: number;
  stackLimit?(piece: Piece): number;
  TOWER_HEIGHT?: number;
  towerLayers?(piece: Piece): number;
}
