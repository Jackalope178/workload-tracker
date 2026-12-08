// Wording and duplicate-control cleanup (Dec 2026 usability review).
// Invariants:
//   1. Hours words: logged + planned against capacity is "booked", capacity
//      minus booked is "free" — on the header, Capacity and the Timesheet
//      month view alike. The Timesheet pay-period / whole-month bar shows
//      capacity minus LOGGED ONLY and says "not yet logged" (never "left",
//      never "free"). Allocation minus booked is "budget left". No screen
//      says "committed", "Xh left" or "LEFT" for hours any more.
//   2. One name per setup screen: "Project codes" (header button + dialog),
//      "People" (dialog + every button that opens it), "Sub-codes".
//   3. Every add-task door opens the same full form, pre-filled with the
//      project / sub-code it was opened from, under the label "+ Add Task".
//   4. One completion control per ☰ List row; the bulk-select square says
//      it does not complete anything.
//   5. No icon-only control without a title AND an aria-label, on any tab.
//   6. No user-facing text names a storage key (wt_…); no tip only explains
//      what was retired; the Steps label is one line; month-year reads
//      "Dec ’26", never "Dec 26".
//   7. Search / filter boxes show a focus ring; Capacity has no sideways
//      scroll at phone width; parked week stubs share the open sections' case.
const path = require('path');
const { chromium } = require('playwright-core');
const { step, done } = require('./_lib');

const APP = 'file://' + path.resolve(__dirname, '..', '..', '..', '..', 'index.html');
const NOW = '2026-12-08T12:00:00-05:00';   // Tue, ET
const T = (id, name, extra) => Object.assign({ id, name, project: 'pa', subCode: 'sc1', priority: 'med', due: '', est: 1, category: '', notes: '', completed: false, timer: 0, timerStart: null }, extra || {});

// Dec 2026 has 23 weekdays → 184h capacity at 8h/day; Dec 1–15 has 11 → 88h.
// Logged 3h (Dec 2) + planned 5h (Dec 10) → booked 8h = 4%, free 176h,
// not yet logged 181h (month) / 85h (Dec 1–15). Budget pa·sc1 Dec = 20h → 12h budget left.
const SEED = {
  wt_onboarded: '1', wt_ts_capacity: 8, wt_active_tab: 'tasks',
  wt_persons: ['Josh'],
  wt_projects_meta: { pa: { label: 'Prog A', color: '#4a7', billingCode: 'T-1', tags: [], subCodes: [{ id: 'sc1', code: '1', label: 'Design' }] } },
  wt_tasks: [T('_t1', 'Draft memo', { due: '2026-12-10', est: 5 }), T('_far', 'Far-off report', { due: '2027-01-20', est: 2 })],
  wt_team: [{ id: '_d1', name: 'Survey deliverable', owner: 'Josh', owners: ['Josh'], project: 'pa', subCode: 'sc1', due: '2026-12-11', status: 'in-progress', est: 0 }],
  wt_completed: [{ id: '_c1', name: 'Kickoff', project: 'pa', subCode: 'sc1', dateCompleted: '2026-12-02', estHours: 3, actualHours: 3, category: '' }],
  wt_allocations: { 'pa|sc1|2026-12': 20 },
  wt_bigprojs: []
};

const ICON_SWEEP = () => {
  const out = [];
  const vis = el => { const r = el.getBoundingClientRect(); if (!r.width || !r.height) return false; const cs = getComputedStyle(el); return cs.visibility !== 'hidden' && cs.display !== 'none'; };
  document.querySelectorAll('button, [onclick], [role=button], label.btn').forEach(el => {
    if (!vis(el) || el.closest('.modal-overlay:not(.open)')) return;
    const txt = (el.innerText || '').trim();
    if (/[A-Za-z0-9]{2,}/.test(txt)) return;                                  // has a word: not icon-only
    if (/^event\.stopPropagation\(\);?$/.test((el.getAttribute('onclick') || '').trim())) return;   // a click-guard wrapper
    if (el.querySelector('button, [onclick], input, select, textarea') && !txt) return;
    if (el.getAttribute('title') && el.getAttribute('aria-label')) return;
    out.push(`${el.tagName}.${String(el.className).split(' ')[0]} [${txt}] ${(el.getAttribute('onclick') || '').slice(0, 50)}`);
  });
  return out;
};

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.WT_CHROME, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: 'America/New_York' });
  const page = await ctx.newPage();
  page.on('pageerror', e => step('no page error', false, e.message));
  page.on('dialog', d => d.accept());
  await page.clock.install({ time: new Date(NOW) });
  await page.addInitScript(s => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); }, SEED);
  await page.goto(APP, { waitUntil: 'domcontentloaded' });
  await page.clock.runFor(2500);
  const tab = async t => { await page.evaluate(t => _switchTab(document.querySelector(`.tab[data-tab="${t}"]`)), t); await page.clock.runFor(200); };

  // ── 1. Hours words, checked against the numbers ──────────────────────────
  let r = await page.evaluate(() => document.getElementById('headerMeta').textContent);
  step('header: booked 8h of 184h → "booked: Dec 4%"', /booked: Dec 4%/.test(r), r);

  await tab('capacity');
  r = await page.evaluate(() => {
    const row = document.querySelector('.cap-month-row[data-ym="2026-12"]');
    const panel = document.getElementById('panel-capacity').innerText;
    return { row: row ? row.textContent.replace(/\s+/g, ' ') : '', summary: (document.querySelector('.cap-summary-window') || {}).parentElement?.textContent.replace(/\s+/g, ' ') || '', committed: /committed/i.test(panel) };
  });
  step('Capacity Dec: 3h logged + 5h planned of 184h → "176.0h free"', /3\.0h logged \+ 5\.0h planned \/ 184h · 176\.0h free/.test(r.row), r.row);
  step('Capacity summary calls logged + planned "booked", never "committed"', /booked ·/.test(r.summary) && !r.committed, r);

  await tab('timesheet');
  r = await page.evaluate(() => {
    const bar = document.getElementById('tsCapacityBar').textContent.replace(/\s+/g, ' ');
    const periods = [...document.querySelectorAll('#panel-timesheet .ts-week-row')].map(e => e.textContent.replace(/\s+/g, ' '));
    setTsView('month');
    const dec = [...document.querySelectorAll('.ts-month-row')].find(e => /Dec 2026/.test(e.textContent));
    const out = { bar, periods, month: dec ? dec.textContent.replace(/\s+/g, ' ') : '', panel: document.getElementById('panel-timesheet').innerText };
    setTsView('period');
    return out;
  });
  step('Timesheet whole-month bar: 184h − 3h logged → "181.0H NOT YET LOGGED" (not "LEFT", not "free")',
    /181\.0H NOT YET LOGGED/.test(r.bar) && !/LEFT|free/i.test(r.bar), r.bar);
  step('Timesheet Dec 1–15: 88h − 3h logged → "85.0H NOT YET LOGGED"', r.periods.some(p => /Dec 1–15/.test(p) && /85\.0H NOT YET LOGGED/.test(p)), r.periods);
  step('Timesheet month view: the same 176.0h as Capacity, with the same word "free"', /176\.0h free/.test(r.month) && !/left/i.test(r.month), r.month);

  // Budget lens: allocation minus booked is "budget left" (☰ List meter, Reconcile).
  await tab('projects');
  await page.evaluate(() => { selectProjCode('pa'); _setProjView('list'); });
  await page.clock.runFor(200);
  r = await page.evaluate(() => document.getElementById('panel-projects').innerText.replace(/\s+/g, ' '));
  step('☰ List meter: 20h budget − 8h booked → "12.0h budget left"; never plain "left" or "free"', /12\.0h budget left/.test(r) && !/\d h left|\dh left|\dh free/.test(r.replace(/budget left/g, '')), r.match(/[\d.]+h budget left/));
  step('month-year in the meter reads "Dec ’26" (not "Dec 26", which reads like a date)', /Dec ’26/.test(r) && !/Dec 26\b/.test(r), r.match(/Dec .26/g));
  await tab('allocations');
  r = await page.evaluate(() => { document.getElementById('allocViewMode').value = 'reconcile'; renderAllocations(); const t = document.getElementById('panel-allocations').innerText; document.getElementById('allocViewMode').value = 'detail'; renderAllocations(); return t.replace(/\s+/g, ' '); });
  step('Reconcile: "8.0h booked … of 20h budgeted" and "12.0h budget left"', /8\.0h booked/.test(r) && /12\.0h budget left/.test(r) && !/committed/i.test(r), r.slice(0, 200));

  // No tab uses the retired words for hours.
  const retired = [];
  for (const t of ['tasks', 'projects', 'team', 'timesheet', 'capacity', 'allocations']) {
    await tab(t);
    const txt = await page.evaluate(() => document.querySelector('.panel.active').innerText + ' ' + document.getElementById('headerMeta').textContent);
    if (/committed/i.test(txt) || /\dH LEFT|\dh left|\dh open\b/.test(txt)) retired.push(t);
  }
  step('no tab says "committed", "Xh left" or "Xh open" for hours', !retired.length, retired);

  // ── 2. One name per setup screen ────────────────────────────────────────
  r = await page.evaluate(() => {
    const hdr = [...document.querySelectorAll('.header-btn')].find(b => /openManageProjectsModal/.test(b.getAttribute('onclick')));
    openManageProjectsModal(); const pTitle = document.querySelector('#manageProjectsModal .modal-title').textContent; closeManageProjectsModal();
    _switchTab(document.querySelector('.tab[data-tab="team"]'));
    const teamBtn = [...document.querySelectorAll('#panel-team button')].find(b => /openManagePersonsModal/.test(b.getAttribute('onclick') || ''));
    teamBtn.click();
    const ppl = { open: document.getElementById('managePersonsModal').classList.contains('open'), title: document.querySelector('#managePersonsModal .modal-title').textContent };
    closeManagePersonsModal();
    _switchTab(document.querySelector('.tab[data-tab="projects"]')); _setProjView('list');
    const openers = [...document.querySelectorAll('button, a')].filter(b => /openManagePersonsModal/.test(b.getAttribute('onclick') || '')).map(b => b.textContent.trim());
    const sc = [...document.querySelectorAll('#panel-projects button')].find(b => /openScManager/.test(b.getAttribute('onclick') || ''));
    sc.click(); const scTitle = document.getElementById('scManagerTitle').textContent;
    document.getElementById('scManagerModal')?.classList.remove('open');
    const body = document.body.innerText + ' ' + JSON.stringify(_TAB_TIPS) + ' ' + JSON.stringify(INFO_COPY);
    return { hdr: hdr.textContent.trim(), pTitle, teamBtn: teamBtn.textContent.trim(), ppl, openers, scBtn: sc.textContent.trim(), scTitle,
      old: ['Manage Persons', 'Add Team Member', 'Sub-Codes', 'Manage Projects', 'Manage Project Codes', 'Manage Sub'].filter(w => body.includes(w)) };
  });
  step('header door and dialog are both "Project codes"', /^⬡ Project codes$/.test(r.hdr) && r.pTitle === 'Project codes', r);
  step('the people dialog is "People" and every button that opens it says "People"',
    r.ppl.open && r.ppl.title === 'People' && /People$/.test(r.teamBtn) && r.openers.length && r.openers.every(t => /People/.test(t)), r);
  step('sub-codes are "Sub-codes" (button and dialog)', /Sub-codes$/.test(r.scBtn) && /^Sub-codes — /.test(r.scTitle), r);
  step('no old setup names anywhere on screen or in help', !r.old.length, r.old);

  // ── 3. Every add-task door opens the full form, pre-filled ──────────────
  r = await page.evaluate(() => {
    const out = {};
    const read = () => { const o = { open: document.getElementById('editTaskModal').classList.contains('open'), title: document.getElementById('editTaskModalTitle').textContent, proj: document.getElementById('editProject').value, sc: document.getElementById('editSubCode').value }; closeEditModal(); return o; };
    const foot = [...document.querySelectorAll('#panel-projects .subcode-inline-add')];
    out.footers = foot.map(f => ({ controls: f.querySelectorAll('button, input').length, label: f.textContent.trim() }));
    foot[0].querySelector('button').click(); out.list = read();
    const top = [...document.querySelectorAll('#panel-projects button')].find(b => b.textContent.trim() === '+ Add Task' && !b.closest('.subcode-inline-add'));
    top.click(); out.top = read();
    _setProjView('timeline');
    const tl = [...document.querySelectorAll('#panel-projects .tl-sc .tl-add')][0];
    out.tlTitle = tl.getAttribute('title'); out.tlAria = tl.getAttribute('aria-label');
    tl.click(); out.tl = read();
    _switchTab(document.querySelector('.tab[data-tab="tasks"]'));
    const mt = [...document.querySelectorAll('#panel-tasks button')].find(b => b.textContent.trim() === '+ Add Task');
    mt.click(); out.mytasks = read();
    out.detailOrQuick = /\+ Detail|Quick add/.test(document.body.innerText);
    return out;
  });
  step('☰ List: each sub-code has ONE add door, labelled "+ Add Task" (no "+ Detail" + quick-add pair)',
    r.footers.length && r.footers.every(f => f.controls === 1 && f.label === '+ Add Task') && !r.detailOrQuick, r.footers);
  step('☰ List "+ Add Task" opens the full form pre-filled with its project and sub-code', r.list.open && r.list.title === 'Add Task' && r.list.proj === 'pa' && r.list.sc === 'sc1', r.list);
  step('the program "+ Add Task" opens the same form with the project', r.top.open && r.top.title === 'Add Task' && r.top.proj === 'pa', r.top);
  step('Timeline ＋ is named "+ Add Task" and opens the same form pre-filled', /^\+ Add Task/.test(r.tlTitle) && r.tlAria === 'Add Task' && r.tl.open && r.tl.proj === 'pa' && r.tl.sc === 'sc1', r);
  step('My Tasks "+ Add Task" opens the same form', r.mytasks.open && r.mytasks.title === 'Add Task', r.mytasks);

  // ── 4. One completion control per ☰ List row ────────────────────────────
  await tab('projects');
  await page.evaluate(() => _setProjView('list'));
  r = await page.evaluate(() => {
    const COMPLETE = /open(Block|Session|Subtask)?CompletionModal|_stepSetDone|completeTeam|setTeamStatus/;
    return [...document.querySelectorAll('#panel-projects .proj-item-row')].map(row => {
      const n = [...row.querySelectorAll('[onclick]')].filter(e => COMPLETE.test(e.getAttribute('onclick'))).length;
      const sel = row.querySelector('.bulk-select-check');
      return { n, selRole: sel && sel.getAttribute('role'), selTitle: sel && sel.getAttribute('title'), doneTitle: (row.querySelector('.session-check') || {}).title || '' };
    });
  });
  step('every ☰ List row has at most one completion control', r.length && r.every(x => x.n <= 1), r);
  step('the grey square is a select box that says it does not complete; the circle says "Mark done"',
    r.filter(x => x.selRole).every(x => x.selRole === 'checkbox' && /does not complete/.test(x.selTitle)) && r.some(x => /^Mark (step )?done/.test(x.doneTitle)), r);

  // ── 5. Icon-only controls carry a title and an aria-label, every tab ────
  const bad = {};
  const sweep = async name => { await page.clock.runFor(100); const o = await page.evaluate(ICON_SWEEP); if (o.length) bad[name] = o; };
  for (const t of ['tasks', 'projects', 'team', 'timesheet', 'capacity', 'allocations']) {
    await tab(t); await sweep(t);
    if (t === 'projects') for (const v of ['dash', 'list', 'timeline', 'boards']) { await page.evaluate(v => _setProjView(v), v); await sweep('projects-' + v); }
    if (t === 'team') for (const v of ['list', 'person', 'board']) { await page.evaluate(v => setTeamView(v), v); await sweep('team-' + v); }
    if (t === 'tasks') { await page.evaluate(() => toggleTaskView()); await sweep('tasks-week'); await page.evaluate(() => toggleTaskView()); }
    if (t === 'timesheet') { await page.evaluate(() => setTsView('month')); await sweep('ts-month'); await page.evaluate(() => setTsView('period')); }
  }
  await page.evaluate(() => { _switchTab(document.querySelector('.tab[data-tab="tasks"]')); openEditModal('_t1'); });
  await sweep('task-form');
  r = await page.evaluate(() => {
    const lab = document.querySelector('label[for="editStepNew"]');
    const lh = parseFloat(getComputedStyle(lab).lineHeight) || 16;
    return { h: lab.getBoundingClientRect().height, lh, text: lab.textContent.trim() };
  });
  await page.evaluate(() => closeEditModal());
  step('no icon-only control without both a title and an aria-label (all tabs, views and the task form)', !Object.keys(bad).length, bad);
  r.team = await page.evaluate(() => { _switchTab(document.querySelector('.tab[data-tab="team"]')); const b = document.getElementById('teamHideTasksBtn'); return { text: b.textContent, aria: b.getAttribute('aria-label'), title: b.title }; });
  step('the Team "◼ task" toggle now says what it does: "Delegated tasks"', /Delegated tasks/.test(r.team.text) && r.team.aria && r.team.title, r.team);

  // ── 6. Plain help text ─────────────────────────────────────────────────
  step('the task form\'s Steps label fits on one line', r.h <= r.lh * 1.6, r);
  const leaks = [];
  for (const t of ['tasks', 'projects', 'team', 'timesheet', 'capacity', 'allocations']) {
    await tab(t);
    const o = await page.evaluate(() => {
      const found = [];
      if (/wt_/.test(document.querySelector('.panel.active').innerText)) found.push('panel');
      toggleHelpPanel(); if (/wt_/.test(document.getElementById('helpPanel').innerText)) found.push('help'); closeHelpPanel();
      document.querySelectorAll('.panel.active .info-i').forEach(i => { i.click(); const p = document.getElementById('infoPopover'); if (/wt_/.test(p.innerText)) found.push('info:' + i.title.slice(0, 20)); closeInfoPopover(); });
      return found;
    });
    if (o.length) leaks.push(t + ':' + o.join(','));
  }
  r = await page.evaluate(() => {
    const tour = document.getElementById('welcomeOverlay').textContent;
    const info = Object.values(INFO_COPY).map(c => c.title + ' ' + c.body).join(' ');
    const tips = Object.values(_TAB_TIPS).flatMap(t => t.tips).join(' ');
    return { tour: /wt_/.test(tour), info: /wt_/.test(info), tipsRetired: /is retired|were retired|Waiting On field/.test(tips), infoRetired: /were retired/.test(info) };
  });
  step('no user-facing text names a storage key (tabs, help panel, every ⓘ popover, tour, all help copy)', !leaks.length && !r.tour && !r.info, { leaks, r });
  step('no tip only explains what was retired', !r.tipsRetired && !r.infoRetired, r);

  // ── 7. Small polish ────────────────────────────────────────────────────
  r = await page.evaluate(() => {
    _switchTab(document.querySelector('.tab[data-tab="tasks"]'));
    const s = document.getElementById('taskSearch'); s.focus();
    const a = getComputedStyle(s).outlineStyle;
    const f = document.getElementById('filterPriority'); f.focus();
    const b = getComputedStyle(f).outlineStyle;
    s.blur(); f.blur();
    return { search: a, filter: b };
  });
  step('search and filter boxes show a focus ring', r.search !== 'none' && r.filter !== 'none', r);
  await page.setViewportSize({ width: 390, height: 844 });
  await tab('capacity');
  r = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  step('Capacity: no sideways scroll at 390px', r <= 0, r);
  await page.setViewportSize({ width: 1440, height: 1000 });
  r = await page.evaluate(() => {
    _switchTab(document.querySelector('.tab[data-tab="tasks"]'));
    const stub = document.querySelector('#taskList .focus-stub .focus-stub-label');
    const hdr = document.querySelector('#taskList .task-group-header');
    const tt = el => el ? getComputedStyle(el).textTransform : null;
    return { stub: tt(stub), hdr: tt(hdr), hdrInner: hdr ? [...hdr.querySelectorAll('*')].map(tt).filter(x => x === 'uppercase').length : 0 };
  });
  step('parked week stubs use the same capitals as the open section headers beside them', r.stub === 'uppercase' && r.hdrInner > 0, r);

  await done(browser);
})();
