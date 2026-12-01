// Sessions & subtasks retired (Dec 2026). _migrateBigProjsToTasks() runs at
// init and converts whatever is left in wt_bigprojs into tasks with steps.
// Invariants: ids are reused (session → task, subtask → step), so a second
// run or a stale copy pushed back never duplicates; planned hours are
// conserved — the ONE deliberate change is that an undated subtask's hours,
// which planned nowhere before, now ride the task's due date like any
// undated step; a subtask a step can't hold becomes its own task and its
// hours leave the parent once; a done subtask's ledger entry gains _blockRef
// and keeps _srcRef, so un-ticking the step still retracts it; no ledger
// entry is created, deleted or re-valued; a done+billed session of mine is
// retired (the entry is the record); a done session with OPEN subtasks is
// left alone; a device-local safety copy is written first; the UI can no
// longer create sessions or subtasks. Also: a completed task plans nothing.
const { launch, step, done } = require('./_lib');

const pad = n => String(n).padStart(2, '0');
const ds = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const isWd = d => d.getDay() !== 0 && d.getDay() !== 6;
function wd(n) { const d = new Date(); d.setHours(0, 0, 0, 0); while (!isWd(d)) d.setDate(d.getDate() + 1); let k = 0; while (k < n) { d.setDate(d.getDate() + 1); if (isWd(d)) k++; } return ds(d); }
const W = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(wd);
const HOLD_YM = (() => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + 2); return d.getFullYear() + '-' + pad(d.getMonth() + 1); })();
const END = (() => { const d = new Date(); d.setDate(d.getDate() + 120); return ds(d); })();

const SEED_TASKS = [
  { id: '_tOpen', name: 'Plain task', project: 'pa', subCode: 'sc1', priority: 'med', due: W[5], est: 1, completed: false, timer: 0, timerStart: null },
  { id: '_tDone', name: 'Marked complete elsewhere', project: 'pa', subCode: 'sc1', priority: 'med', due: W[5], est: 2, completed: true, timer: 0, timerStart: null }
];
const SEED_COMPLETED = [
  { id: '_e_a3', name: 'Rollout: Research', project: 'pa', subCode: 'sc1', dateCompleted: W[0], estHours: 1.5, actualHours: 1.5, category: '', _srcRef: 'sub__bp1__sA__a3' },
  { id: '_e_C', name: 'Rollout: Old session', project: 'pa', subCode: 'sc1', dateCompleted: W[0], estHours: 3, actualHours: 3.25, category: '', _srcRef: 'sess__bp1__sC' },
  { id: '_e_x', name: 'Unrelated', project: 'pa', subCode: 'sc1', dateCompleted: W[0], estHours: 1, actualHours: 1, category: '' }
];
const SEED_BP = [
  { id: '_bp1', name: 'Rollout', project: 'pa', defaultSubCode: 'sc1', members: ['Jordan K', 'Sam New'], sessions: [
    { id: '_sA', num: 1, desc: 'Kickoff', date: W[8], hours: 10, done: false, subCode: '', priority: 'high', waiting: 'legal sign-off', notes: 'check scope', subtasks: [
      { id: '_a1', desc: 'Agenda', date: W[2], hours: 2, done: false, subCode: 'sc1', priority: 'med' },
      { id: '_a2', desc: 'Undated bit', date: '', hours: 1, done: false, subCode: '', priority: 'med' },
      { id: '_a3', desc: 'Research', date: W[0], hours: 1.5, done: true, entryId: '_e_a3', subCode: 'sc1' },
      { id: '_a4', desc: 'Vendor call', date: W[4], hours: 2, done: false, subCode: 'sc1', delegatedTo: ['Jordan K'] },
      { id: '_a5', desc: 'Other code', date: W[3], hours: 1, done: false, subCode: 'sc2' }
    ] },
    { id: '_sB', num: 2, desc: 'Weekly sync', date: W[1], hours: 1, done: false, subCode: 'sc1', priority: 'med', recurrence: { type: 'weekly', endDate: null, daysOfWeek: [new Date(W[1] + 'T12:00:00').getDay()] }, subtasks: [
      { id: '_b1', desc: 'Prep notes', date: W[2], hours: 0.5, done: false, subCode: 'sc1' }
    ] },
    { id: '_sC', num: 3, desc: 'Old session', date: W[0], hours: 3, done: true, entryId: '_e_C', subCode: 'sc1', subtasks: [] },
    { id: '_sD', num: 4, desc: 'Their finished bit', date: W[0], hours: 4, done: true, subCode: 'sc1', delegatedTo: ['Jordan K'], completedAt: W[0], subtasks: [] },
    { id: '_sE', num: 5, desc: 'Done but loose ends', date: W[0], hours: 2, done: true, subCode: 'sc1', subtasks: [
      { id: '_e1', desc: 'Still open', date: W[6], hours: 1, done: false, subCode: 'sc1' }
    ] }
  ] },
  { id: '_bp2', name: 'Other', project: 'pa', sessions: [
    { id: '_sF', num: 1, desc: 'Parked piece', date: '', allocMonth: HOLD_YM, hours: 6, done: false, subCode: 'sc2', priority: 'low', timer: 120, timerStart: 1700000000000, subtasks: [] }
  ] }
];

(async () => {
  const { browser, page } = await launch({
    wt_active_tab: 'projects',
    wt_proj_view: '"list"',
    wt_persons: ['Jordan K'],
    wt_projects_meta: { pa: { label: 'Prog A', color: '#4a7', billingCode: 'T-1', subCodes: [{ id: 'sc1', code: '1', label: 'Design' }, { id: 'sc2', code: '2', label: 'Build' }] } },
    wt_tasks: SEED_TASKS,
    wt_completed: SEED_COMPLETED,
    wt_team: [],
    wt_bigprojs: SEED_BP,
    wt_boards: [{ id: '_bd1', projKey: 'pa', scId: 'sc1', createdAt: W[0] }],
    wt_board_cards: [
      { id: '_c1', boardId: '_bd1', kind: 'ref', x: 20, y: 20, w: 180, h: 90, z: 1, ref: { type: 'session', id: '_sA', projId: '_bp1', label: 'Kickoff' } },
      { id: '_c2', boardId: '_bd1', kind: 'ref', x: 220, y: 20, w: 180, h: 90, z: 2, ref: { type: 'subtask', id: '_a1', projId: '_bp1', sessionId: '_sA', label: 'Agenda' } },
      { id: '_c3', boardId: '_bd1', kind: 'ref', x: 420, y: 20, w: 180, h: 90, z: 3, ref: { type: 'subtask', id: '_a4', projId: '_bp1', sessionId: '_sA', label: 'Vendor call' } },
      { id: '_c4', boardId: '_bd1', kind: 'ref', x: 620, y: 20, w: 180, h: 90, z: 4, ref: { type: 'session', id: '_sC', projId: '_bp1', label: 'Old session' } },
      { id: '_c5', boardId: '_bd1', kind: 'note', x: 20, y: 140, w: 180, h: 90, z: 5, color: 'yellow', text: 'a plain thought' }
    ]
  });

  // 1. A completed task plans nothing (the planner fix the migration leans on).
  let r = await page.evaluate(([from, to]) => plannedItems(from, to).filter(p => p.id === '_tDone' || p.id === '_tOpen').map(p => [p.id, p.hours]), [W[0], END]);
  step('a task flagged completed plans nothing; the open one still does', JSON.stringify(r) === JSON.stringify([['_tOpen', 1]]), r);

  // 2. The store: everything convertible left wt_bigprojs; the done-with-open-subtasks session stayed, untouched.
  r = await page.evaluate(() => ({
    bps: bigProjs.map(b => [b.id, b.sessions.map(s => s.id)]),
    heldSame: JSON.stringify(bigProjs[0] && bigProjs[0].sessions[0]),
    stored: JSON.parse(localStorage.getItem('wt_bigprojs')).map(b => b.sessions.length),
    noTaskForHeld: !tasks.some(t => t.id === '_sE' || t.id === '_e1')
  }));
  step('only the done session with an open subtask stays in wt_bigprojs, byte-for-byte',
    JSON.stringify(r.bps) === JSON.stringify([['_bp1', ['_sE']]]) && r.heldSame === JSON.stringify(SEED_BP[0].sessions[4]) && JSON.stringify(r.stored) === '[1]' && r.noTaskForHeld, r);

  // 3. Session → task with the same id; subtasks → steps with the same ids.
  r = await page.evaluate(() => {
    const t = tasks.find(x => x.id === '_sA') || {};
    return { name: t.name, project: t.project, subCode: t.subCode, priority: t.priority, due: t.due, est: t.est, notes: t.notes, waiting: t.waiting,
      createdAt: t.createdAt === undefined, completed: t.completed, blocks: (t.blocks || []).map(b => [b.id, b.desc, b.date, b.hours, b.done, b.entryId || null]) };
  });
  step('open session → task: same id, "Project: desc" name, default sub-code, hours → est minus promoted subtasks, waiting folded into notes, no guessed createdAt',
    r.name === 'Rollout: Kickoff' && r.project === 'pa' && r.subCode === 'sc1' && r.priority === 'high' && r.due === W[8] && r.est === 7
    && r.notes === '⏳ legal sign-off · check scope' && r.waiting === '' && r.createdAt && r.completed === false, r);
  step('plain subtasks → steps with their ids, dates and hours; the done one keeps its entry link',
    JSON.stringify(r.blocks) === JSON.stringify([['_a1', 'Agenda', W[2], 2, false, null], ['_a2', 'Undated bit', '', 1, false, null], ['_a3', 'Research', W[0], 1.5, true, '_e_a3']]), r.blocks);

  // 4. Subtasks a step can't hold → their own tasks.
  r = await page.evaluate(() => {
    const g = id => { const t = tasks.find(x => x.id === id); return t ? { name: t.name, est: t.est, due: t.due, subCode: t.subCode, del: t.delegatedTo || null, recur: t.recurrence ? t.recurrence.type : null, blocks: (t.blocks || []).length } : null; };
    return { a4: g('_a4'), a5: g('_a5'), b1: g('_b1'), sB: g('_sB') };
  });
  step('delegated subtask and other-code subtask → own tasks (people and code kept)',
    r.a4 && r.a4.name === 'Rollout: Vendor call' && r.a4.est === 2 && JSON.stringify(r.a4.del) === '["Jordan K"]' && r.a4.due === W[4]
    && r.a5 && r.a5.subCode === 'sc2' && r.a5.est === 1 && r.a5.due === W[3], r);
  step('recurring session → recurring task with its full hours and no steps; its subtask → own task',
    r.sB && r.sB.recur === 'weekly' && r.sB.est === 1 && r.sB.blocks === 0 && r.sB.due === W[1] && r.b1 && r.b1.est === 0.5 && r.b1.due === W[2] && !r.b1.recur, r);

  // 5. Done sessions: billed + mine → retired; delegated → completed task; nothing in the ledger changes value.
  r = await page.evaluate((seed) => {
    const by = id => completed.find(c => c.id === id);
    const strip = e => { const c = Object.assign({}, e); delete c._blockRef; return c; };
    const ym = (tasks.find(x => x.id === '_sD') || {}).completedAt || '';
    return {
      noTaskC: !tasks.some(t => t.id === '_sC'),
      sD: (() => { const t = tasks.find(x => x.id === '_sD'); return t ? { completed: t.completed, completedAt: t.completedAt, est: t.est, del: t.delegatedTo } : null; })(),
      meter: _personCompletedHoursByCode('Jordan K', ym.slice(0, 7)),
      len: completed.length,
      sameValues: seed.every(s => JSON.stringify(strip(by(s.id))) === JSON.stringify(s)),
      a3ref: by('_e_a3')._blockRef, a3src: by('_e_a3')._srcRef, cRef: by('_e_C')._blockRef || null, cSrc: by('_e_C')._srcRef,
      locked: _tsaEntryLocked(by('_e_C')) && _tsaEntryLocked(by('_e_a3')),
      dPlans: plannedItems('2000-01-01', '2100-01-01').some(p => p.id === '_sD')
    };
  }, SEED_COMPLETED);
  step('done + billed + mine → retired: no task, its ledger entry untouched and still locked', r.noTaskC && r.cRef === null && r.cSrc === 'sess__bp1__sC' && r.locked, r);
  step('done + delegated → task with completed: true and its completedAt; it plans nothing',
    r.sD && r.sD.completed === true && r.sD.completedAt === W[0] && r.sD.est === 4 && !r.dPlans, r.sD);
  step('ledger: same rows, same values; the done subtask\'s entry gained _blockRef and kept _srcRef',
    r.len === SEED_COMPLETED.length && r.sameValues && r.a3ref === '_sA__a3' && r.a3src === 'sub__bp1__sA__a3', r);

  // 6. Hours conservation, measured with the app's own planner on the pre-migration data (from the safety copy).
  r = await page.evaluate(([from, to, seedTasks]) => {
    const sum = () => {
      _invalidatePlannedCache();
      const out = { dated: 0, hold: 0, byDate: {} };
      plannedItems(from, to).forEach(p => {
        if (p._allocHold) { out.hold += p.hours; return; }
        out.dated += p.hours; out.byDate[p.date] = (out.byDate[p.date] || 0) + p.hours;
      });
      return out;
    };
    const after = sum();
    const keepT = tasks, keepB = bigProjs;
    const copy = JSON.parse(localStorage.getItem('wt_bigprojs_premigration'));
    tasks = JSON.parse(JSON.stringify(seedTasks)); bigProjs = JSON.parse(JSON.stringify(copy[0].bigProjs));
    const before = sum();
    tasks = keepT; bigProjs = keepB; _invalidatePlannedCache();
    const diff = {};
    new Set(Object.keys(before.byDate).concat(Object.keys(after.byDate))).forEach(d => {
      const x = (after.byDate[d] || 0) - (before.byDate[d] || 0); if (Math.abs(x) > 1e-9) diff[d] = x;
    });
    return { before: before.dated, after: after.dated, holdBefore: before.hold, holdAfter: after.hold, diff, copies: copy.length, sessionsInCopy: copy[0].bigProjs.reduce((a, b) => a + b.sessions.length, 0) };
  }, [W[0], END, SEED_TASKS]);
  step('planned hours conserved day by day — the only change is the undated subtask\'s 1h now riding the task\'s due date',
    JSON.stringify(r.diff) === JSON.stringify({ [W[8]]: 1 }) && Math.abs(r.after - r.before - 1) < 1e-9, r);
  step('month hold carried over with the same hours', r.holdBefore === 6 && r.holdAfter === 6, { before: r.holdBefore, after: r.holdAfter });

  // 7. Timer, roster, safety copy.
  r = await page.evaluate(() => {
    const t = tasks.find(x => x.id === '_sF') || {};
    return { timer: t.timer, timerStart: t.timerStart, allocMonth: t.allocMonth, due: t.due, name: t.name,
      running: _allRunningTimers().map(x => x.type + ':' + x.id),
      persons: PERSONS.slice(), stored: JSON.parse(localStorage.getItem('wt_persons')),
      copyKeySynced: SYNC_KEYS.includes('wt_bigprojs_premigration'), copyStamped: !!localStorage.getItem('_ts_wt_bigprojs_premigration') };
  });
  step('a running session timer keeps running on the task; the hold month carries over',
    r.timer === 120 && r.timerStart === 1700000000000 && r.allocMonth === HOLD_YM && r.due === '' && r.name === 'Other: Parked piece' && r.running.includes('task:_sF'), r);
  step('project member missing from the roster is added once; existing names are not doubled',
    JSON.stringify(r.persons) === JSON.stringify(['Jordan K', 'Sam New']) && JSON.stringify(r.stored) === JSON.stringify(['Jordan K', 'Sam New']), r.persons);
  step('safety copy is device-local (not a sync key, no sync timestamp)', !r.copyKeySynced && !r.copyStamped, r);

  // 8. Board links follow the item; a link to a retired session stays a "no longer exists" card.
  r = await page.evaluate(() => {
    const g = id => { const c = boardCards.find(x => x.id === id); return c ? { ref: c.ref || null, found: c.ref ? _boardRefResolve(c.ref).found : null, text: c.text || null } : null; };
    return { c1: g('_c1'), c2: g('_c2'), c3: g('_c3'), c4: g('_c4'), c5: g('_c5') };
  });
  step('linked cards: session → its task, plain subtask → the parent task, promoted subtask → its own task; labels kept',
    JSON.stringify(r.c1.ref) === JSON.stringify({ type: 'task', id: '_sA', label: 'Kickoff' }) && r.c1.found
    && JSON.stringify(r.c2.ref) === JSON.stringify({ type: 'task', id: '_sA', label: 'Agenda' }) && r.c2.found
    && JSON.stringify(r.c3.ref) === JSON.stringify({ type: 'task', id: '_a4', label: 'Vendor call' }) && r.c3.found, r);
  step('a link to a retired session is left alone (renders as "no longer exists", thought not lost); stickies untouched',
    r.c4.ref.type === 'session' && r.c4.found === false && r.c4.ref.label === 'Old session' && r.c5.text === 'a plain thought', r);

  // 9. Idempotent: a second run changes nothing and writes no second copy.
  r = await page.evaluate(() => {
    const snap = () => ['wt_tasks', 'wt_bigprojs', 'wt_completed', 'wt_board_cards', 'wt_persons', 'wt_bigprojs_premigration'].map(k => localStorage.getItem(k)).join('|');
    const before = snap();
    const ret = _migrateBigProjsToTasks();
    return { ret, same: before === snap() };
  });
  step('second run is a no-op (returns null, nothing written)', r.ret === null && r.same, r);

  // 10. A stale device pushes the old sessions back: nothing duplicates, the retired one stays retired.
  r = await page.evaluate(() => {
    const copy = JSON.parse(localStorage.getItem('wt_bigprojs_premigration'));
    const tBefore = JSON.stringify(tasks), cBefore = JSON.stringify(completed);
    bigProjs = JSON.parse(JSON.stringify(copy[0].bigProjs));
    const ret = _migrateBigProjsToTasks();
    const ids = tasks.map(t => t.id);
    return { ret, tasksSame: tBefore === JSON.stringify(tasks), ledgerSame: cBefore === JSON.stringify(completed), dupes: ids.length - new Set(ids).size,
      left: bigProjs.map(b => b.sessions.map(s => s.id)), copies: JSON.parse(localStorage.getItem('wt_bigprojs_premigration')).length };
  });
  step('stale copy pushed back: tasks and ledger unchanged, no duplicate ids, only the held session remains',
    r.tasksSame && r.ledgerSame && r.dupes === 0 && JSON.stringify(r.left) === JSON.stringify([['_sE']]) && r.ret && r.ret.stale >= 3 && r.ret.tasks === 0, r);

  // 11. Un-ticking a migrated done step retracts its entry, exactly like a native step (Math invariant #8).
  r = await page.evaluate(() => {
    const own0 = _ownPlannedHours(tasks.find(x => x.id === '_sA'));
    openBlockCompletionModal('_sA', '_a3');
    const t = tasks.find(x => x.id === '_sA'); const b = t.blocks.find(x => x.id === '_a3');
    return { done: b.done, entryId: b.entryId || null, entryGone: !completed.some(c => c.id === '_e_a3'), ledger: completed.length, own0, own1: _ownPlannedHours(t) };
  });
  step('un-tick a migrated done step → its entry is retracted and its date holds the hours again (no logged + planned double count)',
    r.done === false && r.entryId === null && r.entryGone && r.ledger === SEED_COMPLETED.length - 1 && r.own0 === 3.5 && r.own1 === 3.5, r);

  // 12. Stage A — nothing in the UI creates sessions or subtasks any more.
  r = await page.evaluate(() => {
    selectedProjCode = 'pa'; _setProjView('list');
    const panel = document.getElementById('panel-projects');
    const html = panel.innerHTML;
    return { addTask: [...panel.querySelectorAll('button')].some(b => b.textContent.trim() === '+ Add Task'),
      addProject: html.includes('openAddProjectModal'), addSub: html.includes('openAddSubtaskModal'), auto: html.includes('autoPlanSessionRemainder'),
      heldRow: html.includes('Done but loose ends'), taskRow: html.includes('Rollout: Kickoff') };
  });
  step('☰ List offers + Add Task; no Add Project, add-subtask or auto-plan buttons; the held session and the converted task both show',
    r.addTask && !r.addProject && !r.addSub && !r.auto && r.heldRow && r.taskRow, r);

  // 13. Resolving the held session (tick its last open subtask off the books) lets the next run convert it.
  r = await page.evaluate(() => {
    const s = bigProjs[0].sessions[0];
    s.subtasks[0].done = true;                    // the owner ticks the loose end
    const ret = _migrateBigProjsToTasks();
    const t = tasks.find(x => x.id === '_sE');
    return { ret, left: bigProjs.length, task: t ? { completed: t.completed, steps: (t.blocks || []).map(b => [b.id, b.done]) } : null,
      stored: localStorage.getItem('wt_bigprojs'), copies: JSON.parse(localStorage.getItem('wt_bigprojs_premigration')).length };
  });
  step('once its open subtask is ticked, the held session converts and wt_bigprojs is empty',
    r.left === 0 && r.stored === '[]' && r.task && r.task.completed === true && JSON.stringify(r.task.steps) === JSON.stringify([['_e1', true]]), r);

  await done(browser);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });
