/* =====================================================================
   ASIAN GALA TH — Thailand Padel Tournament · shared app code
   Used by index.html (public) and admin.html (score entry, + admin.js).
   Built on the TPS HK system (see ../ARCHITECTURE.md).
   ===================================================================== */

// ---------------------------------------------------------------------
// CONFIG — after the Google Sheet is uploaded, paste its ID here.
//   https://docs.google.com/spreadsheets/d/<SHEET_ID>/edit
// Empty = the site shows the built-in copy (data-seed.js).
// ---------------------------------------------------------------------
const CONFIG = {
  SHEET_ID: '1KD0PCldABnoP_R7YXDtcZIwzL6tsxD_AW6zB_yYJtwY',
  refreshMs: 30000,
  timeZone: 'Asia/Bangkok',
  start: new Date('2026-12-11T10:00:00+07:00'),
  end: new Date('2026-12-12T21:00:00+07:00'),
  days: { Men: '2026-12-11', Women: '2026-12-12' },
};
const TABS = { teams: '1_teams', matches: '2_matches', rules: '3_rules' };
const TAB_KEY = { teams: 'Team ID', matches: 'Match ID', rules: 'Parameter' };
const ROUND_NAME = { R16: 'Round of 16', QF: 'Quarter-final', SF: 'Semi-final', F: 'Final' };
const ROUND_ORDER = ['R16', 'QF', 'SF', 'F'];
// Match format (rules): best of 2 sets to 6 games, golden point; at one set all a tie-break to 7 decides.
const FORMAT = { games: 6, tb: 7, label: 'Best of 2 sets to 6 · Golden point · TB to 7 at 1-1' };

const AG = window.AG = {
  CONFIG, TABS, FORMAT, ROUND_NAME,
  APP: { teams: [], matches: [], rules: [], live: false, source: 'seed' },
  CAT: null, TAB: 'schedule', Q: '',
  // hooks admin.js sets:
  loadRaw: null, getOverrides: () => ({}), onMatchClick: null, decorate: null, afterInit: null, afterRefresh: null,
};

// ---------------------------------------------------------------- utils
const esc = s => (s == null ? '' : String(s)).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = v => { if (v == null || String(v).trim() === '') return null; const n = parseFloat(v); return isNaN(n) ? null : n; };
const str = v => v == null ? '' : String(v).trim();
function parseCSV(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c;
  }
  if (f.length || row.length) { row.push(f); rows.push(row); }
  return rows;
}
function rowsToObjects(rows, key) {
  if (!rows || !rows.length) return [];
  const hi = rows.findIndex(r => r && r.some(c => str(c) === key)); if (hi < 0) return [];
  const head = rows[hi].map(str);
  return rows.slice(hi + 1).filter(r => r && r.some(c => str(c) !== '')).map(r => { const o = {}; head.forEach((h, i) => { if (h) o[h] = r[i]; }); return o; });
}
const bkkDate = d => d.toLocaleDateString('en-CA', { timeZone: CONFIG.timeZone });
const bkkTime = d => d.toLocaleTimeString('en-GB', { timeZone: CONFIG.timeZone, hour12: false });
const dayLabel = ds => { const d = new Date(ds + 'T12:00:00'); return isNaN(d) ? ds : d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }); };
function normTime(t) { t = str(t); const m = t.match(/^(\d{1,2}):(\d{2})/); return m ? m[1].padStart(2, '0') + ':' + m[2] : t; }
function normDate(d) { d = str(d); if (/^\d{4}-\d{2}-\d{2}/.test(d)) return d.slice(0, 10); const m = d.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : d; }
const courtNo = c => { const m = str(c).match(/(\d+)/); return m ? +m[1] : 0; };
AG.util = { esc, num, str, dayLabel, normTime, normDate, bkkDate, bkkTime };

// ---------------------------------------------------------------- loading
const gvizUrl = tab => `https://docs.google.com/spreadsheets/d/${CONFIG.SHEET_ID}/gviz/tq?tqx=out:csv&headers=1&sheet=${encodeURIComponent(tab)}&_=${Date.now()}`;
async function loadRawFromGviz() {
  const keys = Object.keys(TABS);
  const texts = await Promise.all(keys.map(k => fetch(gvizUrl(TABS[k]), { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })));
  const raw = {}; keys.forEach((k, i) => { raw[k] = parseCSV(texts[i]); }); return raw;
}
AG.loadRawFromGviz = loadRawFromGviz;
async function loadData() {
  let raw = null, source = 'seed';
  try {
    if (AG.loadRaw) { raw = await AG.loadRaw(); source = raw && raw.__source || 'custom'; }
    else if (CONFIG.SHEET_ID) { raw = await loadRawFromGviz(); source = 'sheet'; }
  } catch (e) { console.warn('[AG] live load failed, using built-in data', e); raw = null; }
  if (raw && !rowsToObjects(raw.matches, TAB_KEY.matches).length) raw = null;
  if (!raw) { raw = window.AG_SEED; source = 'seed'; }
  AG.lastRaw = raw; buildModel(raw); AG.APP.source = source; AG.APP.live = source !== 'seed';
}

// ---------------------------------------------------------------- model
function buildModel(raw) {
  const A = AG.APP, ov = AG.getOverrides() || {};
  A.teams = rowsToObjects(raw.teams, TAB_KEY.teams).map(o => {
    const p1 = str(o['Player 1']), p2 = str(o['Player 2']);
    return { id: str(o['Team ID']), category: str(o['Category']), no: num(o['No.']), p1, p2, name: p2 ? `${p1} / ${p2}` : p1, status: str(o['Status']), note: str(o['Note']) };
  });
  A.teamById = {}; A.teams.forEach(t => { A.teamById[t.id] = t; });
  A.matches = rowsToObjects(raw.matches, TAB_KEY.matches).map(o => {
    const id = str(o['Match ID']); if (ov[id]) o = Object.assign({}, o, ov[id]);
    return { row: o, id, num: num(o['Match #']), category: str(o['Category']), round: str(o['Round']),
      date: normDate(o['Date']), start: normTime(o['Start']), end: normTime(o['End']), court: str(o['Court']),
      t1id: str(o['Team 1 ID']), t2id: str(o['Team 2 ID']), src1: str(o['Team 1 Source']), src2: str(o['Team 2 Source']),
      sets: [{ a: num(o['S1 T1']), b: num(o['S1 T2']) }, { a: num(o['S2 T1']), b: num(o['S2 T2']) }],
      tb: { a: num(o['TB T1']), b: num(o['TB T2']) },
      statusRaw: str(o['Status']), winnerRaw: num(o['Winner']), note: str(o['Note']) };
  });
  A.matches.sort((x, y) => x.date.localeCompare(y.date) || x.start.localeCompare(y.start) || courtNo(x.court) - courtNo(y.court));
  A.matchById = {}; A.matches.forEach(m => { A.matchById[m.id] = m; });
  A.rules = rowsToObjects(raw.rules, TAB_KEY.rules).map(o => ({ param: str(o['Parameter']), value: str(o['Value']) }));
  // resolve sides in bracket order (a match only depends on earlier rounds)
  ROUND_ORDER.forEach(r => A.matches.filter(m => m.round === r).forEach(m => {
    m.side1 = side(m.t1id, m.src1); m.side2 = side(m.t2id, m.src2); evaluate(m);
  }));
}
function side(id, src) {
  const A = AG.APP;
  if (id) return { team: A.teamById[id] || null, label: A.teamById[id] ? A.teamById[id].name : id, manual: true, src };
  const mm = src.match(/^(Winner|Loser) ([A-Z]\d+)$/i);
  if (mm) {
    const f = A.matchById[mm[2].toUpperCase()];
    if (f && f.finished) { const w = f.winnerSide === 1 ? f.side1 : f.side2, l = f.winnerSide === 1 ? f.side2 : f.side1; const s = mm[1].toLowerCase() === 'winner' ? w : l; return { team: s.team, label: s.label, manual: false, src }; }
    return { team: null, label: `${mm[1]} ${mm[2].toUpperCase()}`, manual: false, src };
  }
  return { team: null, label: src || 'TBD', manual: false, src };
}
// A set to 6: 6-x with a 2-game lead, 7-5 or 7-6. The deciding tie-break: first to 7, 2 clear.
function setWinner(s) {
  if (s.a == null || s.b == null || s.a === s.b) return 0;
  const hi = Math.max(s.a, s.b), lo = Math.min(s.a, s.b), g = FORMAT.games;
  const done = (hi === g && lo <= g - 2) || (hi === g + 1 && (lo === g - 1 || lo === g));
  return done ? (s.a > s.b ? 1 : 2) : 0;
}
function tbWinner(t) { if (t.a == null || t.b == null) return 0; const hi = Math.max(t.a, t.b); return hi >= FORMAT.tb && Math.abs(t.a - t.b) >= 2 ? (t.a > t.b ? 1 : 2) : 0; }
function scoreResult(m) {
  const any = m.sets.some(s => s.a != null || s.b != null) || m.tb.a != null || m.tb.b != null;
  const w = m.sets.map(setWinner); let s1 = w.filter(x => x === 1).length, s2 = w.filter(x => x === 2).length;
  if (s1 === 1 && s2 === 1) { const t = tbWinner(m.tb); if (t === 1) s1++; if (t === 2) s2++; }
  const sideW = s1 >= 2 ? 1 : s2 >= 2 ? 2 : 0;
  return { any, side: sideW, complete: !!sideW, setsWon: [w.filter(x => x === 1).length, w.filter(x => x === 2).length], needTb: w[0] && w[1] && w[0] !== w[1] };
}
function evaluate(m) {
  const r = scoreResult(m), raw = m.statusRaw; m.scored = r.any; m.needTb = r.needTb;
  if (raw === 'Walkover') { m.status = 'Walkover'; m.winnerSide = m.winnerRaw === 1 || m.winnerRaw === 2 ? m.winnerRaw : 0; }
  else if (r.complete) { m.status = 'Completed'; m.winnerSide = r.side; }
  else if (raw === 'Completed') { m.status = 'Completed'; m.winnerSide = m.winnerRaw || 0; }
  else if (r.any || raw === 'In Progress') { m.status = 'In Progress'; m.winnerSide = 0; }
  else { m.status = 'Scheduled'; m.winnerSide = 0; }
  m.finished = (m.status === 'Completed' || m.status === 'Walkover') && !!m.winnerSide;
}
AG.scoreResult = scoreResult; AG.buildModel = buildModel;

// ---------------------------------------------------------------- rendering helpers
function scoreText(m, k) {
  const p = []; m.sets.forEach(s => { if (s.a != null || s.b != null) p.push(k === 1 ? (s.a ?? '–') : (s.b ?? '–')); });
  if (m.tb.a != null || m.tb.b != null) p.push('[' + (k === 1 ? (m.tb.a ?? '–') : (m.tb.b ?? '–')) + ']');
  if (m.status === 'Walkover' && m.winnerSide) p.push(m.winnerSide === k ? 'WO' : '');
  return p.join(' ');
}
function sideHtml(m, k) {
  const s = k === 1 ? m.side1 : m.side2, cls = m.finished ? (m.winnerSide === k ? ' win' : ' lose') : '';
  const nm = s.team ? esc(s.team.name) : esc(s.label);
  return `<div class="side${cls}"><span class="nm${s.team ? '' : ' tbd'}" title="${nm}">${nm}</span><span class="sc">${esc(scoreText(m, k))}</span></div>`;
}
function statusPill(m) {
  if (m.status === 'In Progress') return '<span class="pill InProgress">Live</span>';
  if (m.status === 'Completed') return '<span class="pill Completed">Final</span>';
  if (m.status === 'Walkover') return '<span class="pill Walkover">WO</span>';
  if (AG.APP.nextIds && AG.APP.nextIds.has(m.id)) return '<span class="pill Next">Next</span>';
  return '';
}
function plate(m, opts) {
  opts = opts || {};
  const cls = ['g', m.category, m.finished ? 'done' : '', m.status === 'In Progress' ? 'inprog' : '', AG.APP.nextIds && AG.APP.nextIds.has(m.id) ? 'next' : '', AG.decorate ? AG.decorate(m) : ''].join(' ');
  const meta = opts.when ? `${m.start} · ${esc(m.court)}` : `${ROUND_NAME[m.round] || m.round}`;
  return `<button type="button" class="${cls}" data-mid="${esc(m.id)}"><div class="hd"><span class="n">${esc(m.id)}</span><span class="st">${meta} ${statusPill(m)}</span></div>${sideHtml(m, 1)}${sideHtml(m, 2)}</button>`;
}
AG.plate = plate;

// ---------------------------------------------------------------- header status
let clock = null;
function fmtCountdown(ms) { const s = Math.max(0, Math.floor(ms / 1000)), d = Math.floor(s / 86400), p = n => String(n).padStart(2, '0'); return (d ? d + 'd ' : '') + p(Math.floor(s % 86400 / 3600)) + ':' + p(Math.floor(s % 3600 / 60)) + ':' + p(s % 60); }
function renderLive() {
  const el = document.getElementById('live'); if (!el) return; if (clock) clearInterval(clock);
  const A = AG.APP, now = new Date(), played = A.matches.filter(m => m.finished).length, all = A.matches.length;
  const src = A.live ? '' : ' · offline copy';
  if ((all && played === all) || now > CONFIG.end) { el.className = 'live done'; el.innerHTML = `<span class="dot"></span>FINISHED · ${played}/${all} matches${src}`; return; }
  if (now < CONFIG.start) {
    el.className = 'live'; const tick = () => { el.innerHTML = `<span class="dot"></span>Starts in ${fmtCountdown(CONFIG.start - new Date())} · Bangkok${src}`; if (new Date() >= CONFIG.start) renderLive(); };
    tick(); clock = setInterval(tick, 1000); return;
  }
  el.className = 'live on'; const tick = () => { el.innerHTML = `<span class="dot"></span>LIVE ${bkkTime(new Date()).slice(0, 5)} Bangkok · ${played}/${all} played${src}`; };
  tick(); clock = setInterval(tick, 15000);
}

// ---------------------------------------------------------------- panels
const catMatches = () => AG.APP.matches.filter(m => m.category === AG.CAT);
function computeNext() {
  // next = the first scheduled match on each court after the last finished/live one
  const ids = new Set(), started = AG.APP.matches.some(m => m.scored || m.finished) || new Date() >= CONFIG.start;
  if (started) {
    const byCourt = {};
    AG.APP.matches.forEach(m => { if (m.status === 'Scheduled' && (m.side1.team || m.side2.team)) { const k = m.date + m.court; if (!byCourt[k]) byCourt[k] = m; } });
    const today = AG.APP.matches.find(m => !m.finished); const day = today ? today.date : '';
    Object.values(byCourt).filter(m => m.date === day).forEach(m => ids.add(m.id));
  }
  AG.APP.nextIds = ids;
}
function renderSchedule() {
  const el = document.getElementById('panel-schedule'), ms = catMatches(); if (!ms.length) { el.innerHTML = '<p class="sub">No matches.</p>'; return; }
  const day = ms[0].date, courts = Array.from(new Set(ms.map(m => m.court))).sort((a, b) => courtNo(a) - courtNo(b));
  const times = Array.from(new Set(ms.map(m => m.start))).sort();
  const played = ms.filter(m => m.finished).length, live = ms.filter(m => m.status === 'In Progress');
  const fin = ms.find(m => m.round === 'F'), last = ms.reduce((a, m) => m.end > a ? m.end : a, '');
  const nxt = ms.find(m => AG.APP.nextIds.has(m.id));
  const rows = times.map((t, i) => `<tr><td class="t"><b>Slot ${i + 1}</b>${t}</td>${courts.map(c => { const m = ms.find(x => x.start === t && x.court === c); return m ? `<td>${plate(m)}</td>` : '<td class="idle">—</td>'; }).join('')}</tr>`).join('');
  el.innerHTML = `
    <h2 class="day">${AG.CAT} · ${dayLabel(day)} · from ${times[0]}</h2>
    <div class="sum">
      <div class="box main"><div class="k">Played</div><div class="v">${played} / ${ms.length}</div><div class="s">${live.length ? live.length + ' on court now' : 'knock-out · 16 pairs'}</div></div>
      <div class="box"><div class="k">Next</div><div class="v">${nxt ? nxt.start : '—'}</div><div class="s">${nxt ? esc(nxt.id + ' · ' + nxt.court) : (played === ms.length ? 'all matches played' : 'when the day starts')}</div></div>
      <div class="box"><div class="k">Final</div><div class="v">${fin ? fin.start : '—'}</div><div class="s">${fin ? esc(fin.court) + ' · ends about ' + last : ''}</div></div>
    </div>
    <div class="legend"><span><i class="dotc" style="background:var(--men-bg2);border:1px solid var(--men-line)"></i>Men</span><span><i class="dotc" style="background:var(--women-bg2);border:1px solid var(--women-line)"></i>Women</span><span>${esc(FORMAT.label)}</span><span>Tap a match for details</span></div>
    <div class="grid"><table class="sched"><thead><tr><th>Time</th>${courts.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
}
function renderDraw() {
  const el = document.getElementById('panel-draw'), ms = catMatches();
  const f = ms.find(m => m.round === 'F'), champ = f && f.finished ? (f.winnerSide === 1 ? f.side1 : f.side2) : null;
  el.innerHTML = `
    ${champ ? `<div class="champ"><div class="k">Champions · ${AG.CAT}</div><div class="v">${esc(champ.label)}</div></div>` : ''}
    <div class="bracket">${ROUND_ORDER.map(r => `<div class="bcol"><h3>${ROUND_NAME[r]}</h3><div class="bms">${ms.filter(m => m.round === r).sort((a, b) => a.num - b.num).map(m => plate(m, { when: true })).join('')}</div></div>`).join('')}</div>
    <p class="sub">Knock-out, no consolation. Winners move on automatically as results come in.</p>`;
}
function teamState(t) {
  const ms = AG.APP.matches.filter(m => m.side1.team === t || m.side2.team === t).sort((a, b) => ROUND_ORDER.indexOf(a.round) - ROUND_ORDER.indexOf(b.round));
  const last = ms[ms.length - 1];
  if (!last) return { txt: t.status || '', cls: '' };
  if (last.finished) {
    const won = (last.winnerSide === 1 ? last.side1 : last.side2).team === t;
    if (won && last.round === 'F') return { txt: 'Champions', cls: 'champ' };
    if (!won) return { txt: 'Out · ' + ROUND_NAME[last.round], cls: 'out' };
    return { txt: 'Through · next ' + (ROUND_NAME[ROUND_ORDER[ROUND_ORDER.indexOf(last.round) + 1]] || ''), cls: 'alive' };
  }
  return { txt: `${ROUND_NAME[last.round]} · ${last.start} ${last.court}`, cls: 'alive' };
}
function renderTeams() {
  const el = document.getElementById('panel-teams'), q = AG.Q.toLowerCase();
  const ts = AG.APP.teams.filter(t => t.category === AG.CAT && (!q || t.name.toLowerCase().includes(q))).sort((a, b) => a.no - b.no);
  el.querySelector('.teams').innerHTML = ts.map(t => { const s = teamState(t); return `<div class="team ${t.category} ${s.cls === 'out' ? 'out' : ''}"><span class="no">${t.no}</span><span class="ps"><span>${esc(t.p1)}</span><span>${esc(t.p2)}</span></span><span class="stt ${s.cls}">${esc(s.txt)}</span></div>`; }).join('') || '<p class="sub">No pairs match.</p>';
}
function renderRules() {
  document.getElementById('panel-rules').innerHTML = `<div class="rules">${AG.APP.rules.filter(r => r.value).map(r => `<div class="box"><div class="k">${esc(r.param)}</div><div class="v">${esc(r.value)}</div></div>`).join('')}</div>`;
}
function renderAll() { computeNext(); renderLive(); renderSchedule(); renderDraw(); renderTeams(); renderRules(); }
AG.renderAll = renderAll;

// ---------------------------------------------------------------- match drawer (public)
function openPanel(id) { document.getElementById(id).classList.add('open'); document.getElementById('ov').classList.add('open'); }
function closePanels() { document.querySelectorAll('.drawer.open').forEach(d => d.classList.remove('open')); document.getElementById('ov').classList.remove('open'); }
AG.openPanel = openPanel; AG.closePanels = closePanels;
function openMatch(m) {
  document.getElementById('mdTitle').textContent = `${m.id} · ${m.category} · ${ROUND_NAME[m.round]}`;
  document.getElementById('mdSub').textContent = `${dayLabel(m.date)} · ${m.start} · ${m.court}`;
  const sc = k => { const s = k === 1 ? m.side1 : m.side2; return `<div class="kv"><b>Pair</b><span>${esc(s.label)}</span><b>Score</b><span>${esc(scoreText(m, k)) || '—'}</span></div>`; };
  document.getElementById('mdBody').innerHTML = `<div>${plate(m)}</div>${sc(1)}${sc(2)}<div class="kv"><b>Status</b><span>${esc(m.status)}</span><b>Format</b><span>${esc(FORMAT.label)}</span>${m.note ? `<b>Note</b><span>${esc(m.note)}</span>` : ''}</div>`;
  openPanel('matchDrawer');
}

// ---------------------------------------------------------------- shell
function setCat(c) { AG.CAT = c; document.querySelectorAll('.seg.cat button').forEach(b => b.classList.toggle('active', b.dataset.cat === c)); try { localStorage.setItem('ag-cat', c); } catch (e) {} renderAll(); }
function setTab(t) { AG.TAB = t; document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === t)); document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === 'panel-' + t)); try { localStorage.setItem('ag-tab', t); } catch (e) {} }
async function refresh() { await loadData(); renderAll(); if (AG.afterRefresh) AG.afterRefresh(); }
AG.refresh = refresh; AG.rebuild = () => { buildModel(AG.lastRaw || window.AG_SEED); renderAll(); };
async function init() {
  await loadData();
  let c = null, t = null; try { c = localStorage.getItem('ag-cat'); t = localStorage.getItem('ag-tab'); } catch (e) {}
  const today = bkkDate(new Date());
  if (!c) c = today >= CONFIG.days.Women ? 'Women' : 'Men';
  AG.CAT = c; setTab(t && document.getElementById('panel-' + t) ? t : 'schedule'); setCat(c);
  document.querySelectorAll('.seg.cat button').forEach(b => b.addEventListener('click', () => setCat(b.dataset.cat)));
  document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));
  document.getElementById('teamSearch').addEventListener('input', e => { AG.Q = e.target.value; renderTeams(); });
  document.addEventListener('click', e => {
    const b = e.target.closest('.g[data-mid]'); if (b) { const m = AG.APP.matchById[b.dataset.mid]; if (m) (AG.onMatchClick || openMatch)(m); return; }
    if (e.target.closest('[data-close]') || e.target.id === 'ov') closePanels();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closePanels(); });
  if (CONFIG.SHEET_ID || AG.loadRaw) setInterval(() => { if (!document.hidden) refresh(); }, CONFIG.refreshMs);
  if (AG.afterInit) AG.afterInit();
}
document.addEventListener('DOMContentLoaded', init);
