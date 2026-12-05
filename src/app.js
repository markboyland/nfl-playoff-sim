import { TEAMS, CONFERENCES, DIVISIONS } from './teams.js';

const $ = sel => document.querySelector(sel);
const PICKS_KEY = 'pol-picks-2026';
const LATEST = 19;

const state = {
  season: null,
  currentWeek: 1,     // first week with an unplayed game
  viewWeek: 1,        // week whose games are shown
  picks: JSON.parse(localStorage.getItem(PICKS_KEY) || '{}'),
  sims: 10000,
  result: null,
  prev: null,         // previous result, for the change column
  expanded: null,     // game id with its impact panel open
};

const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
let runId = 0;
const pending = new Map();
worker.onmessage = e => {
  const { id, result, error } = e.data;
  const cb = pending.get(id); pending.delete(id);
  if (cb) cb(error, result);
};

// Odds for a past week are taken from the start of that week (results from
// that week on are re-simulated). The current and future weeks use every
// result so far.
const cutoff = () => (state.viewWeek < state.currentWeek ? state.viewWeek : LATEST);

function simulate() {
  const id = ++runId;
  $('#status').textContent = 'Simulating…';
  $('#status').classList.add('busy');
  pending.set(id, (err, res) => {
    if (id !== runId) return; // a newer run superseded this one
    $('#status').classList.remove('busy');
    if (err) { $('#status').textContent = 'Simulation failed'; console.error(err); return; }
    $('#status').textContent = `${res.sims.toLocaleString()} seasons in ${(res.ms / 1000).toFixed(1)}s`;
    state.prev = state.result;
    state.result = res;
    render();
  });
  worker.postMessage({ id, opts: { week: cutoff(), picks: state.picks, sims: state.sims, seed: 2026 } });
}

const fmtPct = p => {
  if (p == null) return '–';
  if (p >= 0.9995) return '>99.9%';
  if (p > 0 && p < 0.0005) return '<0.1%';
  return `${(p * 100).toFixed(p >= 0.995 || p < 0.1 ? 1 : 0)}%`.replace(/^100\.0%$/, '100%');
};
const fmtDelta = d => {
  if (d == null || Math.abs(d) < 0.0005) return '';
  const v = (d * 100).toFixed(1);
  return `<span class="delta ${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : ''}${v}</span>`;
};
const rec = r => `${r.w}-${r.l}${r.t ? `-${r.t}` : ''}`;
const teamName = i => `${TEAMS[i].city} ${TEAMS[i].name}`;

function savePicks() { localStorage.setItem(PICKS_KEY, JSON.stringify(state.picks)); }

function setPick(id, val) {
  if (val === null) delete state.picks[id]; else state.picks[id] = val;
  savePicks();
  render();
  simulate();
}

function setWeek(w) {
  w = Math.max(1, Math.min(18, w));
  if (w === state.viewWeek) return;
  const before = cutoff();
  state.viewWeek = w;
  state.expanded = null;
  renderWeeks();
  renderGames();
  if (cutoff() !== before) simulate();
}

// ---------------------------------------------------------------- rendering

function renderWeeks() {
  const tabs = $('#weekTabs');
  tabs.innerHTML = '';
  for (let w = 1; w <= 18; w++) {
    const b = document.createElement('button');
    b.textContent = w;
    b.className = 'tab' + (w === state.viewWeek ? ' active' : '') + (w < state.currentWeek ? ' past' : '') + (w === state.currentWeek ? ' now' : '');
    b.title = w === state.currentWeek ? `Week ${w} (this week)` : `Week ${w}`;
    b.onclick = () => setWeek(w);
    tabs.appendChild(b);
  }
  const note = $('#weeknote');
  if (state.viewWeek < state.currentWeek) {
    note.innerHTML = `Rewound to the <b>start of week ${state.viewWeek}</b>: results from week ${state.viewWeek} on are simulated again unless you pick them. Step forward with ▶ or the arrow keys and the ± column shows what each week's real results did. Go to <a href="#" id="toNow">week ${state.currentWeek}</a> for today's odds.`;
    $('#toNow').onclick = e => { e.preventDefault(); setWeek(state.currentWeek); };
  } else {
    note.innerHTML = `Odds use every result so far, plus your picks.`;
  }
  $('#gamesTitle').textContent = `Week ${state.viewWeek}`;
}

function swingList(id) {
  const imp = state.result?.impact[id];
  if (!imp) return [];
  return TEAMS.map(t => ({ t: t.i, h: imp.ifHome[t.i], a: imp.ifAway[t.i] }))
    .filter(x => x.h != null && x.a != null)
    .map(x => ({ ...x, d: x.h - x.a }))
    .filter(x => Math.abs(x.d) >= 0.005)
    .sort((x, y) => Math.abs(y.d) - Math.abs(x.d));
}

function renderGames() {
  const list = $('#gameList');
  const games = state.season.games.filter(g => g.week === state.viewWeek);
  const res = state.result;
  const rewound = state.viewWeek < state.currentWeek;
  list.innerHTML = '';
  for (const g of games) {
    const pick = state.picks[g.id];
    const p = res ? res.winProb[g.id] : null;
    const final = g.hs != null;
    const actual = final ? (g.hs > g.as ? 1 : g.hs < g.as ? 0 : 0.5) : null;
    const locked = final && !rewound && pick === undefined;   // counted as played
    const whatIf = final && pick !== undefined && pick !== actual;
    const card = document.createElement('div');
    card.className = 'game' + (state.expanded === g.id ? ' open' : '') + (locked ? ' locked' : '');
    const when = new Date(`${g.date}T12:00:00`).toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric' });
    const sel = locked ? actual : pick;
    const side = (team, val, prob) => `
      <button class="side ${sel === val ? 'on' : ''} ${locked && actual === val ? 'won' : ''}" data-val="${val}" ${locked ? 'disabled' : ''}>
        <span class="abbr">${TEAMS[team].abbr}</span>
        <span class="nm">${TEAMS[team].name}</span>
        <span class="wp">${prob == null ? '' : fmtPct(prob)}</span>
      </button>`;
    card.innerHTML = `
      <div class="meta">
        <span>${when}${g.neutral ? ' · neutral site' : ''}</span>
        <span>${final ? `Final: ${TEAMS[g.away].abbr} ${g.as}, ${TEAMS[g.home].abbr} ${g.hs}` : ''}${whatIf ? ' <b class="whatif">what-if</b>' : ''}</span>
      </div>
      <div class="pickrow">
        ${side(g.away, 0, p == null ? null : 1 - p)}
        <button class="sim ${!locked && pick === undefined ? 'on' : ''}" ${locked ? 'disabled' : ''} title="${locked ? 'Played' : 'Let the simulation decide'}">${locked ? 'Final' : 'Sim'}</button>
        ${side(g.home, 1, p)}
      </div>
      <div class="swing"></div>
      <div class="detail"></div>`;
    if (locked) {
      const undo = document.createElement('button');
      undo.className = 'link';
      undo.textContent = 'What if it went the other way?';
      undo.onclick = ev => { ev.stopPropagation(); setPick(g.id, actual === 1 ? 0 : 1); };
      card.querySelector('.swing').appendChild(undo);
    } else {
      const sw = swingList(g.id);
      const top = sw.slice(0, 3);
      card.querySelector('.swing').innerHTML = pick !== undefined
        ? `<span class="muted">Picked: ${TEAMS[pick === 1 ? g.home : g.away].abbr} wins${final && !whatIf ? ' (the actual result)' : ''}. Set back to Sim to see its swing.</span>`
        : top.length ? `Biggest swings: ${top.map(x => `<span class="sw"><b>${TEAMS[x.t].abbr}</b> ${(Math.abs(x.d) * 100).toFixed(0)} pts</span>`).join(' ')}` : '<span class="muted">No playoff race moves more than half a point.</span>';
      if (rewound && final && pick === undefined) {
        const use = document.createElement('button');
        use.className = 'link';
        use.textContent = 'Apply the real result';
        use.onclick = ev => { ev.stopPropagation(); setPick(g.id, actual); };
        card.querySelector('.swing').appendChild(use);
      }
    }
    card.querySelectorAll('.side').forEach(b => b.onclick = ev => {
      ev.stopPropagation();
      const v = +b.dataset.val;
      setPick(g.id, pick === v ? null : v);
    });
    card.querySelector('.sim').onclick = ev => { ev.stopPropagation(); setPick(g.id, null); };
    card.onclick = () => { state.expanded = state.expanded === g.id ? null : g.id; renderGames(); };
    if (state.expanded === g.id) card.querySelector('.detail').innerHTML = detailTable(g);
    list.appendChild(card);
  }
}

function detailTable(g) {
  const sw = swingList(g.id).slice(0, 10);
  if (!sw.length) {
    return `<p class="muted">${state.picks[g.id] !== undefined || (g.hs != null && state.viewWeek >= state.currentWeek) ? 'This game is decided, so it has no swing left.' : 'No team’s playoff odds move by half a point or more.'}</p>`;
  }
  const a = TEAMS[g.away].abbr, h = TEAMS[g.home].abbr;
  return `<table class="impact">
    <thead><tr><th>Playoff odds</th><th>if ${a} wins</th><th>if ${h} wins</th><th>swing</th></tr></thead>
    <tbody>${sw.map(x => `<tr><td>${teamName(x.t)}</td><td>${fmtPct(x.a)}</td><td>${fmtPct(x.h)}</td><td>${(Math.abs(x.d) * 100).toFixed(1)}</td></tr>`).join('')}</tbody>
  </table>`;
}

function renderConference(conf) {
  const res = state.result;
  const prev = state.prev;
  const el = $(`#${conf}`);
  if (!res) { el.innerHTML = `<h2>${conf}</h2><p class="muted">Simulating…</p>`; return; }
  const divs = DIVISIONS.filter(d => d.startsWith(conf));
  let html = `<h2>${conf}</h2><table class="standings">
    <thead><tr>
      <th class="tl">Team</th><th title="Record from results counted so far (including your picks of played games)">Record</th><th title="Elo rating entering this point of the season">Elo</th><th title="Seed if the season ended with only the results so far">Now</th>
      <th class="tl" title="Chance of making the playoffs">Make playoffs</th><th title="Change since the previous run">±</th><th title="Chance of winning the division">Win div</th><th title="Chance of the #1 seed and the only bye">#1 seed</th>
    </tr></thead>`;
  for (const d of divs) {
    const teams = TEAMS.filter(t => t.div === d).map(t => t.i)
      .sort((a, b) => res.teams[b].playoff - res.teams[a].playoff || res.teams[b].expWins - res.teams[a].expWins);
    html += `<tbody><tr class="divhead"><th colspan="8" class="tl">${d}</th></tr>`;
    for (const t of teams) {
      const r = res.teams[t];
      const p = prev ? prev.teams[t] : null;
      const cls = r.playoff >= 0.9995 ? 'clinch' : r.playoff < 0.0005 ? 'out' : '';
      html += `<tr class="${cls}">
        <td class="tl team"><span class="abbr">${TEAMS[t].abbr}</span> ${TEAMS[t].name}</td>
        <td>${rec(r.record)}</td>
        <td>${Math.round(res.elo[t])}</td>
        <td>${r.currentSeed ?? ''}</td>
        <td class="tl bar"><div class="track"><div class="fill" style="width:${(r.playoff * 100).toFixed(1)}%"></div></div><span>${fmtPct(r.playoff)}</span></td>
        <td>${p ? fmtDelta(r.playoff - p.playoff) : ''}</td>
        <td>${fmtPct(r.division)}</td>
        <td>${fmtPct(r.topSeed)}</td>
      </tr>`;
    }
    html += '</tbody>';
  }
  html += '</table>';
  el.innerHTML = html;
}

function render() {
  renderWeeks();
  renderGames();
  for (const c of CONFERENCES) renderConference(c);
}

// --------------------------------------------------------------- startup

async function init() {
  const season = await (await fetch('data/season.json', { cache: 'no-cache' })).json();
  state.season = season;
  const unplayed = season.games.filter(g => g.hs == null);
  state.currentWeek = unplayed.length ? Math.min(...unplayed.map(g => g.week)) : 18;
  state.viewWeek = state.currentWeek;
  const played = season.games.length - unplayed.length;
  $('#sub').textContent = `${played} of ${season.games.length} games played · scores updated ${new Date(season.updated).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' })}`;
  // Drop picks for games that no longer exist (e.g. after a schedule change).
  const ids = new Set(season.games.map(g => g.id));
  for (const id of Object.keys(state.picks)) if (!ids.has(id)) delete state.picks[id];
  savePicks();

  $('#prev').onclick = () => setWeek(state.viewWeek - 1);
  $('#next').onclick = () => setWeek(state.viewWeek + 1);
  document.addEventListener('keydown', e => {
    if (e.target.closest('select, input')) return;
    if (e.key === 'ArrowLeft') setWeek(state.viewWeek - 1);
    if (e.key === 'ArrowRight') setWeek(state.viewWeek + 1);
  });
  $('#sims').onchange = e => { state.sims = +e.target.value; simulate(); };
  $('#reset').onclick = () => { state.picks = {}; savePicks(); render(); simulate(); };
  render();
  simulate();
}

init().catch(err => { $('#sub').textContent = 'Could not load the season data.'; console.error(err); });
