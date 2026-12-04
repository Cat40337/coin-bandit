import type { Match } from "../core/model";
import { earnedTowers } from "../core/tower-rules";
import { wheelPrizes } from "../core/wheel";

// Increment when a gameplay change affects the interpretation of live play records.
export const soloRuleset = "solo-front14-towers1000-2000-v1";

function reading(match: Match) {
  const team = match.teams[0], player = team.players[0];
  return { seconds: match.elapsed, wallet: player.wallet, drops: player.drops, score: team.score };
}
type Reading = ReturnType<typeof reading>;

export function beginObservations(match: Match) {
  const start = reading(match);
  return {
    start,
    end: { ...start },
    samples: [] as Reading[],
    paidByAim: Array<number>(10).fill(0),
    autoDrops: 0,
    slotHits: Array<number>(7).fill(0),
    wheelPayouts: Array<number>(wheelPrizes.length).fill(0),
    towerOrders: 0,
    returned: 0,
    firstReturnAt: null as number | null,
    firstDry30At: null as number | null,
    drySince: start.wallet === 0 ? start.seconds : null as number | null,
  };
}
export type Observations = ReturnType<typeof beginObservations>;

export function observeDrop(log: Observations, match: Match, auto: boolean) {
  const player = match.teams[0].players[0];
  log.paidByAim[Math.min(9, Math.max(0, Math.floor(player.aim / 10)))]++;
  if (auto) log.autoDrops++;
  log.end.drops = player.drops;
  log.end.wallet = player.wallet;
  log.end.seconds = match.elapsed;
  log.drySince = player.wallet === 0 ? match.elapsed : null;
}

export function observeStep(log: Observations, match: Match, previousHit: Match["teams"][0]["impacts"][number]) {
  const team = match.teams[0], player = team.players[0];
  if (player.wallet > log.end.wallet) {
    log.returned += player.wallet - log.end.wallet;
    log.firstReturnAt ??= match.elapsed;
    log.drySince = null;
  }
  if (team.score !== log.end.score) {
    log.towerOrders += earnedTowers(team.score, "solo") - earnedTowers(log.end.score, "solo");
    for (let i = team.impacts.length - 1; i >= 0 && team.impacts[i] !== previousHit; i--) {
      log.slotHits[team.impacts[i].slot]++;
    }
  }
  log.end.wallet = player.wallet;
  log.end.score = team.score;
  log.end.seconds = match.elapsed;
  if (log.drySince !== null && match.elapsed - log.drySince >= 30 - 1e-7) log.firstDry30At ??= match.elapsed;
}

// Sample after both the physical step and any successful auto-drop on that tick.
export function sampleMinute(log: Observations) {
  const last = log.samples.at(-1) ?? log.start;
  if (Math.floor((log.end.seconds + 1e-7) / 60) > Math.floor((last.seconds + 1e-7) / 60))
    log.samples.push({ ...log.end });
}

export function observePrize(log: Observations, prize: number) {
  const index = wheelPrizes.findIndex(value => value === prize);
  if (index !== -1) log.wheelPayouts[index]++;
}
