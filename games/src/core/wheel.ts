import type { Match } from "./model";

export const wheelPrizes = [5, 10, 20, 40, 50, 100] as const;
export const spinInterval = 200;

export function availableSpins(match: Match) {
  return match.wheel ? Math.floor(match.teams[0].score / spinInterval) - match.wheel.used : 0;
}

export function validWheel(wheel: Match["wheel"], score: number) {
  if (!wheel || !Number.isSafeInteger(wheel.used) || wheel.used < 0 || wheel.used > Math.floor(score / spinInterval))
    return false;
  const hasPending = wheel.pendingPrize !== undefined;
  if (hasPending && (wheel.used === 0 || !wheelPrizes.some((value) => value === wheel.pendingPrize))) return false;
  const completed = wheel.used - Number(hasPending);
  return completed === 0 ? wheel.lastPrize === null : wheelPrizes.some((value) => value === wheel.lastPrize);
}

export function startWheelSpin(match: Match, random = Math.random) {
  if (match.phase === "ready" || match.wheel?.pendingPrize !== undefined || availableSpins(match) < 1) return null;
  const prize = wheelPrizes[Math.floor(random() * wheelPrizes.length)];
  match.wheel.used++;
  match.wheel.pendingPrize = prize;
  return prize;
}

export function finishWheelSpin(match: Match) {
  const prize = match.wheel?.pendingPrize;
  if (prize === undefined) return null;
  delete match.wheel.pendingPrize;
  match.wheel.lastPrize = prize;
  const team = match.teams[0];
  team.rainRemaining = (team.rainRemaining ?? 0) + prize;
  return prize;
}

// The sector for the prize stops under the fixed pointer at twelve o'clock.
export function prizeAngle(prize: number | null) {
  const index = wheelPrizes.findIndex((value) => value === prize);
  return index < 0 ? 0 : (360 - index * (360 / wheelPrizes.length)) % 360;
}
