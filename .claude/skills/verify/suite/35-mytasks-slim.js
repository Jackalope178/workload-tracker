// My Tasks, slimmed (Dec 2026 — the list was 5.5 screens tall). Presentation
// only; every number must compute exactly as before. Invariants:
// - the column headings render ONCE for the list, not under every day group;
// - inside a "Week of …" section an empty weekday takes no line of its own —
//   one muted "Free: …" line names them — while a day with rows keeps its
//   header and day-fit status (DOESN'T FIT still shows);
// - weeks beyond next week are one-line parked stubs (the focus-mode pattern)
//   with live counts that match the rows inside and plannedItems' hours,
//   expand in place and collapse again, and NEVER vanish (expanding every
//   stub reaches every task the old flat list showed); a stub names a day
//   that doesn't fit; a search, a filter, or a running timer renders the week
//   expanded so results are never buried;
// - focus mode keeps its shape: Overdue + Today in full, everything else stubs;
// - each row's icon-only secondary actions live in ONE labelled ⋯ menu whose
//   items call the same functions (pin, assign → picker that stays open,
//   skip, move); the bare icons are gone; hostile names stay text.
const { launch, step, done } = require('./_lib');

const pad = n => String(n).padStart(2, '0');
const ds = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const base = new Date(); base.setHours(0, 0, 0, 0);
const SUN = new Date(base); SUN.setDate(SUN.getDate() - SUN.getDay());
const D = n => { const d = new Date(SUN); d.setDate(d.getDate() + n); return ds(d); };   // day n after this week's Sunday
const T0 = ds(base);
const ago = n => { const d = new Date(base); d.setDate(d.getDate() - n); return ds(d); };
const mk = (o) => Object.assign({ project: 'pa', subCode: '', priority: 'med', est: 1, completed: false, timer: 0, timerStart: null, notes: '' }, o);

const NEXT_MON = D(8), NEXT_TUE = D(9), NEXT_WED = D(10);
const FAR1 = D(14), FAR2 = D(21), FAR_RUN = D(35);
const HOSTILE = '<img src=x onerror="window.__x35=1">';

(async () => {
  const { browser, page } = await launch({
    wt_active_tab: 'tasks',
    wt_persons: ['Jordan K'],
    wt_projects_meta: { pa: { label: 'Prog A', color: '#4a7', billingCode: 'T-1', subCodes: [] } },
    wt_tasks: [
      mk({ id: '_o1', name: 'Overdue thing', due: ago(3), est: 1 }),
      mk({ id: '_d1', name: 'Today thing', due: T0, est: 1 }),
      mk({ id: '_n1', name: HOSTILE, due: NEXT_MON, est: 2 }),
      mk({ id: '_n2', name: 'Next Wed A', due: NEXT_WED, est: 3 }),
      mk({ id: '_n3', name: 'Next Wed B', due: NEXT_WED, est: 7 }),
      mk({ id: '_s1', name: 'Stepped', due: D(16), est: 4, blocks: [{ id: '_b1', desc: 'Outline', date: NEXT_MON, hours: 1, done: false }] }),
      mk({ id: '_r1', name: 'Weekly sync', due: NEXT_MON, est: 1, priority: 'meeting',
        recurrence: { type: 'weekly', daysOfWeek: [1], skips: [], overrides: {} } }),
      mk({ id: '_f1', name: 'FarAlpha', due: D(15), est: 9 }),
      mk({ id: '_f2', name: 'FarBeta', due: D(17), est: 1.5 }),
      mk({ id: '_f3', name: 'FarGamma', due: D(23), est: 2, priority: 'urgent' }),
      mk({ id: '_t9', name: 'FarRunning', due: D(37), est: 1, timer: 60, timerStart: Date.now() - 5000 })
    ],
    wt_bigprojs: [], wt_team: []
  });

  const peekAll = `{ let s, n = 0; while ((s = document.querySelector('#taskList .week-stub:not(.open)')) && n++ < 50) s.click(); }`;

  // 1. Headings once; empty weekday folds; days with rows keep header + fit.
  let r = await page.evaluate(([NEXT_MON, NEXT_TUE, NEXT_WED, D8]) => {
    renderTasks();
    const heads = document.querySelectorAll('#taskList .task-table-header').length;
    const firstIsHead = document.getElementById('taskList').firstElementChild.classList.contains('task-table-header');
    const wk = document.querySelector(`#taskList .task-group[data-week="${D8}"]`);
    const hdr = d => wk && wk.querySelector(`.week-day-sub-header[data-date="${d}"]`);
    const sum = (a, b) => plannedItems(a, b).reduce((x, p) => x + p.hours, 0);
    const monPl = sum(NEXT_MON, NEXT_MON), wedPl = sum(NEXT_WED, NEXT_WED);
    const wkPl = sum(D8, addDays(D8, 6));
    const wkText = wk ? wk.textContent : '';
    return {
      heads, firstIsHead, hasWeek: !!wk,
      tueLine: !!hdr(NEXT_TUE), free: wk && wk.querySelector('.week-free-days')?.textContent,
      monTxt: (hdr(NEXT_MON)?.textContent || '').replace(/\s+/g, ' ').trim(), wedTxt: (hdr(NEXT_WED)?.textContent || '').replace(/\s+/g, ' ').trim(),
      monFit: _fitStatus(0, monPl, tsCapacity).text, wedFit: _fitStatus(0, wedPl, tsCapacity).text,
      monPl: fmtQ(monPl), wedPl: fmtQ(wedPl), wkPl: fmtQ(wkPl), wkHasTotals: wkText.includes(`${fmtQ(wkPl)}h planned`)
    };
  }, [NEXT_MON, NEXT_TUE, NEXT_WED, D(7)]);
  step('the column headings render once, at the top of the list', r.heads === 1 && r.firstIsHead, r.heads);
  step('next week renders expanded with its own totals (= plannedItems for the week)', r.hasWeek && r.wkHasTotals, r.wkPl);
  step('an empty weekday has no line of its own; one muted "Free:" line names the empty days',
    !r.tueLine && /^Free: /.test(r.free || '') && /Tue/.test(r.free) && /Thu/.test(r.free) && /Fri/.test(r.free) && !/Mon|Wed/.test(r.free), r.free);
  step('a day with rows keeps its header, its plannedItems total, and its fit status',
    r.monTxt.includes(`${r.monPl}h planned`) && r.monTxt.includes(r.monFit), r.monTxt);
  step('DOESN\'T FIT still shows on a day that has rows', /DOESN'T FIT/.test(r.wedFit) && r.wedTxt.includes(r.wedFit), r.wedTxt);

  // 2. Far weeks are stubs with correct counts/hours; they expand and collapse.
  r = await page.evaluate(([FAR1, FAR2, FAR_RUN]) => {
    renderTasks();
    const stubs = [...document.querySelectorAll('#taskList .week-stub')];
    const keys = stubs.map(s => s.dataset.stubKey);
    const sum = (a, b) => plannedItems(a, b).reduce((x, p) => x + p.hours, 0);
    const check = [];
    keys.forEach(k => {
      const wk = k.slice(4);
      const stub = document.querySelector(`#taskList .week-stub[data-stub-key="${k}"]`);
      const meta = stub.querySelector('.focus-stub-meta').textContent;
      const alerts = [...stub.querySelectorAll('.focus-stub-alert')].map(a => a.textContent).join(' ');
      const rowsBefore = document.querySelectorAll(`#taskList .task-group[data-week="${wk}"] .task-row`).length;
      stub.click();
      const open = document.querySelector(`#taskList .week-stub[data-stub-key="${k}"]`);
      const rows = document.querySelectorAll(`#taskList .task-group[data-week="${wk}"] .task-row`).length;
      const pl = sum(wk, addDays(wk, 6));
      open.click();
      const rowsAfter = document.querySelectorAll(`#taskList .task-group[data-week="${wk}"] .task-row`).length;
      check.push({ wk, meta, alerts, rowsBefore, rows, openCls: open.classList.contains('open'), rowsAfter,
        countOk: meta.startsWith(`${rows} item${rows === 1 ? '' : 's'}`), hoursOk: pl > 0 ? meta.includes(`${fmtQ(pl)}h planned`) : !/planned/.test(meta) });
    });
    return { keys, check, running: { stub: keys.includes('far:' + FAR_RUN), expanded: !!document.querySelector(`#taskList .task-group[data-week="${FAR_RUN}"] .task-row[data-id="_t9"]`) },
      nextWeekStub: keys.some(k => k.slice(4) < FAR1) };
  }, [FAR1, FAR2, FAR_RUN]);
  step('weeks beyond next week are stubs (next week is not)', r.keys.includes('far:' + FAR1) && r.keys.includes('far:' + FAR2) && !r.nextWeekStub, r.keys);
  step('every stub\'s item count matches the rows it expands to; hours match plannedItems for that week',
    r.check.length >= 2 && r.check.every(c => c.countOk && c.hoursOk && c.rows > 0), r.check.map(c => [c.wk, c.meta, c.rows]));
  step('a stub expands in place on click and collapses again', r.check.every(c => c.rowsBefore === 0 && c.openCls && c.rows > 0 && c.rowsAfter === 0), r.check.map(c => [c.rowsBefore, c.rows, c.rowsAfter]));
  step('a stub names a day that doesn\'t fit (parked, never buried)', /Mon DOESN'T FIT/.test(r.check.find(c => c.wk === FAR1)?.alerts || ''), r.check.find(c => c.wk === FAR1));
  step('a week holding a running timer renders expanded, not as a stub', !r.running.stub && r.running.expanded, r.running);

  // 3. Nothing vanishes: expanding every stub reaches every task the flat list showed.
  r = await page.evaluate((peekAll) => {
    renderTasks();
    const collapsedIds = new Set([...document.querySelectorAll('#taskList .task-row[data-id]')].map(e => e.dataset.id));
    eval(peekAll);
    const ids = new Set([...document.querySelectorAll('#taskList .task-row[data-id]')].map(e => e.dataset.id));
    const expected = tasks.filter(t => !t.completed).map(t => t.id).sort();
    const stillStubs = document.querySelectorAll('#taskList .week-stub').length;
    const n = document.querySelectorAll('#taskList .week-stub.open').length;
    _focusPeek = new Set(); renderTasks();
    return { got: [...ids].sort(), expected, hiddenWhenParked: expected.filter(id => !collapsedIds.has(id)), stillStubs, open: n };
  }, peekAll);
  step('expanding every stub reaches exactly the tasks the old flat list showed', JSON.stringify(r.got) === JSON.stringify(r.expected), r);
  step('stubs stay on screen when open (never fully hidden)', r.stillStubs === r.open && r.open >= 2, r);

  // 4. Search or filter: matching far weeks render expanded.
  r = await page.evaluate(() => {
    const s = document.getElementById('taskSearch'); s.value = 'fargamma'; renderTasks();
    const search = { row: !!document.querySelector('#taskList .task-row[data-id="_f3"]'), stubs: document.querySelectorAll('#taskList .week-stub').length };
    s.value = ''; document.getElementById('filterPriority').value = 'urgent'; renderTasks();
    const filter = { row: !!document.querySelector('#taskList .task-row[data-id="_f3"]'), stubs: document.querySelectorAll('#taskList .week-stub').length };
    document.getElementById('filterPriority').value = 'all'; renderTasks();
    return { search, filter, back: document.querySelectorAll('#taskList .week-stub').length };
  });
  step('an active search expands the matching far week', r.search.row && r.search.stubs === 0, r.search);
  step('an active filter expands the matching far week', r.filter.row && r.filter.stubs === 0, r.filter);
  step('clearing them parks the far weeks again', r.back >= 2, r.back);

  // 5. Focus mode keeps its shape.
  r = await page.evaluate(() => {
    toggleFocusMode();
    const groups = [...document.querySelectorAll('#taskList > .task-group > .task-group-header')].map(h => h.textContent.replace(/\s+/g, ' ').trim());
    const out = { groups, stubs: [...document.querySelectorAll('#taskList .focus-stub')].map(s => s.querySelector('.focus-stub-label').textContent),
      weekStubCls: document.querySelectorAll('#taskList .week-stub').length, parked: !!document.querySelector('#taskList .focus-parked-header'),
      heads: document.querySelectorAll('#taskList .task-table-header').length, note: !!document.querySelector('#taskList .focus-note') };
    toggleFocusMode();
    return out;
  });
  step('focus mode: Overdue + Today in full, everything else a parked stub',
    r.groups.length === 2 && /Overdue/i.test(r.groups[0]) && /Today/i.test(r.groups[1]) && r.parked && r.note
    && r.stubs.some(l => /^Week of/.test(l)) && r.weekStubCls === 0, r);
  step('focus mode: headings once', r.heads === 1, r.heads);

  // 6. Row diet: one labelled ⋯ menu; each item does what the icon did.
  r = await page.evaluate(() => {
    renderTasks();
    const bareIcons = [...document.querySelectorAll('#taskList .task-row button, #taskList .task-row [onclick]')].filter(b =>
      /boardPinItem|showTaskAssignDropdown|skipRecurOccurrence|openRescheduleModal\(|catchUpRecurrence/.test(b.getAttribute('onclick') || '') && !b.classList.contains('task-due')).length;
    const menuOf = id => { const b = document.querySelector(`#taskList .task-row[data-id="${id}"] .row-more-btn`); b.click();
      return [...document.querySelectorAll('#dropdownMenu.open .dropdown-item')]; };
    const labels = menuOf('_r1').map(e => e.textContent.trim()); closeDropdown();
    const plainLabels = menuOf('_d1').map(e => e.textContent.trim()); closeDropdown();
    const moreCount = document.querySelectorAll('#taskList .task-row[data-id] .row-more-btn').length;
    return { bareIcons, labels, plainLabels, moreCount, rows: document.querySelectorAll('#taskList .task-row[data-id]').length };
  });
  step('the row no longer shows the bare 📌 ↗ ⏭ 📅 ⏩ icons', r.bareIcons === 0, r.bareIcons);
  step('every task row carries one ⋯ button', r.moreCount === r.rows, r);
  step('⋯ on a recurring row lists labelled items (icon + words)',
    JSON.stringify(r.labels) === JSON.stringify(['⏱ Log time…', '📌 Pin to board', '↗ Assign…', '⏭ Skip this one', '📅 Move this one…']), r.labels);
  step('⋯ on a one-off row offers log time + pin + assign only', JSON.stringify(r.plainLabels) === JSON.stringify(['⏱ Log time…', '📌 Pin to board', '↗ Assign…']), r.plainLabels);

  // pin
  r = await page.evaluate(() => {
    document.querySelector('#taskList .task-row[data-id="_d1"] .row-more-btn').click();
    [...document.querySelectorAll('#dropdownMenu .dropdown-item')].find(e => e.textContent.includes('Pin')).click();
    return { pinned: boardCards.some(c => c.kind === 'ref' && c.ref && c.ref.type === 'task' && c.ref.id === '_d1'), menuClosed: !document.getElementById('dropdownMenu').classList.contains('open') };
  });
  step('📌 Pin to board pins the task as a live card (same boardPinItem)', r.pinned && r.menuClosed, r);

  // assign: picker opens on the next tick and stays open
  await page.evaluate(() => {
    document.querySelector('#taskList .task-row[data-id="_d1"] .row-more-btn').click();
    [...document.querySelectorAll('#dropdownMenu .dropdown-item')].find(e => e.textContent.includes('Assign')).click();
  });
  await page.waitForTimeout(120);
  r = await page.evaluate(() => {
    const m = document.getElementById('assignDropdown');
    const out = { open: m.classList.contains('open'), target: _assignTaskId, opts: [...m.querySelectorAll('.assign-dd-item')].map(e => e.textContent.trim()) };
    closeAssignDropdown();
    return out;
  });
  step('↗ Assign… opens the task assign picker for that task and it stays open', r.open && r.target === '_d1' && r.opts.length === 2, r);

  // step row: assign this step opens the step picker
  await page.evaluate((NEXT_MON) => {
    const row = [...document.querySelectorAll('#taskList .task-row')].find(e => e.textContent.includes('☑ step') && e.textContent.includes('Outline'));
    row.querySelector('.row-more-btn').click();
    [...document.querySelectorAll('#dropdownMenu .dropdown-item')].find(e => e.textContent.includes('Assign this step')).click();
  }, NEXT_MON);
  await page.waitForTimeout(120);
  r = await page.evaluate(() => {
    const m = document.getElementById('assignDropdown');
    const out = { open: m.classList.contains('open'), toggles: [...m.querySelectorAll('.assign-dd-item')].every(e => (e.getAttribute('onclick') || '').startsWith('stepWhoToggle(')), ctx: _stepWhoCtx };
    closeAssignDropdown();
    return out;
  });
  step('⋯ on a dated step row → "Assign this step…" opens the step picker and it stays open', r.open && r.toggles && r.ctx && r.ctx.stepId === '_b1', r);

  // move, then skip
  r = await page.evaluate((NEXT_MON) => {
    document.querySelector('#taskList .task-row[data-id="_r1"] .row-more-btn').click();
    [...document.querySelectorAll('#dropdownMenu .dropdown-item')].find(e => e.textContent.includes('Move')).click();
    const modal = document.getElementById('rescheduleModal').style.display === 'flex';
    const occ = document.getElementById('rescheduleInput').value;
    closeRescheduleModal && closeRescheduleModal();
    document.querySelector('#taskList .task-row[data-id="_r1"] .row-more-btn').click();
    [...document.querySelectorAll('#dropdownMenu .dropdown-item')].find(e => e.textContent.includes('Skip')).click();
    const t = tasks.find(x => x.id === '_r1');
    return { modal, occ, skips: t.recurrence.skips, due: t.due, stored: JSON.parse(localStorage.getItem('wt_tasks')).find(x => x.id === '_r1').recurrence.skips };
  }, NEXT_MON);
  step('📅 Move this one… opens the reschedule modal on that occurrence', r.modal && r.occ === NEXT_MON, r);
  step('⏭ Skip this one skips exactly that occurrence (same skipRecurOccurrence)',
    (r.skips.includes(NEXT_MON) || r.due > NEXT_MON) && JSON.stringify(r.stored) === JSON.stringify(r.skips), r);

  // 7. Hostile names stay text.
  r = await page.evaluate(() => ({
    fired: window.__x35 === 1, img: !!document.querySelector('#taskList img'),
    shown: [...document.querySelectorAll('#taskList .task-row[data-id="_n1"] .task-name-text')].some(e => e.textContent.includes('<img'))
  }));
  step('a hostile task name renders as text (no element, no handler)', !r.fired && !r.img && r.shown, r);

  await done(browser);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });
