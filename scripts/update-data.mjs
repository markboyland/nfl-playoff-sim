// Downloads the nflverse schedule/results and writes data/season.json:
// the 2026 schedule with scores so far and preseason Elo ratings built from
// every game since 2002.
//
// Usage: node scripts/update-data.mjs [path-to-local-games.csv]
import { readFile, writeFile } from 'node:fs/promises';
import { TEAMS, TEAM_INDEX, ABBR_ALIASES } from '../src/teams.js';
import { ELO, updateWithScore, revertToMean } from '../src/elo.js';

const SEASON = 2026;
const FIRST_ELO_SEASON = 2002;
const SOURCE = 'https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv';

function parseCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  const head = lines[0].split(',');
  return lines.slice(1).map(line => {
    // nflverse games.csv has no quoted commas in the columns we use, but parse
    // quotes anyway to be safe.
    const cells = []; let cur = '', q = false;
    for (const ch of line) {
      if (ch === '"') q = !q;
      else if (ch === ',' && !q) { cells.push(cur); cur = ''; }
      else cur += ch;
    }
    cells.push(cur);
    return Object.fromEntries(head.map((h, i) => [h, cells[i] ?? '']));
  });
}

const team = abbr => {
  const i = TEAM_INDEX[ABBR_ALIASES[abbr] ?? abbr];
  if (i === undefined) throw new Error(`Unknown team ${abbr}`);
  return i;
};

const text = process.argv[2] ? await readFile(process.argv[2], 'utf8') : await (await fetch(SOURCE)).text();
const rows = parseCsv(text);
if (!rows.length || !('home_score' in rows[0])) throw new Error('Unexpected games.csv format');

// Elo through every season before SEASON.
const ratings = new Array(TEAMS.length).fill(ELO.MEAN);
const hist = rows
  .filter(r => +r.season >= FIRST_ELO_SEASON && +r.season < SEASON && r.home_score !== '')
  .sort((a, b) => a.season - b.season || a.gameday.localeCompare(b.gameday) || a.game_id.localeCompare(b.game_id));
let season = FIRST_ELO_SEASON;
for (const r of hist) {
  if (+r.season !== season) { revertToMean(ratings); season = +r.season; }
  updateWithScore(ratings, team(r.home_team), team(r.away_team), +r.home_score, +r.away_score, r.location === 'Neutral');
}
revertToMean(ratings);

const games = rows
  .filter(r => +r.season === SEASON && r.game_type === 'REG')
  .sort((a, b) => a.gameday.localeCompare(b.gameday) || a.gametime.localeCompare(b.gametime) || a.game_id.localeCompare(b.game_id))
  .map(r => ({
    id: r.game_id,
    week: +r.week,
    date: r.gameday,
    time: r.gametime,
    home: team(r.home_team),
    away: team(r.away_team),
    neutral: r.location === 'Neutral',
    hs: r.home_score === '' ? null : +r.home_score,
    as: r.away_score === '' ? null : +r.away_score,
  }));
if (games.length !== 272) throw new Error(`Expected 272 regular-season games, got ${games.length}`);

const out = {
  season: SEASON,
  updated: new Date().toISOString(),
  source: 'nflverse (github.com/nflverse/nfldata)',
  preseason: ratings.map(r => Math.round(r * 10) / 10),
  games,
};
const file = new URL('../data/season.json', import.meta.url);
try {
  const old = JSON.parse(await readFile(file, 'utf8'));
  if (JSON.stringify(old.games) === JSON.stringify(out.games) && JSON.stringify(old.preseason) === JSON.stringify(out.preseason)) {
    console.log('No new results; data/season.json left as is.');
    process.exit(0);
  }
} catch { /* no previous file */ }
await writeFile(file, JSON.stringify(out) + '\n');
const played = games.filter(g => g.hs != null).length;
console.log(`Wrote ${games.length} games (${played} played).`);
