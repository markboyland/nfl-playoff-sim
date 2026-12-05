// FiveThirtyEight-style NFL Elo.
export const ELO = {
  MEAN: 1505,
  K: 20,
  HFA: 48,          // home-field advantage in Elo points
  REVERT: 1 / 3,    // fraction regressed to the mean between seasons
};

export function winProb(diff) {
  return 1 / (1 + Math.pow(10, -diff / 400));
}

// Probability the home team wins. neutral = true removes home field.
export function homeWinProb(homeElo, awayElo, neutral = false) {
  return winProb(homeElo - awayElo + (neutral ? 0 : ELO.HFA));
}

// Update ratings in place after a game with a known final score.
// ratings: array or object keyed by team. Returns the home team's Elo change.
export function updateWithScore(ratings, home, away, homeScore, awayScore, neutral = false) {
  const diff = ratings[home] - ratings[away] + (neutral ? 0 : ELO.HFA);
  const p = winProb(diff);
  const res = homeScore > awayScore ? 1 : homeScore < awayScore ? 0 : 0.5;
  const pd = Math.abs(homeScore - awayScore);
  const winnerDiff = res === 1 ? diff : res === 0 ? -diff : 0;
  const mult = Math.log(pd + 1) * (2.2 / (winnerDiff * 0.001 + 2.2));
  const shift = ELO.K * mult * (res - p);
  ratings[home] += shift;
  ratings[away] -= shift;
  return shift;
}

// Regress every rating a third of the way back to the mean (between seasons).
export function revertToMean(ratings) {
  for (const k of Object.keys(ratings)) {
    ratings[k] = ratings[k] * (1 - ELO.REVERT) + ELO.MEAN * ELO.REVERT;
  }
}

// Ratings entering `week` of the season: preseason ratings updated with every
// completed game before that week. games: [{week, home, away, hs, as, neutral}]
// with team indices; hs/as null when unplayed.
export function eloEnteringWeek(preseason, games, week) {
  const r = preseason.slice();
  for (const g of games) {
    if (g.week >= week || g.hs == null) continue;
    updateWithScore(r, g.home, g.away, g.hs, g.as, g.neutral);
  }
  return r;
}
