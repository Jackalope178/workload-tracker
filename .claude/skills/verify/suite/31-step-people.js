// Step people (Dec 2026). A step can carry delegatedTo[] like a task.
// Invariants: a step handed ENTIRELY to others leaves my Capacity — its hours
// come out of the task's remainder (dated or not) and it plans no row of its
// own; co-assigned with 'Me' it stays mine (invariant #11); ticking someone
// else's step never opens the completion modal and never writes to my ledger,
// it stamps completedAt so THEIR allocation meter counts it; a co-assigned
// step logs through the modal as before and also stamps completedAt; a step
// with people is its own row on the Team tab and its hours come out of the
// parent task's Team figure (never both); "waiting on" is display-only and
// follows the written order; the form's picker edits the draft without
// re-rendering the step list; done steps' people are locked (picker AND Team
// reassign); names and step text are escaped everywhere they render. Part 2
// (cross-assignment, from an independent review): a step that names Me inside
// a task handed to someone else is still my work; completing a task keeps it
// (completed) when it carries steps other people finished, so their meters
// keep the hours; a step shared with me cannot be closed from the Team tab
// without logging my time; a task with other people's open steps refuses the
// whole-task hand-off.
const { launch, step, done } = require('./_lib');

const pad = n => String(n).padStart(2, '0');
const ds = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const isWd = d => d.getDay() !== 0 && d.getDay() !== 6;
function wd(n) { const d = new Date(); d.setHours(0, 0, 0, 0); while (!isWd(d)) d.setDate(d.getDate() + 1); let k = 0; while (k < n) { d.setDate(d.getDate() + 1); if (isWd(d)) k++; } return ds(d); }
const W = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(wd);
const EVIL = `Eve"><img src=x onerror="window.__xss=1">`;

(async () => {
  const { browser, page } = await launch({
    wt_active_tab: 'tasks',
    wt_persons: ['Josh', 'Jordan K', EVIL],
    wt_projects_meta: { pa: { label: 'Prog A', color: '#4a7', billingCode: 'T-1', subCodes: [{ id: 'sc1', code: '1', label: 'Design' }] } },
    wt_tasks: [
      { id: '_t1', name: 'Permit package', project: 'pa', subCode: 'sc1', priority: 'high', due: W[8], createdAt: W[0], est: 10, completed: false, timer: 0, timerStart: null,
        blocks: [
          { id: '_k1', desc: 'Pull survey data', date: W[2], hours: 3, done: false, delegatedTo: ['Josh'] },
          { id: '_k2', desc: 'Draft narrative', date: W[4], hours: 2, done: false, delegatedTo: ['Me', 'Jordan K'] },
          { id: '_k3', desc: 'Assemble exhibits', date: '', hours: 2, done: false },
          { id: '_k4', desc: 'Stamp drawings', date: '', hours: 1, done: false, delegatedTo: ['Josh'] },
          { id: '_k5', desc: 'Final read', date: '', hours: 0, done: false }
        ] },
      // A task handed to Jordan whose one step belongs to Josh: the step's hours must not sit on both boards.
      { id: '_t2', name: 'Jordan owns this', project: 'pa', subCode: 'sc1', priority: 'med', due: W[6], est: 5, completed: false, timer: 0, timerStart: null, delegatedTo: ['Jordan K'],
        blocks: [{ id: '_j1', desc: 'Josh bit', date: W[6], hours: 2, done: false, delegatedTo: ['Josh'] }] }
    ],
    wt_completed: [], wt_team: [], wt_bigprojs: []
  });
  const ALL = ['2000-01-01', '2100-01-01'];

  // 1. Capacity math.
  let r = await page.evaluate(([from, to]) => {
    const t = tasks.find(x => x.id === '_t1');
    const rows = plannedItems(from, to).filter(p => p.id.startsWith('_t1')).map(p => [p.id, p.date, p.hours]);
    // the same task with nobody on its steps — what I would carry alone
    const keep = t.blocks; t.blocks = keep.map(b => { const c = { ...b }; delete c.delegatedTo; return c; }); _invalidatePlannedCache();
    const alone = plannedItems(from, to).filter(p => p.id.startsWith('_t1')).reduce((a, p) => a + p.hours, 0);
    t.blocks = keep; _invalidatePlannedCache();
    return { own: _ownPlannedHours(t), child: _childPlannedHours(t), rows, mine: rows.reduce((a, x) => a + x[2], 0), alone, theirsOpen: _stepsTheirsOpenHours(t), ownPeople: _stepsOwnPeopleHours(t) };
  }, ALL);
  step('steps handed entirely to others leave my plan — dated (3h) and undated (1h) alike; the co-assigned step stays mine',
    r.own === 4 && r.mine === 6 && r.alone === 10 && r.theirsOpen === 4 && r.ownPeople === 6
    && JSON.stringify(r.rows) === JSON.stringify([['_t1', W[8], 4], ['_t1__k2', W[4], 2]]), r);

  // 2. Waiting-on follows the written order and is display-only.
  r = await page.evaluate(() => {
    const t = tasks.find(x => x.id === '_t1');
    return { k1: _stepWaitingOn(t, '_k1'), k2: _stepWaitingOn(t, '_k2'), k3: _stepWaitingOn(t, '_k3'), k5: _stepWaitingOn(t, '_k5'), task: _taskWaitingOn(t) };
  });
  step('the step after an open step that is someone else\'s is "waiting on" them; later steps of mine are not; the task waits while its first open step is theirs',
    JSON.stringify(r) === JSON.stringify({ k1: [], k2: ['Josh'], k3: [], k5: ['Josh'], task: ['Josh'] }), r);

  // 3. My Tasks: their dated step is not a row in my day; mine shows people + the waiting chip; the checklist names everyone.
  r = await page.evaluate(() => {
    _stepsOpen.add('_t1'); renderTasks();
    // Weeks beyond next week park as one-line stubs — peek them open the way a user would.
    { let s, n = 0; while ((s = document.querySelector('#taskList .week-stub:not(.open)')) && n++ < 50) s.click(); }
    const rows = [...document.querySelectorAll('#panel-tasks .task-row')].map(x => x.textContent.replace(/\s+/g, ' ').trim());
    const list = [...document.querySelectorAll('#panel-tasks .task-step')].map(x => x.textContent.replace(/\s+/g, ' ').trim());
    // step day-rows start with ╰; the parent task's row is the one holding the checklist
    const parent = [...document.querySelectorAll('#panel-tasks .task-row')].find(x => x.querySelector('.task-steps'));
    return { theirRow: rows.some(x => x.startsWith('╰ Pull survey data')), mineRow: rows.find(x => x.startsWith('╰ Draft narrative')) || '',
      list, taskRow: parent ? parent.querySelector('.task-name').textContent.replace(/\s+/g, ' ').trim() : '' };
  });
  step('My Tasks: no day row for Josh\'s step; my shared step shows 📌 Me + Jordan + "after Josh"',
    !r.theirRow && /Me/.test(r.mineRow) && /Jordan K/.test(r.mineRow) && /after Josh/.test(r.mineRow), r.mineRow);
  step('the task\'s checklist lists every step with its people and marks Josh\'s as not my hours; the task row carries ⏳ Josh',
    r.list.length === 5 && /Josh/.test(r.list[0]) && /not your hours/.test(r.list[0]) && /not your hours/.test(r.list[3]) && !/not your hours/.test(r.list[1]) && /⏳ Josh/.test(r.taskRow), r.list);

  // 4. The form: the picker edits the draft, never re-renders the list, and the summary names what leaves.
  r = await page.evaluate(() => {
    openEditModal('_t1');
    const names = document.querySelectorAll('#editBlocksList .step-name');
    names[2].dataset.mark = 'kept'; names[2].value = 'Assemble exhibits (typing…)';   // an un-committed edit in progress
    const pills0 = document.getElementById('stepWho0').textContent.trim();
    document.getElementById('stepWho2').click();
    const open = document.getElementById('assignDropdown').classList.contains('open');
    const opts = [...document.querySelectorAll('#assignDropdown .assign-dd-item')].map(x => x.textContent.trim());
    stepWhoToggle('Josh');
    const names2 = document.querySelectorAll('#editBlocksList .step-name');
    const out = { pills0, open, opts: opts.length, stillOpen: document.getElementById('assignDropdown').classList.contains('open'),
      mark: names2[2].dataset.mark, typed: names2[2].value, btn: document.getElementById('stepWho2').textContent.trim(),
      summary: document.getElementById('editBlocksSummary').textContent, savedYet: JSON.stringify(tasks.find(x => x.id === '_t1').blocks[2].delegatedTo || null) };
    closeAssignDropdown();
    return out;
  });
  step('form: each step row has a people button; picking someone updates that button and the summary without re-rendering the row being typed in; nothing is saved yet',
    /Josh/.test(r.pills0) && r.open && r.opts === 4 && r.stillOpen && r.mark === 'kept' && r.typed === 'Assemble exhibits (typing…)' && /Josh/.test(r.btn)
    && /6\.0h with Josh — off your Capacity/.test(r.summary) && r.savedYet === 'null', r);
  r = await page.evaluate(([from, to]) => {
    document.querySelectorAll('#editBlocksList .step-name')[2].value = 'Assemble exhibits';
    saveEditTask();
    const t = tasks.find(x => x.id === '_t1');
    return { who: t.blocks[2].delegatedTo, own: _ownPlannedHours(t), mine: plannedItems(from, to).filter(p => p.id.startsWith('_t1')).reduce((a, p) => a + p.hours, 0),
      toast: document.getElementById('syncToastMsg').textContent, est: t.est };
  }, ALL);
  step('saving hands the step off: my plan drops by its 2h, the estimate is unchanged, and a toast says the hours left my Capacity',
    JSON.stringify(r.who) === '["Josh"]' && r.own === 2 && r.mine === 4 && r.est === 10 && /2\.0h of steps handed off/.test(r.toast), r);

  // 5. ↗ on a saved step row writes straight through and names the outcome.
  r = await page.evaluate(([from, to]) => {
    const btn = document.querySelector('#panel-tasks .task-step .step-assign');
    const fake = { stopPropagation() {}, currentTarget: btn || document.body };
    showStepAssignDropdown(fake, '_t1', '_k3');
    stepWhoToggle('Josh');                                   // un-tag → mine again
    const t = tasks.find(x => x.id === '_t1');
    const a = { who: t.blocks[2].delegatedTo || null, toast: document.getElementById('syncToastMsg').textContent, mine: plannedItems(from, to).filter(p => p.id.startsWith('_t1')).reduce((x, p) => x + p.hours, 0) };
    stepWhoToggle('Josh'); stepWhoToggle('Me');              // Josh + Me → co-assigned, stays mine
    const b = { who: t.blocks[2].delegatedTo, toast: document.getElementById('syncToastMsg').textContent, mine: plannedItems(from, to).filter(p => p.id.startsWith('_t1')).reduce((x, p) => x + p.hours, 0) };
    stepWhoToggle('Me');                                     // Josh only again
    closeAssignDropdown();
    return { hasBtn: !!btn, a, b, stored: JSON.parse(localStorage.getItem('wt_tasks')).find(x => x.id === '_t1').blocks[2].delegatedTo };
  }, ALL);
  step('↗ on a step row: un-tagging brings the hours back (toast says so), adding 📌 Me keeps them mine, and it saves each time',
    r.hasBtn && r.a.who === null && r.a.mine === 6 && /back in your Capacity/.test(r.a.toast)
    && JSON.stringify(r.b.who) === '["Josh","Me"]' && r.b.mine === 6 && /stays in your Capacity/.test(r.b.toast) && JSON.stringify(r.stored) === '["Josh"]', r);

  // 6. Ticking someone else's step: no modal, no ledger entry, their meter counts it.
  r = await page.evaluate(() => {
    const ym = today().slice(0, 7);
    openBlockCompletionModal('_t1', '_k1');
    const t = tasks.find(x => x.id === '_t1'); const b = t.blocks[0];
    const a = { done: b.done, at: b.completedAt, modal: document.getElementById('completionModal').classList.contains('open'), ledger: completed.length, entryId: b.entryId || null,
      meter: _personCompletedHoursByCode('Josh', ym)['pa|sc1'] || 0, toast: document.getElementById('syncToastMsg').textContent, k2wait: _stepWaitingOn(t, '_k2'), taskWait: _taskWaitingOn(t) };
    openBlockCompletionModal('_t1', '_k1');   // re-open
    const c = { done: b.done, at: b.completedAt || null, meter: _personCompletedHoursByCode('Josh', ym)['pa|sc1'] || 0, ledger: completed.length };
    openBlockCompletionModal('_t1', '_k1');   // and done again for the steps below
    return { a, c, today: today() };
  });
  step('ticking Josh\'s step: done on the spot, no completion modal, nothing in my ledger, his meter gains its 3h, and my next step stops waiting',
    r.a.done === true && r.a.at === r.today && !r.a.modal && r.a.ledger === 0 && r.a.entryId === null && r.a.meter === 3
    && /nothing logged on your timesheet/.test(r.a.toast) && r.a.k2wait.length === 0 && r.a.taskWait.length === 0, r.a);
  step('re-opening it clears the stamp and his meter; still nothing in my ledger', r.c.done === false && r.c.at === null && r.c.meter === 0 && r.c.ledger === 0, r.c);

  // 7. A co-assigned step still logs MY time through the modal, and the other person's meter counts it too.
  r = await page.evaluate(() => {
    const ym = today().slice(0, 7);
    openBlockCompletionModal('_t1', '_k2');
    const modal = document.getElementById('completionModal').classList.contains('open');
    document.getElementById('compBillable').value = 2;
    document.getElementById('compDate').value = today();
    confirmComplete();
    const t = tasks.find(x => x.id === '_t1'); const b = t.blocks[1];
    const e = completed.find(c => c._blockRef === '_t1__k2');
    const out = { modal, done: b.done, at: b.completedAt, linked: !!(e && b.entryId === e.id), billed: e ? e.actualHours : null, jordan: _personCompletedHoursByCode('Jordan K', ym)['pa|sc1'] || 0 };
    // Team-tab roll-up may not re-open a LOGGED step (billed = frozen); it can re-open an unlogged one.
    _teamObjFromKey('stepdel:_t1:_k2').applyOverall(false);
    out.lockedStillDone = b.done === true && !!b.entryId;
    const k4 = _teamObjFromKey('stepdel:_t1:_k4');
    k4.applyOverall(true); out.k4done = [t.blocks[3].done, t.blocks[3].completedAt, completed.length];
    k4.applyOverall(false); out.k4open = [t.blocks[3].done, t.blocks[3].completedAt || null];
    return out;
  });
  step('a step shared with me logs through the completion modal (2h in my ledger, linked) and Jordan\'s meter counts it',
    r.modal && r.done === true && r.linked && r.billed === 2 && r.jordan === 2 && !!r.at, r);
  step('from the Team tab: a logged step cannot be re-opened (billed = frozen); someone else\'s step completes and re-opens with no ledger entry',
    r.lockedStillDone && r.k4done[0] === true && !!r.k4done[1] && r.k4done[2] === 1 && r.k4open[0] === false && r.k4open[1] === null, r);

  // 8. Team tab: a step with people is its own row; its hours are not also on the task's row.
  r = await page.evaluate(() => {
    _switchTab(document.querySelector('.tab[data-tab="team"]'));
    _teamViewMode = 'list'; _teamHideDelegatedTasks = false; renderTeam();
    const rows = [...document.querySelectorAll('#panel-team .team-row, #panel-team .team-task-row, #panel-team [class*="team-row"]')].map(x => x.textContent.replace(/\s+/g, ' ').trim());
    const text = document.getElementById('panel-team').textContent.replace(/\s+/g, ' ');
    _teamViewMode = 'board'; _teamBoardPerson = 'Josh'; renderTeam();
    const josh = document.getElementById('panel-team').textContent.replace(/\s+/g, ' ');
    const joshCards = [...document.querySelectorAll('#panel-team .team-board-card')].map(x => x.textContent.replace(/\s+/g, ' ').trim());
    _teamBoardPerson = 'Jordan K'; renderTeam();
    const jordanCards = [...document.querySelectorAll('#panel-team .team-board-card')].map(x => x.textContent.replace(/\s+/g, ' ').trim());
    return { rows: rows.length, hasStep: text.includes('Stamp drawings · Permit package'), hasJoshBit: text.includes('Josh bit · Jordan owns this'),
      joshBacklog: (josh.match(/Backlog: ([\d.]+)h/) || [])[1], joshCards, jordanCards };
  });
  // Josh's open steps now: _k3 (2h), _k4 (1h), _j1 (2h) — _k1 is done.
  step('Team tab lists each step with people as its own row; Josh\'s board backlog is exactly his open step hours (2 + 1 + 2)',
    r.hasStep && r.hasJoshBit && Number(r.joshBacklog) === 5 && r.joshCards.some(c => c.includes('Assemble exhibits · Permit package')), { backlog: r.joshBacklog, joshCards: r.joshCards });
  step('a task handed to Jordan shows 3h on her board (5h minus Josh\'s 2h step) — the step\'s hours sit on one board only',
    r.jordanCards.some(c => c.includes('Jordan owns this') && /Solo 3h/.test(c)) && !r.jordanCards.some(c => c.includes('Josh bit')), r.jordanCards);

  // 9. Team room counts step people on the step's own day.
  r = await page.evaluate(([d]) => {
    const dt = new Date(d + 'T12:00:00'); const s = new Date(dt); s.setDate(dt.getDate() - dt.getDay()); const e = new Date(s); e.setDate(s.getDate() + 6);
    const f = x => x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
    const room = _teamRoomWeek(f(s), f(e));
    const expect = p => { let h = 0; tasks.forEach(t => { if (t.completed) return; const del = normDelegated(t.delegatedTo);
      if (del.includes(p) && (t.workDate || t.due) >= f(s) && (t.workDate || t.due) <= f(e)) h += Math.max(0, t.est - _stepsOwnPeopleHours(t)) / del.length;
      (t.blocks || []).forEach(b => { const w = _stepWho(b); const on = b.date || t.workDate || t.due; if (!b.done && w.includes(p) && on >= f(s) && on <= f(e)) h += b.hours / w.length; }); }); return h; };
    return { josh: room.find(x => x.p === 'Josh').load, joshExp: expect('Josh'), jordan: room.find(x => x.p === 'Jordan K').load, jordanExp: expect('Jordan K') };
  }, [W[6]]);
  step('"room that week" loads each person with their own steps and the task minus other people\'s steps', r.josh === r.joshExp && r.jordan === r.jordanExp && r.josh > 0 && r.jordan === 3, r);

  // 10. Done steps' people are locked; hostile names and step text never become markup.
  r = await page.evaluate((EVIL) => {
    const t = tasks.find(x => x.id === '_t1');
    const whoBefore = JSON.stringify(t.blocks[1].delegatedTo);
    showStepAssignDropdown({ stopPropagation() {}, currentTarget: document.body }, '_t1', '_k2');   // _k2 is done + logged
    const lockedToast = document.getElementById('syncToastMsg').textContent;
    const opened = document.getElementById('assignDropdown').classList.contains('open');
    stepWhoToggle('Josh');                                    // a toggle that slips through must still change nothing
    const whoSame = whoBefore === JSON.stringify(t.blocks[1].delegatedTo);
    reassignTeamItem('stepdel:_t1:_k2', 'Jordan K', 'Josh');  // nor may the Team-tab ⇄ reassign
    const reassignSame = whoBefore === JSON.stringify(t.blocks[1].delegatedTo);
    t.blocks[4].desc = '<img src=x onerror="window.__xss=2">'; t.blocks[4].delegatedTo = [EVIL]; t.blocks[4].date = today(); t.blocks[4].hours = 1;
    save('wt_tasks', tasks);
    _switchTab(document.querySelector('.tab[data-tab="tasks"]')); _stepsOpen.add('_t1'); renderTasks();
    showStepAssignDropdown({ stopPropagation() {}, currentTarget: document.body }, '_t1', '_k5');     // renders the hostile name in the dropdown
    const dd = document.querySelectorAll('#assignDropdown img').length;
    closeAssignDropdown();
    openEditModal('_t1'); const form = document.querySelectorAll('#editBlocksList img').length; closeEditModal();
    _switchTab(document.querySelector('.tab[data-tab="projects"]')); selectedProjCode = 'pa'; _setProjView('list');
    const list = document.querySelectorAll('#projCodeContent img').length;
    _setProjView('timeline'); const tl = document.querySelectorAll('#panel-projects img').length;
    _switchTab(document.querySelector('.tab[data-tab="team"]')); _teamViewMode = 'list'; renderTeam();
    const team = document.querySelectorAll('#panel-team img').length;
    return { lockedToast, opened, whoSame, reassignSame, dd, form, list, tl, team, tasksImgs: document.querySelectorAll('#panel-tasks img').length };
  }, EVIL);
  await page.waitForTimeout(400);   // give any injected onerror time to fire before reading the flag
  r.xss = await page.evaluate(() => window.__xss || null);
  step('a done step\'s people are locked: no picker, a stray toggle changes nothing, and Team ⇄ reassign is refused',
    /people are locked/.test(r.lockedToast) && !r.opened && r.whoSame && r.reassignSame, r);
  step('hostile person names and step text render as text on every surface (form, picker, My Tasks, ☰ List, ▬ Timeline, Team)',
    r.dd === 0 && r.form === 0 && r.list === 0 && r.tl === 0 && r.team === 0 && r.tasksImgs === 0 && r.xss === null, r);

  await browser.close();

  // ───────────────────────── Part 2: cross-assignment ─────────────────────────
  const B = (id, desc, date, hours, extra) => Object.assign({ id, desc, date, hours, done: false }, extra || {});
  const TK = (id, name, due, est, extra) => Object.assign({ id, name, project: 'pa', subCode: 'sc1', priority: 'med', due, est, completed: false, timer: 0, timerStart: null }, extra || {});
  const today0 = ds(new Date());
  const p2 = await launch({
    wt_active_tab: 'tasks',
    wt_persons: ['Josh', 'Jordan K'],
    wt_projects_meta: { pa: { label: 'Prog A', color: '#4a7', billingCode: 'T-1', subCodes: [{ id: 'sc1', code: '1', label: 'Design' }] } },
    wt_tasks: [
      TK('_x1', 'Handed to Jordan', W[7], 6, { delegatedTo: ['Jordan K'], blocks: [
        B('_m1', 'My bit', W[5], 1.5, { delegatedTo: ['Me'] }), B('_m2', 'Shared bit', '', 1, { delegatedTo: ['Me', 'Josh'] }), B('_m3', 'Jordan bit', W[4], 1)] }),
      TK('_x2', 'Mine, Josh helped', W[6], 5, { blocks: [
        B('_n1', 'Josh finished this', W[0], 3, { delegatedTo: ['Josh'], done: true, completedAt: today0 }), B('_n2', 'Josh still on this', '', 1, { delegatedTo: ['Josh'] }), B('_n3', 'Mine undated', '', 0)] }),
      TK('_x3', 'Has a shared step', W[6], 4, { blocks: [
        B('_s1', 'Shared open', W[3], 2, { delegatedTo: ['Me', 'Josh'] }), B('_s2', 'Josh done', W[0], 1, { delegatedTo: ['Josh'], done: true, completedAt: today0 })] }),
      TK('_x4', 'To hand off', W[8], 3, { blocks: [B('_h1', 'Josh open', '', 1, { delegatedTo: ['Josh'] })] }),
      TK('_x5', 'Plain task', W[6], 1)
    ],
    wt_completed: [], wt_team: [], wt_bigprojs: []
  });
  const pg = p2.page;

  r = await pg.evaluate(([from, to]) => {
    const rows = plannedItems(from, to).filter(p => p.id.startsWith('_x1')).map(p => [p.id, p.date, p.hours]);
    const mt = [...document.querySelectorAll('#panel-tasks .task-row')].map(x => x.textContent.replace(/\s+/g, ' ').trim()).filter(x => x.startsWith('╰'));
    return { rows, mine: mt.filter(x => /Handed to Jordan/.test(x)).map(x => x.slice(0, 22)) };
  }, ALL);
  step('a step that names Me inside a task handed to Jordan is still my work: it plans (on its date, or the task\'s) and has a row in My Tasks; Jordan\'s own step does not',
    JSON.stringify(r.rows) === JSON.stringify([['_x1__m1', W[5], 1.5], ['_x1__m2', W[7], 1]]) && r.mine.length === 2 && r.mine.some(x => x.includes('My bit')) && r.mine.some(x => x.includes('Shared bit')), r);

  r = await pg.evaluate(([from, to]) => {
    const ym = today().slice(0, 7);
    const meter0 = _personCompletedHoursByCode('Josh', ym)['pa|sc1'] || 0;
    openCompletionModal('_x2');
    const hint = document.getElementById('compHint') ? document.getElementById('compHint').textContent : document.getElementById('completionModal').textContent;
    document.getElementById('compBillable').value = 1;
    confirmComplete();
    const t = tasks.find(x => x.id === '_x2');
    openCompletionModal('_x5'); document.getElementById('compBillable').value = 1; confirmComplete();
    _switchTab(document.querySelector('.tab[data-tab="team"]')); _teamViewMode = 'board'; _teamBoardPerson = 'Josh'; _teamHideDelegatedTasks = false; renderTeam();
    const cards = [...document.querySelectorAll('#panel-team .team-board-card')].map(x => x.textContent.replace(/\s+/g, ' ').trim());
    return { kept: !!t, completed: t && t.completed, at: t && t.completedAt, meter0, meter1: _personCompletedHoursByCode('Josh', ym)['pa|sc1'] || 0,
      plans: plannedItems(from, to).some(p => p.id.startsWith('_x2')), plainGone: !tasks.some(x => x.id === '_x5'), ledger: completed.length,
      hintNamesJosh: /Josh/.test(hint), doneCard: cards.some(c => c.includes('Josh finished this') && /Complete/.test(c)), openCard: cards.some(c => c.includes('Josh still on this')) };
  }, ALL);
  step('completing a task that carries a step Josh finished keeps the task (completed, plans nothing) so his meter keeps the 3h; a plain task is still removed',
    r.kept && r.completed === true && !!r.at && r.meter0 === 4 && r.meter1 === 4 && !r.plans && r.plainGone && r.ledger === 2, r);
  step('the completion hint names whose open steps close with it; afterwards his finished step shows Complete on his board and his open one is gone',
    r.hintNamesJosh && r.doneCard && !r.openCard, r);

  r = await pg.evaluate(() => {
    const led0 = completed.length;
    _teamObjFromKey('stepdel:_x3:_s1').applyOverall(true);
    const b = tasks.find(x => x.id === '_x3').blocks[0];
    return { done: b.done, at: b.completedAt || null, led: completed.length - led0, toast: document.getElementById('syncToastMsg').textContent };
  });
  await pg.waitForTimeout(200);
  const modal = await pg.evaluate(() => { const o = document.getElementById('completionModal').classList.contains('open'); const c = _completingCtx && _completingCtx.type + ':' + _completingCtx.blockId; closeCompletionModal(); return { o, c }; });
  step('a step shared with me cannot be closed from the Team tab without logging my time: it stays open and the completion modal opens for it',
    r.done === false && r.at === null && r.led === 0 && /log your time/.test(r.toast) && modal.o && modal.c === 'block:_s1', { r, modal });

  r = await pg.evaluate(() => {
    reassignTeamItem('stepdel:_x3:_s2', 'Josh', 'Me');             // done step → locked
    const locked = JSON.stringify(tasks.find(x => x.id === '_x3').blocks[1].delegatedTo);
    const toast = document.getElementById('syncToastMsg').textContent;
    reassignTeamItem('stepdel:_x4:_h1', 'Josh', 'Jordan K');       // open step → moves
    const moved = JSON.stringify(tasks.find(x => x.id === '_x4').blocks[0].delegatedTo);
    openEditModal('_x4');
    handoffTaskAsDeliverable('Jordan K');
    const out = { locked, toast, moved, stillTask: tasks.some(x => x.id === '_x4'), deliverables: teamItems.length, hoToast: document.getElementById('syncToastMsg').textContent };
    closeEditModal();
    return out;
  });
  step('Team ⇄ reassign: refused on a done step, works on an open one', r.locked === '["Josh"]' && /people are locked/.test(r.toast) && r.moved === '["Jordan K"]', r);
  step('handing the whole task off is refused while someone else still has an open step on it', r.stillTask && r.deliverables === 0 && /still has open steps/.test(r.hoToast), r.hoToast);

  await done(p2.browser);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });
