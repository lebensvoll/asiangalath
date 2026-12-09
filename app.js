/* =====================================================================
   ASIAN GALA TH — Thailand Padel Tournament · shared app code
   Layout and markup follow the Tatler Padel Series HK site (tatler-base.css);
   colours come from app.css. Used by index.html and admin.html (+ admin.js).
   ===================================================================== */

// ---------------------------------------------------------------------
// CONFIG — SHEET_ID = the long code in the Google Sheet address.
// ---------------------------------------------------------------------
const CONFIG = {
  SHEET_ID: '1KD0PCldABnoP_R7YXDtcZIwzL6tsxD_AW6zB_yYJtwY',
  refreshMs: 30000,
  timeZone: 'Asia/Bangkok',
  start: new Date('2026-12-11T20:00:00+07:00'),
  end: new Date('2026-12-12T14:00:00+07:00'),
  startLabel: 'Fri 11 Dec 2026, 20:00 (Bangkok)',
};
const TABS = { teams: '1_teams', matches: '2_matches', rules: '3_rules' };
const TAB_KEY = { teams: 'Team ID', matches: 'Match ID', rules: 'Parameter' };
const CATS = ['Men', 'Women'];
const ROUND_ORDER = ['R16', 'QF', 'SF', 'F'];
const ROUND_NAME = { R16: 'Round of 16', QF: 'Quarter-final', SF: 'Semi-final', F: 'Final' };
const ROUND_PLURAL = { R16: 'Round of 16', QF: 'Quarter-finals', SF: 'Semi-finals', F: 'Final' };
// Rules: best of 2 sets to 6 games, golden point; at one set all a tie-break to 7 decides.
const FORMAT = { games: 6, tb: 7, label: 'Best of 2 sets to 6 · Golden point · TB to 7 at 1-1' };

const AG = window.AG = {
  CONFIG, TABS, FORMAT, ROUND_NAME,
  APP: { teams: [], matches: [], rules: [], live: false, source: 'seed' },
  FILTER: 'All',
  loadRaw: null, getOverrides: () => ({}), onMatchClick: null, decorateCard: null, afterInit: null, afterRefresh: null,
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
const shortDay = ds => { const d = new Date(ds + 'T12:00:00'); return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { weekday: 'short' }); };
function normTime(t) { t = str(t); const m = t.match(/^(\d{1,2}):(\d{2})/); return m ? m[1].padStart(2, '0') + ':' + m[2] : t; }
function normDate(d) { d = str(d); if (/^\d{4}-\d{2}-\d{2}/.test(d)) return d.slice(0, 10); const m = d.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : d; }
const courtNo = c => { const m = str(c).match(/(\d+)/); return m ? +m[1] : 0; };
const passes = c => AG.FILTER === 'All' || AG.FILTER === c;
const timeSort = (a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start) || courtNo(a.court) - courtNo(b.court);
AG.util = { esc, num, str, dayLabel, shortDay, normTime, normDate, bkkDate, bkkTime, parseCSV };

// ---------------------------------------------------------------- loading
const gvizUrl = tab => `https://docs.google.com/spreadsheets/d/${CONFIG.SHEET_ID}/gviz/tq?tqx=out:csv&headers=1&sheet=${encodeURIComponent(tab)}&_=${Date.now()}`;
async function loadRawFromGviz() {
  const keys = Object.keys(TABS);
  const texts = await Promise.all(keys.map(k => fetch(gvizUrl(TABS[k]), { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })));
  const raw = {}; keys.forEach((k, i) => { raw[k] = parseCSV(texts[i]); }); return raw;
}
AG.loadRawFromGviz = loadRawFromGviz;
AG.gvizUrl = gvizUrl;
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
  const tov = (AG.getTeamOverrides && AG.getTeamOverrides()) || {};
  A.teams = rowsToObjects(raw.teams, TAB_KEY.teams).map(o => {
    const t0 = tov[str(o['Team ID'])]; if (t0) o = Object.assign({}, o, t0);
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
  A.matches.sort(timeSort);
  A.matchById = {}; A.matches.forEach(m => { A.matchById[m.id] = m; });
  A.rules = rowsToObjects(raw.rules, TAB_KEY.rules).map(o => ({ param: str(o['Parameter']), value: str(o['Value']) }));
  ROUND_ORDER.forEach(r => A.matches.filter(m => m.round === r).forEach(m => { m.side1 = side(m.t1id, m.src1); m.side2 = side(m.t2id, m.src2); evaluate(m); }));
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
// A set to 6: 6-x with a 2-game lead, 7-5 or 7-6. Deciding tie-break: first to 7, 2 clear.
function setWinner(s) {
  if (s.a == null || s.b == null || s.a === s.b) return 0;
  const hi = Math.max(s.a, s.b), lo = Math.min(s.a, s.b), g = FORMAT.games;
  return (hi === g && lo <= g - 2) || (hi === g + 1 && (lo === g - 1 || lo === g)) ? (s.a > s.b ? 1 : 2) : 0;
}
function tbWinner(t) { if (t.a == null || t.b == null) return 0; return Math.max(t.a, t.b) >= FORMAT.tb && Math.abs(t.a - t.b) >= 2 ? (t.a > t.b ? 1 : 2) : 0; }
function scoreResult(m) {
  const any = m.sets.some(s => s.a != null || s.b != null) || m.tb.a != null || m.tb.b != null;
  const w = m.sets.map(setWinner); let s1 = w.filter(x => x === 1).length, s2 = w.filter(x => x === 2).length;
  const needTb = s1 === 1 && s2 === 1;
  if (needTb) { const t = tbWinner(m.tb); if (t === 1) s1++; if (t === 2) s2++; }
  const sideW = s1 >= 2 ? 1 : s2 >= 2 ? 2 : 0;
  return { any, side: sideW, complete: !!sideW, needTb };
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

// ---------------------------------------------------------------- card (Tatler markup)
function sideLines(s) {
  if (!s.team) return `<span class="tbd">${esc(s.label)}</span>`;
  const t = s.team, tbc = x => /^tbc$/i.test(x) ? ' class="tbc"' : '';
  return `<span${tbc(t.p1)}>${esc(t.p1)}</span>${t.p2 ? `<span${tbc(t.p2)}>${esc(t.p2)}</span>` : ''}`;
}
function scoreCells(m, k) {
  const out = [];
  m.sets.forEach(s => { if (s.a == null && s.b == null) return; const v = k === 1 ? s.a : s.b; out.push(`<span class="sb-set">${v != null ? v : '-'}</span>`); });
  if (m.tb.a != null || m.tb.b != null) { const v = k === 1 ? m.tb.a : m.tb.b; out.push(`<span class="sb-set sb-stb"><small>TB</small>${v != null ? v : '-'}</span>`); }
  return out.join('');
}
const stageLabel = m => `${m.category} · ${ROUND_NAME[m.round] || m.round}`;
AG.stageLabel = stageLabel;
function statusLabel(m) {
  if (m.status === 'In Progress') return 'On court';
  if (m.status === 'Walkover') return 'WO';
  if (m.status === 'Completed') return 'Completed';
  if (AG.APP.nextIds && AG.APP.nextIds.has(m.id)) return 'Up next';
  return '';
}
function matchCardHtml(m, opts) {
  opts = opts || {};
  const live = m.status === 'In Progress', done = m.finished, next = !live && AG.APP.nextIds && AG.APP.nextIds.has(m.id);
  const lbl = statusLabel(m), sc = m.status === 'Walkover' ? 'Walkover' : next ? 'Next' : m.status.replace(/\s+/g, '');
  const w1 = done && m.winnerSide === 1, w2 = done && m.winnerSide === 2, wo = m.status === 'Walkover';
  const extra = AG.decorateCard ? AG.decorateCard(m) : '';
  const timeHtml = `<span class="match-start"><small>${opts.showDay ? esc(shortDay(m.date)) + ' · ' : ''}${esc(m.court)}</small>${esc(m.start)}</span>`;
  return `
    <div class="match-card ${m.category} ${live ? 'live' : ''} ${done ? 'completed' : ''} ${next ? 'next' : ''} ${extra}" data-mid="${esc(m.id)}">
      <div class="match-card-top">
        <span class="match-num">${esc(m.id)}</span>
        <span class="match-tag">${esc(opts.full ? stageLabel(m) : (ROUND_NAME[m.round] || m.round))}</span>
        <span class="card-right">${lbl ? `<span class="status-pill ${sc}">${esc(lbl)}</span>` : ''}${timeHtml}</span>
      </div>
      <div class="scoreboard">
        <div class="sb-row ${w1 ? 'winner' : done ? 'loser' : ''}"><div class="sb-names">${sideLines(m.side1)}</div><div class="sb-sets">${wo ? (w1 ? '<span class="sb-set">WO</span>' : '') : scoreCells(m, 1)}</div></div>
        <div class="sb-row ${w2 ? 'winner' : done ? 'loser' : ''}"><div class="sb-names">${sideLines(m.side2)}</div><div class="sb-sets">${wo ? (w2 ? '<span class="sb-set">WO</span>' : '') : scoreCells(m, 2)}</div></div>
      </div>
    </div>`;
}
AG.matchCardHtml = matchCardHtml;

// ---------------------------------------------------------------- status note
let clockTimer = null;
function fmtCountdown(ms) { const s = Math.max(0, Math.floor(ms / 1000)), d = Math.floor(s / 86400), p = n => String(n).padStart(2, '0'); return (d ? d + 'd ' : '') + p(Math.floor(s % 86400 / 3600)) + ':' + p(Math.floor(s % 3600 / 60)) + ':' + p(s % 60); }
function renderDataNote() {
  const el = document.getElementById('dataNote'); if (!el) return;
  if (clockTimer) { clearInterval(clockTimer); clockTimer = null; }
  const A = AG.APP, now = new Date(), played = A.matches.filter(m => m.finished).length, all = A.matches.length;
  const src = A.live ? '' : '<span class="data-note-detail"> &middot; offline copy of the draw</span>';
  if ((all && played === all) || now > CONFIG.end) {
    el.className = 'data-note complete';
    el.innerHTML = `<span class="dot"></span> <b>${played === all ? 'COMPLETE' : 'FINISHED'}</b><span class="data-note-detail"> &middot; ${played} of ${all} matches played</span>`;
  } else if (now < CONFIG.start) {
    el.className = 'data-note';
    el.innerHTML = `<span class="dot"></span> Starts in <b id="liveClock">${fmtCountdown(CONFIG.start - now)}</b><span class="data-note-detail"> &middot; ${esc(CONFIG.startLabel)}</span>${src}`;
    clockTimer = setInterval(() => { const n = new Date(); if (n >= CONFIG.start) return renderDataNote(); const c = document.getElementById('liveClock'); if (c) c.textContent = fmtCountdown(CONFIG.start - n); }, 1000);
  } else {
    const onCourt = A.matches.filter(m => m.status === 'In Progress').length;
    el.className = 'data-note live';
    el.innerHTML = `<span class="dot"></span> <b>LIVE</b> <span id="liveClock">${bkkTime(now)}</span><span class="data-note-detail"> &middot; Bangkok time &middot; ${played} of ${all} played${onCourt ? ' &middot; ' + onCourt + ' on court' : ''}</span>${src}`;
    clockTimer = setInterval(() => { const n = new Date(); if (n > CONFIG.end) return renderDataNote(); const c = document.getElementById('liveClock'); if (c) c.textContent = bkkTime(n); }, 1000);
  }
}

// ---------------------------------------------------------------- next matches
function computeNext() {
  // "Up next" = first scheduled match with known pairs on each court of the current day
  const ids = new Set(), A = AG.APP;
  const started = A.matches.some(m => m.scored || m.finished) || new Date() >= CONFIG.start;
  if (started) {
    const cur = A.matches.find(m => !m.finished); const day = cur ? cur.date : '';
    const seen = new Set();
    A.matches.forEach(m => { if (m.date !== day || m.status !== 'Scheduled' || seen.has(m.court)) return; seen.add(m.court); if (m.side1.team || m.side2.team) ids.add(m.id); });
  }
  A.nextIds = ids;
}

// ---------------------------------------------------------------- tabs
function renderChampions() {
  const wrap = document.getElementById('championsContent'), cats = CATS.filter(passes);
  const plate = (tag, s, cls, pending) => s && s.team
    ? `<div class="rank-plate ${cls} clickable" data-team="${esc(s.team.id)}"><span class="rank-tag">${tag}</span><span class="rank-name">${esc(s.team.name)}</span></div>`
    : `<div class="rank-plate ${cls}"><span class="rank-tag">${tag}</span><span class="rank-name pending">${esc(pending)}</span></div>`;
  const card = c => {
    const f = AG.APP.matches.find(m => m.category === c && m.round === 'F'); if (!f) return '<div></div>';
    let ch = null, ru = null; if (f.finished) { ch = f.winnerSide === 1 ? f.side1 : f.side2; ru = f.winnerSide === 1 ? f.side2 : f.side1; }
    const pend = f.status === 'In Progress' ? 'Final on court now' : `Final · ${shortDay(f.date)} ${f.start} · ${f.court}`;
    const sfs = AG.APP.matches.filter(m => m.category === c && m.round === 'SF');
    const semis = sfs.map(m => m.finished ? (m.winnerSide === 1 ? m.side2 : m.side1) : null);
    return `<div class="champ-card" data-tier="gold">${plate('Champion', ch, 'win', pend)}${plate('Runner-up', ru, 'run', pend)}${semis.map(s => plate('Semi-finalist', s, 'run', 'Semi-final ' + (sfs[0] ? shortDay(sfs[0].date) + ' ' + sfs[0].start : ''))).join('')}</div>`;
  };
  wrap.innerHTML = `<div class="podium" style="grid-template-columns:repeat(${cats.length},1fr)">${cats.map(c => `<div class="col-header ${c.toLowerCase()}">${c}</div>`).join('')}${cats.map(card).join('')}</div>`;
}
function renderSchedule() {
  const wrap = document.getElementById('scheduleList');
  const f = (document.getElementById('matchSearch').value || '').trim().toLowerCase();
  const ms = AG.APP.matches.filter(m => passes(m.category) && (!f || m.id.toLowerCase() === f || (m.side1.label + ' ' + m.side2.label + ' ' + stageLabel(m) + ' ' + m.court).toLowerCase().includes(f)));
  if (!ms.length) { wrap.innerHTML = '<div class="empty-state">No matches found.</div>'; return; }
  const byDate = {}; ms.forEach(m => { (byDate[m.date] = byDate[m.date] || []).push(m); });
  const today = bkkDate(new Date());
  wrap.innerHTML = Object.keys(byDate).sort().map(d => {
    const list = byDate[d], allDone = list.every(m => m.finished), open = !(allDone && d !== today) || !!f;
    const cats = Array.from(new Set(list.map(m => m.category))).join(' & ');
    const byT = {}; list.forEach(m => { (byT[m.start] = byT[m.start] || []).push(m); });
    const blocks = Object.keys(byT).sort().map(t => `<div class="slot-head"><b>${esc(t)}</b>${byT[t].length} match${byT[t].length === 1 ? '' : 'es'} &middot; ${esc(Array.from(new Set(byT[t].map(m => ROUND_NAME[m.round]))).join(', '))}</div><div class="slot-grid">${byT[t].map(m => matchCardHtml(m)).join('')}</div>`).join('');
    return `<details class="day-section"${open ? ' open' : ''}><summary class="day-title">${esc(dayLabel(d))}<span class="day-meta">${esc(cats)} &middot; from ${esc(list[0].start)} &middot; ${list.length} matches${allDone ? ' &middot; done' : ''}</span></summary><div class="tl">${blocks}</div></details>`;
  }).join('');
}
function renderDraw() {
  const wrap = document.getElementById('drawContent');
  wrap.innerHTML = CATS.filter(passes).map(c => {
    const ms = AG.APP.matches.filter(m => m.category === c); if (!ms.length) return '';
    return `<div class="draw-cat ${c}"><div class="playoff-bucket-title">${c} &middot; ${esc(dayLabel(ms[0].date))}</div>
      <div class="bracket">${ROUND_ORDER.map(r => `<div class="bcol"><div class="bracket-round-title">${ROUND_PLURAL[r]}</div><div class="bms">${ms.filter(m => m.round === r).sort((a, b) => a.num - b.num).map(m => matchCardHtml(m)).join('')}</div></div>`).join('')}</div></div>`;
  }).join('') + '<div class="panel-note">Knock-out, no consolation. Winners move on automatically as results come in.</div>';
}
function teamState(t) {
  const ms = AG.APP.matches.filter(m => m.side1.team === t || m.side2.team === t).sort((a, b) => ROUND_ORDER.indexOf(a.round) - ROUND_ORDER.indexOf(b.round));
  const last = ms[ms.length - 1], done = ms.filter(m => m.finished);
  const won = done.filter(m => (m.winnerSide === 1 ? m.side1 : m.side2).team === t).length;
  let gf = 0, ga = 0; done.forEach(m => { const me = m.side1.team === t ? 1 : 2; m.sets.forEach(s => { if (s.a == null || s.b == null) return; gf += me === 1 ? s.a : s.b; ga += me === 1 ? s.b : s.a; }); });
  let txt = t.status === 'TBC' ? 'TBC' : '', cls = '';
  if (last) {
    if (last.finished) {
      const w = (last.winnerSide === 1 ? last.side1 : last.side2).team === t;
      if (w && last.round === 'F') { txt = 'Champions'; cls = 'st-champ'; }
      else if (!w) { txt = 'Out · ' + ROUND_NAME[last.round]; cls = 'st-out'; }
      else { txt = 'Through to ' + ROUND_NAME[ROUND_ORDER[ROUND_ORDER.indexOf(last.round) + 1]]; cls = 'st-alive'; }
    } else { txt = `${ROUND_NAME[last.round]} · ${shortDay(last.date)} ${last.start} · ${last.court}`; cls = last.status === 'In Progress' ? 'st-alive' : ''; }
  }
  return { p: done.length, w: won, gf, ga, txt, cls, rank: last ? ROUND_ORDER.indexOf(last.round) * 2 + (last.finished && (last.winnerSide === 1 ? last.side1 : last.side2).team === t ? 1 : 0) : -1 };
}
function renderTeams() {
  const wrap = document.getElementById('teamsList');
  const f = (document.getElementById('teamSearch').value || '').trim().toLowerCase();
  wrap.innerHTML = CATS.filter(passes).map(c => {
    const rows = AG.APP.teams.filter(t => t.category === c && (!f || t.name.toLowerCase().includes(f))).map(t => Object.assign({ t }, teamState(t))).sort((a, b) => a.t.no - b.t.no);
    if (!rows.length) return '';
    return `<div class="ranking-section ${c}"><div class="ranking-section-title">${c} &middot; ${AG.APP.teams.filter(t => t.category === c).length} pairs</div>
      <div class="ranking-table-wrap"><table class="standings">
        <tr><th class="team-col">Pair</th><th>P</th><th>W</th><th>Games</th><th class="team-col" style="width:34%">Status</th></tr>
        ${rows.map(r => `<tr class="clickable ${r.cls === 'st-champ' ? 'rank-1' : ''}" data-team="${esc(r.t.id)}">
          <td class="team-col"><div class="rank-team-cell"><span class="rank-badge">${r.t.no}</span><span class="rank-team-names"><span class="rank-team-line" title="${esc(r.t.p1)}">${esc(r.t.p1)}</span><span class="rank-team-line" title="${esc(r.t.p2)}">${esc(r.t.p2)}</span></span></div></td>
          <td>${r.p}</td><td>${r.w}</td><td>${r.p ? r.gf + '-' + r.ga : '–'}</td><td class="team-col"><span class="${r.cls}">${esc(r.txt)}</span></td></tr>`).join('')}
      </table></div></div>`;
  }).join('') || '<div class="empty-state">No pairs match.</div>';
}
function renderFormat() {
  const R = AG.APP.rules.filter(r => r.value), get = k => (R.find(r => r.param === k) || {}).value || '';
  const facts = R.map(r => `<p><b>${esc(r.param)}:</b> ${esc(r.value)}</p>`).join('');
  document.getElementById('formatContent').innerHTML = `
    <div class="day-section"><div class="day-title">Match format</div>
      <div class="ranking-table-wrap"><table class="standings fmt-standings">
        <tr><th class="team-col">Stage</th><th>Format</th><th>Deuce</th><th>Decider</th></tr>
        <tr><td class="team-col">All matches<br><span class="notice-sub">Round of 16 → Final</span></td><td>Best of 2 sets to 6 games</td><td>Golden point</td><td>Tie-break to 7 points at one set all</td></tr>
      </table></div></div>
    <div class="day-section"><div class="day-title">Draw</div><div class="groups-grid">
      ${CATS.filter(passes).map(c => `<div class="group-card notice-card"><div class="group-card-head"><span>${c}</span><span class="tier-tag">${AG.APP.teams.filter(t => t.category === c).length} pairs</span></div><div class="notice-body"><p><span class="q-stage">${esc(get(c))}</span><br>Knock-out: Round of 16 → Quarter-finals → Semi-finals → Final. No consolation.</p></div></div>`).join('')}
    </div></div>
    <div class="day-section"><div class="day-title">Tournament rules</div><div class="group-card notice-card"><div class="notice-body">${facts || '<p class="notice-sub">Not available yet.</p>'}</div></div></div>
    <div class="panel-note" style="font-style:italic;">Format may be subject to minor changes in case of unforeseen circumstances.</div>`;
}
function renderAll() { computeNext(); renderDataNote(); renderChampions(); renderSchedule(); renderDraw(); renderTeams(); renderFormat(); }
AG.renderAll = renderAll;

// ---------------------------------------------------------------- drawers
function openPanel(id) { document.getElementById(id).classList.add('open'); document.getElementById(id + 'Overlay').classList.add('open'); }
function closePanel(id) { document.getElementById(id).classList.remove('open'); document.getElementById(id + 'Overlay').classList.remove('open'); }
AG.openPanel = openPanel; AG.closePanel = closePanel;
AG.closePanels = () => document.querySelectorAll('.side-panel.open').forEach(p => closePanel(p.id));
function openTeamDrawer(id) {
  const A = AG.APP, t = A.teamById[id]; if (!t) return;
  const ms = A.matches.filter(m => m.side1.team === t || m.side2.team === t);
  document.getElementById('drawerTitle').textContent = t.name;
  document.getElementById('drawerSub').textContent = `${t.category} · No. ${t.no}${t.status && t.status !== 'Confirmed' ? ' · ' + t.status : ''}`;
  document.getElementById('drawerBody').innerHTML = (ms.length ? `<h4>Matches</h4><div class="match-list">${ms.map(m => matchCardHtml(m, { showDay: true, full: true })).join('')}</div>` : '<div class="empty-state">No matches yet.</div>') +
    '<p class="notice-sub" style="margin-top:12px">The next match appears here once the opponent is known.</p>';
  openPanel('drawer');
}
function openMatchDrawer(m) {
  document.getElementById('mdMatchTitle').textContent = stageLabel(m);
  document.getElementById('mdNum').textContent = m.id;
  const st = document.getElementById('mdStatus'); st.textContent = statusLabel(m) || m.status; st.className = 'status-pill ' + m.status.replace(/\s+/g, '');
  document.getElementById('mdTime').textContent = `${dayLabel(m.date)} · ${m.start} · ${m.court} · ${FORMAT.label}`;
  const w1 = m.finished && m.winnerSide === 1, w2 = m.finished && m.winnerSide === 2;
  document.getElementById('mdBody').innerHTML = `
    <div class="scoreboard mm-scoreboard">
      <div class="sb-row ${w1 ? 'winner' : ''}"><div class="sb-names">${sideLines(m.side1)}</div><div class="sb-sets">${scoreCells(m, 1)}</div></div>
      <div class="sb-row ${w2 ? 'winner' : ''}"><div class="sb-names">${sideLines(m.side2)}</div><div class="sb-sets">${scoreCells(m, 2)}</div></div>
    </div>
    ${m.status === 'Walkover' ? '<p class="mm-bye-label" style="text-align:center">Decided by walkover</p>' : ''}
    ${m.note ? `<div class="md-note" style="margin-top:10px">${esc(m.note)}</div>` : ''}`;
  openPanel('matchDrawer');
}
AG.openMatchDrawer = openMatchDrawer;

// ---------------------------------------------------------------- shell
function showTab(tab) {
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('.panel').forEach(p => { const on = p.id === 'panel-' + tab; p.classList.remove('active'); if (on) { void p.offsetWidth; p.classList.add('active'); } });
  try { localStorage.setItem('ag-th-tab', tab); } catch (e) {}
}
let userPickedView = false;
function setView(v) {
  document.body.classList.toggle('view-mobile', v === 'mobile'); document.body.classList.toggle('view-web', v === 'web');
  document.querySelectorAll('.view-toggle button[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === v));
}
function pills(sel, attr, apply) {
  document.querySelectorAll(sel + ' .pill-btn').forEach(b => b.addEventListener('click', () => {
    document.querySelectorAll(sel + ' .pill-btn').forEach(x => x.classList.toggle('active', x === b)); apply(b.dataset[attr]);
  }));
}
async function refresh() { await loadData(); renderAll(); if (AG.afterRefresh) AG.afterRefresh(); }
AG.refresh = refresh; AG.rebuild = () => { buildModel(AG.lastRaw || window.AG_SEED); renderAll(); };
async function init() {
  await loadData(); renderAll();
  ['matchSearch', 'teamSearch'].forEach(id => document.getElementById(id).addEventListener('input', renderAll));
  document.querySelectorAll('.tab-btn').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
  document.querySelectorAll('.view-toggle button[data-view]').forEach(b => b.addEventListener('click', () => { userPickedView = true; setView(b.dataset.view); }));
  document.body.dataset.cat = AG.FILTER;
  pills('#categoryFilter', 'catf', v => { AG.FILTER = v; document.body.dataset.cat = v; renderAll(); });
  ['drawer', 'matchDrawer', 'setDrawer', 'namesDrawer', 'logsDrawer'].forEach(id => {
    const c = document.getElementById(id + 'Close'), o = document.getElementById(id + 'Overlay');
    if (c) c.addEventListener('click', () => closePanel(id)); if (o) o.addEventListener('click', () => closePanel(id));
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') AG.closePanels(); });
  document.addEventListener('click', e => {
    const card = e.target.closest('.match-card[data-mid]');
    if (card && !e.target.closest('#drawer')) { const m = AG.APP.matchById[card.dataset.mid]; if (m) { closePanel('drawer'); (AG.onMatchClick || openMatchDrawer)(m); } return; }
    if (card) { const m = AG.APP.matchById[card.dataset.mid]; if (m) { closePanel('drawer'); (AG.onMatchClick || openMatchDrawer)(m); } return; }
    const tm = e.target.closest('[data-team]'); if (tm) openTeamDrawer(tm.dataset.team);
  });
  const auto = () => { if (!userPickedView) setView(window.innerWidth < 760 ? 'mobile' : 'web'); };
  auto(); let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(auto, 150); });
  let saved = null; try { saved = localStorage.getItem('ag-th-tab'); } catch (e) {}
  showTab(saved && document.getElementById('panel-' + saved) ? saved : 'schedule');
  if (CONFIG.SHEET_ID || AG.loadRaw) setInterval(() => { if (!document.hidden) refresh(); }, CONFIG.refreshMs);
  if (AG.afterInit) AG.afterInit();
}
document.addEventListener('DOMContentLoaded', init);
