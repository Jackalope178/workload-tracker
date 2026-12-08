// Recurrence moves and placement (Dec 2026 audit, lane C — P1, P5, P6, P7, P9).
// The clock is pinned to Tue 2026-12-08 12:00 America/New_York.
//   P1  Rescheduling the CURRENT occurrence keeps the anchor (Math invariant
//       #9): the occurrence shows on its new day in plannedItems, the week,
//       the forward fill and My Tasks, and resolves normally when skipped or
//       completed. Catch-up after a move: a moved occurrence no longer hides
//       a later missed one, and catch-up never jumps the anchor past it.
//   P5  My Tasks counts a spread task's share on every day of the spread
//       (day totals, the "Free" line, next week's header, parked-week stubs).
//   P6  Auto-plan treats the task's own dated steps as load and skips time
//       off; so does the next-fit day search.
//   P7  Dropping a task after its deadline sets the work day only and names
//       the deadline; a step dated after the deadline says so; Move refuses a
//       past month.
//   P9  A recurring task saved with an off-pattern first date starts on its
//       first natural date (monthly on the 20th from Dec 5 → Dec 20).
const path = require('path');
const { chromium } = require('playwright-core');
const { step, done } = require('./_lib');

const APP = process.env.WT_APP || ('file://' + path.resolve(__dirname, '..', '..', '..', '..', 'index.html'));
const NOW = '2026-12-08T12:00:00-05:00';   // Tue, ET
async function launchAt(seed, opts = {}) {
  const browser = await chromium.launch({ executablePath: process.env.WT_CHROME, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 1000 }, timezoneId: 'America/New_York' });
  const page = await ctx.newPage();
  page.on('pageerror', e => step('no page error', false, e.message));
  page.on('dialog', d => d.accept(opts.prompt));
  await page.clock.install({ time: new Date(NOW) });
  await page.addInitScript(s => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); },
    Object.assign({ wt_onboarded: '1', wt_ts_capacity: 8 }, seed));
  await page.goto(APP, { waitUntil: 'domcontentloaded' });
  await page.clock.runFor(2500);
  return { browser, page };
}
const P = { pa: { label: 'Prog A', color: '#4a7', billingCode: 'T-1', subCodes: [] } };
const T = o => Object.assign({ project: 'pa', subCode: '', priority: 'med', est: 0, completed: false, timer: 0, timerStart: null }, o);
const W = days => ({ type: 'weekly', daysOfWeek: days, skips: [], overrides: {} });
const toast = 'document.getElementById("syncToast").innerText';

(async () => {
  // ── A. P1: reschedule keeps the anchor ──
  let { browser, page } = await launchAt({ wt_active_tab: 'tasks', wt_projects_meta: P, wt_tasks: [
    T({ id: '_r', name: 'Weekly report', due: '2026-12-08', est: 2, recurrence: W([2]) }),
    T({ id: '_q', name: 'Wed sync prep', due: '2026-12-09', est: 1, recurrence: W([3]) }),
    T({ id: '_c', name: 'Moved then missed', due: '2026-11-24', est: 1, recurrence: Object.assign(W([2]), { overrides: { '2026-11-24': '2026-12-10' } }) })
  ] });
  let r = await page.evaluate(() => {
    openRescheduleModal('_r', '2026-12-08'); document.getElementById('rescheduleInput').value = '2026-12-10'; confirmReschedule();
    const t = tasks.find(x => x.id === '_r');
    const rows = [...document.querySelectorAll('#taskList .task-row[data-id="_r"]')].map(row => row.closest('.task-group').querySelector('.task-group-header').textContent.replace(/\s+/g, ' '));
    return { due: t.due, ovr: t.recurrence.overrides, planned: plannedItems('2026-12-06', '2026-12-19').filter(p => p.id.startsWith('_r_')).map(p => p.date + ':' + p.hours + ':' + p._occDate),
      week: computeWeekCapacity('2026-12-06', '2026-12-12').planned, ff10: forwardFill().fixed['2026-12-10'] || 0, rows };
  });
  step('P1 rescheduling the current occurrence keeps the anchor (Dec 8) and records the move', r.due === '2026-12-08' && r.ovr['2026-12-08'] === '2026-12-10', r);
  step('P1 plannedItems shows it on Dec 10 (2h, keyed by its natural date) and the series continues Dec 15', JSON.stringify(r.planned) === JSON.stringify(['2026-12-10:2:2026-12-08', '2026-12-15:2:2026-12-15']), r.planned);
  // week of Dec 6 = 2h (moved report) + 1h (Wed task) + 2h (the third task: Dec 8 and its moved Nov 24 occurrence on Dec 10);
  // Dec 10 in the forward fill = 2h moved report + 1h moved Nov 24 occurrence.
  step('P1 the week of Dec 6 counts the moved 2h (5h in all) and the forward fill pins it on Dec 10 (3h there in all)', r.week === 5 && r.ff10 === 3, { week: r.week, ff10: r.ff10 });
  step('P1 My Tasks shows the moved occurrence under Thu Dec 10 (and the next one later)', r.rows.length === 2 && /THU DEC 10|Thu Dec 10/i.test(r.rows[0]), r.rows);
  r = await page.evaluate(() => {
    skipRecurOccurrence('_r', '2026-12-08');
    const t = tasks.find(x => x.id === '_r');
    return { due: t.due, planned: plannedItems('2026-12-06', '2026-12-19').filter(p => p.id.startsWith('_r_')).map(p => p.date) };
  });
  step('P1 skipping the moved occurrence resolves it: anchor → Dec 15, nothing left on Dec 10', r.due === '2026-12-15' && JSON.stringify(r.planned) === JSON.stringify(['2026-12-15']), r);
  r = await page.evaluate(() => {
    openRescheduleModal('_q', '2026-12-09'); document.getElementById('rescheduleInput').value = '2026-12-11'; confirmReschedule();
    const before = tasks.find(x => x.id === '_q').due;
    openCompletionModal('_q'); document.getElementById('compBillable').value = '1'; confirmComplete();
    const t = tasks.find(x => x.id === '_q');
    return { before, due: t && t.due, planned: plannedItems('2026-12-06', '2026-12-19').filter(p => p.id.startsWith('_q_')).map(p => p.date) };
  });
  step('P1 completing the moved occurrence resolves it: anchor Dec 9 → Dec 16, nothing left on Dec 11', r.before === '2026-12-09' && r.due === '2026-12-16' && JSON.stringify(r.planned) === JSON.stringify(['2026-12-16']), r);
  r = await page.evaluate(() => {
    const missed = _recurMissedDates(tasks.find(x => x.id === '_c'));
    const lateBefore = (typeof _lateWork === 'function' ? _lateWork(today()) : []).some(l => l.root === '_c');
    catchUpRecurrence('_c');
    const t = tasks.find(x => x.id === '_c');
    return { missed, lateBefore, due: t.due, skips: t.recurrence.skips, lateAfter: (typeof _lateWork === 'function' ? _lateWork(today()) : []).some(l => l.root === '_c'),
      planned: plannedItems('2026-12-06', '2026-12-12').filter(p => p.id.startsWith('_c_')).map(p => p.date + ':' + p._occDate) };
  });
  step('P1 a moved occurrence no longer hides a later missed one (Dec 1 is missed and late)', JSON.stringify(r.missed) === JSON.stringify(['2026-12-01']) && r.lateBefore, r);
  step('P1 catch-up skips Dec 1 but keeps the anchor on the moved Nov 24 occurrence (still shown on Dec 10)', r.due === '2026-11-24' && JSON.stringify(r.skips) === JSON.stringify(['2026-12-01']) && !r.lateAfter
    && JSON.stringify(r.planned) === JSON.stringify(['2026-12-08:2026-12-08', '2026-12-10:2026-11-24']), r);
  await browser.close();

  // ── B. P5: My Tasks counts spread shares on every day ──
  ({ browser, page } = await launchAt({ wt_active_tab: 'tasks', wt_projects_meta: P, wt_tasks: [
    T({ id: '_t', name: 'Spread this week', due: '2026-12-11', workDate: '2026-12-09', workSpread: true, est: 12 }),
    T({ id: '_s', name: 'Spread next week', due: '2026-12-18', workDate: '2026-12-14', workSpread: true, est: 10 }),
    T({ id: '_f', name: 'Far spread', due: '2027-01-08', workDate: '2027-01-04', workSpread: true, est: 20 })
  ] }));
  r = await page.evaluate(() => {
    const txt = document.getElementById('taskList').innerText.replace(/\s+/g, ' ');
    const sec = label => { const h = [...document.querySelectorAll('#taskList .task-group-header, #taskList .week-day-sub-header')].find(e => e.textContent.includes(label));
      const box = h && (h.classList.contains('week-day-sub-header') ? h : h.parentElement); return box ? box.textContent.replace(/\s+/g, ' ') : ''; };
    return { thu: sec('Thu Dec 10'), fri: sec('Fri Dec 11'), wk: [...document.querySelectorAll('#taskList [data-week="2026-12-13"]')].map(e => e.textContent.replace(/\s+/g, ' '))[0] || '',
      tue15: sec('Tue Dec 15'), stub: (document.querySelector('#taskList .focus-stub[data-stub-key="far:2027-01-03"]') || {}).textContent || '',
      freeLine: [...document.querySelectorAll('#taskList .week-free-days')].map(e => e.textContent), rows: document.querySelectorAll('#taskList .task-row[data-id="_t"]').length,
      src: { thu: plannedItems('2026-12-10', '2026-12-10').reduce((a, p) => a + p.hours, 0), next: computeWeekCapacity('2026-12-13', '2026-12-19').planned, far: computeWeekCapacity('2027-01-03', '2027-01-09').planned } };
  });
  step('P5 Thu Dec 10 and Fri Dec 11 each carry 4h of the 12h spread (as plannedItems says)', /4\.0h planned/.test(r.thu) && /4\.0h planned/.test(r.fri) && r.src.thu === 4, { thu: r.thu, fri: r.fri });
  step('P5 Thu/Fri are no longer listed as free; the task still has ONE row', !r.freeLine.some(l => /Thu|Fri/.test(l)) && r.rows === 1, { free: r.freeLine, rows: r.rows });
  step('P5 next week\'s header says 10h planned (computeWeekCapacity 10h), Tue Dec 15 says 2h', /10\.0h planned/.test(r.wk) && r.src.next === 10 && /2\.0h planned/i.test(r.tue15), { wk: r.wk.slice(0, 120), tue: r.tue15 });
  step('P5 the parked week of Jan 3 says 20h planned (computeWeekCapacity 20h)', /20\.0h planned/.test(r.stub) && r.src.far === 20, r.stub);
  await browser.close();

  // ── C. P6: auto-plan load and time off ──
  ({ browser, page } = await launchAt({ wt_active_tab: 'tasks', wt_projects_meta: P,
    wt_time_off: [{ id: 'o1', from: '2026-12-10', to: '2026-12-10', label: 'PTO' }],
    wt_tasks: [
      T({ id: '_busy', name: 'Today full', due: '2026-12-08', est: 8 }),
      T({ id: '_b', name: 'Has step', due: '2026-12-11', est: 12, blocks: [{ id: 'k1', desc: 'big step', date: '2026-12-09', hours: 8, done: false }] })
    ] }));
  r = await page.evaluate(() => {
    openEditModal('_b'); blkAutoFill();
    const draft = _blockDraft.map(b => b.date + ':' + b.hours);
    closeEditModal();
    return { draft, pk: packIntoFreeDays(16, { before: '2026-12-11' }), fit: findNextFitDay(4, { from: '2026-12-10' }) };
  });
  step('P6 auto-plan puts the task\'s last 4h on Fri Dec 11 — not on Dec 9 (its own 8h step fills it) nor Dec 10 (time off)', JSON.stringify(r.draft) === JSON.stringify(['2026-12-09:8', '2026-12-11:4']), r.draft);
  step('P6 packing 16h before Dec 11 never uses the day off: only Fri\'s 4h free', JSON.stringify(r.pk) === JSON.stringify([{ date: '2026-12-11', hours: 4 }]), r.pk);
  step('P6 next-fit day for 4h from Dec 10 skips the day off → Dec 11', r.fit === '2026-12-11', r.fit);
  await browser.close();

  // ── D. P7: drops after the deadline, steps after the deadline, past months ──
  ({ browser, page } = await launchAt({ wt_active_tab: 'projects', wt_projects_meta: P, wt_tasks: [
    T({ id: '_a', name: 'Due Fri', due: '2026-12-11', est: 4 }),
    T({ id: '_k', name: 'Step task', due: '2026-12-11', est: 4, blocks: [{ id: 'k', desc: 's', date: '', hours: 2, done: false }] }),
    T({ id: '_m', name: 'Move me', due: '2026-12-11', est: 3 })
  ] }, { prompt: '2026-10' }));
  r = await page.evaluate((toast) => {
    const out = {};
    _dragItemData = { type: 'task', id: '_a' }; _projCapDropAssign('2026-12-15');
    const a = tasks.find(t => t.id === '_a'); out.a = { due: a.due, workDate: a.workDate, toast: eval(toast) };
    _dragItemData = { type: 'block', taskId: '_k', id: 'k' }; _projCapDropAssign('2026-12-18');
    out.step = { date: tasks.find(t => t.id === '_k').blocks[0].date, toast: eval(toast) };
    _dragItemData = { type: 'task', id: '_a' }; _projCapDropAssign('2026-12-10');
    out.a2 = { due: a.due, workDate: a.workDate };
    capMoveItem('task', '_m');
    out.m = { due: tasks.find(t => t.id === '_m').due, toast: eval(toast) };
    out.ffM = forwardFill().results.find(x => x.key === '_m');
    return out;
  }, toast);
  step('P7 a drop after the deadline sets the work day only: due stays Dec 11, work date Dec 15', r.a.due === '2026-12-11' && r.a.workDate === '2026-12-15', r.a);
  step('P7 …and the toast names the deadline and says it was not changed', /Dec 11/.test(r.a.toast) && /not changed/.test(r.a.toast), r.a.toast);
  step('P7 a step dropped after its task\'s deadline is dated, with a notice naming the deadline', r.step.date === '2026-12-18' && /Step set for Dec 18/.test(r.step.toast) && /Dec 11/.test(r.step.toast), r.step);
  step('P7 a drop on or before the deadline still works as before (work date Dec 10, due kept)', r.a2.due === '2026-12-11' && r.a2.workDate === '2026-12-10', r.a2);
  step('P7 Move to a past month (Oct 2026) is refused; the item is untouched and not overdue', r.m.due === '2026-12-11' && /already passed/.test(r.m.toast) && r.ffM && !r.ffM.overdue, r.m);
  await browser.close();

  // ── E. P9: an off-pattern first date snaps to the first natural one ──
  ({ browser, page } = await launchAt({ wt_active_tab: 'tasks', wt_projects_meta: P, wt_tasks: [
    T({ id: '_md', name: 'Monthly on the 20th', due: '2026-12-01', est: 1 }),
    T({ id: '_wk', name: 'Tue/Thu', due: '2026-12-01', est: 1 })
  ] }));
  r = await page.evaluate((toast) => {
    const out = {};
    openEditModal('_md');
    document.getElementById('editRecurType').value = 'monthly-date'; onRecurTypeChange();
    document.getElementById('editRecurMonthDay').value = '20';
    document.getElementById('editRecurWeekdayAdjust').checked = false;   // Dec 20 2026 is a Sunday
    document.getElementById('editDue').value = '2026-12-05';
    saveEditTask();
    out.md = { due: tasks.find(t => t.id === '_md').due, toast: eval(toast), occ: plannedItems('2026-12-01', '2027-01-31').filter(p => p.id.startsWith('_md_')).map(p => p.date) };
    openEditModal('_wk');
    document.getElementById('editRecurType').value = 'weekly'; onRecurTypeChange();
    document.querySelectorAll('.edit-recur-dow').forEach(cb => { cb.checked = cb.value === '2' || cb.value === '4'; });
    document.getElementById('editDue').value = '2026-12-14';   // a Monday
    saveEditTask();
    out.wk = { due: tasks.find(t => t.id === '_wk').due, occ: plannedItems('2026-12-13', '2026-12-19').filter(p => p.id.startsWith('_wk_')).map(p => p.date) };
    return out;
  }, toast);
  step('P9 "monthly on the 20th" typed with Dec 5 starts Dec 20 → Jan 20 (Dec 20 no longer lost), and says so', r.md.due === '2026-12-20' && JSON.stringify(r.md.occ) === JSON.stringify(['2026-12-20', '2027-01-20']) && /Dec 20/.test(r.md.toast), r.md);
  step('P9 weekly Tue/Thu typed with a Monday starts Tue Dec 15 — no stray Monday occurrence', r.wk.due === '2026-12-15' && JSON.stringify(r.wk.occ) === JSON.stringify(['2026-12-15', '2026-12-17']), r.wk);

  await done(browser);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });
