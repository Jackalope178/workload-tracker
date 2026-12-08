// The billing ledger (wt_completed) — Dec 2026 audit, lane B, part 1.
// Invariants:
//   · ↩ Undo Audit reverses only what that audit run did; time logged after
//     it is untouched, and if an entry the run changed has moved on since,
//     the undo refuses instead of restoring a snapshot (L1)
//   · an Undo never puts a second entry on one step (L2)
//   · a step/session entry is locked on the Timesheet (no edit, no delete,
//     a 🔒 that says where to change it); a relay-leg entry may have its
//     hours/date/name corrected but not its code, and deleting asks (L3)
//   · editing an entry on an archived / deleted project keeps that project (L4)
//   · Complete on a co-assigned task from the Team tab logs through the
//     completion form; someone else's task never bills to me (L5)
//   · a log entry needs a date (L8); hours with no (live) project show on a
//     "No project" line and count in the Allocations TOTAL (L9)
//   · rolling a month forward never creates budget out of an overspend (L11)
//   · the audit import's parsers refuse impossible hours and dates (F16)
// Each check reads the ledger itself: entry counts, hours and references.
const { launch, step, done } = require('./_lib');

(async () => {
  const day0 = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const ym = day0.slice(0, 7);
  const { browser, page } = await launch({
    wt_projects_meta: {
      lib: { label: 'Library Program', color: '#60a5fa', billingCode: 'T-26-051', subCodes: [{ id: 's1', code: '1', label: 'Plan' }], tags: [] },
      old: { label: 'Old', color: '#999', billingCode: 'T-20-001', subCodes: [], tags: [], archivedAt: '2026-11-01' }
    },
    wt_project_order: ['lib', 'old'],
    wt_persons: ['Ana'],
    wt_allocations: { ['lib|s1|' + ym]: 40, 'lib|s1|2026-10': 10, 'lib||2026-09': 2, 'lib||2026-10': 1, 'lib|s1|2026-08': 10 },
    wt_tasks: [
      { id: '_t1', name: 'Report', project: 'lib', subCode: '', priority: 'med', due: day0, est: 3, category: '', notes: '', timer: 0, timerStart: null, completed: false },
      { id: '_t2', name: 'Steps', project: 'lib', subCode: '', priority: 'med', due: ym + '-28', est: 2, category: '', notes: '', timer: 0, timerStart: null, completed: false,
        blocks: [{ id: '_b1', date: day0, hours: 2, desc: 's', done: false }] },
      { id: '_co', name: 'Co-assigned', project: 'lib', subCode: '', priority: 'med', due: day0, est: 4, category: '', notes: '', timer: 0, timerStart: null, completed: false, delegatedTo: ['Me', 'Ana'] },
      { id: '_an', name: 'Ana only', project: 'lib', subCode: '', priority: 'med', due: day0, est: 2, category: '', notes: '', timer: 0, timerStart: null, completed: false, delegatedTo: ['Ana'] }
    ],
    wt_bigprojs: [], wt_team: [],
    wt_completed: [
      { id: 'c1', name: 'x', project: 'lib', subCode: '', dateCompleted: '2026-08-03', estHours: 0, actualHours: 2, category: '' },
      { id: 'c2', name: 'y', project: 'lib', subCode: '', dateCompleted: '2026-08-04', estHours: 0, actualHours: 3, category: '' },
      { id: 'rv', name: 'Deliv — Review', project: 'lib', subCode: 's1', dateCompleted: day0, estHours: 1, actualHours: 2, category: '', _deliverableId: '_dX', _relayRef: '_dX#st1' },
      { id: 'h', name: 'archived work', project: 'old', subCode: '', dateCompleted: day0, estHours: 0, actualHours: 6, category: '' },
      { id: 'np', name: 'no project', project: '', subCode: '', dateCompleted: day0, estHours: 0, actualHours: 4, category: '' },
      { id: 'gn', name: 'deleted project', project: 'gone', subCode: 'x', dateCompleted: day0, estHours: 0, actualHours: 5, category: '' },
      { id: 'o1', name: 'oct overspend', project: 'lib', subCode: 's1', dateCompleted: '2026-10-10', estHours: 0, actualHours: 15, category: '' },
      { id: 'o2', name: 'sep overspend', project: 'lib', subCode: '', dateCompleted: '2026-09-10', estHours: 0, actualHours: 4, category: '' },
      { id: 'o3', name: 'aug underspend', project: 'lib', subCode: 's1', dateCompleted: '2026-08-10', estHours: 0, actualHours: 6, category: '' }
    ],
    wt_active_tab: 'timesheet'
  });
  const sum = arr => arr.reduce((a, c) => a + (Number(c.actualHours) || 0), 0);

  // ── L1: the auditor's sequence — 2h on the ledger, audit adds 2h, then a 3h
  //    task and a 2h step are logged, then ↩ Undo Audit. Expected 7h, not 2h.
  let r = await page.evaluate(() => {
    const sum = a => a.reduce((x, c) => x + (Number(c.actualHours) || 0), 0);
    const aug = () => completed.filter(c => c.id === 'c1' || c._tsaRef || c.name === 'Report' || c._blockRef);
    const sheet = [['Date', 'Job', 'Hours'], ['2026-08-03', 'T-26-051 Library Program', 4]];
    const plan = _buildTsAuditPlan(sheet, _tsaDetectColumns(sheet[0]), sheet[0]);
    _tsAuditPlan = plan; plan.groupsCache = _tsaComputeGroups(plan);
    _commitTsAuditPlan();
    const afterAudit = sum(aug());
    openCompletionModal('_t1'); document.getElementById('compBillable').value = '3'; confirmComplete();
    openBlockCompletionModal('_t2', '_b1'); confirmComplete();
    const before = { h: sum(aug()), n: completed.length };
    _undoTsAuditImport();
    const t2 = tasks.find(t => t.id === '_t2');
    return { afterAudit, before, after: { h: sum(aug()), n: completed.length },
      reportKept: completed.some(c => c.name === 'Report' && c.actualHours === 3),
      stepEntryKept: !!completed.find(c => c.id === t2.blocks[0].entryId && c._blockRef === '_t2__b1'),
      auditGone: !completed.some(c => c._tsaRef) };
  });
  step('L1 undo removes only the audit\'s own +2h: ledger 9h → 7h (was → 2h), one entry fewer',
    r.afterAudit === 4 && r.before.h === 9 && r.after.h === 7 && r.after.n === r.before.n - 1, r);
  step('L1 the 3h task entry and the 2h step entry logged after the audit survive the undo; the step\'s entryId still resolves',
    r.reportKept && r.stepEntryKept && r.auditGone, r);

  // L1 cut + refusal: an audit that CUT a hand entry restores exactly that
  // cut; an audit whose created entry was edited afterwards refuses.
  r = await page.evaluate(() => {
    const run = (rows, applyAll) => {
      const sheet = [['Date', 'Job', 'Hours'], ...rows];
      const plan = _buildTsAuditPlan(sheet, _tsaDetectColumns(sheet[0]), sheet[0]);
      _tsAuditPlan = plan; plan.groupsCache = _tsaComputeGroups(plan);
      if (applyAll) plan.groupsCache.forEach(g => g.days.forEach(d => { if (d.actionable) d.action = 'apply'; }));
      _commitTsAuditPlan();
    };
    run([['2026-08-04', 'T-26-051 Library Program', 1]], true);       // cuts c2 3h → 1h
    const cut = completed.find(c => c.id === 'c2').actualHours;
    const n1 = completed.length;
    _undoTsAuditImport();
    const restored = completed.find(c => c.id === 'c2').actualHours;
    const nAfterCutUndo = completed.length;
    run([['2026-08-05', 'T-26-051 Library Program', 2]], false);      // adds a 2h entry
    const made = completed.find(c => c._tsaRef && c.dateCompleted === '2026-08-05');
    made.actualHours = 1.5; save('wt_completed', completed);          // edited by hand afterwards
    const n2 = completed.length, h2 = completed.reduce((a, c) => a + c.actualHours, 0);
    _undoTsAuditImport();
    return { cut, restored, n1, nAfterCutUndo, refused: { n: completed.length === n2, h: completed.reduce((a, c) => a + c.actualHours, 0) === h2, kept: !!completed.find(c => c.id === made.id) }, toast: document.getElementById('syncToastMsg').textContent };
  });
  step('L1 undo of a cut puts back exactly the hours it took (c2 3h → 1h → 3h)', r.cut === 1 && r.restored === 3 && r.nAfterCutUndo === r.n1, r);
  step('L1 undo refuses when an entry the audit made was edited since — ledger untouched, plain message', r.refused.n && r.refused.h && r.refused.kept && /Can't undo this audit/.test(r.toast), r);

  // ── L2: log a 2h step → un-tick → log again → click the still-visible Undo.
  r = await page.evaluate(() => {
    const t = tasks.find(t => t.id === '_t2');
    if (t.blocks[0].done) openBlockCompletionModal('_t2', '_b1');      // un-tick the L1 log first
    _deleteUndo = null;
    openBlockCompletionModal('_t2', '_b1'); confirmComplete();         // log 2h
    openBlockCompletionModal('_t2', '_b1');                            // un-tick (undo toast)
    openBlockCompletionModal('_t2', '_b1'); document.getElementById('compBillable').value = '2'; confirmComplete(); // re-log 2h
    _undoDelete();                                                     // Undo within 8s
    const refs = completed.filter(c => c._blockRef === '_t2__b1');
    return { entries: refs.length, hours: refs.reduce((a, c) => a + c.actualHours, 0), entryIdOk: refs.length === 1 && t.blocks[0].entryId === refs[0].id, toast: document.getElementById('syncToastMsg').textContent };
  });
  step('L2 undo after re-logging a step leaves ONE entry for it (2h, not 4h), and the step points at it',
    r.entries === 1 && r.hours === 2 && r.entryIdOk, r);
  step('L2 the void undo says so', /Undo skipped/.test(r.toast), r.toast);

  // ── L3: locked entries on the Timesheet.
  r = await page.evaluate(() => {
    const t = tasks.find(t => t.id === '_t2');
    const e = completed.find(c => c._blockRef === '_t2__b1');
    const before = { n: completed.length, h: e.actualHours };
    openEditTsEntry(e.id);
    const opened = document.getElementById('tsEntryModal').classList.contains('open');
    // Even a forced save through the form leaves it alone.
    editingTsEntryId = e.id; document.getElementById('tsEntryName').value = 'x'; document.getElementById('tsEntryDate').value = '2026-08-01';
    document.getElementById('tsEntryActual').value = '7'; saveTsEntry(); closeTsEntryModal();
    deleteTsEntry(e.id);
    const e2 = completed.find(c => c.id === e.id);
    tsView = 'period'; renderTimesheet();
    const lockIcons = document.querySelectorAll('#timesheetList .ts-entry-lock').length;
    const delBtnForStep = !!document.querySelector(`#timesheetList [onclick="deleteTsEntry('${e.id}')"]`);
    return { opened, before, after: { n: completed.length, h: e2 && e2.actualHours, date: e2 && e2.dateCompleted }, stepDone: t.blocks[0].done, entryLinked: t.blocks[0].entryId === e.id, lockIcons, delBtnForStep, toast: document.getElementById('syncToastMsg').textContent };
  });
  step('L3 a step\'s entry can\'t be edited or deleted from the Timesheet: still 2h, same date, same count; the step stays linked',
    !r.opened && r.after.n === r.before.n && r.after.h === 2 && r.after.date !== '2026-08-01' && r.stepDone && r.entryLinked, r);
  step('L3 its row shows a 🔒 (no ×) and the message says to un-tick the step on its task', r.lockIcons >= 1 && !r.delBtnForStep && /un-tick the step on its task/.test(r.toast), r);

  r = await page.evaluate(() => {
    openEditTsEntry('rv');
    const projDisabled = document.getElementById('tsEntryProject').disabled, scDisabled = document.getElementById('tsEntrySubCode').disabled;
    document.getElementById('tsEntryActual').value = '1,5';
    document.getElementById('tsEntryDate').value = '2026-12-01';
    document.getElementById('tsEntryProject').value = 'old';
    saveTsEntry();
    const e = completed.find(c => c.id === 'rv');
    const edited = { h: e.actualHours, d: e.dateCompleted, p: e.project, sc: e.subCode, ref: e._relayRef };
    let asked = '';
    window.confirm = m => { asked = m; return false; };
    deleteTsEntry('rv');
    const keptOnNo = completed.some(c => c.id === 'rv');
    window.confirm = m => { asked = m; return true; };
    const n0 = completed.length;
    deleteTsEntry('rv');
    return { projDisabled, scDisabled, edited, keptOnNo, asked, removedOnYes: !completed.some(c => c.id === 'rv') && completed.length === n0 - 1 };
  });
  step('L3 a relay-leg entry: hours and date can be corrected (2h → 1.5h), its project and sub-code cannot (fields disabled, value kept)',
    r.projDisabled && r.scDisabled && r.edited.h === 1.5 && r.edited.d === '2026-12-01' && r.edited.p === 'lib' && r.edited.sc === 's1' && r.edited.ref === '_dX#st1', r);
  step('L3 deleting a relay-leg entry asks first; No keeps it, Yes removes it', r.keptOnNo && /relay leg/.test(r.asked) && r.removedOnYes, r);

  // ── L4: edit-without-change keeps an archived / deleted project.
  r = await page.evaluate(() => {
    const out = {};
    ['h', 'gn', 'np'].forEach(id => {
      openEditTsEntry(id);
      out[id] = { sel: document.getElementById('tsEntryProject').value };
      saveTsEntry();
      const e = completed.find(c => c.id === id);
      out[id].project = e.project; out[id].subCode = e.subCode;
    });
    return out;
  });
  step('L4 an unchanged save keeps the archived project ("old"), the deleted one ("gone" + its sub-code) and an empty one',
    r.h.sel === 'old' && r.h.project === 'old' && r.gn.project === 'gone' && r.gn.subCode === 'x' && r.np.project === '', r);

  // ── L8 / new-entry rules.
  r = await page.evaluate(() => {
    const n0 = completed.length;
    openAddTsEntryModal();
    document.getElementById('tsEntryName').value = 'no date';
    document.getElementById('tsEntryDate').value = '';
    document.getElementById('tsEntryProject').value = 'lib';
    document.getElementById('tsEntryActual').value = '4';
    saveTsEntry();
    const err = document.querySelector('#tsEntryModal .form-error.visible')?.textContent || '';
    closeTsEntryModal();
    return { n0, n1: completed.length, err };
  });
  step('L8 a log entry with no date is refused (ledger count unchanged)', r.n1 === r.n0 && /day this time was worked/.test(r.err), r);

  // ── L5: Complete from the Team tab on a task I'm on.
  r = await page.evaluate((day0) => {
    const planned = id => plannedItems(day0, day0).filter(p => String(p.id).startsWith(id)).reduce((a, p) => a + p.hours, 0);
    const before = { planned: planned('_co'), n: completed.length };
    const orig = showDropdown; let cb;
    showDropdown = (a, items, cur, f) => { cb = f; };
    showDelegatedTaskStatusDropdown({ stopPropagation() {}, currentTarget: document.body }, '_co');
    cb('complete');
    return new Promise(res => setTimeout(() => {
      const modalOpen = document.getElementById('completionModal').classList.contains('open');
      const stillOpenTask = tasks.some(t => t.id === '_co' && !t.completed);
      const mid = { planned: planned('_co'), n: completed.length };
      confirmComplete();                                   // prefilled 4h
      const entry = completed.find(c => c.name === 'Co-assigned');
      // Someone else's task: completes on the spot, bills nothing to me.
      showDelegatedTaskStatusDropdown({ stopPropagation() {}, currentTarget: document.body }, '_an');
      showDropdown = orig;
      const n2 = completed.length;
      cb('complete');
      res({ before, modalOpen, stillOpenTask, mid, entry: entry && { h: entry.actualHours, p: entry.project }, after: { planned: planned('_co'), n: completed.length }, anaDone: tasks.find(t => t.id === '_an').completed, anaBilled: completed.length - n2 });
    }, 20));
  }, day0);
  step('L5 Complete on a co-assigned task opens the completion form instead of dropping my 4h (still planned, nothing billed yet)',
    r.modalOpen && r.stillOpenTask && r.mid.planned === 4 && r.mid.n === r.before.n, r);
  step('L5 confirming logs exactly one 4h entry and the plan drops to 0', r.entry && r.entry.h === 4 && r.after.n === r.before.n + 1 && r.after.planned === 0, r);
  step('L5 a task that is entirely someone else\'s still completes from the Team tab with nothing billed', r.anaDone === true && r.anaBilled === 0, r);

  // ── L9: "No project" line on the Timesheet and in the Allocations TOTAL.
  r = await page.evaluate((ym) => {
    tsView = 'period'; renderTimesheet();
    const codes = [...document.querySelectorAll('#timesheetList .ts-entry-code')].map(x => x.textContent.trim());
    renderAllocations();
    const noProj = document.querySelector('#allocGrid .alloc-noproj-row');
    const mi = Number(ym.slice(5, 7));
    const totalCell = document.querySelector('#allocGrid tr.alloc-total-row').children[mi].innerText.replace(/\s+/g, ' ');
    const monthLogged = completed.filter(c => (c.dateCompleted || '').slice(0, 7) === ym && !(PROJECTS[c.project] && PROJECTS[c.project].archivedAt)).reduce((a, c) => a + c.actualHours, 0);
    return { codes, noProjRow: noProj ? noProj.innerText.replace(/\s+/g, ' ') : null, totalCell, monthLogged };
  }, ym);
  step('L9 Timesheet groups the empty and deleted-project hours under "No project"', r.codes.includes('No project') && !r.codes.includes('gone') && !r.codes.includes(''), r.codes);
  step('L9 Allocations has a "No project" row and TOTAL counts every non-archived hour logged this month',
    !!r.noProjRow && /9(\.0)?h/.test(r.noProjRow) && Number((r.totalCell.match(/([\d.]+)h logged/) || [])[1]) === r.monthLogged, r);

  // ── L11: rollover never creates budget.
  r = await page.evaluate(() => {
    const tot = () => Object.entries(allocations).filter(([k]) => k.startsWith('lib|')).reduce((a, [, v]) => a + v, 0);
    const t0 = tot();
    _rollRemainingForward('lib', 's1', '2026-10');                 // 10 allocated, 15 logged, Nov empty
    const a = { t: tot(), oct: allocations['lib|s1|2026-10'], nov: allocations['lib|s1|2026-11'] || 0, ro: _allocRollovers['lib|s1|2026-11'] || 0 };
    _rollRemainingForward('lib', '', '2026-09');                   // 2 allocated, 4 logged, Oct holds 1
    const b = { t: tot(), sep: allocations['lib||2026-09'], oct: allocations['lib||2026-10'] || 0, ro: _allocRollovers['lib||2026-10'] };
    _rollRemainingForward('lib', 's1', '2026-08');                 // 10 allocated, 6 logged → 4 forward
    const c = { t: tot(), aug: allocations['lib|s1|2026-08'], sep: allocations['lib|s1|2026-09'] };
    return { t0, a, b, c };
  });
  step('L11 an overspend with no budget next month is refused: total budget unchanged (no 5h out of nothing)',
    r.a.t === r.t0 && r.a.oct === 10 && r.a.nov === 0 && r.a.ro === 0, r);
  step('L11 an overspend borrows only what next month holds (2 + 1 → Sep 3, Oct 0; logged −1, total unchanged)',
    r.b.t === r.t0 && r.b.sep === 3 && r.b.oct === 0 && r.b.ro === -1, r);
  step('L11 an underspend still rolls forward (Aug 10 → 6, Sep +4, total unchanged)', r.c.t === r.t0 && r.c.aug === 6 && r.c.sep === 4, r);

  // ── F16: impossible import values are unreadable, real ones still read.
  r = await page.evaluate(() => {
    const H = ['1:75', '1e9', '-2', '25', 'N/A', '1:30', '4:00', '1h 0m', '90m', '3 hours', '3.5 hrs', 2.5, 30];
    const D = ['02/30/2026', '13/45/2026', '2026-02-30', '2026-13-01', '30-Feb-2026', '08/03/2026', '2026-08-03', 'Aug 3, 2026', '3-Aug-2026', '02/28/26'];
    return { h: Object.fromEntries(H.map(v => [String(v), _tsaParseHours(v)])), d: Object.fromEntries(D.map(v => [v, _tsaParseDate(v)])) };
  });
  const expH = { '1:75': null, '1e9': null, '-2': null, '25': null, 'N/A': null, '1:30': 1.5, '4:00': 4, '1h 0m': 1, '90m': 1.5, '3 hours': 3, '3.5 hrs': 3.5, '2.5': 2.5, '30': null };
  const expD = { '02/30/2026': null, '13/45/2026': null, '2026-02-30': null, '2026-13-01': null, '30-Feb-2026': null, '08/03/2026': '2026-08-03', '2026-08-03': '2026-08-03', 'Aug 3, 2026': '2026-08-03', '3-Aug-2026': '2026-08-03', '02/28/26': '2026-02-28' };
  const badH = Object.keys(expH).filter(k => r.h[k] !== expH[k]);
  const badD = Object.keys(expD).filter(k => r.d[k] !== expD[k]);
  step('F16 import hours: 1:75, 1e9, -2, 25 and 30 are unreadable; 1:30, 4:00, 1h 0m, 90m, 3 hours, 3.5 hrs read right', badH.length === 0, badH.length ? badH.map(k => `${k}→${r.h[k]}`) : r.h);
  step('F16 import dates: 30 February and month 13 are unreadable; real dates in every format still read', badD.length === 0, badD.length ? badD.map(k => `${k}→${r.d[k]}`) : r.d);

  await done(browser);
})();
