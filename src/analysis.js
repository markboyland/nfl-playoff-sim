// Pivotal-game analysis for one team, from the per-simulation results of the
// last Monte Carlo run. Everything here is a conditional probability: among
// the simulated seasons where a game went one way, how often did the team
// make the playoffs?
import { TEAMS } from './teams.js';

const MIN_N = 150; // ignore scenarios seen in fewer simulated seasons

export function analyzeTeam(season, raw, result, picks, t) {
  const { masks, outcomes, simIds } = raw;
  const sims = masks.length, G = simIds.length;
  const bit = 1 << t;
  const made = s => (masks[s] & bit) !== 0;
  const gameById = new Map(season.games.map(g => [g.id, g]));
  const games = simIds.map(id => gameById.get(id));
  const base = result.teams[t].playoff;

  // Single-game swings.
  const swings = games.map((g, j) => {
    let nH = 0, inH = 0, inA = 0;
    for (let s = 0; s < sims; s++) {
      const h = outcomes[s * G + j];
      if (h) { nH++; if (made(s)) inH++; } else if (made(s)) inA++;
    }
    const nA = sims - nH;
    const ifHome = nH ? inH / nH : null, ifAway = nA ? inA / nA : null;
    return { g, j, ifHome, ifAway, pHome: nH / sims, swing: ifHome != null && ifAway != null ? Math.abs(ifHome - ifAway) : 0 };
  });

  // The team's own remaining (unpicked) games.
  const own = swings.filter(x => x.g.home === t || x.g.away === t).map(x => {
    const home = x.g.home === t;
    return {
      id: x.g.id, week: x.g.week, opp: home ? x.g.away : x.g.home, home,
      ifWin: home ? x.ifHome : x.ifAway, ifLoss: home ? x.ifAway : x.ifHome,
      winChance: home ? x.pHome : 1 - x.pHome, j: x.j,
    };
  }).sort((a, b) => a.week - b.week);
  const winOf = (s, o) => (outcomes[s * G + o.j] === (o.home ? 1 : 0));

  // Opponents met more than once: win both / split / lose both.
  const byOpp = new Map();
  for (const o of own) byOpp.set(o.opp, [...(byOpp.get(o.opp) || []), o]);
  const series = [];
  for (const [opp, list] of byOpp) {
    if (list.length < 2) continue;
    const buckets = Array.from({ length: list.length + 1 }, () => [0, 0]);
    for (let s = 0; s < sims; s++) {
      const w = list.reduce((a, o) => a + (winOf(s, o) ? 1 : 0), 0);
      buckets[w][0]++; if (made(s)) buckets[w][1]++;
    }
    series.push({ opp, games: list.length, sweep: rate(buckets[list.length]), swept: rate(buckets[0]), split: list.length === 2 ? rate(buckets[1]) : null });
  }

  // Odds by number of remaining wins (final record).
  const fixedW = result.teams[t].record.w + pickedWins(season, picks, t, result);
  const ties = result.teams[t].record.t;
  const byWins = Array.from({ length: own.length + 1 }, () => [0, 0]);
  for (let s = 0; s < sims; s++) {
    let w = 0; for (const o of own) if (winOf(s, o)) w++;
    byWins[w][0]++; if (made(s)) byWins[w][1]++;
  }
  const records = byWins.map(([n, k], w) => ({ w: fixedW + w, l: 17 - fixedW - w - ties, t: ties, freq: n / sims, odds: n >= MIN_N ? k / n : null, n }))
    .filter(r => r.n > 0).reverse();

  // Other teams' games that move this team's odds the most.
  const outside = swings.filter(x => x.g.home !== t && x.g.away !== t && x.swing >= 0.01)
    .sort((a, b) => b.swing - a.swing).slice(0, 8)
    .map(x => {
      const rootHome = x.ifHome >= x.ifAway;
      return { id: x.g.id, week: x.g.week, home: x.g.home, away: x.g.away, rootFor: rootHome ? x.g.home : x.g.away,
        ifGood: rootHome ? x.ifHome : x.ifAway, ifBad: rootHome ? x.ifAway : x.ifHome, goodChance: rootHome ? x.pHome : 1 - x.pHome, j: x.j, wantHome: rootHome };
    });

  // Scenarios: win out; win out plus the three biggest outside results.
  const scen = cond => { let n = 0, k = 0; for (let s = 0; s < sims; s++) if (cond(s)) { n++; if (made(s)) k++; } return { n, odds: n >= MIN_N ? k / n : null, freq: n / sims }; };
  const winOut = own.length ? scen(s => own.every(o => winOf(s, o))) : null;
  const helpers = outside.slice(0, 3);
  // Bubble: the most likely final record where the outcome is still in doubt,
  // and what the biggest outside results do for the team at that record.
  let bubble = null;
  const cands = records.filter(r => r.odds != null && r.odds > 0.08 && r.odds < 0.92);
  if (cands.length) {
    const r = cands.reduce((a, b) => (b.freq > a.freq ? b : a));
    const k = r.w - fixedW;
    const atRecord = s => own.reduce((a, o) => a + (winOf(s, o) ? 1 : 0), 0) === k;
    // Use as many of the top outside games (up to 3) as the sample allows.
    let withHelp = null, noHelp = null, used = [];
    for (let k = Math.min(3, outside.length); k >= 1; k--) {
      const hs = outside.slice(0, k);
      const w = scen(s => atRecord(s) && hs.every(h => (outcomes[s * G + h.j] === 1) === h.wantHome));
      const nh = scen(s => atRecord(s) && hs.every(h => (outcomes[s * G + h.j] === 1) !== h.wantHome));
      if (w.odds != null) { withHelp = w; noHelp = nh; used = hs; break; }
    }
    bubble = { record: r, withHelp, noHelp, helpers: used };
  }
  const loseOne = own.length ? scen(s => own.some(o => !winOf(s, o))) : null;

  return { team: t, base, own, series, records, outside, winOut, bubble, helpers, loseOne };
}

function rate([n, k]) { return n >= MIN_N ? { odds: k / n, n } : null; }

// Wins from picked games (including flipped real results) that are not in the record.
function pickedWins(season, picks, t, result) {
  let w = 0;
  for (const g of season.games) {
    if (!(g.id in picks) || (g.home !== t && g.away !== t)) continue;
    const r = g.home === t ? picks[g.id] : 1 - picks[g.id];
    if (r === 1) w++;
  }
  return w;
}

export const teamLabel = t => `${TEAMS[t].city} ${TEAMS[t].name}`;
