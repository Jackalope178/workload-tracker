// Math invariant #7: hand-off moves hours exactly once. Task hand-off deletes
// the source; done steps (billed when ticked) stay out of the est while open
// steps ride along; recurring items refuse. (Sessions/subtasks were retired
// Dec 2026 — their refuse-with-open-subtasks and subtask-drains-parent paths
// no longer exist.)
const { launch, step, done } = require('./_lib');

(async () => {
  const { browser, page } = await launch({
    wt_persons: ['Jordan K'],
    wt_projects_meta: { overhead: { label: 'Overhead', color: '#4a7', billingCode: 'T-0', subCodes: [{ id: 'sc1', code: '1', label: 'Prep' }], tags: [] } },
    wt_tasks: [
      { id: '_t1', name: 'Hand me off', project: 'overhead', subCode: 'sc1', priority: 'high',
        due: '2026-07-15', est: 2, completed: false, timer: 0, timerStart: null },
      { id: '_t2', name: 'Recurring standup', project: 'overhead', subCode: '', priority: 'med',
        due: '2026-07-06', est: 0.5, completed: false, timer: 0, timerStart: null,
        recurrence: { type: 'weekly', daysOfWeek: [1], skips: [], overrides: {} } },
      // A task with steps: one done (billed, linked entry _c1) and one open.
      { id: '_t3', name: 'Stepped report', project: 'overhead', subCode: 'sc1', priority: 'med',
        due: '2026-07-22', est: 4, completed: false, timer: 0, timerStart: null, blocks: [
          { id: '_k1', desc: 'Done step', date: '2026-07-14', hours: 1, done: true, entryId: '_c1' },
          { id: '_k2', desc: 'Open step', date: '2026-07-21', hours: 2, done: false }
        ] }
    ],
    wt_bigprojs: [],
    wt_completed: [
      { id: '_c1', name: 'Stepped report', project: 'overhead', subCode: 'sc1', dateCompleted: '2026-07-14',
        estHours: 1, actualHours: 1, category: '', _blockRef: '_t3__k1' }
    ]
  });

  // 1. Task hand-off: source deleted, deliverable seeded Work(them)→Review(Me), Capacity drops it
  let r = await page.evaluate(() => {
    openEditModal('_t1');
    handoffTaskAsDeliverable('Jordan K');
    const item = teamItems.find(i => i.name === 'Hand me off');
    return {
      taskGone: !tasks.some(t => t.id === '_t1'),
      relay: item && item.relay.map(s => ({ kind: s.kind, who: s.who, est: s.est })),
      plannedJul: plannedItems('2026-07-01', '2026-07-31').filter(i => i.name.includes('Hand me off')).map(i => ({ h: i.hours, fut: !!i._relayFuture }))
    };
  });
  step('task hand-off deletes the source', r.taskGone);
  step('relay pre-seeded Work(Jordan, 2h) → Review(Me)',
    r.relay && r.relay[0].who === 'Jordan K' && r.relay[0].est === 2 && r.relay[1].who === 'Me', r.relay);
  step('their 2h leaves my Capacity; MY 0.25h future review leg holds (exactly one entry)',
    r.plannedJul.length === 1 && r.plannedJul[0].h === 0.25 && r.plannedJul[0].fut, r.plannedJul);
  await page.evaluate(() => { document.getElementById('editTeamModal').classList.remove('open'); });

  // 2. Recurring task refuses
  r = await page.evaluate(() => {
    _switchTab(document.querySelector('.tab[data-tab="tasks"]'));
    openEditModal('_t2');
    showTaskHandoffDropdown({ stopPropagation() {}, currentTarget: document.body });
    return {
      still: tasks.some(t => t.id === '_t2'),
      toast: document.getElementById('syncToastMsg')?.textContent || ''
    };
  });
  step('recurring task refuses hand-off with the Assign-to hint', r.still && /Recurring/i.test(r.toast), r.toast);
  await page.evaluate(() => closeEditModal());

  // 3. Task with steps: DONE step hours stay out of the deliverable est (they
  //    were billed when ticked); open step hours ride along; the source and
  //    its plan leave Capacity; the done step's ledger entry is untouched.
  r = await page.evaluate(() => {
    _switchTab(document.querySelector('.tab[data-tab="projects"]'));
    openEditModal('_t3');   // est 4h, one done 1h step, one open 2h step
    handoffTaskAsDeliverable('Jordan K');
    const item = teamItems.find(i => i.name === 'Stepped report');
    const e = completed.find(c => c.id === '_c1');
    return {
      est: item && item.est,
      workLeg: item && item.relay[0].est,
      taskGone: !tasks.some(t => t.id === '_t3'),
      plannedMine: plannedItems('2026-07-01', '2026-07-31')
        .filter(i => (i.id || '').startsWith('_t3') || /Open step|Done step/.test(i.name || '')).length,
      entry: e && { h: e.actualHours, ref: e._blockRef }
    };
  });
  step('task hand-off est excludes done-step hours (4 − 1 = 3h), work leg carries it',
    r.taskGone && r.est === 3 && r.workLeg === 3, r);
  step('no step of the handed-off task stays in my Capacity', r.plannedMine === 0, r.plannedMine);
  step('the done step\'s billed entry stays in the ledger, unchanged (1h, linked)',
    r.entry && r.entry.h === 1 && r.entry.ref === '_t3__k1', r.entry);

  await done(browser);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });
