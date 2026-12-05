import { TEAMS } from './teams.js';

const $ = sel => document.querySelector(sel);
const PICKS_KEY = 'pol-picks-2026';
const LATEST = 19;   // odds always use every real result (plus picks)
const SPAN = 7;      // week columns shown at a time
const V = 7;         // asset version, bump on release

const state = {
  season: null,
  currentWeek: 1,    // first week with an unplayed game
  viewStart: 1,      // first week column shown (browsing only)
  picks: JSON.parse(localStorage.getItem(PICKS_KEY) || '{}'),
  result: null,
  prev: null,
  team: null,        // team index when a team page is open
  analysis: null,
};

// ------------------------------------------------------------- worker

const worker = new Worker(new URL(`./worker.js?v=${V}`, import.meta.url), { type: 'module' });
let msgId = 0, simId = 0;
const handlers = new Map();
worker.onmessage = e => { const h = handlers.get(e.data.id); handlers.delete(e.data.id); if (h) h(e.data); };
const ask = msg => new Promise(resolve => { const id = ++msgId; handlers.set(id, resolve); worker.postMessage({ id, ...msg }); });

async function simulate() {
  const mine = ++simId;
  setStatus('Simulating…', true);
  const { result, error } = await ask({ opts: { week: LATEST, picks: state.picks, sims: 10000, seed: 2026 } });
  if (mine !== simId) return;
  if (error) { setStatus('Simulation failed'); console.error(error); return; }
  setStatus(`${result.sims.toLocaleString()} seasons simulated`);
  state.prev = state.result;
  state.result = result;
  state.analysis = null;
  render();
  if (state.team !== null) analyze();
}

async function analyze() {
  const t = state.team, mine = simId;
  const { analysis, error } = await ask({ analyze: t });
  if (error) { console.error(error); return; }
  if (mine !== simId || t !== state.team) return;
  state.analysis = analysis;
  renderAnalysis();
}

function setStatus(text, busy = false) {
  $('#status').textContent = text;
  $('#status').classList.toggle('busy', busy);
}

// ------------------------------------------------------------- helpers

const pct = p => {
  if (p == null) return '–';
  if (p >= 0.995 && p < 1) return '>99%';
  if (p > 0 && p < 0.005) return '<1%';
  return `${Math.round(p * 100)}%`;
};
const rec = r => `${r.w}-${r.l}${r.t ? `-${r.t}` : ''}`;
const ab = t => TEAMS[t].abbr;
const nick = t => TEAMS[t].name;
const full = t => `${TEAMS[t].city} ${TEAMS[t].name}`;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function savePicks() { localStorage.setItem(PICKS_KEY, JSON.stringify(state.picks)); }

function setPick(id, val) {
  if (val === null) delete state.picks[id]; else state.picks[id] = val;
  savePicks();
  closePop();
  render();
  simulate();
}

const isPlayed = g => g.hs != null;
const actualRes = g => (g.hs > g.as ? 1 : g.hs < g.as ? 0 : 0.5);
// Result for team t: pick first, then the real result, else undefined (simulated).
function teamResult(g, t) {
  let r = state.picks[g.id];
  if (r === undefined && isPlayed(g)) r = actualRes(g);
  if (r === undefined) return undefined;
  return g.home === t ? r : 1 - r;
}
const isFlipped = g => isPlayed(g) && g.id in state.picks && state.picks[g.id] !== actualRes(g);

function heat(p) {
  if (p === 0) return '<td class="heat zero" title="Not in any of the 10,000 simulated seasons">0%</td>';
  const a = Math.sqrt(p) * 0.9;
  const ink = a > 0.5 ? '#fff' : p < 0.005 ? '#b9bec4' : 'inherit';
  return `<td class="heat" style="background:rgba(15,118,110,${a.toFixed(3)});color:${ink}">${pct(p)}</td>`;
}

// ------------------------------------------------------------- rendering

function render() {
  renderBar();
  renderGrid();
  renderAnalysis();
}

function weeksShown() {
  const out = [];
  for (let w = state.viewStart; w < state.viewStart + SPAN && w <= 18; w++) out.push(w);
  return out;
}

function renderBar() {
  const ws = weeksShown();
  $('#weekLabel').innerHTML = `Weeks <b>${ws[0]}–${ws[ws.length - 1]}</b>`;
  $('#prev').disabled = state.viewStart <= 1;
  $('#next').disabled = state.viewStart >= Math.min(state.currentWeek, 18 - SPAN + 1);
  $('#note').textContent = state.viewStart < state.currentWeek
    ? 'Showing past results. Click one to flip it and see what the odds would have been.'
    : 'Step back with ◀ to see past results.';
  $('#home').hidden = state.team === null;
  $('#teamHead').hidden = state.team === null;
  if (state.team !== null) $('#teamHead').innerHTML = `<span class="seed ${TEAMS[state.team].conf}">${TEAMS[state.team].conf}</span> ${full(state.team)} <span class="muted">· ${TEAMS[state.team].div}</span>`;
}

function renderGrid() {
  const res = state.result;
  const grid = $('#grid');
  if (!res) { grid.innerHTML = '<tbody><tr><td class="loading">Simulating…</td></tr></tbody>'; return; }
  const weeks = weeksShown();
  const byTeamWeek = new Map();
  for (const g of state.season.games) {
    byTeamWeek.set(`${g.home}-${g.week}`, g);
    byTeamWeek.set(`${g.away}-${g.week}`, g);
  }
  const leaders = new Set(res.divLeaders);
  const wp = t => { const r = res.teams[t].record; const g = r.w + r.l + r.t; return g ? (r.w + r.t / 2) / g : 0; };
  const seedOf = new Map(), confRank = new Map();
  for (const c of ['AFC', 'NFC']) res.order[c].forEach((t, i) => { confRank.set(t, i); if (i < 7) seedOf.set(t, i + 1); });
  let order = TEAMS.map(t => t.i).sort((a, b) => wp(b) - wp(a) || res.teams[b].playoff - res.teams[a].playoff || confRank.get(a) - confRank.get(b));
  if (state.team !== null) order = [state.team];

  let html = `<thead><tr>
    <th class="rk" title="Playoff seed if the season ended now">Seed</th><th class="tm">Team</th><th class="num">W-L</th><th class="num">Elo</th>
    ${weeks.map(w => `<th class="wk ${w < state.currentWeek ? 'past' : ''}">Wk ${w}</th>`).join('')}
    <th class="proj" title="Average final record across the simulations">Proj.</th>
    <th class="odds">Playoffs</th>
    <th class="heat" title="Chance of winning the division">Win div</th>
    <th class="heat" title="Chance of the #1 seed and the first-round bye">Bye</th>
    <th class="heat" title="Chance of winning the Super Bowl">Win SB</th>
  </tr></thead><tbody>`;
  for (const t of order) {
    const r = res.teams[t];
    const p = state.prev?.teams[t];
    const d = p ? r.playoff - p.playoff : 0;
    const delta = Math.abs(d) >= 0.005 ? `<span class="d ${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'}${Math.round(Math.abs(d) * 100)}</span>` : '';
    const tier = r.playoff >= 0.995 ? 'in' : r.playoff < 0.005 ? 'out' : '';
    html += `<tr class="${tier} ${TEAMS[t].conf}">
      <td class="rk">${seedOf.has(t) ? `<span class="seed ${TEAMS[t].conf}">${TEAMS[t].conf[0]}${seedOf.get(t)}</span>` : ''}</td>
      <td class="tm ${TEAMS[t].conf}"><a href="#${ab(t)}" title="Open the ${nick(t)} page"><span class="conf">${TEAMS[t].conf}</span><b>${ab(t)}</b> ${nick(t)}</a>${leaders.has(t) ? '<span class="lead" title="Leads division">●</span>' : ''}</td>
      <td class="num">${rec(r.record)}</td>
      <td class="num muted">${Math.round(res.elo[t])}</td>`;
    for (const w of weeks) {
      const g = byTeamWeek.get(`${t}-${w}`);
      if (!g) { html += '<td class="wk bye">bye</td>'; continue; }
      const opp = g.home === t ? g.away : g.home;
      const tr = teamResult(g, t);
      const cls = tr === 1 ? 'win' : tr === 0 ? 'loss' : tr === 0.5 ? 'tie' : '';
      const letter = tr === 1 ? 'W' : tr === 0 ? 'L' : 'T';
      const oppTxt = `${g.home === t ? '' : '@'}${ab(opp)}`;
      let inner;
      if (isPlayed(g) && !isFlipped(g)) {
        inner = `<span class="score">${letter} ${g.home === t ? g.hs : g.as}–${g.home === t ? g.as : g.hs}</span><span class="elo">${oppTxt}</span>`;
      } else if (isFlipped(g)) {
        inner = `<span class="score">${letter}</span><span class="elo">${oppTxt} · what-if</span>`;
      } else {
        const mark = tr === undefined ? '' : `<span class="res">${letter}</span>`;
        inner = `${mark}<span class="opp">${oppTxt}</span><span class="elo">${Math.round(res.elo[opp])}</span>`;
      }
      html += `<td class="wk game ${cls} ${isPlayed(g) ? 'played' : ''} ${isFlipped(g) ? 'flipped' : ''}" data-g="${esc(g.id)}" data-t="${t}">${inner}</td>`;
    }
    const ties = r.record.t;
    const pw = Math.round(r.expWins - ties / 2);
    html += `<td class="proj">${pw}-${17 - pw - ties}${ties ? `-${ties}` : ''}</td>
      <td class="odds ${r.playoff === 0 ? 'zero' : ''}"><span class="meter"><i style="width:${(r.playoff * 100).toFixed(1)}%"></i></span><span class="pct">${pct(r.playoff)}</span><span class="dwrap">${delta}</span></td>
      ${heat(r.division)}${heat(r.topSeed)}${heat(r.superBowl)}</tr>`;
  }
  html += '</tbody>';
  grid.innerHTML = html;
  grid.querySelectorAll('td.game').forEach(td => td.onclick = ev => { ev.stopPropagation(); openPop(td); });
}

// ------------------------------------------------------------- team analysis

function renderAnalysis() {
  const el = $('#analysis');
  if (state.team === null) { el.hidden = true; el.innerHTML = ''; return; }
  el.hidden = false;
  const a = state.analysis;
  const t = state.team;
  if (!a || a.team !== t) { el.innerHTML = '<p class="muted">Working out the pivotal games…</p>'; return; }
  const n = nick(t);
  const parts = [];

  parts.push(`<p class="lede">The ${n} make the playoffs in <b>${pct(a.base)}</b> of simulated seasons.</p>`);
  if (!a.own.length) {
    parts.push('<p class="muted">They have no games left to simulate (every remaining game is picked).</p>');
  }

  if (a.own.length) {
    const big = a.own.reduce((x, y) => (Math.abs(y.ifWin - y.ifLoss) > Math.abs(x.ifWin - x.ifLoss) ? y : x));
    const lines = [];
    lines.push(`<li>Biggest game: <b>week ${big.week} ${big.home ? 'vs' : 'at'} the ${nick(big.opp)}</b>. A win takes them to <b>${pct(big.ifWin)}</b>; a loss drops them to <b>${pct(big.ifLoss)}</b>.</li>`);
    for (const s of a.series) {
      if (!s.sweep || !s.swept) continue;
      lines.push(`<li>Beating the <b>${nick(s.opp)}</b> in ${s.games === 2 ? 'both' : `all ${s.games}`} remaining games: <b>${pct(s.sweep.odds)}</b>${s.split ? `. Splitting them: ${pct(s.split.odds)}` : ''}. Losing ${s.games === 2 ? 'both' : 'all'}: <b>${pct(s.swept.odds)}</b>.</li>`);
    }
    if (a.winOut && a.winOut.odds != null) lines.push(`<li>Winning out (a ${pct(a.winOut.freq)} chance): <b>${pct(a.winOut.odds)}</b>.</li>`);
    if (a.bubble) {
      const r = a.bubble.record;
      let s = `<li>Most likely bubble record: <b>${rec(r)}</b>, which gets them in ${pct(r.odds)} of the time`;
      if (a.bubble.withHelp?.odds != null) {
        s += `. At ${rec(r)}, if ${a.bubble.helpers.map(h => `the ${nick(h.rootFor)} beat the ${nick(h.rootFor === h.home ? h.away : h.home)}`).join(', ')}, that rises to <b>${pct(a.bubble.withHelp.odds)}</b>`;
        if (a.bubble.noHelp?.odds != null) s += `; if ${a.bubble.helpers.length > 1 ? `all ${a.bubble.helpers.length} go` : 'it goes'} the wrong way, it falls to <b>${pct(a.bubble.noHelp.odds)}</b>`;
      }
      lines.push(s + '.</li>');
    }
    parts.push(`<h3>Key takeaways</h3><ul class="keys">${lines.join('')}</ul>`);

    const maxSw = Math.max(...a.own.map(o => Math.abs(o.ifWin - o.ifLoss)));
    parts.push(`<h3>Their remaining games</h3>
      <table class="atable"><thead><tr><th>Week</th><th class="tl">Opponent</th><th>Chance to win</th><th>Odds with a win</th><th>Odds with a loss</th><th class="tl">Swing</th></tr></thead><tbody>
      ${a.own.map(o => { const sw = Math.abs(o.ifWin - o.ifLoss); return `<tr class="${sw === maxSw ? 'hot' : ''}"><td>${o.week}</td><td class="tl">${o.home ? 'vs' : 'at'} ${full(o.opp)}</td><td>${pct(o.winChance)}</td><td class="up">${pct(o.ifWin)}</td><td class="down">${pct(o.ifLoss)}</td><td class="tl"><span class="swingbar" style="width:${Math.round(sw * 150)}px"></span>${Math.round(sw * 100)} pts</td></tr>`; }).join('')}
      </tbody></table>`);

    parts.push(`<h3>What record gets them in</h3>
      <table class="atable"><thead><tr><th class="tl">Final record</th><th>How likely</th><th>Playoff odds at that record</th></tr></thead><tbody>
      ${a.records.filter(r => r.freq >= 0.005).map(r => `<tr><td class="tl"><b>${rec(r)}</b></td><td>${pct(r.freq)}</td>${r.odds == null ? '<td class="muted">too rare to say</td>' : heat(r.odds)}</tr>`).join('')}
      </tbody></table>`);
  }

  if (a.outside.length) {
    parts.push(`<h3>Other games to watch</h3>
      <p class="muted">Games between other teams that move the ${n}' odds the most.</p>
      <table class="atable"><thead><tr><th>Week</th><th class="tl">Game</th><th class="tl">Root for</th><th>If it goes their way</th><th>If not</th><th class="tl">Swing</th></tr></thead><tbody>
      ${a.outside.map(o => `<tr><td>${o.week}</td><td class="tl">${ab(o.away)} at ${ab(o.home)}</td><td class="tl"><b>${full(o.rootFor)}</b></td><td class="up">${pct(o.ifGood)}</td><td class="down">${pct(o.ifBad)}</td><td class="tl"><span class="swingbar" style="width:${Math.round((o.ifGood - o.ifBad) * 150)}px"></span>${Math.round((o.ifGood - o.ifBad) * 100)} pts</td></tr>`).join('')}
      </tbody></table>`);
  } else if (a.own.length) {
    parts.push('<p class="muted">No game between other teams moves their odds by a point or more.</p>');
  }

  parts.push(`<p class="method">How this works: in each of the 10,000 simulated seasons we record how every remaining game went and whether the ${n} made the playoffs. Each figure is the share of seasons, among those where a game (or set of games) went a given way, in which they got in. Scenarios seen in fewer than 150 seasons are left out. Games you have picked count as settled, so they drop out of these lists.</p>`);
  el.innerHTML = parts.join('');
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
  const me = ab(t), them = ab(opp);
  const pop = $('#pop');
  let body;
  if (isPlayed(g)) {
    const mine = g.home === t ? g.hs : g.as, theirs = g.home === t ? g.as : g.hs;
    const won = actualRes(g) === winVal, tied = actualRes(g) === 0.5;
    const flipTo = won ? 1 - winVal : winVal;
    body = `<p class="wp">Real result: ${tied ? 'tied' : won ? 'won' : 'lost'} ${mine}–${theirs}.</p>
      <p class="wp">${isFlipped(g) ? `Showing the odds as if ${me} had ${tr === 1 ? 'won' : 'lost'}.` : `Flip it to see what ${me}'s odds would be.`}</p>
      <div class="btns two">
        <button class="s ${isFlipped(g) ? '' : 'on'}" data-v="sim">Real result</button>
        <button class="${flipTo === winVal ? 'w' : 'l'} ${isFlipped(g) ? 'on' : ''}" data-v="${flipTo}">What if they ${flipTo === winVal ? 'won' : 'lost'}?</button>
      </div>`;
  } else {
    const imp = res.impact[g.id];
    let impactHtml = '';
    if (imp) {
      const ifWin = g.home === t ? imp.ifHome : imp.ifAway;
      const ifLoss = g.home === t ? imp.ifAway : imp.ifHome;
      impactHtml = `<div class="imp"><div><span>${me} playoff odds with a win</span><b>${pct(ifWin[t])}</b></div><div><span>with a loss</span><b>${pct(ifLoss[t])}</b></div></div>`;
    }
    body = `<p class="wp">Elo gives ${me} a ${Math.round(winP * 100)}% chance to win.</p>
      <div class="btns">
        <button class="w ${tr === 1 ? 'on' : ''}" data-v="${winVal}">Win</button>
        <button class="l ${tr === 0 ? 'on' : ''}" data-v="${1 - winVal}">Loss</button>
        <button class="s ${tr === undefined ? 'on' : ''}" data-v="sim">Simulate</button>
      </div>${impactHtml}`;
  }
  pop.innerHTML = `<p class="ph">Week ${g.week} · ${me} ${g.home === t ? 'vs' : 'at'} ${them}${g.neutral ? ' (neutral site)' : ''}</p>${body}`;
  pop.querySelectorAll('button').forEach(b => b.onclick = () => setPick(g.id, b.dataset.v === 'sim' ? null : +b.dataset.v));
  const rect = td.getBoundingClientRect();
  pop.hidden = false;
  const w = pop.offsetWidth;
  pop.style.left = `${Math.min(window.scrollX + rect.left, window.scrollX + document.documentElement.clientWidth - w - 12)}px`;
  pop.style.top = `${window.scrollY + rect.bottom + 6}px`;
}

function closePop() { $('#pop').hidden = true; }

// ------------------------------------------------------------- navigation

function setView(w) {
  w = Math.max(1, Math.min(state.currentWeek, 18 - SPAN + 1, w));
  if (w === state.viewStart) return;
  state.viewStart = w;   // browsing only: odds are not recalculated
  closePop();
  renderBar();
  renderGrid();
}

function route() {
  const code = decodeURIComponent(location.hash.slice(1)).toUpperCase();
  const t = TEAMS.find(x => x.abbr === code);
  state.team = t ? t.i : null;
  state.analysis = null;
  document.body.classList.toggle('teampage', state.team !== null);
  document.title = state.team !== null ? `${full(state.team)} · Playoff Odds Lab` : 'Playoff Odds Lab · 2026 NFL';
  closePop();
  window.scrollTo(0, 0);
  render();
  if (state.team !== null && state.result) analyze();
}

async function init() {
  const season = await (await fetch('data/season.json', { cache: 'no-cache' })).json();
  state.season = season;
  const unplayed = season.games.filter(g => g.hs == null);
  state.currentWeek = unplayed.length ? Math.min(...unplayed.map(g => g.week)) : 18;
  state.viewStart = Math.min(state.currentWeek, 18 - SPAN + 1);
  const played = season.games.length - unplayed.length;
  $('#sub').textContent = `${played} of ${season.games.length} games played · scores updated ${new Date(season.updated).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' })}`;
  const ids = new Set(season.games.map(g => g.id));
  for (const id of Object.keys(state.picks)) if (!ids.has(id)) delete state.picks[id];
  // A pick that matches what really happened is just the real result.
  for (const g of season.games) if (isPlayed(g) && state.picks[g.id] === actualRes(g)) delete state.picks[g.id];
  savePicks();

  $('#prev').onclick = () => setView(state.viewStart - 1);
  $('#next').onclick = () => setView(state.viewStart + 1);
  $('#reset').onclick = () => { state.picks = {}; savePicks(); closePop(); render(); simulate(); };
  document.addEventListener('click', e => { if (!e.target.closest('#pop')) closePop(); });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { closePop(); if (state.team !== null) location.hash = ''; }
    if (e.key === 'ArrowLeft') setView(state.viewStart - 1);
    if (e.key === 'ArrowRight') setView(state.viewStart + 1);
  });
  window.addEventListener('hashchange', route);
  route();
  simulate();
}

init().catch(err => { $('#sub').textContent = 'Could not load the season data.'; console.error(err); });
