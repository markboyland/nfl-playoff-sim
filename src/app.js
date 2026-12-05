import { TEAMS } from './teams.js';

const $ = sel => document.querySelector(sel);
const PICKS_KEY = 'pol-picks-2026';
const LATEST = 19;

const state = {
  season: null,
  currentWeek: 1,   // first week with an unplayed game
  week: 1,          // odds are taken entering this week
  picks: JSON.parse(localStorage.getItem(PICKS_KEY) || '{}'),
  result: null,
  prev: null,
};

// ------------------------------------------------------------- simulation

const worker = new Worker(new URL('./worker.js?v=5', import.meta.url), { type: 'module' });
let runId = 0;
worker.onmessage = e => {
  const { id, result, error } = e.data;
  if (id !== runId) return;
  const status = $('#status');
  status.classList.remove('busy');
  if (error) { status.textContent = 'Simulation failed'; console.error(error); return; }
  status.textContent = `${result.sims.toLocaleString()} seasons simulated`;
  state.prev = state.result;
  state.result = result;
  render();
};

// Before the current week, odds rewind to the start of the chosen week.
const cutoff = () => (state.week < state.currentWeek ? state.week : LATEST);

function simulate() {
  const id = ++runId;
  $('#status').textContent = 'Simulating…';
  $('#status').classList.add('busy');
  worker.postMessage({ id, opts: { week: cutoff(), displayWeek: state.week, picks: state.picks, sims: 10000, seed: 2026 } });
}

// ------------------------------------------------------------- helpers

const pct = p => {
  if (p == null) return '–';
  if (p >= 0.995 && p < 1) return '>99%';
  if (p > 0 && p < 0.005) return '<1%';
  return `${Math.round(p * 100)}%`;
};
const rec = r => `${r.w}-${r.l}${r.t ? `-${r.t}` : ''}`;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// Numeric odds cell shaded by probability (square root so small odds still show).
function heat(p) {
  const a = Math.sqrt(p) * 0.9;
  const ink = a > 0.5 ? '#fff' : p < 0.005 ? '#b9bec4' : 'inherit';
  return `<td class="heat" style="background:rgba(15,118,110,${a.toFixed(3)});color:${ink}">${pct(p)}</td>`;
}

function savePicks() { localStorage.setItem(PICKS_KEY, JSON.stringify(state.picks)); }

function setPick(id, val) {
  if (val === null) delete state.picks[id]; else state.picks[id] = val;
  savePicks();
  closePop();
  render();
  simulate();
}

// Is this game's real result counted at the current cutoff?
const isFinal = g => g.hs != null && g.week < cutoff();
const actualRes = g => (g.hs > g.as ? 1 : g.hs < g.as ? 0 : 0.5);

// Result for team t (1 win, 0 loss, 0.5 tie, undefined = simulated).
function teamResult(g, t) {
  let r = state.picks[g.id];
  if (r === undefined && isFinal(g)) r = actualRes(g);
  if (r === undefined) return undefined;
  return g.home === t ? r : 1 - r;
}

// ------------------------------------------------------------- rendering

function render() {
  renderBar();
  renderGrid();
}

function renderBar() {
  const w = state.week, now = state.currentWeek;
  $('#weekLabel').innerHTML = w === now ? `Odds <b>now</b> · week ${now}` : `Odds entering <b>week ${w}</b>`;
  $('#prev').disabled = w <= 1;
  $('#next').disabled = w >= 18;
  $('#note').innerHTML = w < now
    ? `Rewound: real results from week ${w} on are simulated again. Step forward with ▶ to watch them move the odds.`
    : w > now
      ? `Stepped ahead: weeks ${now}–${w - 1} are played out using your picks, and the Elo favourite wins every game you didn't pick. Elo ratings update after each game. Step back to change those weeks.`
      : 'Step back with ◀ to replay the season, or forward with ▶ to play out future weeks.';
}

function renderGrid() {
  const res = state.result;
  const grid = $('#grid');
  if (!res) { grid.innerHTML = '<tbody><tr><td class="loading">Simulating…</td></tr></tbody>'; return; }
  const weeks = [];
  for (let w = state.week; w <= 18; w++) weeks.push(w);
  const byTeamWeek = new Map();
  for (const g of state.season.games) {
    byTeamWeek.set(`${g.home}-${g.week}`, g);
    byTeamWeek.set(`${g.away}-${g.week}`, g);
  }
  const leaders = new Set(res.divLeaders);
  // All 32 teams ranked by record; equal records go by playoff odds, then
  // the NFL tiebreak order within each conference.
  const wp = t => { const r = res.teams[t].record; const g = r.w + r.l + r.t; return g ? (r.w + r.t / 2) / g : 0; };
  const seedOf = new Map(), confRank = new Map();
  for (const c of ['AFC', 'NFC']) res.order[c].forEach((t, i) => { confRank.set(t, i); if (i < 7) seedOf.set(t, i + 1); });
  const order = TEAMS.map(t => t.i).sort((a, b) => wp(b) - wp(a) || res.teams[b].playoff - res.teams[a].playoff || confRank.get(a) - confRank.get(b));

  let html = `<thead><tr>
    <th class="rk" title="Playoff seed if the season ended now">Seed</th><th class="tm">Team</th><th class="num">W-L</th><th class="num">Elo</th>
    ${weeks.map(w => `<th class="wk">Wk ${w}</th>`).join('')}
    <th class="proj" title="Average final record across the simulations">Proj.</th>
    <th class="odds">Playoffs</th>
    <th class="heat" title="Chance of winning the division">Win div</th>
    <th class="heat" title="Chance of the #1 seed and the first-round bye">Bye</th>
    <th class="heat" title="Chance of winning the Super Bowl">Win SB</th>
  </tr></thead><tbody>`;
  order.forEach(t => {
    const r = res.teams[t];
    const p = state.prev?.teams[t];
    const d = p ? r.playoff - p.playoff : 0;
    const delta = Math.abs(d) >= 0.005 ? `<span class="d ${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'}${Math.round(Math.abs(d) * 100)}</span>` : '';
    const tier = r.playoff >= 0.995 ? 'in' : r.playoff < 0.005 ? 'out' : '';
    html += `<tr class="${tier} ${TEAMS[t].conf}">
      <td class="rk">${seedOf.has(t) ? `<span class="seed ${TEAMS[t].conf}">${TEAMS[t].conf[0]}${seedOf.get(t)}</span>` : ''}</td>
      <td class="tm ${TEAMS[t].conf}"><span class="conf">${TEAMS[t].conf}</span><b>${TEAMS[t].abbr}</b> ${TEAMS[t].name}${leaders.has(t) ? '<span class="lead" title="Leads division">●</span>' : ''}</td>
      <td class="num">${rec(r.record)}</td>
      <td class="num muted">${Math.round(res.elo[t])}</td>`;
    for (const w of weeks) {
      const g = byTeamWeek.get(`${t}-${w}`);
      if (!g) { html += '<td class="wk bye">bye</td>'; continue; }
      const opp = g.home === t ? g.away : g.home;
      const tr = teamResult(g, t);
      const cls = tr === 1 ? 'win' : tr === 0 ? 'loss' : tr === 0.5 ? 'tie' : '';
      const final = isFinal(g) && state.picks[g.id] === undefined;
      const mark = tr === undefined ? '' : `<span class="res">${tr === 1 ? 'W' : tr === 0 ? 'L' : 'T'}</span>`;
      html += `<td class="wk game ${cls} ${final ? 'final' : ''}" data-g="${esc(g.id)}" data-t="${t}" title="Click to pick">
        ${mark}<span class="opp">${g.home === t ? '' : '@'}${TEAMS[opp].abbr}</span><span class="elo">${Math.round(res.elo[opp])}</span>
      </td>`;
    }
    const ties = r.record.t;
    const pw = Math.round(r.expWins - ties / 2);
    html += `<td class="proj">${pw}-${17 - pw - ties}${ties ? `-${ties}` : ''}</td>
      <td class="odds"><span class="meter"><i style="width:${(r.playoff * 100).toFixed(1)}%"></i></span><span class="pct">${pct(r.playoff)}</span><span class="dwrap">${delta}</span></td>
      ${heat(r.division)}${heat(r.topSeed)}${heat(r.superBowl)}`;
    html += '</tr>';
  });
  html += '</tbody>';
  grid.innerHTML = html;
  grid.querySelectorAll('td.game').forEach(td => td.onclick = ev => { ev.stopPropagation(); openPop(td); });
}

// ------------------------------------------------------------- popover

function openPop(td) {
  const g = state.season.games.find(x => x.id === td.dataset.g);
  const t = +td.dataset.t;
  const opp = g.home === t ? g.away : g.home;
  const res = state.result;
  const winP = g.home === t ? res.winProb[g.id] : 1 - res.winProb[g.id];
  const tr = teamResult(g, t);
  const winVal = g.home === t ? 1 : 0;
  const me = TEAMS[t].abbr, them = TEAMS[opp].abbr;
  const imp = res.impact[g.id];
  let impactHtml = '';
  if (imp) {
    const ifWin = g.home === t ? imp.ifHome : imp.ifAway;
    const ifLoss = g.home === t ? imp.ifAway : imp.ifHome;
    impactHtml = `<div class="imp">
      <div><span>${me} playoff odds with a win</span><b>${pct(ifWin[t])}</b></div>
      <div><span>with a loss</span><b>${pct(ifLoss[t])}</b></div>
    </div>`;
  }
  const realLine = g.hs != null
    ? `<p class="real">Real result: ${me} ${g.home === t ? g.hs : g.as}, ${them} ${g.home === t ? g.as : g.hs}</p>` : '';
  const pop = $('#pop');
  pop.innerHTML = `
    <p class="ph">Week ${g.week} · ${me} ${g.home === t ? 'vs' : 'at'} ${them}${g.neutral ? ' (neutral site)' : ''}</p>
    <p class="wp">Elo gives ${me} a ${Math.round(winP * 100)}% chance to win.</p>
    ${realLine}
    <div class="btns">
      <button class="w ${tr === 1 ? 'on' : ''}" data-v="${winVal}">Win</button>
      <button class="l ${tr === 0 ? 'on' : ''}" data-v="${1 - winVal}">Loss</button>
      <button class="s ${state.picks[g.id] === undefined ? 'on' : ''}" data-v="sim">${isFinal(g) ? 'Real result' : 'Simulate'}</button>
    </div>
    ${impactHtml}`;
  pop.querySelectorAll('button').forEach(b => b.onclick = () => {
    const v = b.dataset.v === 'sim' ? null : +b.dataset.v;
    // Picking the real result of a played game is the same as no pick.
    if (v !== null && isFinal(g) && v === actualRes(g)) setPick(g.id, null); else setPick(g.id, v);
  });
  const rect = td.getBoundingClientRect();
  pop.hidden = false;
  const w = pop.offsetWidth;
  pop.style.left = `${Math.min(window.scrollX + rect.left, window.scrollX + document.documentElement.clientWidth - w - 12)}px`;
  pop.style.top = `${window.scrollY + rect.bottom + 6}px`;
}

function closePop() { $('#pop').hidden = true; }

// ------------------------------------------------------------- startup

function setWeek(w) {
  w = Math.max(1, Math.min(18, w));
  if (w === state.week) return;
  state.week = w;
  closePop();
  render();
  simulate();
}

async function init() {
  const season = await (await fetch('data/season.json', { cache: 'no-cache' })).json();
  state.season = season;
  const unplayed = season.games.filter(g => g.hs == null);
  state.currentWeek = unplayed.length ? Math.min(...unplayed.map(g => g.week)) : 18;
  state.week = state.currentWeek;
  const played = season.games.length - unplayed.length;
  $('#sub').textContent = `${played} of ${season.games.length} games played · scores updated ${new Date(season.updated).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' })}`;
  const ids = new Set(season.games.map(g => g.id));
  for (const id of Object.keys(state.picks)) if (!ids.has(id)) delete state.picks[id];
  savePicks();

  $('#prev').onclick = () => setWeek(state.week - 1);
  $('#next').onclick = () => setWeek(state.week + 1);
  $('#reset').onclick = () => { state.picks = {}; savePicks(); closePop(); render(); simulate(); };
  document.addEventListener('click', e => { if (!e.target.closest('#pop')) closePop(); });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closePop();
    if (e.key === 'ArrowLeft') setWeek(state.week - 1);
    if (e.key === 'ArrowRight') setWeek(state.week + 1);
  });
  render();
  simulate();
}

init().catch(err => { $('#sub').textContent = 'Could not load the season data.'; console.error(err); });
