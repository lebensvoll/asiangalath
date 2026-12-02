/* =====================================================================
   ASIAN GALA TH — score entry layer for admin.html (loaded after app.js).
   Online:  Settings → Apps Script /exec link + admin password. Each save is
            written to the Google Sheet (2_matches) and logged in 4_score_log.
   Offline: saves stay on this device ("unsynced") and are pushed
            automatically every 20 s once the connection works.
   Backup:  CSV of all matches (with local edits) and of this device's log.
   ===================================================================== */
(function () {
  const AG = window.AG, U = AG.util, esc = U.esc;
  const LS = { settings: 'ag-admin-settings', edits: 'ag-admin-edits', log: 'ag-admin-log' };
  const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

  // Paste the Apps Script /exec link here after deployment (not secret: writing needs the password).
  const DEFAULT_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbyrBpO0SswG8OfT24B3pkTGqqhvgWiO7SEwVfyfjgVUNHVVBJLObsSAMannDWJpvs3rRw/exec';
  let S = Object.assign({ scriptUrl: DEFAULT_SCRIPT_URL, key: '', device: '', autoCsv: false }, lsGet(LS.settings, {}));
  if (DEFAULT_SCRIPT_URL) S.scriptUrl = DEFAULT_SCRIPT_URL;
  let edits = lsGet(LS.edits, {});   // {matchId: {fields, ts, synced, syncedAt}}
  let log = lsGet(LS.log, []);
  let conn = { state: 'wait', msg: '' }, syncing = false;
  const online = () => !!(S.scriptUrl && S.key);
  const pending = () => Object.keys(edits).filter(id => !edits[id].synced);
  const saveEdits = () => lsSet(LS.edits, edits);
  const stamp = ts => new Date(ts).toLocaleString('en-GB', { timeZone: AG.CONFIG.timeZone, hour12: false });

  // ------------------------------------------------------------ data hooks
  AG.loadRaw = async function () {
    if (S.scriptUrl) {
      const r = await fetch(S.scriptUrl + (S.scriptUrl.includes('?') ? '&' : '?') + 'action=read&_=' + Date.now(), { cache: 'no-store' });
      const j = await r.json(); if (!j.ok) throw new Error(j.error || 'read failed');
      const raw = { __source: 'script' }; Object.keys(AG.TABS).forEach(k => { raw[k] = j.tabs[AG.TABS[k]] || []; });
      Object.keys(edits).forEach(id => { if (edits[id].synced) delete edits[id]; }); saveEdits();
      setConn('ok', 'Live · Google Sheet'); return raw;
    }
    if (AG.CONFIG.SHEET_ID) {
      const raw = await AG.loadRawFromGviz(); raw.__source = 'sheet';
      Object.keys(edits).forEach(id => { if (edits[id].synced && Date.now() - edits[id].syncedAt > 180000) delete edits[id]; }); saveEdits();
      setConn('wait', 'Read-only · add the script link in Settings'); return raw;
    }
    setConn('wait', 'Offline copy · saves stay on this device'); return null;
  };
  AG.getOverrides = () => { const o = {}; Object.keys(edits).forEach(id => { o[id] = edits[id].fields; }); return o; };
  AG.decorate = m => (edits[m.id] && !edits[m.id].synced ? 'pending' : '');
  AG.onMatchClick = openEditor;
  AG.afterInit = () => {
    document.getElementById('syncBtn').addEventListener('click', () => flush(true));
    document.getElementById('setBtn').addEventListener('click', openSettings);
    renderBar(); flush(); setInterval(flush, 20000);
  };
  AG.afterRefresh = renderBar;

  // ------------------------------------------------------------ sync
  async function post(body) {
    const r = await fetch(S.scriptUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
    const j = await r.json(); if (!j.ok) throw new Error(j.error || 'write failed'); return j;
  }
  async function flush(manual) {
    if (syncing) return; const ids = pending();
    if (!ids.length) { if (manual) { toast('Nothing to sync'); AG.refresh(); } renderBar(); return; }
    if (!online()) { if (manual) toast('Add the script link and password in Settings', true); renderBar(); return; }
    syncing = true; setConn('wait', 'Syncing ' + ids.length + '…');
    let ok = 0;
    for (const id of ids) {
      try { await post({ action: 'update', key: S.key, matchId: id, fields: edits[id].fields, source: S.device || 'admin.html' });
        edits[id].synced = true; edits[id].syncedAt = Date.now(); ok++; saveEdits();
      } catch (e) { setConn('err', String(e.message || e)); syncing = false; renderBar(); AG.rebuild(); if (manual) toast('Not synced: ' + e.message, true); return; }
    }
    syncing = false; setConn('ok', 'Synced ' + ok); if (manual) toast('Synced ' + ok); AG.rebuild();
  }
  function setConn(state, msg) { conn = { state, msg }; renderBar(); }
  function renderBar() {
    const el = document.getElementById('conn'); if (!el) return; const p = pending().length;
    el.className = 'conn ' + (p ? 'wait' : conn.state);
    el.textContent = (p ? p + ' unsynced · ' : '') + (conn.msg || (online() ? 'Ready' : 'Not connected'));
  }
  function toast(msg, err) { const t = document.getElementById('toast'); t.textContent = msg; t.className = 'toast show' + (err ? ' err' : ''); clearTimeout(toast._t); toast._t = setTimeout(() => { t.className = 'toast'; }, 2600); }

  // ------------------------------------------------------------ editor
  const SCORE = ['S1 T1', 'S1 T2', 'S2 T1', 'S2 T2', 'TB T1', 'TB T2'];
  function openEditor(m) {
    const f = {}; SCORE.concat(['Status', 'Winner', 'Team 1 ID', 'Team 2 ID', 'Court', 'Note']).forEach(h => { f[h] = U.str(m.row[h]); });
    f.Date = m.date; f.Start = m.start;
    let st = f.Status === 'Walkover' ? 'Walkover' : (f.Status === 'In Progress' && !m.scored ? 'In Progress' : 'Auto');
    const teams = AG.APP.teams.filter(t => t.category === m.category).sort((a, b) => a.no - b.no);
    const courts = Array.from(new Set(AG.APP.matches.map(x => x.court).concat(['Court 1', 'Court 2', 'Court 3', 'Court 4', 'Court 5']))).filter(Boolean).sort();
    const days = Array.from(new Set(AG.APP.matches.map(x => x.date))).sort();
    const name = k => { const s = k === 1 ? m.side1 : m.side2; return s.team ? s.team.name : s.label; };
    document.getElementById('mdTitle').textContent = `${m.id} · ${m.category} · ${AG.ROUND_NAME[m.round]}`;
    document.getElementById('mdSub').textContent = `${U.dayLabel(m.date)} · ${m.start} · ${m.court} · ${AG.FORMAT.label}`;
    const stepper = h => `<span class="step" data-h="${h}"><button type="button" data-d="-1" aria-label="minus">−</button><input inputmode="numeric" value="${esc(f[h])}" aria-label="${h}"><button type="button" data-d="1" aria-label="plus">+</button></span>`;
    const teamSel = k => { const src = k === 1 ? m.src1 : m.src2, cur = f[`Team ${k} ID`];
      return `<div class="f"><label>Team ${k}</label><select data-f="Team ${k} ID">${src ? `<option value="">Auto · ${esc(src)}</option>` : ''}${teams.map(t => `<option value="${esc(t.id)}"${cur === t.id ? ' selected' : ''}>${t.no}. ${esc(t.name)}</option>`).join('')}</select></div>`; };
    const body = document.getElementById('mdBody');
    body.innerHTML = `
      <div class="scoregrid">
        <span></span><span class="h">Set 1</span><span class="h">Set 2</span><span class="h">TB</span>
        <span class="tn" title="${esc(name(1))}">${esc(name(1))}</span>${stepper('S1 T1')}${stepper('S2 T1')}${stepper('TB T1')}
        <span class="tn" title="${esc(name(2))}">${esc(name(2))}</span>${stepper('S1 T2')}${stepper('S2 T2')}${stepper('TB T2')}
      </div>
      <div class="msg" id="edMsg"></div>
      <div class="row2">
        <div class="f"><label>Status</label><select id="edStatus"><option value="Auto">Auto (from the score)</option><option value="In Progress">On court, no score yet</option><option value="Walkover">Walkover / retired</option></select></div>
        <div class="f"><label>Winner (walkover / retired only)</label><select id="edWinner"><option value="">—</option><option value="1">Team 1</option><option value="2">Team 2</option></select></div>
      </div>
      <div class="row2">
        <div class="f"><label>Court</label><select data-f="Court">${courts.map(c => `<option${c === f.Court ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
        <div class="f"><label>Start</label><input type="time" data-f="Start" value="${esc(f.Start)}" step="300"></div>
      </div>
      <div class="f"><label>Day</label><select data-f="Date">${days.map(d => `<option value="${d}"${d === f.Date ? ' selected' : ''}>${U.dayLabel(d)}</option>`).join('')}</select></div>
      ${teamSel(1)}${teamSel(2)}
      <div class="f"><label>Note</label><input data-f="Note" value="${esc(f.Note)}" maxlength="200"></div>
      <div class="row2"><button class="btn gold" type="button" id="edSave">Save result</button><button class="btn" type="button" id="edClear">Clear score</button></div>
      ${edits[m.id] && !edits[m.id].synced ? '<div class="msg err">This match has an unsynced change on this device.</div>' : ''}`;
    body.querySelector('#edStatus').value = st; body.querySelector('#edWinner').value = f.Winner === '1' || f.Winner === '2' ? f.Winner : '';
    const val = h => { const i = body.querySelector(`.step[data-h="${h}"] input`); return i.value.trim(); };
    function check() {
      const t = { row: {}, sets: [{ a: U.num(val('S1 T1')), b: U.num(val('S1 T2')) }, { a: U.num(val('S2 T1')), b: U.num(val('S2 T2')) }], tb: { a: U.num(val('TB T1')), b: U.num(val('TB T2')) } };
      const r = AG.scoreResult(t);
      body.querySelectorAll('.step[data-h^="TB"]').forEach(s => s.classList.toggle('off', !r.needTb && t.tb.a == null && t.tb.b == null));
      const msg = body.querySelector('#edMsg');
      msg.className = 'msg' + (r.complete ? ' ok' : '');
      msg.textContent = r.complete ? `Complete → ${name(r.side)}` : r.any ? (r.needTb ? 'One set all: enter the tie-break to 7' : 'Score not complete yet → In Progress') : 'No score';
      return r;
    }
    body.querySelectorAll('.step').forEach(s => {
      const inp = s.querySelector('input'), max = s.dataset.h.startsWith('TB') ? 40 : 7;
      s.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { const v = (U.num(inp.value) ?? -1) + +b.dataset.d; inp.value = v < 0 ? '' : Math.min(v, max); check(); }));
      inp.addEventListener('input', () => { inp.value = inp.value.replace(/\D/g, '').slice(0, 2); check(); });
    });
    check();
    body.querySelector('#edClear').addEventListener('click', () => { body.querySelectorAll('.step input').forEach(i => { i.value = ''; }); body.querySelector('#edStatus').value = 'Auto'; body.querySelector('#edWinner').value = ''; check(); });
    body.querySelector('#edSave').addEventListener('click', () => {
      const r = check(), stv = body.querySelector('#edStatus').value, win = body.querySelector('#edWinner').value;
      if (stv === 'Walkover' && !win) { toast('Pick the winner for a walkover', true); return; }
      const nf = {}; SCORE.forEach(h => { nf[h] = val(h); });
      body.querySelectorAll('[data-f]').forEach(el => { nf[el.dataset.f] = el.value.trim(); });
      nf.Status = stv === 'Walkover' ? 'Walkover' : stv === 'In Progress' && !r.any ? 'In Progress' : r.complete ? 'Completed' : r.any ? 'In Progress' : 'Scheduled';
      nf.Winner = stv === 'Walkover' ? win : r.complete ? String(r.side) : (win || '');
      const changed = {}; Object.keys(nf).forEach(h => { const old = h === 'Date' ? m.date : h === 'Start' ? m.start : U.str(m.row[h]); if (String(nf[h]) !== String(old)) changed[h] = nf[h]; });
      if (!Object.keys(changed).length) { AG.closePanels(); return; }
      const prevFields = edits[m.id] && !edits[m.id].synced ? edits[m.id].fields : {};
      edits[m.id] = { fields: Object.assign({}, prevFields, changed), ts: Date.now(), synced: false }; saveEdits();
      log.unshift({ ts: Date.now(), id: m.id, match: `${m.id} ${name(1)} v ${name(2)}`, fields: changed, device: S.device || '' }); log = log.slice(0, 500); lsSet(LS.log, log);
      AG.closePanels(); AG.rebuild(); toast(online() ? 'Saved · syncing…' : 'Saved on this device');
      if (S.autoCsv) downloadMatches(); flush();
    });
    AG.openPanel('matchDrawer');
  }

  // ------------------------------------------------------------ settings & backup
  function openSettings() {
    const b = document.getElementById('setBody');
    b.innerHTML = `
      <div class="f"><label>Apps Script link (/exec)</label><input id="sUrl" value="${esc(S.scriptUrl)}" placeholder="https://script.google.com/macros/s/…/exec"${DEFAULT_SCRIPT_URL ? ' disabled' : ''}></div>
      <div class="f"><label>Admin password</label><input id="sKey" type="password" value="${esc(S.key)}" autocomplete="off"></div>
      <div class="f"><label>Device / your name (shows in the log)</label><input id="sDev" value="${esc(S.device)}" maxlength="40"></div>
      <label class="msg"><input type="checkbox" id="sCsv"${S.autoCsv ? ' checked' : ''}> Download a CSV backup after every save</label>
      <div class="row2"><button class="btn gold" type="button" id="sSave">Save</button><button class="btn" type="button" id="sTest">Test connection</button></div>
      <div class="msg" id="sMsg"></div>
      <h3 style="margin:8px 0 0;font-size:14px">Backup</h3>
      <div class="row2"><button class="btn" type="button" id="sDlM">Matches (CSV)</button><button class="btn" type="button" id="sDlL">This device's log (CSV)</button></div>
      <div class="msg">${pending().length} unsynced change(s) on this device.</div>
      <div class="grid"><table class="logt"><thead><tr><th>Time</th><th>Match</th><th>Change</th></tr></thead><tbody>${log.slice(0, 30).map(e => `<tr><td>${esc(stamp(e.ts))}</td><td>${esc(e.id)}</td><td>${esc(Object.entries(e.fields).map(([k, v]) => k + '=' + v).join(', '))}</td></tr>`).join('') || '<tr><td colspan="3" class="idle">No changes yet</td></tr>'}</tbody></table></div>`;
    const keep = () => { S.scriptUrl = DEFAULT_SCRIPT_URL || b.querySelector('#sUrl').value.trim(); S.key = b.querySelector('#sKey').value; S.device = b.querySelector('#sDev').value.trim(); S.autoCsv = b.querySelector('#sCsv').checked; lsSet(LS.settings, S); };
    b.querySelector('#sSave').addEventListener('click', () => { keep(); toast('Settings saved'); renderBar(); AG.refresh(); flush(); });
    b.querySelector('#sTest').addEventListener('click', async () => {
      keep(); const msg = b.querySelector('#sMsg'); msg.className = 'msg'; msg.textContent = 'Testing…';
      try {
        const r = await fetch(S.scriptUrl + (S.scriptUrl.includes('?') ? '&' : '?') + 'action=ping&_=' + Date.now()); const j = await r.json(); if (!j.ok) throw new Error(j.error);
        await post({ action: 'ping', key: S.key });
        msg.className = 'msg ok'; msg.textContent = '✓ Sheet reachable: ' + j.name + ' · ✓ password accepted';
      } catch (e) { msg.className = 'msg err'; msg.textContent = '✗ ' + (e.message || e); }
    });
    b.querySelector('#sDlM').addEventListener('click', downloadMatches);
    b.querySelector('#sDlL').addEventListener('click', () => download('ag-device-log', [['Time', 'Match ID', 'Match', 'Change', 'Device']].concat(log.map(e => [stamp(e.ts), e.id, e.match, Object.entries(e.fields).map(([k, v]) => k + '=' + v).join('; '), e.device]))));
    AG.openPanel('setDrawer');
  }
  function download(name, rows) {
    const cell = v => { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    const blob = new Blob(['﻿' + rows.map(r => r.map(cell).join(',')).join('\n')], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = `${name}-${new Date().toLocaleString('sv-SE', { timeZone: AG.CONFIG.timeZone }).replace(/[: ]/g, '-').slice(0, 16)}.csv`;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function downloadMatches() {
    const H = ['Match ID', 'Category', 'Round', 'Date', 'Start', 'Court', 'Team 1', 'Team 2', 'S1 T1', 'S1 T2', 'S2 T1', 'S2 T2', 'TB T1', 'TB T2', 'Status', 'Winner', 'Note'];
    download('ag-matches', [H].concat(AG.APP.matches.map(m => [m.id, m.category, m.round, m.date, m.start, m.court, m.side1.label, m.side2.label,
      ...SCORE.map(h => U.str(m.row[h])), m.status, m.winnerSide || '', m.note])));
  }
})();
