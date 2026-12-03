/** Store the integer seed in a save when play must resume on the same random sequence. */
export function nextRandom(state: { seed?: number }): number {
  state.seed = (Math.imul(state.seed ?? 0, 1664525) + 1013904223) >>> 0;
  return state.seed / 4294967296;
}
export function seeded(seed: number) {
  const state = { seed };
  return () => nextRandom(state);
}
