/* =====================================================================
   ASIAN GALA TH — score entry layer for admin.html (loaded after app.js).
   Online:  each save goes to the Google Sheet through the Apps Script web app
            (2_matches) and is logged in 4_score_log.
   Offline: saves stay on this device ("unsynced") and are pushed every 20 s
            once the connection works. CSV backup in Settings.
   ===================================================================== */
(function () {
  const AG = window.AG, U = AG.util, esc = U.esc;
  const LS = { settings: 'ag-th-admin-settings', edits: 'ag-th-admin-edits', log: 'ag-th-admin-log', names: 'ag-th-admin-names' };
  const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

  // Apps Script web app of the live sheet (not secret: writing needs the password).
  const DEFAULT_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbyrBpO0SswG8OfT24B3pkTGqqhvgWiO7SEwVfyfjgVUNHVVBJLObsSAMannDWJpvs3rRw/exec';
  let S = Object.assign({ key: '', device: '', autoCsv: false }, lsGet(LS.settings, {}));
  S.scriptUrl = DEFAULT_SCRIPT_URL;
  let edits = lsGet(LS.edits, {});   // {matchId: {fields, ts, synced, syncedAt}}
  let log = lsGet(LS.log, []);
  let names = lsGet(LS.names, {});   // {teamId: {fields: {'Player 1','Player 2'}, ts, synced}}
  let conn = { state: 'warn', msg: 'Connecting…' }, syncing = false;
  const online = () => !!(S.scriptUrl && S.key);
  const pendingNames = () => Object.keys(names).filter(id => !names[id].synced);
  const pending = () => Object.keys(edits).filter(id => !edits[id].synced).concat(pendingNames());
  const saveNames = () => lsSet(LS.names, names);
  const saveEdits = () => lsSet(LS.edits, edits);
  const stamp = ts => new Date(ts).toLocaleString('en-GB', { timeZone: AG.CONFIG.timeZone, hour12: false });

  // ------------------------------------------------------------ data hooks
  AG.loadRaw = async function () {
    const r = await fetch(S.scriptUrl + '?action=read&_=' + Date.now(), { cache: 'no-store' });
    const j = await r.json(); if (!j.ok) throw new Error(j.error || 'read failed');
    const raw = { __source: 'script' }; Object.keys(AG.TABS).forEach(k => { raw[k] = j.tabs[AG.TABS[k]] || []; });
    Object.keys(edits).forEach(id => { if (edits[id].synced) delete edits[id]; }); saveEdits();
    Object.keys(names).forEach(id => { if (names[id].synced) delete names[id]; }); saveNames();
    setConn('ok', 'Live · Google Sheet'); return raw;
  };
  AG.getOverrides = () => { const o = {}; Object.keys(edits).forEach(id => { o[id] = edits[id].fields; }); return o; };
  AG.getTeamOverrides = () => { const o = {}; Object.keys(names).forEach(id => { o[id] = names[id].fields; }); return o; };
  AG.decorateCard = m => (edits[m.id] && !edits[m.id].synced ? 'has-pending' : '');
  AG.onMatchClick = openEditor;
  AG.afterInit = () => { renderBar(); flush(); setInterval(flush, 20000); if (!S.key) openSettings(); };
  AG.afterRefresh = renderBar;

  // ------------------------------------------------------------ admin bar + sync
  function renderBar() {
    const el = document.getElementById('admBar'); if (!el) return; const p = pending().length;
    const dot = p ? 'warn' : conn.state;
    el.innerHTML = `<b>ADMIN</b><span class="adm-state"><span class="adm-dot ${dot}"></span>${esc((p ? p + ' unsynced · ' : '') + (S.key ? conn.msg : 'Enter the password in Settings'))}</span>${S.device ? `<span>· ${esc(S.device)}</span>` : ''}<span class="spacer"></span>
      <button class="adm-btn" type="button" id="admNames">Players</button><button class="adm-btn" type="button" id="admLogs">Logs</button><button class="adm-btn" type="button" id="admSync">Sync now</button><button class="adm-btn" type="button" id="admSet">Settings &amp; backup</button>`;
    el.querySelector('#admSync').onclick = () => flush(true);
    el.querySelector('#admSet').onclick = openSettings;
    el.querySelector('#admNames').onclick = openNames;
    el.querySelector('#admLogs').onclick = openLogs;
  }
  function setConn(state, msg) { conn = { state, msg }; renderBar(); }
  function toast(msg, err) { const t = document.getElementById('toast'); t.textContent = msg; t.className = 'adm-toast show' + (err ? ' err' : ''); clearTimeout(toast._t); toast._t = setTimeout(() => { t.className = 'adm-toast'; }, 2600); }
  async function post(body) {
    const r = await fetch(S.scriptUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
    const j = await r.json(); if (!j.ok) throw new Error(j.error || 'write failed'); return j;
  }
  async function flush(manual) {
    if (syncing) return; const ids = pending();
    if (!ids.length) { if (manual) { toast('Nothing to sync · refreshing'); AG.refresh(); } renderBar(); return; }
    if (!online()) { if (manual) toast('Enter the password in Settings', true); renderBar(); return; }
    syncing = true; setConn('warn', 'Syncing ' + ids.length + '…'); let ok = 0;
    const nids = pendingNames();
    if (nids.length) {
      try { await post({ action: 'teams', key: S.key, teams: nids.map(id => Object.assign({ id }, names[id].fields)), source: S.device || 'admin.html' });
        nids.forEach(id => { names[id].synced = true; names[id].syncedAt = Date.now(); }); ok += nids.length; saveNames();
      } catch (e) { syncing = false; setConn('err', String(e.message || e)); AG.rebuild(); if (manual) toast('Names not synced: ' + (e.message || e), true); return; }
    }
    for (const id of ids.filter(i => !names[i])) {
      try { await post({ action: 'update', key: S.key, matchId: id, fields: edits[id].fields, source: S.device || 'admin.html' });
        edits[id].synced = true; edits[id].syncedAt = Date.now(); ok++; saveEdits();
      } catch (e) { syncing = false; setConn('err', String(e.message || e)); AG.rebuild(); if (manual) toast('Not synced: ' + (e.message || e), true); return; }
    }
    syncing = false; setConn('ok', 'Synced ' + ok + ' · Live'); if (manual) toast('Synced ' + ok); AG.rebuild();
  }

  // ------------------------------------------------------------ score editor
  const SCORE = ['S1 T1', 'S1 T2', 'S2 T1', 'S2 T2', 'TB T1', 'TB T2'];
  function openEditor(m) {
    const f = {}; SCORE.concat(['Status', 'Winner', 'Team 1 ID', 'Team 2 ID', 'Court', 'Note']).forEach(h => { f[h] = U.str(m.row[h]); });
    f.Date = m.date; f.Start = m.start;
    const st = f.Status === 'Walkover' ? 'Walkover' : (f.Status === 'In Progress' && !m.scored ? 'In Progress' : 'Auto');
    const teams = AG.APP.teams.filter(t => t.category === m.category).sort((a, b) => a.no - b.no);
    const courts = Array.from(new Set(['Court 1', 'Court 2', 'Court 3', 'Court 4', 'Court 5'].concat(AG.APP.matches.map(x => x.court)))).filter(Boolean).sort();
    const days = Array.from(new Set(AG.APP.matches.map(x => x.date))).sort();
    const name = k => { const s = k === 1 ? m.side1 : m.side2; return s.team ? s.team.name : s.label; };
    document.getElementById('mdMatchTitle').textContent = AG.stageLabel(m);
    document.getElementById('mdNum').textContent = m.id;
    const sp = document.getElementById('mdStatus'); sp.textContent = m.status; sp.className = 'status-pill ' + m.status.replace(/\s+/g, '');
    document.getElementById('mdTime').textContent = `${U.dayLabel(m.date)} · ${m.start} · ${m.court} · ${AG.FORMAT.label}`;
    const stepper = h => `<span class="adm-stepper" data-h="${h}"><button type="button" data-d="-1" aria-label="minus">−</button><input inputmode="numeric" value="${esc(f[h])}" aria-label="${h}"><button type="button" data-d="1" aria-label="plus">+</button></span>`;
    const setBox = (title, a, b, cls) => `<div class="adm-set ${cls || ''}"><div class="adm-set-title">${title}</div>
      <div class="adm-score-row"><span class="who" title="${esc(name(1))}">${esc(name(1))}</span>${stepper(a)}</div>
      <div class="adm-score-row"><span class="who" title="${esc(name(2))}">${esc(name(2))}</span>${stepper(b)}</div></div>`;
    const teamSel = k => { const src = k === 1 ? m.src1 : m.src2, cur = f[`Team ${k} ID`];
      return `<div class="adm-field"><label>Team ${k}</label><select data-f="Team ${k} ID">${src ? `<option value="">Auto · ${esc(src)}</option>` : ''}${teams.map(t => `<option value="${esc(t.id)}"${cur === t.id ? ' selected' : ''}>${t.no}. ${esc(t.name)}</option>`).join('')}</select></div>`; };
    const body = document.getElementById('mdBody');
    body.innerHTML = `<div class="adm-form">
      ${setBox('Set 1 · to 6', 'S1 T1', 'S1 T2')}${setBox('Set 2 · to 6', 'S2 T1', 'S2 T2')}${setBox('Tie-break to 7 · only at one set all', 'TB T1', 'TB T2', 'adm-tbset')}
      <div class="adm-preview" id="edMsg"></div>
      <div class="adm-row2">
        <div class="adm-field"><label>Status</label><select id="edStatus"><option value="Auto">Auto (from the score)</option><option value="In Progress">On court, no score yet</option><option value="Walkover">Walkover / retired</option></select></div>
        <div class="adm-field"><label>Winner (WO / retired)</label><select id="edWinner"><option value="">—</option><option value="1">Team 1</option><option value="2">Team 2</option></select></div>
      </div>
      <div class="adm-row2">
        <div class="adm-field"><label>Court</label><select data-f="Court">${courts.map(c => `<option${c === f.Court ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
        <div class="adm-field"><label>Start</label><input type="time" data-f="Start" value="${esc(f.Start)}" step="300"></div>
      </div>
      <div class="adm-field"><label>Day</label><select data-f="Date">${days.map(d => `<option value="${d}"${d === f.Date ? ' selected' : ''}>${U.dayLabel(d)}</option>`).join('')}</select></div>
      ${teamSel(1)}${teamSel(2)}
      <div class="adm-field"><label>Note</label><input type="text" data-f="Note" value="${esc(f.Note)}" maxlength="200"></div>
      ${edits[m.id] && !edits[m.id].synced ? '<div class="adm-hint" style="color:var(--walkover)">This match has an unsynced change on this device.</div>' : ''}
      <div class="adm-actions"><button class="adm-btn primary" type="button" id="edSave">Save result</button><button class="adm-btn" type="button" id="edClear">Clear score</button><button class="adm-btn" type="button" id="edCancel">Cancel</button></div>
    </div>`;
    body.querySelector('#edStatus').value = st; body.querySelector('#edWinner').value = f.Winner === '1' || f.Winner === '2' ? f.Winner : '';
    const val = h => body.querySelector(`.adm-stepper[data-h="${h}"] input`).value.trim();
    function check() {
      const t = { sets: [{ a: U.num(val('S1 T1')), b: U.num(val('S1 T2')) }, { a: U.num(val('S2 T1')), b: U.num(val('S2 T2')) }], tb: { a: U.num(val('TB T1')), b: U.num(val('TB T2')) } };
      const r = AG.scoreResult(t);
      body.querySelector('.adm-tbset').classList.toggle('adm-off', !r.needTb && t.tb.a == null && t.tb.b == null);
      const msg = body.querySelector('#edMsg'); msg.className = 'adm-preview' + (r.complete ? ' ok' : '');
      msg.textContent = r.complete ? `Complete → ▸ ${name(r.side)}` : r.any ? (r.needTb ? 'One set all: enter the tie-break to 7' : 'Not complete yet → shows as On court') : 'No score yet';
      return r;
    }
    body.querySelectorAll('.adm-stepper').forEach(s => {
      const inp = s.querySelector('input'), max = s.dataset.h.startsWith('TB') ? 40 : 7;
      s.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { const v = (U.num(inp.value) ?? -1) + +b.dataset.d; inp.value = v < 0 ? '' : Math.min(v, max); check(); }));
      inp.addEventListener('input', () => { inp.value = inp.value.replace(/\D/g, '').slice(0, 2); check(); });
    });
    check();
    body.querySelector('#edCancel').onclick = () => AG.closePanel('matchDrawer');
    body.querySelector('#edClear').onclick = () => { body.querySelectorAll('.adm-stepper input').forEach(i => { i.value = ''; }); body.querySelector('#edStatus').value = 'Auto'; body.querySelector('#edWinner').value = ''; check(); };
    body.querySelector('#edSave').onclick = () => {
      const r = check(), stv = body.querySelector('#edStatus').value, win = body.querySelector('#edWinner').value;
      if (stv === 'Walkover' && !win) { toast('Pick the winner for a walkover', true); return; }
      const nf = {}; SCORE.forEach(h => { nf[h] = val(h); });
      body.querySelectorAll('[data-f]').forEach(el => { nf[el.dataset.f] = el.value.trim(); });
      nf.Status = stv === 'Walkover' ? 'Walkover' : stv === 'In Progress' && !r.any ? 'In Progress' : r.complete ? 'Completed' : r.any ? 'In Progress' : 'Scheduled';
      nf.Winner = stv === 'Walkover' ? win : r.complete ? String(r.side) : (win || '');
      const changed = {}; Object.keys(nf).forEach(h => { const old = h === 'Date' ? m.date : h === 'Start' ? m.start : U.str(m.row[h]); if (String(nf[h]) !== String(old)) changed[h] = nf[h]; });
      if (!Object.keys(changed).length) { AG.closePanel('matchDrawer'); return; }
      const prev = edits[m.id] && !edits[m.id].synced ? edits[m.id].fields : {};
      edits[m.id] = { fields: Object.assign({}, prev, changed), ts: Date.now(), synced: false }; saveEdits();
      log.unshift({ ts: Date.now(), id: m.id, match: `${m.id} ${name(1)} v ${name(2)}`, fields: changed, device: S.device || '' }); log = log.slice(0, 500); lsSet(LS.log, log);
      AG.closePanel('matchDrawer'); AG.rebuild(); renderBar(); toast(online() ? 'Saved · syncing…' : 'Saved on this device');
      if (S.autoCsv) downloadMatches(); flush();
    };
    AG.openPanel('matchDrawer');
  }

  // ------------------------------------------------------------ player names
  function openNames() {
    const b = document.getElementById('namesBody');
    const cats = ['Men', 'Women'];
    const row = t => { const pend = names[t.id] && !names[t.id].synced;
      return `<tr data-id="${esc(t.id)}"${pend ? ' class="pend"' : ''}><td class="nm-no">${t.no}</td>
        <td><input type="text" data-p="Player 1" value="${esc(t.p1)}" data-old="${esc(t.p1)}" maxlength="60" autocomplete="off"></td>
        <td><input type="text" data-p="Player 2" value="${esc(t.p2)}" data-old="${esc(t.p2)}" maxlength="60" autocomplete="off"></td></tr>`; };
    b.innerHTML = `<div class="adm-form">
      <div class="adm-hint">Change a name and press Save. It changes at once in the schedule, draw, teams and results (Google Sheet 1_teams). Pairs and results stay as they are.</div>
      ${cats.map(c => { const ts = AG.APP.teams.filter(t => t.category === c).sort((a, z) => a.no - z.no);
        return `<div class="adm-set nm-cat ${c}"><div class="adm-set-title">${c} · ${ts.length} pairs</div>
          <table class="nm-table"><thead><tr><th>#</th><th>Player 1</th><th>Player 2</th></tr></thead><tbody>${ts.map(row).join('')}</tbody></table></div>`; }).join('')}
      <div class="adm-preview" id="nmMsg"></div>
      <div class="adm-actions"><button class="adm-btn primary" type="button" id="nmSave">Save names</button><button class="adm-btn" type="button" id="nmCancel">Cancel</button></div>
    </div>`;
    const msg = b.querySelector('#nmMsg');
    const changedRows = () => Array.from(b.querySelectorAll('tr[data-id]')).filter(tr => Array.from(tr.querySelectorAll('input')).some(i => i.value.replace(/\s+/g, ' ').trim() !== i.dataset.old));
    const upd = () => { b.querySelectorAll('input[data-p]').forEach(i => i.classList.toggle('nm-ch', i.value.replace(/\s+/g, ' ').trim() !== i.dataset.old)); const n = changedRows().length; msg.className = 'adm-preview'; msg.textContent = n ? n + ' pair(s) changed · not saved yet' : ''; };
    b.querySelectorAll('input[data-p]').forEach(i => i.addEventListener('input', upd));
    b.querySelector('#nmCancel').onclick = () => AG.closePanel('namesDrawer');
    b.querySelector('#nmSave').onclick = () => {
      const rows = changedRows(); if (!rows.length) { AG.closePanel('namesDrawer'); return; }
      for (const tr of rows) if (!tr.querySelector('input[data-p="Player 1"]').value.trim()) { toast('Player 1 cannot be empty', true); return; }
      rows.forEach(tr => {
        const id = tr.dataset.id, f = {};
        tr.querySelectorAll('input[data-p]').forEach(i => { f[i.dataset.p] = i.value.replace(/\s+/g, ' ').trim(); });
        names[id] = { fields: f, ts: Date.now(), synced: false };
        log.unshift({ ts: Date.now(), id, match: 'Player names', fields: f, device: S.device || '' });
      });
      log = log.slice(0, 500); lsSet(LS.log, log); saveNames();
      AG.closePanel('namesDrawer'); AG.rebuild(); renderBar(); toast(online() ? 'Names saved · syncing…' : 'Names saved on this device'); flush();
    };
    AG.openPanel('namesDrawer');
  }

  // ------------------------------------------------------------ logs (sheet 4_score_log)
  let logRows = [], logQ = '', logWho = '';
  async function openLogs() {
    const b = document.getElementById('logsBody');
    b.innerHTML = '<div class="adm-hint">Loading the log…</div>'; AG.openPanel('logsDrawer');
    try {
      const r = await fetch(AG.gvizUrl('4_score_log'), { cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status);
      const rows = U.parseCSV(await r.text()); const head = (rows.shift() || []).map(U.str);
      const col = h => head.indexOf(h);
      logRows = rows.filter(x => x.some(c => U.str(c))).map(x => ({ t: U.str(x[col('Time (BKK)')]), id: U.str(x[col('Match ID')]), what: U.str(x[col('Match')]), now: U.str(x[col('Result now')]), before: U.str(x[col('Before')]), who: U.str(x[col('Who')]) })).reverse();
      renderLogs();
    } catch (e) { b.innerHTML = `<div class="adm-hint" style="color:var(--walkover)">Could not load the log: ${esc(e.message || e)}</div><div class="adm-actions"><button class="adm-btn" type="button" id="lgRetry">Try again</button></div>`; b.querySelector('#lgRetry').onclick = openLogs; }
  }
  function renderLogs() {
    const b = document.getElementById('logsBody');
    const whos = Array.from(new Set(logRows.map(r => r.who).filter(Boolean))).sort();
    const pend = pending();
    b.innerHTML = `<div class="adm-form">
      <div class="lg-tools"><input type="text" id="lgQ" class="lg-q" placeholder="Search: match, player, M01, W12…" value="${esc(logQ)}" autocomplete="off">
        <select id="lgWho" class="lg-who"><option value="">Everyone</option>${whos.map(w => `<option${w === logWho ? ' selected' : ''}>${esc(w)}</option>`).join('')}</select>
        <button class="adm-btn" type="button" id="lgRef">Refresh</button></div>
      ${pend.length ? `<div class="adm-hint" style="color:#ffb366">${pend.length} change(s) on this device are not in the log yet (unsynced): ${esc(pend.join(', '))}</div>` : ''}
      <div class="adm-hint" id="lgCount"></div>
      <div class="lg-list" id="lgList"></div>
    </div>`;
    const draw = () => {
      const q = logQ.toLowerCase();
      const list = logRows.filter(r => (!logWho || r.who === logWho) && (!q || [r.t, r.id, r.what, r.now, r.before, r.who].join(' ').toLowerCase().includes(q)));
      b.querySelector('#lgCount').textContent = `${list.length} of ${logRows.length} entries · newest first · Google Sheet 4_score_log`;
      b.querySelector('#lgList').innerHTML = list.slice(0, 300).map(r => `<div class="lg-item${r.what === 'Player names' ? ' nm' : ''}">
        <div class="lg-top"><span class="lg-time">${esc(r.t)}</span><span class="lg-id">${esc(r.id)}</span><span class="lg-who-tag">${esc(r.who || '—')}</span></div>
        <div class="lg-what">${esc(r.what)}</div>
        <div class="lg-now">→ ${esc(r.now)}</div>${r.before ? `<div class="lg-before">was: ${esc(r.before)}</div>` : ''}</div>`).join('') || '<div class="adm-hint">Nothing found</div>';
    };
    b.querySelector('#lgQ').addEventListener('input', e => { logQ = e.target.value; draw(); });
    b.querySelector('#lgWho').onchange = e => { logWho = e.target.value; draw(); };
    b.querySelector('#lgRef').onclick = openLogs;
    draw();
  }

  // ------------------------------------------------------------ settings & backup
  function openSettings() {
    const b = document.getElementById('setBody');
    b.innerHTML = `<div class="adm-form">
      <div class="adm-field"><label>Admin password</label><input type="password" id="sKey" value="${esc(S.key)}" autocomplete="off"></div>
      <div class="adm-field"><label>Your name / device (shows in the log)</label><input type="text" id="sDev" value="${esc(S.device)}" maxlength="40"></div>
      <label class="adm-hint"><input type="checkbox" id="sCsv"${S.autoCsv ? ' checked' : ''}> Download a CSV backup after every save</label>
      <div class="adm-actions"><button class="adm-btn primary" type="button" id="sSave">Save</button><button class="adm-btn" type="button" id="sTest">Test connection</button></div>
      <div class="adm-preview" id="sMsg"></div>
      <div class="adm-set-title">Backup</div>
      <div class="adm-actions"><button class="adm-btn" type="button" id="sDlM">Matches (CSV)</button><button class="adm-btn" type="button" id="sDlL">This device's log (CSV)</button></div>
      <div class="adm-hint">${pending().length} unsynced change(s) on this device.</div>
      <div class="adm-log"><table>${log.slice(0, 40).map(e => `<tr><td>${esc(stamp(e.ts))}</td><td>${esc(e.id)}</td><td>${esc(Object.entries(e.fields).map(([k, v]) => k + '=' + v).join(', '))}</td></tr>`).join('') || '<tr><td>No changes yet</td></tr>'}</table></div>
    </div>`;
    const keep = () => { S.key = b.querySelector('#sKey').value; S.device = b.querySelector('#sDev').value.trim(); S.autoCsv = b.querySelector('#sCsv').checked; lsSet(LS.settings, { key: S.key, device: S.device, autoCsv: S.autoCsv }); };
    b.querySelector('#sSave').onclick = () => { keep(); toast('Settings saved'); renderBar(); AG.closePanel('setDrawer'); AG.refresh(); flush(); };
    b.querySelector('#sTest').onclick = async () => {
      keep(); const msg = b.querySelector('#sMsg'); msg.className = 'adm-preview'; msg.textContent = 'Testing…';
      try {
        const j = await (await fetch(S.scriptUrl + '?action=ping&_=' + Date.now())).json(); if (!j.ok) throw new Error(j.error);
        await post({ action: 'ping', key: S.key });
        msg.className = 'adm-preview ok'; msg.textContent = '✓ Sheet reachable: ' + j.name + '   ✓ Password accepted';
      } catch (e) { msg.className = 'adm-preview'; msg.style.color = 'var(--walkover)'; msg.textContent = '✗ ' + (e.message || e); }
    };
    b.querySelector('#sDlM').onclick = downloadMatches;
    b.querySelector('#sDlL').onclick = () => download('ag-device-log', [['Time', 'Match ID', 'Match', 'Change', 'Device']].concat(log.map(e => [stamp(e.ts), e.id, e.match, Object.entries(e.fields).map(([k, v]) => k + '=' + v).join('; '), e.device])));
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
    const H = ['Match ID', 'Category', 'Round', 'Date', 'Start', 'Court', 'Team 1', 'Team 2'].concat(SCORE, ['Status', 'Winner', 'Note']);
    download('ag-matches', [H].concat(AG.APP.matches.map(m => [m.id, m.category, m.round, m.date, m.start, m.court, m.side1.label, m.side2.label].concat(SCORE.map(h => U.str(m.row[h])), [m.status, m.winnerSide || '', m.note]))));
  }
})();
