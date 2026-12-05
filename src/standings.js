// NFL standings, tiebreakers and playoff seeding.
//
// Implements the NFL's published tie-breaking procedures
// (https://operations.nfl.com/the-rules/nfl-tiebreaking-procedures/):
//
// Division ties (2 clubs and 3+ clubs):
//   1 head-to-head (best record in games among the clubs)
//   2 division record
//   3 record in common games
//   4 conference record
//   5 strength of victory
//   6 strength of schedule
//   7 net points in conference games*
//   8 net points in all games*
//   9 coin toss
//
// Wild-card ties:
//   0 keep only the highest-ranked club from each division
//   1 head-to-head (2 clubs: if they played; 3+ clubs: only a sweep, or a
//     club that lost to every other club is dropped)
//   2 conference record
//   3 record in common games, minimum of four
//   4 strength of victory
//   5 strength of schedule
//   6 net points in conference games*
//   7 net points in all games*
//   8 coin toss
//
// Whenever a step separates some clubs but leaves 2+ still tied, the
// procedure restarts at step 1 with the remaining clubs. Once a club is
// placed, the rest restart from step 1 too.
//
// * Simulated games have no score, so the points steps only count games that
//   were actually played. The NFL's "combined ranking in points" and "net
//   touchdowns" steps are skipped: they are only reached after strength of
//   schedule, which almost never happens.

import { TEAMS, CONFERENCES, DIVISIONS } from './teams.js';

const N = TEAMS.length;
const EPS = 1e-9;
const CONF_OF = TEAMS.map(t => t.conf);
const DIV_OF = TEAMS.map(t => t.div);
const DIV_TEAMS = Object.fromEntries(DIVISIONS.map(d => [d, TEAMS.filter(t => t.div === d).map(t => t.i)]));
const CONF_TEAMS = Object.fromEntries(CONFERENCES.map(c => [c, TEAMS.filter(t => t.conf === c).map(t => t.i)]));
const CONF_DIVS = Object.fromEntries(CONFERENCES.map(c => [c, DIVISIONS.filter(d => d.startsWith(c))]));

function pct(w, l, t) {
  const g = w + l + t;
  return g === 0 ? 0 : (w + 0.5 * t) / g;
}

export class Standings {
  // games: iterable of { home, away, res, hs?, as? } where res is the home
  // team's result (1 win, 0.5 tie, 0 loss). hs/as are points when known.
  // rng: () => [0,1) used only for coin tosses.
  constructor(games, rng = Math.random) {
    this.rng = rng;
    this.w = new Float64Array(N); this.l = new Float64Array(N); this.t = new Float64Array(N);
    this.dw = new Float64Array(N); this.dl = new Float64Array(N); this.dt = new Float64Array(N);
    this.cw = new Float64Array(N); this.cl = new Float64Array(N); this.ct = new Float64Array(N);
    this.netConf = new Float64Array(N); this.netAll = new Float64Array(N);
    // h2h[a*N+b] = points (1 win, 0.5 tie) a earned vs b; h2hG = games played.
    this.h2h = new Float64Array(N * N); this.h2hG = new Float64Array(N * N);
    this.log = Array.from({ length: N }, () => []); // [opp, res]
    for (const g of games) this.add(g);
    this.divRank = null;
  }

  add({ home, away, res, hs, as }) {
    const ares = 1 - res;
    this._rec(home, res, this.w, this.l, this.t);
    this._rec(away, ares, this.w, this.l, this.t);
    const sameConf = CONF_OF[home] === CONF_OF[away];
    if (sameConf) {
      this._rec(home, res, this.cw, this.cl, this.ct);
      this._rec(away, ares, this.cw, this.cl, this.ct);
    }
    if (DIV_OF[home] === DIV_OF[away]) {
      this._rec(home, res, this.dw, this.dl, this.dt);
      this._rec(away, ares, this.dw, this.dl, this.dt);
    }
    this.h2h[home * N + away] += res; this.h2h[away * N + home] += ares;
    this.h2hG[home * N + away] += 1; this.h2hG[away * N + home] += 1;
    this.log[home].push([away, res]); this.log[away].push([home, ares]);
    if (hs != null && as != null) {
      const d = hs - as;
      this.netAll[home] += d; this.netAll[away] -= d;
      if (sameConf) { this.netConf[home] += d; this.netConf[away] -= d; }
    }
  }

  _rec(team, res, W, L, T) {
    if (res === 1) W[team]++; else if (res === 0) L[team]++; else T[team]++;
  }

  pct(t) { return pct(this.w[t], this.l[t], this.t[t]); }
  divPct(t) { return pct(this.dw[t], this.dl[t], this.dt[t]); }
  confPct(t) { return pct(this.cw[t], this.cl[t], this.ct[t]); }
  record(t) { return { w: this.w[t], l: this.l[t], t: this.t[t] }; }

  // Win pct in games among the given clubs.
  h2hPct(t, group) {
    let pts = 0, g = 0;
    for (const o of group) if (o !== t) { pts += this.h2h[t * N + o]; g += this.h2hG[t * N + o]; }
    return g === 0 ? 0 : pts / g;
  }

  commonOpponents(group) {
    let common = null;
    for (const t of group) {
      const opps = new Set(this.log[t].map(([o]) => o));
      common = common ? new Set([...common].filter(o => opps.has(o))) : opps;
    }
    for (const t of group) common.delete(t);
    return common;
  }

  // [pct, games] vs the common opponents.
  commonRecord(t, common) {
    let pts = 0, g = 0;
    for (const [o, r] of this.log[t]) if (common.has(o)) { pts += r; g++; }
    return [g === 0 ? 0 : pts / g, g];
  }

  sov(t) {
    let w = 0, l = 0, ti = 0;
    for (const [o, r] of this.log[t]) if (r === 1) { w += this.w[o]; l += this.l[o]; ti += this.t[o]; }
    return pct(w, l, ti);
  }

  sos(t) {
    let w = 0, l = 0, ti = 0;
    for (const [o] of this.log[t]) { w += this.w[o]; l += this.l[o]; ti += this.t[o]; }
    return pct(w, l, ti);
  }

  // ---- tiebreak machinery -------------------------------------------------

  // Clubs with the best value of fn among group.
  static _best(group, fn) {
    let best = -Infinity; const vals = group.map(fn);
    for (const v of vals) if (v > best) best = v;
    return group.filter((_, i) => vals[i] > best - EPS);
  }

  _coin(group) { return group[Math.floor(this.rng() * group.length)]; }

  // Returns the single best club among clubs from one division with equal pct.
  divisionBest(group) {
    if (group.length === 1) return group[0];
    let common = null;
    const steps = [
      t => this.h2hPct(t, group),
      t => this.divPct(t),
      t => { common ??= this.commonOpponents(group); return this.commonRecord(t, common)[0]; },
      t => this.confPct(t),
      t => this.sov(t),
      t => this.sos(t),
      t => this.netConf[t],
      t => this.netAll[t],
    ];
    for (const step of steps) {
      const best = Standings._best(group, step);
      if (best.length === 1) return best[0];
      if (best.length < group.length) return this.divisionBest(best);
    }
    return this._coin(group);
  }

  // Returns the single best club among clubs (any divisions, one conference)
  // with equal pct, using the wild-card procedure.
  wildcardBest(group) {
    if (group.length === 1) return group[0];
    // Step 0: only the highest-ranked club of each division stays in.
    const byDiv = new Map();
    for (const t of group) {
      const cur = byDiv.get(DIV_OF[t]);
      if (cur === undefined || this.divRank[t] < this.divRank[cur]) byDiv.set(DIV_OF[t], t);
    }
    if (byDiv.size < group.length) return this.wildcardBest([...byDiv.values()]);

    // Step 1: head-to-head.
    if (group.length === 2) {
      const [a, b] = group;
      if (this.h2hG[a * N + b] > 0) {
        const best = Standings._best(group, t => this.h2hPct(t, group));
        if (best.length === 1) return best[0];
      }
    } else {
      const sweeper = group.find(t => group.every(o => o === t || (this.h2hG[t * N + o] > 0 && this.h2h[t * N + o] === this.h2hG[t * N + o])));
      if (sweeper !== undefined) return sweeper;
      const swept = group.filter(t => group.every(o => o === t || (this.h2hG[t * N + o] > 0 && this.h2h[t * N + o] === 0)));
      if (swept.length > 0 && swept.length < group.length) {
        return this.wildcardBest(group.filter(t => !swept.includes(t)));
      }
    }

    let common = null, commonOk = null;
    const commonStep = t => {
      if (common === null) {
        common = this.commonOpponents(group);
        commonOk = group.every(x => this.commonRecord(x, common)[1] >= 4);
      }
      return commonOk ? this.commonRecord(t, common)[0] : 0;
    };
    const steps = [
      t => this.confPct(t),
      commonStep,
      t => this.sov(t),
      t => this.sos(t),
      t => this.netConf[t],
      t => this.netAll[t],
    ];
    for (const step of steps) {
      const best = Standings._best(group, step);
      if (best.length === 1) return best[0];
      if (best.length < group.length) return this.wildcardBest(best);
    }
    return this._coin(group);
  }

  // Orders clubs by win pct, breaking each tie by repeatedly taking the
  // tiebreak winner and restarting with the rest.
  rank(teams, bestFn) {
    const sorted = teams.slice().sort((a, b) => this.pct(b) - this.pct(a));
    const out = [];
    let i = 0;
    while (i < sorted.length) {
      let j = i;
      while (j < sorted.length && Math.abs(this.pct(sorted[j]) - this.pct(sorted[i])) < EPS) j++;
      let tied = sorted.slice(i, j);
      while (tied.length) {
        const best = bestFn.call(this, tied);
        out.push(best);
        tied = tied.filter(t => t !== best);
      }
      i = j;
    }
    return out;
  }

  // Full seeding. Returns { AFC: [7 seeds], NFC: [...], divisions: {div: order},
  // divWinners: Set, conference: {AFC: full 16-team order}}.
  seed() {
    this.divRank = new Int32Array(N);
    const divisions = {};
    for (const d of DIVISIONS) {
      const order = this.rank(DIV_TEAMS[d], this.divisionBest);
      order.forEach((t, k) => { this.divRank[t] = k; });
      divisions[d] = order;
    }
    const out = { divisions, conference: {} };
    for (const c of CONFERENCES) {
      const winners = CONF_DIVS[c].map(d => divisions[d][0]);
      const rest = CONF_TEAMS[c].filter(t => !winners.includes(t));
      const top = this.rank(winners, this.wildcardBest);
      const others = this.rank(rest, this.wildcardBest);
      out.conference[c] = [...top, ...others];
      out[c] = out.conference[c].slice(0, 7);
    }
    return out;
  }
}
