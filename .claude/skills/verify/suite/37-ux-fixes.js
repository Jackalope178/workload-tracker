// UX fixes from the Dec 2026 fresh-eyes review. Invariants: the completion
// modal's "date worked" defaults to TODAY (revised by the Dec 2026 audit, G4 —
// it used to keep a past planned day, billing an overdue task to its old due
// date), with one-click Today / Yesterday / planned-day chips; a quick-captured thought has NO project until triage,
// and time cannot be logged against a task with no project (0h still closes
// it); the task form's Save stays in view however many steps there are; the
// Team board's five columns fit a laptop-width screen; the ☰ List toolbar
// wraps instead of clipping its view switcher at tablet width; step rows in
// ☰ List carry the step's own name only (no repeated parent name, "step"
// badge or parent priority).
const { launch, step, done } = require('./_lib');

const pad = n => String(n).padStart(2, '0');
const ds = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const day = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return ds(d); };
const TODAY = day(0), TOMORROW = day(1), YESTERDAY = day(-1);
const T = (id, name, extra) => Object.assign({ id, name, project: 'pa', subCode: 'sc1', priority: 'med', due: '', est: 1, completed: false, timer: 0, timerStart: null }, extra || {});
const steps = n => Array.from({ length: n }, (_, i) => ({ id: '_k' + i, desc: 'Step ' + (i + 1), date: '', hours: 0, done: false }));

(async () => {
  const { browser, page } = await launch({
    wt_active_tab: 'tasks',
    wt_persons: ['Josh', 'Jordan K'],
    wt_projects_meta: { pa: { label: 'Prog A', color: '#4a7', billingCode: 'T-1', subCodes: [{ id: 'sc1', code: '1', label: 'Design' }] } },
    wt_tasks: [
      T('_fut', 'Due tomorrow', { due: TOMORROW }),
      T('_past', 'Due yesterday', { due: YESTERDAY }),
      T('_wd', 'Work date tomorrow, due later', { due: day(5), workDate: TOMORROW }),
      T('_none', 'No date'),
      T('_long', 'Long form', { due: day(6), est: 9, priority: 'urgent', blocks: steps(9) }),
      T('_stp', 'Has dated steps', { due: day(6), est: 4, priority: 'high', blocks: [
        { id: '_s1', desc: 'Step tomorrow', date: TOMORROW, hours: 1, done: false }, { id: '_s2', desc: 'Step yesterday', date: YESTERDAY, hours: 1, done: false },
        { id: '_s3', desc: '', date: '', hours: 0, done: false }] })
    ],
    wt_team: ['need-delegate', 'in-progress', 'in-review', 'complete'].map((st, i) => ({ id: '_d' + i, name: 'Deliverable ' + st, owner: 'Josh', owners: ['Josh'], project: 'pa', subCode: 'sc1', due: day(3 + i), status: st, est: 1 })),
    wt_completed: [], wt_bigprojs: []
  });

  // 1. Date worked: always today by default (G4), never a future day; the
  //    past planned day is a chip, not the default.
  let r = await page.evaluate(() => {
    const chips = () => [...document.querySelectorAll('#compDateChips [data-date]')].map(x => x.dataset.date);
    const d = id => { openCompletionModal(id); const v = document.getElementById('compDate').value; const c = chips(); closeCompletionModal(); return [v, c]; };
    const b = (t, k) => { openBlockCompletionModal(t, k); const v = document.getElementById('compDate').value; closeCompletionModal(); return v; };
    const past = d('_past'), fut = d('_fut');
    return { fut: fut[0], futChips: fut[1], past: past[0], pastChips: past[1], wd: d('_wd')[0], none: d('_none')[0], stepFut: b('_stp', '_s1'), stepPast: b('_stp', '_s2') };
  });
  step('the date worked defaults to TODAY whatever the planned day (tomorrow, yesterday, a work date, none)',
    r.fut === TODAY && r.wd === TODAY && r.past === TODAY && r.none === TODAY, r);
  step('the same for steps: a step dated tomorrow or yesterday logs today by default', r.stepFut === TODAY && r.stepPast === TODAY, r);
  step('Today and Yesterday are one-click choices; a future planned day is never offered',
    r.futChips.join() === [TODAY, YESTERDAY].join() && r.pastChips.join() === [TODAY, YESTERDAY].join(), r);

  // 2. Quick capture files nothing; time can't be logged without a project.
  r = await page.evaluate(() => {
    document.getElementById('quickCapture').value = 'Call the county';
    quickCaptureAdd();
    const t = tasks.find(x => x.name === 'Call the county');
    const row = [...document.querySelectorAll('#panel-tasks .task-row')].find(x => x.textContent.includes('Call the county'));
    openCompletionModal(t.id);
    document.getElementById('compBillable').value = 1;
    confirmComplete();
    const blocked = { still: tasks.some(x => x.id === t.id), ledger: completed.length, modalOpen: document.getElementById('completionModal').classList.contains('open'), toast: document.getElementById('syncToastMsg').textContent };
    document.getElementById('compBillable').value = 0;
    confirmComplete();
    const zero = { gone: !tasks.some(x => x.id === t.id), entry: completed.find(c => c.name === 'Call the county') };
    return { project: t.project, inbox: t.inbox, rowHasCode: /Prog A|T-1/.test(row ? row.textContent : ''), blocked, zero: { gone: zero.gone, hours: zero.entry ? zero.entry.actualHours : null } };
  });
  step('a quick-captured thought has no project (and its row shows none)', r.project === '' && r.inbox === true && !r.rowHasCode, r);
  step('logging hours against a task with no project is refused with a plain message; 0h still closes it',
    r.blocked.still && r.blocked.ledger === 0 && r.blocked.modalOpen && /no project yet/.test(r.blocked.toast) && r.zero.gone && r.zero.hours === 0, r);

  // 3. Task form: Save is on screen with nine steps, before any scrolling, at laptop height.
  r = await page.evaluate(() => {
    openEditModal('_long');
    const m = document.querySelector('#editTaskModal .modal');
    const save = [...m.querySelectorAll('.modal-actions button')].find(x => x.textContent.trim() === 'Save');
    const mr = m.getBoundingClientRect(), sr = save.getBoundingClientRect();
    const top = document.elementFromPoint(sr.left + sr.width / 2, sr.top + sr.height / 2);
    const out = { scrolls: m.scrollHeight > m.clientHeight + 1, scrollTop: m.scrollTop, inModal: sr.top >= mr.top && sr.bottom <= mr.bottom + 1, inViewport: sr.bottom <= innerHeight, hit: top === save };
    m.scrollTop = m.scrollHeight;
    const sr2 = save.getBoundingClientRect();
    out.afterScroll = sr2.bottom <= mr.bottom + 1 && document.elementFromPoint(sr2.left + sr2.width / 2, sr2.top + sr2.height / 2) === save;
    closeEditModal();
    return out;
  });
  step('the form is taller than the screen, yet Save is visible and clickable without scrolling — and still is at the bottom',
    r.scrolls && r.scrollTop === 0 && r.inModal && r.inViewport && r.hit && r.afterScroll, r);

  // 4. Team board: all five columns inside the board at 1500px, no horizontal scroll.
  r = await page.evaluate(() => {
    _switchTab(document.querySelector('.tab[data-tab="team"]')); _teamViewMode = 'board'; _teamBoardPerson = 'Josh'; renderTeam();
    const board = document.querySelector('#panel-team .team-board'); const cols = [...board.querySelectorAll('.team-board-col')];
    const br = board.getBoundingClientRect();
    return { n: cols.length, fits: cols.every(c => c.getBoundingClientRect().right <= br.right + 1), noScroll: board.scrollWidth <= board.clientWidth + 1, lastRight: Math.round(cols[cols.length - 1].getBoundingClientRect().right), viewport: innerWidth };
  });
  step('Team board shows all five columns without horizontal scrolling', r.n === 5 && r.fits && r.noScroll && r.lastRight <= r.viewport, r);

  // 5. ☰ List at tablet width: the view switcher is fully visible; step rows are lean.
  await page.setViewportSize({ width: 1024, height: 768 });
  r = await page.evaluate(() => {
    _switchTab(document.querySelector('.tab[data-tab="projects"]')); selectedProjCode = 'pa'; _setProjView('list');
    const c = document.getElementById('projCodeContent');
    const seg = c.querySelector('.board-seg'); const btns = [...seg.querySelectorAll('button')];
    const sr = seg.getBoundingClientRect();
    const rows = [...c.querySelectorAll('.proj-step-row')].filter(x => ['_s1', '_s2', '_s3'].includes(x.dataset.reorderId)).map(x => x.textContent.replace(/\s+/g, ' ').trim());
    return { labels: btns.map(b => b.textContent.trim()), allInside: btns.every(b => { const q = b.getBoundingClientRect(); return q.left >= sr.left - 1 && q.right <= sr.right + 1 && q.width > 30; }),
      oneLine: btns.every(b => b.getBoundingClientRect().height < 34), rows, content: Math.round(c.getBoundingClientRect().right), view: innerWidth };
  });
  step('at 1024px the List view switcher shows all four labels on one line, unclipped',
    JSON.stringify(r.labels) === JSON.stringify(['⌂ Dash', '▬ Timeline', '▦ Boards', '☰ List']) && r.allInside && r.oneLine, r);
  step('a step row shows the step\'s own name only — no repeated task name, no "step" badge, no copy of the task\'s priority; an unnamed step still has a label',
    r.rows.length === 3 && r.rows[0].startsWith('╰ Step tomorrow') && !/Has dated steps/.test(r.rows.join('|')) && !/☑ step/.test(r.rows.join('|')) && !/HIGH/i.test(r.rows.join('|')) && /^╰ step/.test(r.rows[2]), r.rows);

  await done(browser);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });
