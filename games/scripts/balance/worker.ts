import { parentPort } from "node:worker_threads";
import assert from "node:assert/strict";
import board from "../../src/arena/board";
import makeMatch from "../../src/core/match";
import { seeded } from "../../src/core/random";
import { finishWheelSpin, startWheelSpin } from "../../src/core/wheel";
import { beginObservations, observeDrop, observePrize, observeStep, sampleMinute } from "../../src/solo/observations";

export interface Trial { seed: number; aim: number; seconds: number }

function simulate({ seed, aim, seconds }: Trial) {
  const setup = seeded(137015 + seed * 349);
  const wheel = seeded(179298 + seed * 374771);
  const arena = makeMatch(board.physics, board.bed, setup, "solo");
  const match = board.prepare(arena.create(), setup() * 180);
  const [team] = match.teams, [player] = team.players;
  const observations = beginObservations(match);
  player.aim = player.target = aim;
  arena.start(match);
  assert(arena.drop(match, team, player));
  observeDrop(observations, match, true);
  let settle = 0, nextSpin = 0;
  for (let tick = 1; tick <= seconds * 60; tick++) {
    const lastHit = team.impacts.at(-1);
    arena.step(match, 1 / 60);
    observeStep(observations, match, lastHit);
    if (arena.drop(match, team, player)) observeDrop(observations, match, true);
    if (settle && tick >= settle) {
      observePrize(observations, finishWheelSpin(match));
      settle = 0;
      nextSpin = tick + 42;
    } else if (!settle && tick >= nextSpin && startWheelSpin(match, wheel) !== null) {
      settle = tick + 144;
    }
    sampleMinute(observations);
    team.events.length = 0;
  }
  assert.equal(player.wallet, observations.start.wallet + observations.returned - player.drops);
  assert.equal(team.score, observations.slotHits.reduce((sum, n, i) => sum + n * board.slots[i].score, 0));
  return observations;
}
parentPort?.on("message", (trial: Trial) => parentPort.postMessage(simulate(trial)));
