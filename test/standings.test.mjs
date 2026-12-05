import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Standings } from '../src/standings.js';
import { TEAMS, TEAM_INDEX as T, ABBR_ALIASES } from '../src/teams.js';

const noCoin = () => { throw new Error('coin toss reached'); };
// Synthetic tests leave untouched teams tied at 0-0, which needs a coin toss.
const coin = () => 0;
const abbr = i => TEAMS[i].abbr;

// Build a game list. Each entry: [winner, loser] or [a, b, 'tie'].
// Home/away does not matter for tiebreakers.
function games(list) {
  return list.map(([a, b, tie]) => ({ home: T[a], away: T[b], res: tie ? 0.5 : 1 }));
}
// n wins for team against a filler opponent from the other conference.
function filler(team, n, win = true) {
  const pool = TEAMS.filter(t => t.conf !== TEAMS[T[team]].conf).map(t => t.abbr);
  return Array.from({ length: n }, (_, k) => win ? [team, pool[k % pool.length]] : [pool[k % pool.length], team]);
}

test('two-club division tie: head-to-head', () => {
  const st = new Standings(games([
    ['BUF', 'MIA'], ['NE', 'BUF'], ['NYJ', 'BUF'], ['NE', 'MIA'],
    ...filler('BUF', 9), ...filler('MIA', 10),
  ]), noCoin);
  assert.equal(st.pct(T.BUF), st.pct(T.MIA));
  assert.equal(st.divisionBest([T.BUF, T.MIA]), T.BUF);
});

test('two-club division tie: split head-to-head goes to division record', () => {
  const st = new Standings(games([
    ['BUF', 'MIA'], ['MIA', 'BUF'],
    ['BUF', 'NYJ'], ['BUF', 'NE'],      // BUF 3-1 in division
    ['MIA', 'NYJ'], ['NE', 'MIA'],      // MIA 2-2 in division
    ...filler('BUF', 7), ...filler('BUF', 2, false),
    ...filler('MIA', 8), ...filler('MIA', 1, false),
  ]), noCoin);
  assert.equal(st.pct(T.BUF), st.pct(T.MIA));
  assert.equal(st.divisionBest([T.BUF, T.MIA]), T.BUF);
});

test('three-club division tie: combined head-to-head, then two-club restart', () => {
  // Among the three: KC 3-1, DEN 2-2, LV 1-3. KC wins; DEN and LV split
  // head-to-head, so the two-club restart goes to division record.
  const st = new Standings(games([
    ['KC', 'DEN'], ['DEN', 'KC'], ['KC', 'LV'], ['KC', 'LV'],
    ['DEN', 'LV'], ['LV', 'DEN'],
    ['DEN', 'LAC'],
    ...filler('KC', 7), ...filler('KC', 2, false),
    ...filler('DEN', 7), ...filler('DEN', 1, false),
    ...filler('LV', 9),
  ]), noCoin);
  for (const t of ['DEN', 'LV']) assert.equal(st.pct(T.KC), st.pct(T[t]));
  const order = st.rank([T.LV, T.DEN, T.KC], st.divisionBest);
  assert.deepEqual(order.map(abbr), ['KC', 'DEN', 'LV']);
});

test('ties count as half a win', () => {
  const st = new Standings(games([['NYG', 'WAS', 'tie'], ...filler('NYG', 2), ...filler('WAS', 2, false)]));
  assert.equal(st.pct(T.NYG), 2.5 / 3);
  assert.equal(st.pct(T.WAS), 0.5 / 3);
});

test('wild card, two clubs: head-to-head when they played', () => {
  const st = new Standings(games([['HOU', 'PIT'], ...filler('HOU', 9), ...filler('PIT', 10), ...filler('HOU', 1, false), ...filler('PIT', 1, false)]));
  st.seed();
  assert.equal(st.wildcardBest([T.HOU, T.PIT]), T.HOU);
});

test('wild card, two clubs that did not play: conference record', () => {
  const st = new Standings(games([
    ['HOU', 'MIA'], ['PIT', 'TEN'], ['PIT', 'IND'], ['NYJ', 'HOU'],
    ...filler('HOU', 9), ...filler('PIT', 8), ...filler('PIT', 1, false),
  ]));
  assert.equal(st.pct(T.HOU), st.pct(T.PIT));
  st.seed();
  assert.equal(st.wildcardBest([T.HOU, T.PIT]), T.PIT);
});

test('wild card, three clubs: a sweep wins outright', () => {
  const st = new Standings(games([
    ['CIN', 'LAC'], ['CIN', 'IND'], ['LAC', 'IND'],
    ...filler('CIN', 8), ...filler('LAC', 9), ...filler('IND', 10),
    ...filler('CIN', 1, false), ...filler('LAC', 1, false),
  ]));
  st.seed();
  assert.equal(st.wildcardBest([T.CIN, T.LAC, T.IND]), T.CIN);
});

test('wild card, three clubs: no sweep goes to conference record', () => {
  // CIN beat LAC, LAC beat IND, IND beat CIN: no sweep.
  const st = new Standings(games([
    ['CIN', 'LAC'], ['LAC', 'IND'], ['IND', 'CIN'], ['IND', 'TEN'],
    ...filler('CIN', 9), ...filler('LAC', 9), ...filler('IND', 8),
  ]));
  st.seed();
  assert.equal(st.wildcardBest([T.CIN, T.LAC, T.IND]), T.IND);
});

test('wild card: only the top club from a division takes part', () => {
  // NE wins the AFC East. BUF and MIA tie for second and MIA is ranked
  // ahead on head-to-head. BUF has the best conference record of the three
  // wild-card contenders, but it must wait behind MIA, which then loses to
  // CIN on conference record.
  const st = new Standings(games([
    ['NE', 'BUF'], ['NE', 'MIA'], ...filler('NE', 10),
    ['MIA', 'BUF'],
    ...['TEN', 'IND', 'JAX', 'HOU', 'LV', 'DEN', 'LAC', 'PIT', 'CLE'].map(o => ['BUF', o]),
    ...filler('BUF', 1), ...filler('BUF', 1, false),
    ...filler('MIA', 9), ...filler('MIA', 2, false),
    ...['BAL', 'CLE', 'PIT', 'TEN'].map(o => ['CIN', o]), ['KC', 'CIN'], ['DEN', 'CIN'],
    ...filler('CIN', 6), ...filler('CIN', 1, false),
  ]), coin);
  const s = st.seed();
  assert.equal(s.divisions['AFC East'][0], T.NE);
  for (const t of ['MIA', 'CIN']) assert.equal(st.pct(T.BUF), st.pct(T[t]));
  assert.ok(st.confPct(T.BUF) > st.confPct(T.CIN));
  assert.ok(st.confPct(T.CIN) > st.confPct(T.MIA));
  assert.equal(st.wildcardBest([T.BUF, T.MIA, T.CIN]), T.CIN);
  // Once CIN is placed, the procedure restarts and MIA comes before BUF.
  assert.equal(st.wildcardBest([T.BUF, T.MIA]), T.MIA);
});

test('seven seeds per conference, division winners take 1-4', () => {
  const season = JSON.parse(readFileSync(new URL('./fixtures/past-seasons.json', import.meta.url)));
  const st = new Standings(toGames(season['2022']));
  const s = st.seed();
  for (const c of ['AFC', 'NFC']) {
    assert.equal(s[c].length, 7);
    const winners = new Set(Object.values(s.divisions).filter(o => TEAMS[o[0]].conf === c).map(o => o[0]));
    assert.deepEqual(new Set(s[c].slice(0, 4)), winners);
  }
  // TB won the NFC South at 8-9 and was the 4 seed.
  assert.equal(abbr(s.NFC[3]), 'TB');
});

function toGames(rows) {
  const idx = a => T[ABBR_ALIASES[a] ?? a];
  return rows.map(([away, home, as, hs]) => ({ home: idx(home), away: idx(away), res: hs > as ? 1 : hs < as ? 0 : 0.5, hs, as }));
}

// Real seasons: the engine must reproduce the actual playoff seeds.
const ACTUAL = {
  2020: { AFC: 'KC BUF PIT TEN BAL CLE IND', NFC: 'GB NO SEA WAS TB LA CHI' },
  2021: { AFC: 'TEN KC BUF CIN LV NE PIT', NFC: 'GB TB DAL LA ARI SF PHI' },
  2022: { AFC: 'KC BUF CIN JAX LAC BAL MIA', NFC: 'PHI SF MIN TB DAL NYG SEA' },
  2023: { AFC: 'BAL BUF KC HOU CLE MIA PIT', NFC: 'SF DAL DET TB PHI LA GB' },
  2024: { AFC: 'KC BUF BAL HOU LAC PIT DEN', NFC: 'DET PHI TB LA MIN WAS GB' },
};
const season = JSON.parse(readFileSync(new URL('./fixtures/past-seasons.json', import.meta.url)));
for (const [year, seeds] of Object.entries(ACTUAL)) {
  test(`reproduces the real ${year} playoff seeds`, () => {
    const st = new Standings(toGames(season[year]), noCoin);
    const s = st.seed();
    assert.equal(s.AFC.map(abbr).join(' '), seeds.AFC);
    assert.equal(s.NFC.map(abbr).join(' '), seeds.NFC);
  });
}
