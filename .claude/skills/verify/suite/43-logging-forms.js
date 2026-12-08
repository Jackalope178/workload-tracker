// The forms that write the billing ledger — Dec 2026 audit, lane B, part 2.
// Invariants:
//   · ONE hours parser for every box where hours are typed: 1.5, 1,5, 1:30,
//     90m, 1h 30m read as 1.5h; anything else, negatives and more than 24h in
//     one entry are refused with a plain message (G1/L12); hours boxes are
//     text inputs with a decimal keypad, never type=number
//   · relay legs bill by the completion form's rules: same rounding, a
//     date-worked the user sets, no time without a project, every entry
//     stamped with its deliverable + stage; relayLog = what was billed (L10)
//   · ↩ Back keeps a leg's logged time and re-plans only the rest, so passing
//     again cannot bill it twice (L6)
//   · a task timer pre-fills a step / relay pass and is cleared once that is
//     logged; < 1 min pre-fills nothing; > 12h is a forgotten timer → the
//     estimate plus a warning (G2); deleting a task with a timer asks (F14)
//   · zero estimate pre-fills an empty box; 0h in the Log form is refused (G3)
//   · estimates, stage estimates, allocations and daily capacity refuse
//     negative and absurd values (F18)
const { launch, step, done } = require('./_lib');

(async () => {
  const day0 = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const ym = day0.slice(0, 7);
  const T = (id, name, extra) => Object.assign({ id, name, project: 'lib', subCode: '', priority: 'med', due: day0, est: 3, category: '', notes: '', timer: 0, timerStart: null, completed: false }, extra || {});
  const rel = (id, extra, stages) => Object.assign({ id, name: 'Deliv ' + id, owner: 'Me', owners: ['Me', 'Ana'], project: 'lib', subCode: '', due: ym + '-28', status: 'in-progress',
    relay: stages || [{ id: id + 's0', who: 'Me', kind: 'work', est: 2, due: ym + '-28' }, { id: id + 's1', who: 'Ana', kind: 'review', est: 1, due: ym + '-28' }, { id: id + 's2', who: 'Me', kind: 'send', est: 1, due: ym + '-28' }],
    relayStage: 0, activeOwner: 'Me' }, extra || {});
  const { browser, page } = await launch({
    wt_projects_meta: { lib: { label: 'Lib', color: '#60a5fa', billingCode: 'T-26-051', subCodes: [{ id: 's1', code: '1', label: 'Plan' }], tags: [] } },
    wt_project_order: ['lib'], wt_persons: ['Ana'],
    wt_allocations: { ['lib|s1|' + ym]: 40 },
    wt_tasks: [
      T('_ts', 'Timed steps', { est: 5, blocks: [{ id: '_sb', date: day0, hours: 2, desc: 'draft', done: false }], timerStart: Date.now() - 1.6 * 3600 * 1000 }),
      T('_t20', 'Forgotten timer', { timer: 20 * 3600 }),
      T('_t30s', 'Half-minute timer', { timer: 30 }),
      T('_t3m', 'Three-minute timer', { timer: 180 }),
      T('_z0', 'Zero estimate', { est: 0 }),
      ...['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(k => T('_p' + k, 'Parse ' + k, { est: 1 }))
    ],
    wt_bigprojs: [],
    wt_team: [rel('_d1'), rel('_d2', null, [{ id: 'm0', who: 'Me', kind: 'work', est: 2 }, { id: 'm1', who: 'Ana', kind: 'review', est: 1 }]),
      rel('_dn', { project: '' }), rel('_dr'), rel('_dz'), rel('_dy'), rel('_dt')],
    wt_completed: []
  });
  await page.waitForTimeout(300);
  const billedFor = id => `completed.filter(c => c._deliverableId === '${id}').reduce((a, c) => a + c.actualHours, 0)`;

  // ── G1: one parser, table-driven.
  let r = await page.evaluate(() => {
    const cases = [['1.5', 1.5], ['1,5', 1.5], ['1:30', 1.5], ['90m', 1.5], ['1h 30m', 1.5], ['1h30m', 1.5], ['.5', 0.5], ['2', 2], [' 2 ', 2],
      ['45 min', 0.75], ['1.5h', 1.5], ['0', 0], ['24', 24], ['', null],
      ['abc', 'ERR'], ['1,500', 'ERR'], ['1.2.3', 'ERR'], ['-2', 'ERR'], ['25', 'ERR'], ['1e9', 'ERR'], ['1:75', 'ERR'], ['1;30', 'ERR'], ['2 days', 'ERR']];
    return cases.map(([v, want]) => { const p = _parseHours(v, { max: 24 }); const got = p.ok ? p.h : 'ERR'; return { v, want, got, msg: p.msg || '' }; });
  });
  const wrong = r.filter(x => x.got !== x.want);
  step('G1 _parseHours reads 1.5 / 1,5 / 1:30 / 90m / 1h 30m / .5 / 45 min as hours and refuses abc, 1,500, -2, 25, 1e9, 1:75', wrong.length === 0, wrong.length ? wrong : r.map(x => `${x.v}→${x.got}`).join(' · '));
  step('G1 refusals are plain sentences (negative / more than a day / not readable)',
    /negative/.test(r.find(x => x.v === '-2').msg) && /more than a whole day/.test(r.find(x => x.v === '25').msg) && /1\.5, 1:30 or 90m/.test(r.find(x => x.v === 'abc').msg), r.filter(x => x.got === 'ERR').map(x => x.msg));

  r = await page.evaluate(() => ['compBillable', 'tsEntryActual', 'relayPassHours', 'editEst', 'teamAddEst', 'editTeamEst', 'tsCapacityInput', 'capHoursInput']
    .map(id => { const el = document.getElementById(id); return { id, type: el && el.type, mode: el && el.inputMode }; }));
  step('G1 every hours box is a text input with a decimal keypad (a number input strips "1,5" to 15)', r.every(x => x.type === 'text' && x.mode === 'decimal'), r);

  // The completion form through the parser: each typed form bills 1.5h; bad input bills nothing.
  r = await page.evaluate(() => {
    const out = {};
    [['_pa', '1,5'], ['_pb', '1:30'], ['_pc', '90m'], ['_pd', '1h 30m']].forEach(([id, v]) => {
      openCompletionModal(id); document.getElementById('compBillable').value = v; confirmComplete();
      out[v] = (completed.find(c => c.name === 'Parse ' + id.slice(2)) || {}).actualHours;
    });
    const bad = {};
    [['_pe', 'abc'], ['_pf', '25'], ['_pg', '-2']].forEach(([id, v]) => {
      const n0 = completed.length;
      openCompletionModal(id); document.getElementById('compBillable').value = v; confirmComplete();
      bad[v] = { open: document.getElementById('completionModal').classList.contains('open'), taskKept: tasks.some(t => t.id === id), added: completed.length - n0,
        err: document.querySelector('#completionModal .form-error.visible')?.textContent || '' };
      closeCompletionModal();
    });
    return { out, bad };
  });
  step('G1 the completion form bills 1.5h for "1,5", "1:30", "90m" and "1h 30m" (was 15h / 130h)',
    Object.values(r.out).length === 4 && Object.values(r.out).every(h => h === 1.5), r.out);
  step('G1 "abc", "25" and "-2" in the completion form bill nothing: the form stays open with the reason, the task stays',
    Object.values(r.bad).every(b => b.open && b.taskKept && b.added === 0 && b.err), r.bad);

  // ── G3: zero estimate pre-fills an empty box; the Log form refuses 0h, takes "1,5".
  r = await page.evaluate((day0) => {
    openCompletionModal('_z0'); const z = document.getElementById('compBillable').value; const btn = document.getElementById('compConfirmBtn').textContent; closeCompletionModal();
    const n0 = completed.length;
    openAddTsEntryModal();
    document.getElementById('tsEntryName').value = 'Free log'; document.getElementById('tsEntryProject').value = 'lib';
    document.getElementById('tsEntryDate').value = day0; document.getElementById('tsEntryActual').value = '0';
    saveTsEntry();
    const zeroErr = document.querySelector('#tsEntryModal .form-error.visible')?.textContent || '';
    const afterZero = completed.length;
    document.getElementById('tsEntryActual').value = '1,5'; saveTsEntry();
    const e = completed.find(c => c.name === 'Free log');
    return { z, btn, n0, afterZero, zeroErr, logged: e && e.actualHours };
  }, day0);
  step('G3 a zero-estimate task pre-fills an EMPTY hours box (not 0.25) and the button says it bills 0h', r.z === '' && /bill 0h/.test(r.btn), r);
  step('G3 the Log form refuses 0h (no empty ledger row) and logs "1,5" as 1.5h', r.afterZero === r.n0 && /0h/.test(r.zeroErr) && r.logged === 1.5, r);

  // ── G2 / L12: timers.
  r = await page.evaluate(() => {
    const pre = id => { openCompletionModal(id); const v = document.getElementById('compBillable').value; const w = document.getElementById('compTimerWarn'); const res = { v, warn: w.style.display !== 'none' ? w.textContent : '' }; closeCompletionModal(); return res; };
    return { t20: pre('_t20'), t30s: pre('_t30s'), t3m: pre('_t3m') };
  });
  step('G2 a timer over 12h is treated as forgotten: the 3h estimate is filled in and a warning shows the reading (20:00:00)',
    r.t20.v === '3' && /20:00:00/.test(r.t20.warn) && /left running/.test(r.t20.warn), r.t20);
  step('L12 a 30-second timer pre-fills nothing from the timer (the 3h estimate, not 0.25); a 3-minute one rounds to nothing (empty box)',
    r.t30s.v === '3' && !r.t30s.warn && r.t3m.v === '', r);

  r = await page.evaluate(() => {
    const t = tasks.find(x => x.id === '_ts');
    const stripBefore = document.getElementById('activeStrip').classList.contains('visible');
    openBlockCompletionModal('_ts', '_sb');
    const prefill = document.getElementById('compBillable').value;
    confirmComplete();
    const e = completed.find(c => c._blockRef === '_ts__sb');
    const after = { timer: t.timer, running: !!t.timerStart, strip: document.getElementById('activeStrip').classList.contains('visible') };
    openCompletionModal('_ts');
    const taskPrefill = document.getElementById('compBillable').value, timerTxt = document.getElementById('compTimer').textContent;
    closeCompletionModal();
    return { stripBefore, prefill, entry: e && e.actualHours, after, taskPrefill, timerTxt };
  });
  step('G2 ticking a step while the task timer runs (1h36m) pre-fills the timer\'s 1.75h and bills it on the step', r.stripBefore && r.prefill === '1.75' && r.entry === 1.75, r);
  step('G2 …and the timer is stopped and cleared, so the task\'s own completion pre-fills only the 3h remainder, not the timer again',
    r.after.timer === 0 && !r.after.running && !r.after.strip && r.taskPrefill === '3' && /No timer/.test(r.timerTxt), r);

  // ── L10: relay legs bill by the completion form's rules.
  r = await page.evaluate(() => {
    const d = id => teamItems.find(t => t.id === id);
    const n0 = completed.length;
    relayAdvance('_dn', 0.35);                     // deliverable with no project
    const noProj = { added: completed.length - n0, stage: d('_dn').relayStage, toast: document.getElementById('syncToastMsg').textContent, overhead: completed.some(c => c.project === 'overhead') };
    relayAdvance('_dn', 0);                         // 0h still passes
    const zeroPass = { stage: d('_dn').relayStage, added: completed.length - n0 };
    relayAdvance('_dr', 0.35);
    const e = completed.find(c => c._deliverableId === '_dr');
    relayAdvance('_dz', 0.05);
    return { noProj, zeroPass,
      rounded: e && { h: e.actualHours, ref: e._relayRef, locked: _tsaEntryLocked(e), log: d('_dr').relayLog.slice(-1)[0].hours, project: e.project },
      tiny: { entries: completed.filter(c => c._deliverableId === '_dz').length, log: d('_dz').relayLog.slice(-1)[0].hours } };
  });
  step('L10 a deliverable with no project refuses to log time (no silent "overhead" entry, the leg does not move); 0h still passes',
    r.noProj.added === 0 && r.noProj.stage === 0 && !r.noProj.overhead && /no project yet/.test(r.noProj.toast) && r.zeroPass.stage === 1 && r.zeroPass.added === 0, r);
  step('L10 0.35h on a leg bills 0.25h like the completion form (was 0.5h), stamped _relayRef deliverable#stage, locked, relayLog = 0.25',
    r.rounded && r.rounded.h === 0.25 && r.rounded.ref === '_dr#_drs0' && r.rounded.locked && r.rounded.log === 0.25 && r.rounded.project === 'lib', r);
  step('L10 0.05h bills nothing (was a phantom 0.25h) and relayLog records 0', r.tiny.entries === 0 && r.tiny.log === 0, r.tiny);

  // Date worked + "1:30" through the pass form.
  r = await page.evaluate(() => {
    relayAdvance('_dy');                            // opens the pass form
    const open = document.getElementById('relayPassModal').classList.contains('open');
    const dateDefault = document.getElementById('relayPassDate').value;
    const chips = [...document.querySelectorAll('#relayPassDateChips [data-date]')].map(x => x.dataset.date);
    document.getElementById('relayPassHours').value = '1:30';
    document.querySelector('#relayPassDateChips [data-date]:nth-child(2)').click();   // Yesterday
    _confirmRelayPass(false);
    const e = completed.find(c => c._deliverableId === '_dy');
    return { open, dateDefault, chips, entry: e && { h: e.actualHours, d: e.dateCompleted } };
  });
  step('G4/L10 the pass form has a date worked (default today, Today/Yesterday chips); "1:30" + Yesterday bills 1.5h dated yesterday',
    r.open && r.dateDefault === day0 && r.chips[0] === day0 && r.entry && r.entry.h === 1.5 && r.entry.d === r.chips[1], r);

  // ── L6: the auditor's sequence — pass my 2h leg, ↩ Back, pass again.
  r = await page.evaluate(`(() => {
    // Every entry billed on _d1's first leg (by name, so the unfixed code — which
    // stamps no reference — is measured the same way).
    const leg = () => completed.filter(c => c.name.startsWith('Deliv _d1 — ')).reduce((a, c) => a + c.actualHours, 0);
    relayAdvance('_d1', 2);                        // pass my 2h work leg to Ana (logs 2h)
    const afterPass = leg();
    relayBack('_d1');                              // ↩ Back (deliverable editor)
    const mirror = tasks.find(t => t._deliverableId === '_d1' && !t.completed);
    const backToast = document.getElementById('syncToastMsg').textContent;
    relayAdvance('_d1');                           // pass again through the form
    const prefill = document.getElementById('relayPassHours').value;
    _confirmRelayPass(false);
    const d = teamItems.find(t => t.id === '_d1');
    return { afterPass, mirrorEst: mirror && mirror.est, loggedPlusPlanned: afterPass + (mirror ? mirror.est : 0), backToast, prefill,
      total: leg(), stage: d.relayStage, meLog: d.relayLog.filter(x => x.from === 'Me').reduce((a, x) => a + x.hours, 0), billed: ${billedFor('_d1')} };
  })()`);
  step('L6 after ↩ Back the 2h already logged stays and the leg re-plans 0h (was 2h logged + 2h planned)',
    r.afterPass === 2 && r.mirrorEst === 0 && r.loggedPlusPlanned === 2 && /2(\.0)?h already logged/.test(r.backToast), r);
  step('L6 passing again pre-fills nothing and bills nothing more: the leg totals 2h (was 4h); relayLog for my legs = billed',
    r.prefill === '' && r.total === 2 && r.stage === 1 && r.meLog === r.billed && r.billed === 2, r);

  // Back into a partly-billed leg plans only the rest, in Capacity too.
  r = await page.evaluate((ym) => {
    // _dr: 0.25h billed on a 2h leg, now with Ana → ↩ Back.
    relayBack('_dr');
    const m = tasks.find(t => t._deliverableId === '_dr' && !t.completed);
    const planned = plannedItems(ym + '-01', ym + '-31').filter(p => p.id === (m && m.id)).reduce((a, p) => a + p.hours, 0);
    return { est: m && m.est, planned };
  }, ym);
  step('L6 ↩ Back into a leg that billed 0.25h of 2h plans the 1.75h left (mirror and Capacity)', r.est === 1.75 && r.planned === 1.75, r);

  // Mirror checkbox: bills once, stamped, relayLog = billed (meter = ledger).
  r = await page.evaluate(`(() => {
    const m = tasks.find(t => t._deliverableId === '_d2' && !t.completed);
    const n0 = completed.length;
    openCompletionModal(m.id); document.getElementById('compBillable').value = '3'; confirmComplete();
    const e = completed.find(c => c._deliverableId === '_d2');
    const d = teamItems.find(t => t.id === '_d2');
    return { added: completed.length - n0, h: e && e.actualHours, ref: e && e._relayRef, log: d.relayLog.slice(-1)[0], stage: d.relayStage };
  })()`);
  step('L10 the mirror checkbox bills once (3h), stamps the entry with its stage, advances the relay, and relayLog says 3h (was 0)',
    r.added === 1 && r.h === 3 && r.ref === '_d2#m0' && r.log.from === 'Me' && r.log.hours === 3 && r.stage === 1, r);

  // G2 for a relay pass: the mirror's timer pre-fills and is cleared.
  r = await page.evaluate(() => {
    const m = tasks.find(t => t._deliverableId === '_dt' && !t.completed);
    m.timer = Math.round(1.6 * 3600); m.timerStart = null; save('wt_tasks', tasks);
    relayAdvance('_dt');
    const prefill = document.getElementById('relayPassHours').value;
    const timerLine = document.getElementById('relayPassTimer').textContent;
    _confirmRelayPass(false);
    const e = completed.find(c => c._deliverableId === '_dt');
    return { prefill, timerLine, h: e && e.actualHours, timerAfter: m.timer, running: !!m.timerStart };
  });
  step('G2 passing a relay leg uses the mirror\'s timer (1h36m → 1.75h) and clears it', r.prefill === '1.75' && /1:36/.test(r.timerLine) && r.h === 1.75 && r.timerAfter === 0 && !r.running, r);

  // Global: relayLog hours for my legs equal what the ledger billed, per deliverable.
  r = await page.evaluate(() => teamItems.map(d => ({ id: d.id,
    log: (d.relayLog || []).filter(x => x.from === 'Me').reduce((a, x) => a + (x.hours || 0), 0),
    billed: completed.filter(c => c._deliverableId === d.id).reduce((a, c) => a + c.actualHours, 0) })));
  step('L10 for every deliverable, relayLog hours on my legs = hours billed to the ledger', r.every(x => Math.abs(x.log - x.billed) < 0.001), r);

  // ── F14: deleting a task with a running timer.
  r = await page.evaluate(() => {
    tasks.push({ id: '_del', name: 'Timed delete', project: 'lib', subCode: '', priority: 'med', due: '', est: 1, timer: 0, timerStart: Date.now() - 90 * 60 * 1000, completed: false });
    save('wt_tasks', tasks); _ensureTickerRunning(); updateActiveStrip();
    const stripOn = document.getElementById('activeStrip').classList.contains('visible');
    let asked = '';
    window.confirm = m => { asked = m; return false; };
    deleteTaskInline('_del');
    const keptOnNo = tasks.some(t => t.id === '_del');
    window.confirm = m => true;
    deleteTaskInline('_del');
    return { stripOn, asked, keptOnNo, gone: !tasks.some(t => t.id === '_del'), stripAfter: document.getElementById('activeStrip').classList.contains('visible') };
  });
  step('F14 deleting a task whose timer has run 1h30m asks first, saying how long; No keeps it', r.stripOn && /1:30:\d\d/.test(r.asked) && r.keptOnNo, r);
  step('F14 Yes deletes it and the "Timer running" strip goes away', r.gone && !r.stripAfter, r);

  // ── F18: range checks.
  r = await page.evaluate((ym) => {
    const out = {};
    openEditTeamModal('_d1');
    const d1 = teamItems.find(t => t.id === '_d1');
    const est0 = d1.est;
    document.getElementById('editTeamEst').value = '-12'; saveEditTeamItem();
    out.teamEst = { est: d1.est === est0, open: document.getElementById('editTeamModal').classList.contains('open') };
    _relaySet(0, 'est', '-40'); out.stageNeg = _relayDraft[0].est;
    _relaySet(0, 'est', '2,5'); out.stageComma = _relayDraft[0].est;
    closeEditTeamModal();
    allocSet('lib', 's1', ym, '1e9'); out.alloc1e9 = allocations['lib|s1|' + ym];
    allocSet('lib', 's1', ym, '7.13'); out.alloc713 = allocations['lib|s1|' + ym];
    const cap0 = tsCapacity;
    saveTsCapacity('-4'); out.capNeg = tsCapacity === cap0;
    saveTsCapacity('0'); out.capZero = tsCapacity === cap0;
    saveTsCapacity('7,5'); out.capComma = tsCapacity;
    saveTsCapacity(String(cap0));
    openEditModal('_t20');
    document.getElementById('editEst').value = '5000'; saveEditTask();
    out.taskEst = { est: tasks.find(t => t.id === '_t20').est, open: document.getElementById('editTaskModal').classList.contains('open'),
      err: document.querySelector('#editTaskModal .form-error.visible')?.textContent || '' };
    closeEditModal();
    return out;
  }, ym);
  step('F18 a negative deliverable estimate (-12) and stage estimate (-40) are refused; "2,5" on a stage reads 2.5',
    r.teamEst.est && r.teamEst.open && r.stageNeg === 2 && r.stageComma === 2.5, r);
  step('F18 an allocation of 1e9 is refused (40h kept); 7.13 snaps to 7.25', r.alloc1e9 === 40 && r.alloc713 === 7.25, r);
  step('F18 daily capacity refuses -4 and 0 (no silent 8); "7,5" reads 7.5', r.capNeg && r.capZero && r.capComma === 7.5, r);
  step('F18 a 5000h task estimate is refused in the task form (est stays 3, form stays open with the reason)',
    r.taskEst.est === 3 && r.taskEst.open && /1000h max/.test(r.taskEst.err), r.taskEst);

  await done(browser);
})();
