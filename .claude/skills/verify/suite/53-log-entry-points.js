// Log time from anywhere, with one form (Dec 2026) — how it is REACHED.
// Invariants:
//   · ⏱ Log time sits in the app header on every tab; the L key opens the same
//     form when focus is not in a field (never while typing), and the ? key's
//     shortcut list names it
//   · every entry point opens the SAME form (#tsEntryModal) with the right
//     thing pre-picked: a running timer's task (header / L), the timer strip's
//     Stop & log, "⏱ Log time…" in the My Tasks row ⋯ menu, the Projects ☰ List
//     row ⋯ menu and a linked task card's menu on Boards; the Timesheet's
//     per-day + Log pre-fills that day and picks nothing
//   · the duplicate entry buttons are gone: My Tasks' green "Log" and the
//     Timesheet toolbar's "+ Log time"
//   · the picker is keyboard-first: type to filter, ↓ / Enter to pick, Esc
//     closes the list before the form; Enter in Hours logs
//   · hostile task names render as text in the picker and execute nothing
const { launch, step, done } = require('./_lib');

(async () => {
  const day0 = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const plus = n => { const d = new Date(day0 + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const T = (id, name, extra) => Object.assign({ id, name, project: 'lib', subCode: 's1', priority: 'med', due: plus(2), est: 3, category: '', notes: '', timer: 0, timerStart: null, completed: false }, extra || {});
  const EVIL1 = '<img src=x onerror="window.__xss=1">Evil';
  const EVIL2 = "'); window.__xss2=1; ('\"><b id=pwn>x</b>";
  const { browser, page } = await launch({
    wt_projects_meta: { lib: { label: 'Lib', color: '#60a5fa', billingCode: 'T-26-051', subCodes: [{ id: 's1', code: '1', label: 'Plan' }], tags: [] } },
    wt_project_order: ['lib'], wt_persons: ['Ana'],
    wt_tasks: [
      T('_h', 'Harbor memo'),
      T('_r', 'Running timer task', { timerStart: Date.now() - 45 * 60 * 1000 }),
      T('_e1', EVIL1),
      T('_e2', EVIL2)
    ],
    wt_bigprojs: [], wt_team: [], wt_completed: [],
    wt_boards: [{ id: 'b1', projKey: 'lib', scId: 's1', createdAt: day0 }],
    wt_board_cards: [{ id: 'c1', boardId: 'b1', kind: 'ref', ref: { type: 'task', id: '_h', label: 'Harbor memo' }, x: 20, y: 20, w: 200, h: 120, color: 'yellow', z: 1, createdAt: day0, updatedAt: day0 }],
    wt_active_tab: 'tasks'
  });
  await page.waitForTimeout(300);
  const state = () => page.evaluate(() => ({ open: document.getElementById('tsEntryModal').classList.contains('open'), pick: _logPick ? (_logPick.id || _logPick.stepId) : null, name: document.getElementById('tsEntryName').value, date: document.getElementById('tsEntryDate').value }));
  const close = () => page.evaluate(() => closeTsEntryModal());

  // ── Header button on every tab.
  let r = [];
  for (const tab of ['tasks', 'projects', 'team', 'timesheet', 'capacity', 'allocations']) {
    await page.evaluate(t => _switchTab(document.querySelector('.tab[data-tab="' + t + '"]')), tab);
    await page.waitForTimeout(80);
    r.push(await page.evaluate(() => { const b = document.getElementById('headerLogBtn'); return !!(b && b.offsetParent && b.getBoundingClientRect().width > 0 && /Log time/.test(b.textContent)); }));
  }
  step('⏱ Log time is in the header and visible on all six tabs', r.every(Boolean), r);
  await page.click('#headerLogBtn');
  let s = await state();
  step('…clicking it opens the Log form with the running timer\'s task pre-picked', s.open && s.pick === '_r' && s.name === 'Running timer task', s);
  await close();

  // ── L key.
  await page.evaluate(() => _switchTab(document.querySelector('.tab[data-tab="timesheet"]')));
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.keyboard.press('l');
  s = await state();
  step('L (focus not in a field) opens the same form, on any tab', s.open && s.pick === '_r', s);
  await close();
  await page.evaluate(() => _switchTab(document.querySelector('.tab[data-tab="tasks"]')));
  await page.click('#taskSearch');
  await page.keyboard.type('l');
  r = await page.evaluate(() => ({ open: document.getElementById('tsEntryModal').classList.contains('open'), typed: document.getElementById('taskSearch').value }));
  step('…L typed inside a text box types an "l" and opens nothing', !r.open && r.typed === 'l', r);
  await page.fill('#taskSearch', ''); await page.evaluate(() => { document.getElementById('taskSearch').dispatchEvent(new Event('input')); document.activeElement.blur(); });
  await page.click('#quickCapture'); await page.keyboard.type('L');
  r = await page.evaluate(() => ({ open: document.getElementById('tsEntryModal').classList.contains('open'), typed: document.getElementById('quickCapture').value }));
  step('…nor inside Quick capture', !r.open && r.typed === 'L', r);
  await page.fill('#quickCapture', ''); await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('?');
  r = await page.evaluate(() => document.getElementById('syncToast')?.textContent || document.querySelector('.sync-toast')?.textContent || '');
  step('The ? shortcut list names L = log time', /L=log time/.test(r), r);

  // ── Removed duplicates.
  r = await page.evaluate(() => ({
    tasksLog: [...document.querySelectorAll('#panel-tasks .toolbar button')].filter(b => b.textContent.trim() === 'Log').length,
    tsLog: [...document.querySelectorAll('#panel-timesheet button')].filter(b => /^\+ Log time$/.test(b.textContent.trim())).length,
    anyCall: [...document.querySelectorAll('#panel-tasks .toolbar [onclick], #panel-timesheet .toolbar [onclick]')].filter(b => /openAddTsEntryModal\(\)/.test(b.getAttribute('onclick'))).length
  }));
  step('My Tasks\' green "Log" and the Timesheet toolbar\'s "+ Log time" are gone', r.tasksLog === 0 && r.tsLog === 0 && r.anyCall === 0, r);

  // ── Timer strip.
  await page.click('#activeStripLog');
  s = await state();
  r = await page.evaluate(() => document.getElementById('tsEntryActual').value);
  step('The timer strip\'s Stop & log opens the form with that task picked and its time (45m → 0.75h) filled in', s.open && s.pick === '_r' && r === '0.75', { s, r });
  await close();

  // ── My Tasks row ⋯ menu.
  await page.evaluate(() => { _switchTab(document.querySelector('.tab[data-tab="tasks"]')); renderTasks(); });
  await page.click('#panel-tasks [onclick*="taskRowMenu(event,\'_h\'"]');
  r = await page.evaluate(() => [...document.querySelectorAll('#dropdownMenu .dropdown-item')].map(x => x.textContent.trim()));
  step('My Tasks row ⋯ menu offers "⏱ Log time…"', r.includes('⏱ Log time…'), r);
  await page.click('#dropdownMenu .dropdown-item:has-text("Log time")');
  s = await state();
  step('…which opens the form with that row\'s task picked (not the running timer\'s)', s.open && s.pick === '_h' && s.name === 'Harbor memo', s);
  await close();

  // ── Projects ☰ List row ⋯ menu.
  await page.evaluate(() => { _switchTab(document.querySelector('.tab[data-tab="projects"]')); _setProjView('list'); selectedProjCode = 'lib'; renderProjects(); });
  await page.waitForTimeout(150);
  const listMenu = await page.$('#projCodeContent [onclick*="taskRowMenu(event,\'_h\'"]');
  step('Projects ☰ List task rows carry a ⋯ menu', !!listMenu);
  if (listMenu) {
    await page.click('#projCodeContent [onclick*="taskRowMenu(event,\'_h\'"]');
    await page.click('#dropdownMenu .dropdown-item:has-text("Log time")');
    s = await state();
    step('…its "⏱ Log time…" opens the same form with that task picked', s.open && s.pick === '_h', s);
    await close();
  }

  // ── Linked task card on Boards.
  r = await page.evaluate(() => { boardCardMenu({ currentTarget: document.querySelector('.header-title'), target: document.querySelector('.header-title') }, 'c1'); return [...document.querySelectorAll('#dropdownMenu .dropdown-item')].map(x => x.textContent.trim()); });
  step('A linked task card\'s menu on Boards offers "⏱ Log time…"', r.includes('⏱ Log time…'), r);
  await page.click('#dropdownMenu .dropdown-item:has-text("Log time")');
  await page.waitForTimeout(50);
  s = await state();
  step('…which opens the same form with the card\'s task picked', s.open && s.pick === '_h', s);
  await close();

  // ── Timesheet per-day + Log.
  await page.evaluate(() => { _switchTab(document.querySelector('.tab[data-tab="timesheet"]')); renderTimesheet(); });
  await page.waitForTimeout(150);
  const dayBtn = await page.$('#timesheetList button[onclick*="openAddTsEntryForDate"]');
  step('The Timesheet keeps its per-day + Log', !!dayBtn);
  if (dayBtn) {
    const want = (await dayBtn.getAttribute('onclick')).match(/\d{4}-\d{2}-\d{2}/)[0];
    await dayBtn.click();
    s = await state();
    step('…which opens the same form pre-filled with that day and nothing picked', s.open && s.date === want && s.pick === null && s.name === '', { s, want });
    await close();
  }

  // ── Keyboard-first picker.
  await page.evaluate(() => openAddTsEntryModal({ date: new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) }));
  await page.waitForTimeout(30);
  r = await page.evaluate(() => document.activeElement && document.activeElement.id);
  step('With nothing picked, focus starts in "What did you work on?"', r === 'tsEntryName', r);
  await page.keyboard.type('harb');
  r = await page.evaluate(() => ({ items: [...document.querySelectorAll('#logPickList .log-pick-item')].map(x => x.querySelector('.lp-name').textContent), hl: _logPickHl, proj: document.querySelector('#logPickList .lp-proj')?.textContent }));
  step('Typing filters the list to matching open tasks (name, with its project shown small)', r.items.length === 1 && r.items[0] === 'Harbor memo' && r.hl === 0 && r.proj === 'Lib', r);
  await page.keyboard.press('Escape');
  r = await page.evaluate(() => ({ list: document.getElementById('logPickList').style.display, open: document.getElementById('tsEntryModal').classList.contains('open') }));
  step('Esc closes the list first, the form stays open', r.list === 'none' && r.open, r);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  r = await page.evaluate(() => ({ pick: _logPick && _logPick.id, focus: document.activeElement.id, open: document.getElementById('tsEntryModal').classList.contains('open'), n: completed.length }));
  step('↓ then Enter picks the task (no submit) and moves focus to Hours', r.pick === '_h' && r.focus === 'tsEntryActual' && r.open && r.n === 0, r);
  await page.keyboard.type('0.5');
  await page.keyboard.press('Enter');
  r = await page.evaluate(() => ({ open: document.getElementById('tsEntryModal').classList.contains('open'), e: completed.filter(c => (c._blockRef || '').startsWith('_h_')).map(c => c.actualHours) }));
  step('Enter in Hours logs it — the whole flow by keyboard', !r.open && r.e.join() === '0.5', r);
  await page.evaluate(() => openAddTsEntryModal({ date: '2026-01-01' }));
  await page.keyboard.press('Escape');
  r = await page.evaluate(() => document.getElementById('tsEntryModal').classList.contains('open'));
  step('Esc with the list closed closes the form', r === false, r);

  // ── Hostile names.
  await page.evaluate(() => openAddTsEntryModal({ date: '2026-01-01' }));
  await page.waitForTimeout(30);
  await page.keyboard.type('xss');
  await page.waitForTimeout(100);
  r = await page.evaluate(() => ({ imgs: document.querySelectorAll('#logPickList img').length, pwn: !!document.getElementById('pwn'), xss: window.__xss || window.__xss2 || null,
    names: [...document.querySelectorAll('#logPickList .lp-name')].map(x => x.textContent), handlers: [...document.querySelectorAll('#logPickList [onclick]')].map(x => x.getAttribute('onclick')) }));
  step('Hostile task names show as plain text in the picker: no <img>, no injected element, nothing ran',
    r.imgs === 0 && !r.pwn && r.xss === null && r.names.includes(EVIL1) && r.names.includes(EVIL2), r);
  step('…and the picker\'s handlers carry an index only, never a name', r.handlers.length >= 2 && r.handlers.every(h => /^_logPickChoose\(\d+\)$/.test(h)), r.handlers);
  const idx = await page.evaluate(n => _logPickRows.findIndex(x => x.name === n), EVIL2);
  await page.evaluate(i => _logPickChoose(i), idx);
  r = await page.evaluate(() => ({ pick: _logPick && _logPick.id, val: document.getElementById('tsEntryName').value, chosen: document.getElementById('logPickChosen').textContent, xss: window.__xss || window.__xss2 || null, pwn: !!document.getElementById('pwn') }));
  step('…picking one fills the box with the raw name as text and still runs nothing', r.pick === '_e2' && r.val === EVIL2 && r.xss === null && !r.pwn, r);
  await page.fill('#tsEntryActual', '0.25');
  await page.click('#tsEntrySaveBtn');
  r = await page.evaluate(() => ({ e: completed.filter(c => (c._blockRef || '').startsWith('_e2_')).map(c => c.name), toast: document.getElementById('undoToastMsg').textContent, toastHtml: document.getElementById('undoToastMsg').innerHTML.includes('<b'), xss: window.__xss || window.__xss2 || null, pwn: !!document.getElementById('pwn') }));
  step('…logging against it stores the name as data and the toast shows it as text', r.e.length === 1 && !r.toastHtml && r.xss === null && !r.pwn, r);

  await done(browser);
})();
