// Log time from anywhere, with one form (Dec 2026) — what each save WRITES.
// Invariants:
//   · "Log time" on a picked plain task keeps it OPEN and records the time as
//     a DONE, dated step linked to its ledger entry exactly like a logged step
//     (_blockRef on the entry, entryId on the step — Math invariant #8): the
//     task's remainder and plannedItems drop by the logged hours, so logged +
//     planned never counts the same hours twice; twice works; logging past the
//     estimate raises it to the steps' total (saveEditTask's rule) and says so;
//     un-ticking the step retracts the entry; Undo takes it all back
//   · "Log & finish task" goes through confirmComplete with the form's hours
//     and date (the win celebration fires)
//   · a repeating task / a milestone offers only "Log & finish" (no step is
//     written); a relay leg mirror opens the existing pass form with the typed
//     hours (nothing billed until the pass); my step inside a task delegated
//     to someone else logs through the step completion branch
//   · an Inbox task with no project asks for one and keeps it on the task
//   · no task picked = the old manual entry (plain ledger row)
//   · the timer strip's Stop & log: saving clears the timer, Cancel leaves it
//     exactly as it was
const { launch, step, done } = require('./_lib');

(async () => {
  const day0 = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const plus = n => { const d = new Date(day0 + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const ym = day0.slice(0, 7);
  const due = plus(10);
  const T = (id, name, extra) => Object.assign({ id, name, project: 'lib', subCode: 's1', priority: 'med', due, est: 4, category: '', notes: '', timer: 0, timerStart: null, completed: false }, extra || {});
  const { browser, page } = await launch({
    wt_projects_meta: { lib: { label: 'Lib', color: '#60a5fa', billingCode: 'T-26-051', subCodes: [{ id: 's1', code: '1', label: 'Plan' }], tags: [] } },
    wt_project_order: ['lib'], wt_persons: ['Ana'],
    wt_tasks: [
      T('_p', 'Harbor memo'),
      T('_ov', 'Overrun', { est: 2 }),
      T('_un', 'Untick me', { est: 3 }),
      T('_ud', 'Undo me', { est: 2 }),
      T('_fin', 'Finish me', { est: 3 }),
      T('_rec', 'Weekly sync', { est: 1, due: day0, recurrence: { type: 'weekly' } }),
      T('_ms', 'Launch day', { est: 0, milestone: true }),
      T('_in', 'Inbox thought', { project: '', subCode: '', est: 0, due: '', inbox: true }),
      T('_tm', 'Timed work', { est: 3, timerStart: Date.now() - 90 * 60 * 1000 }),
      T('_dl', 'Ana owns this', { delegatedTo: ['Ana'], blocks: [{ id: '_st', desc: 'my review', date: '', hours: 1, done: false, delegatedTo: ['Me'] }] })
    ],
    wt_bigprojs: [],
    wt_team: [{ id: '_d', name: 'Relay doc', owner: 'Me', owners: ['Me', 'Ana'], project: 'lib', subCode: 's1', due: ym + '-28', status: 'in-progress',
      relay: [{ id: '_ds0', who: 'Me', kind: 'work', est: 2, due: due }, { id: '_ds1', who: 'Ana', kind: 'review', est: 1, due: due }], relayStage: 0, activeOwner: 'Me' }],
    wt_completed: []
  });
  await page.waitForTimeout(300);

  // In-page probes: ledger entries for a task, its remainder, what it plans.
  await page.evaluate((args) => {
    window.__win = { from: args.day0, to: args.to };
    window.__led = id => completed.filter(c => c._blockRef && c._blockRef.startsWith(id + '_') || c.name === (tasks.find(t => t.id === id) || {}).name);
    window.__plan = id => plannedItems(__win.from, __win.to).filter(i => i.id === id || i.id.startsWith(id + '_')).reduce((a, i) => a + (i.hours || 0), 0);
    window.__task = id => tasks.find(t => t.id === id);
  }, { day0, to: plus(70) });

  const openFor = (taskId, stepId) => page.evaluate(([t, s]) => openAddTsEntryModal(s ? { taskId: t, stepId: s } : { taskId: t }), [taskId, stepId]);
  const typeHours = async v => { await page.fill('#tsEntryActual', v); };
  const toastTxt = () => page.evaluate(() => document.getElementById('undoToastMsg')?.textContent || '');

  // ── Keep open on a plain task.
  let before = await page.evaluate(() => ({ rem: _ownPlannedHours(__task('_p')), plan: __plan('_p') }));
  await openFor('_p');
  let ui = await page.evaluate(() => ({ picked: _logPick, name: document.getElementById('tsEntryName').value, projDisabled: document.getElementById('tsEntryProject').disabled, proj: document.getElementById('tsEntryProject').value, sc: document.getElementById('tsEntrySubCode').value,
    save: document.getElementById('tsEntrySaveBtn').textContent, fin: document.getElementById('logFinishBtn').style.display !== 'none', date: document.getElementById('tsEntryDate').value }));
  step('A picked task fills and LOCKS its project / sub-code; both buttons offered; date = today',
    ui.picked && ui.picked.id === '_p' && ui.name === 'Harbor memo' && ui.projDisabled && ui.proj === 'lib' && ui.sc === 's1' && ui.save === 'Log time' && ui.fin && ui.date === day0, ui);
  await typeHours('1.5');
  await page.click('#tsEntrySaveBtn');
  let r = await page.evaluate(() => {
    const t = __task('_p'); const es = completed.filter(c => c._blockRef && c._blockRef.startsWith('_p_'));
    return { open: document.getElementById('tsEntryModal').classList.contains('open'), kept: !!t && !t.completed, est: t.est, blocks: t.blocks, entries: es, rem: _ownPlannedHours(t), plan: __plan('_p'), lock: es[0] && _tsEntryLockKind(es[0]) };
  });
  const b0 = (r.blocks || [])[0] || {}, e0 = r.entries[0] || {};
  step('Keep open: ONE ledger entry of 1.5h, dated today, on Lib / s1, linked by _blockRef to a done step',
    !r.open && r.kept && r.entries.length === 1 && e0.actualHours === 1.5 && e0.dateCompleted === day0 && e0.project === 'lib' && e0.subCode === 's1' && e0._blockRef === '_p_' + b0.id, r.entries);
  step('…the task holds a done step {date today, 1.5h, entryId = the entry} named "Logged time"; the estimate stays 4h',
    r.blocks.length === 1 && b0.done === true && b0.hours === 1.5 && b0.date === day0 && b0.entryId === e0.id && b0.desc === 'Logged time' && r.est === 4, r.blocks);
  step('…remainder and plannedItems drop from 4h to 2.5h (logged + planned = 4h, never 5.5h)', before.rem === 4 && before.plan === 4 && r.rem === 2.5 && r.plan === 2.5, { before, after: { rem: r.rem, plan: r.plan } });
  step('…the Timesheet treats the entry as locked (un-tick at source)', r.lock === 'source', r.lock);
  let t = await toastTxt();
  step('…one plain toast: "Logged 1.5h to Harbor memo — 2.5h left on it."', /Logged 1\.5h to Harbor memo — 2\.5h left on it/.test(t), t);

  // ── Keep open twice (with a note).
  await openFor('_p'); await typeHours('1'); await page.fill('#tsEntryNote', 'Second pass'); await page.click('#tsEntrySaveBtn');
  r = await page.evaluate(() => { const t = __task('_p'); return { n: completed.filter(c => c._blockRef && c._blockRef.startsWith('_p_')).length, total: completed.filter(c => c._blockRef && c._blockRef.startsWith('_p_')).reduce((a, c) => a + c.actualHours, 0), names: completed.filter(c => c._blockRef && c._blockRef.startsWith('_p_')).map(c => c.name), blocks: t.blocks.map(b => b.desc + ':' + b.hours + ':' + b.done), rem: _ownPlannedHours(t), plan: __plan('_p'), est: t.est }; });
  step('Keep open twice: two entries (2.5h), two done steps, the note names the second; 1.5h left and planned',
    r.n === 2 && r.total === 2.5 && r.names.includes('Harbor memo — Second pass') && r.blocks.join('|') === 'Logged time:1.5:true|Second pass:1:true' && r.rem === 1.5 && r.plan === 1.5 && r.est === 4, r);

  // ── Past the estimate.
  await openFor('_ov'); await typeHours('3'); await page.click('#tsEntrySaveBtn');
  r = await page.evaluate(() => { const t = __task('_ov'); return { est: t.est, rem: _ownPlannedHours(t), plan: __plan('_ov'), h: completed.filter(c => c._blockRef && c._blockRef.startsWith('_ov_')).map(c => c.actualHours) }; });
  t = await toastTxt();
  step('Logging 3h on a 2h task raises the estimate to 3h (nothing left, nothing planned) and the toast says so',
    r.est === 3 && r.rem === 0 && r.plan === 0 && r.h.join() === '3' && /estimate is now 3\.0h/.test(t), { r, t });

  // ── Un-ticking the logged step retracts the entry.
  await openFor('_un'); await typeHours('1'); await page.click('#tsEntrySaveBtn');
  r = await page.evaluate(() => {
    const t = __task('_un'); const b = t.blocks[0]; const mid = { n: completed.filter(c => c._blockRef === '_un_' + b.id).length, plan: __plan('_un') };
    openBlockCompletionModal('_un', b.id);    // the step's ✓ again = un-tick
    return { mid, n: completed.filter(c => c._blockRef === '_un_' + b.id).length, done: b.done, entryId: b.entryId || null, plan: __plan('_un') };
  });
  step('Un-ticking the logged step retracts its entry (1 → 0) and its hours return to the plan (2h → 3h)',
    r.mid.n === 1 && r.mid.plan === 2 && r.n === 0 && r.done === false && !r.entryId && r.plan === 3, r);

  // ── Undo.
  await openFor('_ud'); await typeHours('3'); await page.click('#tsEntrySaveBtn');
  r = await page.evaluate(() => { const a = { est: __task('_ud').est, n: completed.filter(c => (c._blockRef || '').startsWith('_ud_')).length }; _undoLast(); const t = __task('_ud'); return { a, est: t.est, blocks: (t.blocks || []).length, n: completed.filter(c => (c._blockRef || '').startsWith('_ud_')).length, plan: __plan('_ud') }; });
  step('Undo takes the logged time back: entry and step gone, the raised estimate back to 2h, 2h planned again',
    r.a.est === 3 && r.a.n === 1 && r.est === 2 && r.blocks === 0 && r.n === 0 && r.plan === 2, r);

  // ── Log & finish.
  await openFor('_fin'); await typeHours('2,5');
  await page.evaluate(d => { document.getElementById('tsEntryDate').value = d; }, plus(-1));
  await page.click('#logFinishBtn');
  r = await page.evaluate(() => ({ gone: !__task('_fin'), e: completed.filter(c => c.name === 'Finish me'), win: document.getElementById('winToast').style.display }));
  step('Log & finish closes the task through confirmComplete: one 2.5h entry dated yesterday, task gone, the win toast fires',
    r.gone && r.e.length === 1 && r.e[0].actualHours === 2.5 && r.e[0].dateCompleted === plus(-1) && !r.e[0]._blockRef && r.win === 'block', r);

  // ── Repeating task.
  await openFor('_rec');
  ui = await page.evaluate(() => ({ save: document.getElementById('tsEntrySaveBtn').textContent, fin: document.getElementById('logFinishBtn').style.display, note: document.getElementById('logPickNote').textContent }));
  step('A repeating task offers only "Log & finish this occurrence" and says why in one line',
    ui.save === 'Log & finish this occurrence' && ui.fin === 'none' && /repeats/.test(ui.note), ui);
  const recNext = await page.evaluate(() => nextActiveRecurrenceAfter(__task('_rec'), __task('_rec').due));
  await typeHours('1'); await page.click('#tsEntrySaveBtn');
  r = await page.evaluate(() => { const t = __task('_rec'); return { due: t && t.due, blocks: (t && t.blocks || []).length, e: completed.filter(c => c.name === 'Weekly sync').map(c => c.actualHours) }; });
  step('…logging it bills 1h once and advances the series to its next occurrence (no step written)', !!recNext && r.due === recNext && recNext > day0 && r.blocks === 0 && r.e.join() === '1', r);

  // ── Milestone.
  await openFor('_ms');
  ui = await page.evaluate(() => ({ save: document.getElementById('tsEntrySaveBtn').textContent, fin: document.getElementById('logFinishBtn').style.display, note: document.getElementById('logPickNote').textContent }));
  step('A milestone offers only "Log & finish milestone" and explains it cannot stay open with logged time',
    ui.save === 'Log & finish milestone' && ui.fin === 'none' && /milestone is a date/.test(ui.note), ui);
  await typeHours('0.5'); await page.click('#tsEntrySaveBtn');
  r = await page.evaluate(() => ({ gone: !__task('_ms'), e: completed.filter(c => c.name === 'Launch day').map(c => c.actualHours) }));
  step('…and logging it finishes it with one 0.5h entry', r.gone && r.e.join() === '0.5', r);

  // ── Relay mirror → the pass form.
  const mirId = await page.evaluate(() => (tasks.find(t => t._deliverableId === '_d') || {}).id || null);
  await openFor(mirId);
  ui = await page.evaluate(() => ({ save: document.getElementById('tsEntrySaveBtn').textContent, fin: document.getElementById('logFinishBtn').style.display, note: document.getElementById('logPickNote').textContent }));
  step('A relay leg mirror says its time is logged by passing it on, and offers only the pass form',
    !!mirId && ui.save === 'Open the pass form →' && ui.fin === 'none' && /relay/.test(ui.note), ui);
  const n0 = await page.evaluate(() => completed.length);
  await typeHours('1.25'); await page.click('#tsEntrySaveBtn');
  r = await page.evaluate(() => ({ logOpen: document.getElementById('tsEntryModal').classList.contains('open'), passOpen: document.getElementById('relayPassModal').classList.contains('open'), hours: document.getElementById('relayPassHours').value, n: completed.length }));
  step('…the pass form opens with the 1.25h typed; nothing is billed yet', !r.logOpen && r.passOpen && r.hours === '1.25' && r.n === n0, r);
  await page.click('#relayPassGoBtn');
  r = await page.evaluate(() => ({ e: completed.filter(c => c._deliverableId === '_d').map(c => [c.actualHours, !!c._relayRef]), stage: teamItems.find(d => d.id === '_d').relayStage }));
  step('…passing bills the leg once (1.25h, stamped with its stage) and moves the baton', r.e.length === 1 && r.e[0][0] === 1.25 && r.e[0][1] && r.stage === 1, r);

  // ── Inbox task with no project.
  await openFor('_in');
  ui = await page.evaluate(() => ({ projDisabled: document.getElementById('tsEntryProject').disabled, proj: document.getElementById('tsEntryProject').value, note: document.getElementById('logPickNote').textContent }));
  step('An Inbox task with no project leaves the project box open and asks for one', !ui.projDisabled && ui.proj === '' && /no project yet/.test(ui.note), ui);
  await typeHours('1'); await page.click('#tsEntrySaveBtn');
  r = await page.evaluate(() => ({ open: document.getElementById('tsEntryModal').classList.contains('open'), err: document.querySelector('#tsEntryModal .form-error.visible')?.textContent || '', n: completed.filter(c => (c._blockRef || '').startsWith('_in_')).length }));
  step('…saving without a project is refused with a plain reason (nothing billed)', r.open && /no project yet/.test(r.err) && r.n === 0, r);
  await page.selectOption('#tsEntryProject', 'lib');
  await page.click('#tsEntrySaveBtn');
  r = await page.evaluate(() => { const t = __task('_in'); return { proj: t.project, est: t.est, blocks: t.blocks.length, e: completed.filter(c => (c._blockRef || '').startsWith('_in_')).map(c => [c.project, c.actualHours]) }; });
  step('…with Lib picked: the project is stored on the task, the 1h entry bills to Lib, estimate becomes 1h',
    r.proj === 'lib' && r.est === 1 && r.blocks === 1 && r.e.length === 1 && r.e[0][0] === 'lib' && r.e[0][1] === 1, r);

  // ── My step inside a task delegated to Ana.
  r = await page.evaluate(() => _logCandidates().map(x => x.pick.type + ':' + (x.pick.id || x.pick.stepId)));
  step('The picker offers my own step inside a task delegated to Ana, not the task itself', r.includes('step:_st') && !r.includes('task:_dl'), r);
  await openFor('_dl', '_st');
  ui = await page.evaluate(() => document.getElementById('tsEntrySaveBtn').textContent);
  await typeHours('0.75'); await page.click('#tsEntrySaveBtn');
  r = await page.evaluate(() => { const b = __task('_dl').blocks[0]; const e = completed.find(c => c._blockRef === '_dl__st'); return { done: b.done, entryId: b.entryId, e: e && [e.id, e.actualHours] }; });
  step('…a picked step logs through the step completion path: done, 0.75h entry linked both ways', ui === 'Log & finish step' && r.done && r.e && r.e[1] === 0.75 && r.entryId === r.e[0], { ui, r });

  // ── No task picked (cleared) = a plain ledger entry.
  await page.evaluate(() => openAddTsEntryModal());   // a running timer pre-picks its task…
  ui = await page.evaluate(() => _logPick && _logPick.id);
  await page.click('#logPickClear');                  // …cleared: log with no task
  await page.fill('#tsEntryNote', 'Admin catch-up'); await page.selectOption('#tsEntryProject', 'lib'); await typeHours('0.75');
  const tasksBefore = await page.evaluate(() => JSON.stringify(tasks));
  await page.click('#tsEntrySaveBtn');
  r = await page.evaluate(() => ({ e: completed.filter(c => c.name === 'Admin catch-up').map(c => ({ h: c.actualHours, p: c.project, d: c.dateCompleted, ref: c._blockRef || null })), tasks: JSON.stringify(tasks) }));
  step('No task picked logs a plain entry (0.75h, Lib, today, no link) and changes no task',
    ui === '_tm' && r.e.length === 1 && r.e[0].h === 0.75 && r.e[0].p === 'lib' && r.e[0].d === day0 && !r.e[0].ref && r.tasks === tasksBefore, { ui, r: r.e });

  // ── Timer: Stop & log, cancelled then saved.
  const tm0 = await page.evaluate(() => ({ timer: __task('_tm').timer, start: __task('_tm').timerStart }));
  await page.click('#activeStripLog');
  ui = await page.evaluate(() => ({ picked: _logPick && _logPick.id, hours: document.getElementById('tsEntryActual').value, note: document.getElementById('logPickNote').textContent }));
  step('Stop & log opens the form with the timed task picked and the timer\'s 1.5h filled in', ui.picked === '_tm' && ui.hours === '1.5' && /Timer/.test(ui.note), ui);
  await page.click('#tsEntryModal .modal-actions button:has-text("Cancel")');
  r = await page.evaluate(() => ({ timer: __task('_tm').timer, start: __task('_tm').timerStart, strip: document.getElementById('activeStrip').classList.contains('visible'), n: completed.filter(c => (c._blockRef || '').startsWith('_tm_')).length }));
  step('…Cancel leaves the timer exactly as it was (still running, same start) and logs nothing', r.timer === tm0.timer && r.start === tm0.start && r.strip && r.n === 0, { tm0, r });
  await page.click('#activeStripLog');
  await page.click('#tsEntrySaveBtn');
  r = await page.evaluate(() => { const t = __task('_tm'); return { timer: t.timer, start: t.timerStart, strip: document.getElementById('activeStrip').classList.contains('visible'), e: completed.filter(c => (c._blockRef || '').startsWith('_tm_')).map(c => c.actualHours), rem: _ownPlannedHours(t) }; });
  step('…saving logs the 1.5h on the task (kept open, 1.5h left) and clears the timer and the strip',
    r.timer === 0 && !r.start && !r.strip && r.e.join() === '1.5' && r.rem === 1.5, r);

  await done(browser);
})();
