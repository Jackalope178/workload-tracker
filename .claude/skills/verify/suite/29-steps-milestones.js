// Steps, milestones and pinch points (Dec 2026). Steps are the task's
// blocks[] made first-class: a step can be a bare checklist line (no date,
// no hours) or a dated/houred bite. Invariants: an undated open step's hours
// stay in the parent's remainder (capacity never loses them); a dated step
// with hours lands on its day; a 0h step ticks with no modal and no ledger
// entry; the estimate rises to cover its steps; empty rows drop, named ones
// stay; a ◆ milestone is a date with 0h that refuses steps, completes at 0h,
// and draws as its own shape on the timeline (row + program line); the form
// keeps Start in the core row and previews the timeline; pinch weeks come
// from forward-fill numbers and never write.
const { launch, step, done } = require('./_lib');

const pad = n => String(n).padStart(2, '0');
const ds = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const isWd = d => d.getDay() !== 0 && d.getDay() !== 6;
function wd(n) { const d = new Date(); d.setHours(0, 0, 0, 0); while (!isWd(d)) d.setDate(d.getDate() + 1); let k = 0; while (k < n) { d.setDate(d.getDate() + 1); if (isWd(d)) k++; } return ds(d); }
const W = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(wd);

(async () => {
  const { browser, page } = await launch({
    wt_active_tab: 'tasks',
    wt_persons: ['Jordan K'],
    wt_projects_meta: { pa: { label: 'Prog A', color: '#4a7', billingCode: 'T-1', subCodes: [{ id: 'sc1', code: '1', label: 'Design' }] } },
    wt_tasks: [
      { id: '_t1', name: 'Stepped task', project: 'pa', subCode: 'sc1', priority: 'med', due: W[8], createdAt: W[0], est: 8, completed: false, timer: 0, timerStart: null,
        blocks: [
          { id: '_s1', desc: 'Outline', date: W[2], hours: 2, done: false },
          { id: '_s2', desc: 'Draft', date: '', hours: 3, done: false },
          { id: '_s3', desc: 'Send for review', date: '', hours: 0, done: false },
          { id: '_s4', desc: 'Marker only', date: W[5], hours: 0, done: false }
        ] },
      { id: '_m1', name: 'Board approval', project: 'pa', subCode: 'sc1', priority: 'high', due: W[6], est: 0, milestone: true, completed: false, timer: 0, timerStart: null }
    ]
  });

  // 1. Hours math: only dated/done steps leave the parent.
  let r = await page.evaluate((W) => {
    const t = tasks.find(x => x.id === '_t1');
    const pl = plannedItems(W[0], W[10]).filter(p => p.id.startsWith('_t1'));
    return { child: _childPlannedHours(t), own: _ownPlannedHours(t), rows: pl.map(p => [p.id, p.date, p.hours]), total: pl.reduce((a, p) => a + p.hours, 0) };
  }, W);
  step('only the dated 2h step leaves the parent; the undated 3h stays in the 6h remainder', r.child === 2 && r.own === 6, r);
  step('planned rows = the 2h step on its day + 6h on the due date (total 8h); 0h dated step adds no row', r.rows.length === 2 && r.total === 8 && r.rows.some(x => x[1] === W[2] && x[2] === 2) && r.rows.some(x => x[1] === W[8] && x[2] === 6), r.rows);

  // 2. My Tasks: only dated steps get rows; the badge opens the inline checklist; a 0h step ticks with no modal or entry.
  r = await page.evaluate(() => {
    _switchTab(document.querySelector('.tab[data-tab="tasks"]'));
    // Weeks beyond next week park as one-line stubs — peek them open the way a user would.
    { let s, n = 0; while ((s = document.querySelector('#taskList .week-stub:not(.open)')) && n++ < 50) s.click(); }
    const stepRows = [...document.querySelectorAll('#taskList .task-row')].filter(e => e.textContent.includes('☑ step')).map(e => e.querySelector('.task-name').textContent.trim());
    const badge = document.querySelector('.task-row[data-id="_t1"] .steps-badge');
    const badgeTxt = badge && badge.textContent;
    badge.click();
    const list = [...document.querySelectorAll('.task-row[data-id="_t1"] .task-step')].map(e => e.querySelector('.task-step-name').textContent);
    const before = completed.length;
    openBlockCompletionModal('_t1', '_s3');
    const s3 = tasks.find(x => x.id === '_t1').blocks.find(b => b.id === '_s3');
    const modalOpen = document.getElementById('completionModal').classList.contains('open');
    const ms = document.querySelector('.task-row[data-id="_m1"] .ms-badge');
    return { stepRows, badgeTxt, list, ticked: s3.done === true, noEntry: completed.length === before && !s3.entryId, modalOpen, msBadge: !!ms };
  });
  step('dated steps get their own rows (Outline, Marker only); undated ones do not', r.stepRows.length === 2 && r.stepRows.some(n => n.includes('Outline')) && !r.stepRows.some(n => n.includes('Draft')), r.stepRows);
  step('☑ 0/4 badge opens the inline checklist with all four steps', (r.badgeTxt || '').includes('0/4') && r.list.join('|') === 'Outline|Draft|Send for review|Marker only', r);
  step('a 0h step ticks on the spot: no modal, no ledger entry', r.ticked && r.noEntry && !r.modalOpen, r);
  step('a milestone row carries the ◆ badge', r.msBadge);

  // 3. A step with hours still logs through the modal and links its entry (lock-in unchanged).
  r = await page.evaluate(() => {
    openBlockCompletionModal('_t1', '_s1');
    const open = document.getElementById('completionModal').classList.contains('open');
    const title = document.getElementById('compModalTitle').textContent;
    document.getElementById('compBillable').value = 2;
    confirmComplete();
    const b = tasks.find(x => x.id === '_t1').blocks.find(x => x.id === '_s1');
    const e = completed.find(c => c.id === b.entryId);
    return { open, title, done: b.done, ref: e && e._blockRef, hours: e && e.actualHours, own: _ownPlannedHours(tasks.find(x => x.id === '_t1')) };
  });
  step('a houred step opens "Log Step", bills once and links _blockRef; the remainder is unchanged', r.open && r.title === 'Log Step' && r.done && r.ref === '_t1__s1' && r.hours === 2 && r.own === 6, r);

  // 4. The form: Start in the core row, steps in core, Enter adds, space evenly, estimate rises, preview text.
  r = await page.evaluate((W) => {
    openEditModal('_t1');
    const startCore = !document.getElementById('editStart').closest('.edit-sec');
    const stepsCore = !document.getElementById('editBlocksList').closest('.edit-sec');
    const rows0 = document.querySelectorAll('#editBlocksList .step-row').length;
    const inp = document.getElementById('editStepNew'); inp.value = 'Final polish';
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    const rows1 = document.querySelectorAll('#editBlocksList .step-row').length;
    const stillOpen = document.getElementById('editTaskModal').classList.contains('open');
    blkAddRow();   // an empty row that must drop on save
    stepsSpaceEvenly();
    const dated = _blockDraft.filter(b => b.desc && b.date).length;
    const lastOpenDate = _blockDraft.filter(b => !b.done && b.desc).map(b => b.date).sort().pop();
    const draft = _blockDraft.find(b => b.desc === 'Draft'); draft.hours = 9;   // 2 (done) + 9 = 11h > est 8
    _syncStepsSummary();
    const summary = document.getElementById('editBlocksSummary').textContent;
    const preview = document.getElementById('editTlPreviewText').textContent;
    const bar = !!document.querySelector('#editTlPreview .tlp-bar');
    saveEditTask();
    const t = tasks.find(x => x.id === '_t1');
    return { startCore, stepsCore, rows0, rows1, stillOpen, dated, lastOpenDate, summary, preview, bar, est: t.est, n: t.blocks.length, names: t.blocks.map(b => b.desc), doneKept: t.blocks.find(b => b.id === '_s1').hours };
  }, W);
  step('Start and Steps live in the core form, not behind a toggle', r.startCore && r.stepsCore, r);
  step('typing a step + Enter adds it and keeps the form open', r.rows0 === 4 && r.rows1 === 5 && r.stillOpen, r);
  // (Send for review was ticked undated in step 2, so 4 of the 5 named steps carry dates; the empty row is skipped)
  step('📅 Space evenly dates every named open step, the last on the due date, skipping empty rows', r.dated === 4 && r.lastOpenDate === W[8], r);
  step('the summary warns the estimate will rise; the preview describes the bar', r.summary.includes('estimate rises') && r.preview.includes('bar') && r.bar, { summary: r.summary, preview: r.preview });
  step('save raises the estimate to cover the steps (11h), drops the empty row, never re-rounds the logged step', r.est === 11 && r.n === 5 && !r.names.includes('') && r.doneKept === 2, r);

  // 4b. Review fixes: the estimate floor holds on hand-off math and inline edits; a milestone tick keeps existing steps visible.
  r = await page.evaluate(() => {
    const t = tasks.find(x => x.id === '_t1');            // est 11, steps sum 11
    const stepH = t.blocks.reduce((a, b) => a + (b.hours || 0), 0);
    const cell = document.createElement('div'); cell.textContent = '11h'; document.body.appendChild(cell);
    inlineEditEst(cell, 'task', '_t1');
    const inp = cell.querySelector('input'); inp.value = 4;
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); inp.blur();
    const afterInline = tasks.find(x => x.id === '_t1').est; cell.remove();
    openEditModal('_t1');
    document.getElementById('editMilestone').checked = true; _syncMilestoneUi();
    const stepsStillVisible = document.getElementById('editStepsGroup').style.display !== 'none';
    document.getElementById('editMilestone').checked = false; _syncMilestoneUi();
    closeEditModal();
    return { stepH, afterInline, stepsStillVisible };
  });
  step('an inline estimate edit can never go below the hours its steps claim (4h typed, stays 11h)', r.stepH === 11 && r.afterInline === 11, r);
  step('ticking ◆ on a task that has steps keeps them visible so they can be removed', r.stepsStillVisible, r);

  // 5. Milestone rules: refuses steps, saves at 0h, completes at 0h with no hours billed.
  r = await page.evaluate(() => {
    openEditModal('_m1');
    const checked = document.getElementById('editMilestone').checked;
    const estDisabled = document.getElementById('editEst').disabled;
    const stepsHidden = document.getElementById('editStepsGroup').style.display === 'none';
    const preview = document.getElementById('editTlPreviewText').textContent;
    _blockDraft.push({ id: 'x', desc: 'nope', date: '', hours: 0, done: false });
    saveEditTask();
    const refused = document.getElementById('editTaskModal').classList.contains('open') && !tasks.find(x => x.id === '_m1').blocks;
    _blockDraft = [];
    document.getElementById('editEst').value = 5;
    saveEditTask();
    const m = tasks.find(x => x.id === '_m1');
    openCompletionModal('_m1');
    const prefill = document.getElementById('compBillable').value;
    confirmComplete();
    const entry = completed.find(c => c.name === 'Board approval');
    return { checked, estDisabled, stepsHidden, preview, refused, est: m.est, ms: m.milestone, prefill, billed: entry ? entry.actualHours : 'none' };
  });
  step('the milestone form greys the estimate, hides steps, and previews a milestone flag', r.checked && r.estDisabled && r.stepsHidden && r.preview.includes('milestone'), r);
  step('a milestone refuses steps and always saves at 0h', r.refused && r.est === 0 && r.ms === true, r);
  step('completing a milestone prefills 0h and bills nothing', String(r.prefill) === '0' && r.billed === 0, r);

  // 6. Timeline: step rows, milestone shape on its row and the program line, + buttons, steps toggle.
  r = await page.evaluate(() => {
    tasks.push({ id: '_m2', name: 'Submit permit', project: 'pa', subCode: 'sc1', priority: 'high', due: tasks.find(x => x.id === '_t1').due, est: 0, milestone: true, completed: false, timer: 0, timerStart: null });
    save('wt_tasks', tasks);
    _switchTab(document.querySelector('.tab[data-tab="projects"]'));
    _setProjView('timeline');
    const stepRows = [...document.querySelectorAll('.tl-row.tl-step')];
    const marks = stepRows.map(e => !!e.querySelector('.tl-stepmark') || (e.classList.contains('done') && !!e.querySelector('.tl-undated')));
    const msRow = document.querySelector('.tl-row[data-key="task:_m2"]');
    const res = {
      nStepRows: stepRows.length, allMarked: marks.every(Boolean),
      chip: document.querySelector('.tl-row[data-key="task:_t1"] .recur-badge')?.textContent,
      msShape: !!(msRow && msRow.querySelector('.tl-ms .tl-ms-shape')), msLabel: msRow && msRow.querySelector('.tl-ms-lbl')?.textContent, msNoBar: msRow && !msRow.querySelector('.tl-bar'),
      progFlag: document.querySelectorAll('.tl-proj .tl-ms.mini').length,
      addBtns: document.querySelectorAll('.tl-add').length,
      localOnly: !SYNC_KEYS.includes('wt_tl_steps')
    };
    _tlToggleSteps();
    res.folded = document.querySelectorAll('.tl-row.tl-step').length === 0 && document.querySelectorAll('.tl-row[data-key="task:_t1"] .tl-blk').length > 0;
    _tlToggleSteps();
    return res;
  });
  step('each step is a row under its task with its date marked; ☑ chip counts done/total', r.nStepRows === 5 && r.allMarked && (r.chip || '').includes('/5'), r);
  step('a milestone draws its own diamond + label (no bar) and repeats on the program line', r.msShape && (r.msLabel || '').includes('Submit permit') && r.msNoBar && r.progFlag === 1, r);
  step('＋ buttons on program and sub-code rows; ☑ Steps folds rows into ticks (device-local)', r.addBtns >= 2 && r.folded && r.localOnly, r);

  // 7. Pinch points: a week whose deadlines outrun the room is flagged, with the item, an assign button and team room; read-only.
  r = await page.evaluate((W) => {
    tasks.push({ id: '_big', name: 'Huge thing', project: 'pa', subCode: 'sc1', priority: 'med', due: W[1], est: 60, completed: false, timer: 0, timerStart: null });
    save('wt_tasks', tasks);
    const before = localStorage.getItem('wt_tasks');
    const pinch = _tlPinch(forwardFill());
    renderProjTimeline();
    const card = document.querySelector('.tl-pinch-card');
    const same = before === localStorage.getItem('wt_tasks');
    return { n: pinch.length, level: pinch[0] && pinch[0].level, hasItem: pinch.some(p => p.items.some(i => i.id === '_big')), late: pinch.some(p => p.late.some(i => i.id === '_big')),
      card: !!card, cardCls: card && card.className, name: card && [...card.querySelectorAll('.tl-pinch-name')].map(e => e.textContent).join('|'),
      assign: !!(card && card.querySelector('button[onclick*="showTaskAssignDropdown"]')), room: card && card.querySelector('.tl-pinch-room')?.textContent,
      bands: document.querySelectorAll('.tl-pinchband').length, same };
  }, W);
  step('60h due tomorrow makes its week a red pinch point that names it as unable to fit', r.n >= 1 && r.level === 'over' && r.hasItem && r.late && r.card && r.cardCls.includes('over') && r.name.includes('Huge thing'), r);
  step('the pinch card offers ↗ assign and shows who has room; the week is shaded on the timeline; nothing is written', r.assign && (r.room || '').includes('Jordan K') && r.bands >= 1 && r.same, r);

  await done(browser);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });
