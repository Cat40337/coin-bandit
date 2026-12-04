export const towerRules = {
  teams: { firstScore: 200, scoreInterval: 200, layers: 16 },
  solo: { firstScore: 1000, scoreInterval: 2000, layers: 20 },
} as const;

// Earliest saves used team rules even in solo. Later solo saves earned one tower per 1,000.
export function legacyEarnedTowers(score: number, mode: keyof typeof towerRules) {
  return Math.floor(score / (mode === "solo" ? 1000 : 200));
}

export function earnedTowers(score: number, mode: keyof typeof towerRules) {
  const { firstScore, scoreInterval } = towerRules[mode];
  return score < firstScore ? 0 : 1 + Math.floor((score - firstScore) / scoreInterval);
}

export function nextTowerScore(score: number, mode: keyof typeof towerRules) {
  const { firstScore, scoreInterval } = towerRules[mode];
  return firstScore + earnedTowers(score, mode) * scoreInterval;
}
