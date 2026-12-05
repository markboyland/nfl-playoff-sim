// Monte Carlo season simulation.
import { TEAMS, CONFERENCES } from './teams.js';
import { ELO, homeWinProb, eloEnteringWeek } from './elo.js';
import { Standings } from './standings.js';

const N = TEAMS.length;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// One playoff game with Elo (home field for the host unless neutral).
// Ratings keep updating through the playoffs, like the regular season.
function playGame(host, visitor, elo, rng, neutral = false) {
  const p = homeWinProb(elo[host], elo[visitor], neutral);
  const r = rng() < p ? 1 : 0;
  const shift = ELO.K * (r - p);
  elo[host] += shift; elo[visitor] -= shift;
  return r ? host : visitor;
}

// Plays the 14-team bracket and returns the Super Bowl winner.
// Wild card: 2v7, 3v6, 4v5 (1 has the bye). Divisional: 1 hosts the lowest
// remaining seed. Higher seed hosts every game until the neutral-site
// Super Bowl.
export function playBracket(seeds, elo, rng) {
  const champs = CONFERENCES.map(c => {
    const s = seeds[c];
    const rankOf = t => s.indexOf(t);
    const byRank = (a, b) => rankOf(a) - rankOf(b);
    let alive = [s[0], playGame(s[1], s[6], elo, rng), playGame(s[2], s[5], elo, rng), playGame(s[3], s[4], elo, rng)].sort(byRank);
    alive = [playGame(alive[0], alive[3], elo, rng), playGame(alive[1], alive[2], elo, rng)].sort(byRank);
    return playGame(alive[0], alive[1], elo, rng);
  });
  return playGame(champs[0], champs[1], elo, rng, true);
}

// season: { games: [{id, week, home, away, neutral, hs, as}], preseason: [elo by team index] }
// opts: { week, picks: {gameId: 1|0|0.5 (home result)}, sims, seed }
//
// "week" is the point in the season the odds are taken from: actual results
// before that week count, everything from that week on is simulated unless
// picked. Picks override actual results anywhere in the season.
export function runSimulation(season, { week, picks: userPicks = {}, sims = 10000, seed = 12345, displayWeek = 0 }) {
  let picks = userPicks;
  const rng = mulberry32(seed);
  const games = season.games;

  const isActual = g => g.hs != null && g.week < week && !(g.id in picks);
  // Elo entering the chosen week, from real results the user hasn't overridden.
  const eloStart = eloEnteringWeek(season.preseason, games.filter(g => !(g.id in picks)), week);

  const known = [];      // fixed results: actual or picked
  const open = [];       // games to simulate or update Elo on
  for (const g of games) {
    if (isActual(g)) known.push({ home: g.home, away: g.away, res: g.hs > g.as ? 1 : g.hs < g.as ? 0 : 0.5, hs: g.hs, as: g.as });
    else open.push(g);
  }
  // Stepping ahead: every open game before displayWeek gets a fixed result,
  // the user's pick or else the Elo favourite. Ratings move after each one.
  const eloNow = Float64Array.from(eloStart);
  const lockedGames = [];
  if (open.some(g => g.week < displayWeek)) {
    picks = { ...userPicks };
    for (const g of open) {
      if (g.week >= displayWeek) continue;
      const p = homeWinProb(eloNow[g.home], eloNow[g.away], g.neutral);
      const r = g.id in picks ? picks[g.id] : (p >= 0.5 ? 1 : 0);
      picks[g.id] = r;
      const shift = ELO.K * (r - p);
      eloNow[g.home] += shift; eloNow[g.away] -= shift;
      lockedGames.push({ home: g.home, away: g.away, res: r });
    }
  }
  const autoPicks = Object.keys(picks).filter(id => !(id in userPicks));

  const simIdx = [];     // indices into open[] that are truly random
  open.forEach((g, k) => { if (!(g.id in picks)) simIdx.push(k); });

  const playoffs = new Float64Array(N), divWins = new Float64Array(N), topSeed = new Float64Array(N);
  const seedCounts = Array.from({ length: N }, () => new Float64Array(7));
  const wins = new Float64Array(N);
  const sbWins = new Float64Array(N);
  const masks = new Uint32Array(sims);
  const outcomes = new Uint8Array(sims * simIdx.length);

  const elo = new Float64Array(N);
  const res = new Float64Array(open.length);
  for (let s = 0; s < sims; s++) {
    elo.set(eloStart);
    let o = s * simIdx.length, si = 0;
    for (let k = 0; k < open.length; k++) {
      const g = open[k];
      const p = homeWinProb(elo[g.home], elo[g.away], g.neutral);
      let r;
      if (g.id in picks) r = picks[g.id];
      else { r = rng() < p ? 1 : 0; outcomes[o + si++] = r; }
      res[k] = r;
      // "Hot" simulation: ratings move with each simulated result.
      const shift = ELO.K * (r - p);
      elo[g.home] += shift; elo[g.away] -= shift;
    }
    const st = new Standings(known, rng);
    for (let k = 0; k < open.length; k++) st.add({ home: open[k].home, away: open[k].away, res: res[k] });
    const seeds = st.seed();
    let mask = 0;
    for (const c of CONFERENCES) {
      seeds[c].forEach((t, k) => {
        playoffs[t]++; seedCounts[t][k]++;
        if (k < 4) divWins[t]++;
        if (k === 0) topSeed[t]++;
        mask |= 1 << t;
      });
    }
    masks[s] = mask >>> 0;
    const champ = playBracket(seeds, elo, rng);
    sbWins[champ]++;
    for (let t = 0; t < N; t++) wins[t] += st.w[t] + 0.5 * st.t[t];
  }

  // Impact of each simulated game: playoff odds given each result.
  const impact = {};
  for (let j = 0; j < simIdx.length; j++) {
    const g = open[simIdx[j]];
    const homeIn = new Float64Array(N), awayIn = new Float64Array(N);
    let nHome = 0;
    for (let s = 0; s < sims; s++) {
      const hw = outcomes[s * simIdx.length + j];
      const m = masks[s];
      if (hw) nHome++;
      const arr = hw ? homeIn : awayIn;
      for (let t = 0; t < N; t++) if (m & (1 << t)) arr[t]++;
    }
    const nAway = sims - nHome;
    impact[g.id] = {
      ifHome: Array.from(homeIn, v => nHome ? v / nHome : null),
      ifAway: Array.from(awayIn, v => nAway ? v / nAway : null),
    };
  }

  // Seeding if the season ended with only the known results.
  const current = new Standings([...known, ...lockedGames], mulberry32(seed)).seed();
  const currentSeed = new Array(N).fill(null);
  for (const c of CONFERENCES) current[c].forEach((t, k) => { currentSeed[t] = k + 1; });
  const knownStandings = new Standings([...known, ...lockedGames]);

  return {
    sims,
    week,
    elo: Array.from(eloNow),
    winProb: Object.fromEntries(games.map(g => [g.id, homeWinProb(eloNow[g.home], eloNow[g.away], g.neutral)])),
    autoPicks,
    // Raw per-simulation data for the team analysis (kept in the worker).
    _raw: { masks, outcomes, simIds: simIdx.map(k => open[k].id) },
    teams: TEAMS.map(t => ({
      playoff: playoffs[t.i] / sims,
      division: divWins[t.i] / sims,
      topSeed: topSeed[t.i] / sims,
      superBowl: sbWins[t.i] / sims,
      seeds: Array.from(seedCounts[t.i], v => v / sims),
      expWins: wins[t.i] / sims,
      record: knownStandings.record(t.i),
      currentSeed: currentSeed[t.i],
    })),
    impact,
    // Conference order if the season ended now (record, then tiebreakers).
    order: { AFC: current.conference.AFC, NFC: current.conference.NFC },
    divLeaders: Object.values(current.divisions).map(d => d[0]),
  };
}
