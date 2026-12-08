// Projects, sub-codes, undo and small list bugs (Dec 2026 audit, lane D).
// Invariants: the Undo toast always undoes the most recent undoable action —
// the one it names — whatever kind it was (delete, skip, reschedule, …), and
// an expired toast undoes nothing. Deleting a sub-code that anything uses asks
// first with a count and can be undone; items whose sub-code no longer exists
// stay visible in ☰ List under a plainly labelled "Removed sub-code" group.
// A project with open items cannot be deleted (Archive is the way); one with
// only history warns with counts and can be undone. Archive → Mark complete
// closes EVERY open item of the project — overdue and undated ones too.
// Promoting a long sticky keeps all of its text (name = first line, shortened
// with …; the full text goes to notes). The My Tasks "Waiting on…" filter
// reads the task's next open step (someone else's), not the retired field.
const { launch, step, done } = require('./_lib');

const pad = n => String(n).padStart(2, '0');
const ds = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const day = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return ds(d); };
const dow = s => new Date(s + 'T12:00:00').getDay();
const T = (id, name, extra) => Object.assign({ id, name, project: 'pa', subCode: 'sc1', priority: 'med', due: day(3), est: 1, completed: false, timer: 0, timerStart: null }, extra || {});
const LONG = 'L'.repeat(200) + ' end-of-first-line\n' + Array.from({ length: 40 }, (_, i) => 'Line ' + i + ' ' + 'x'.repeat(80)).join('\n');

(async () => {
  const { browser, page } = await launch({
    wt_active_tab: 'tasks',
    wt_persons: ['Josh'],
    wt_projects_meta: {
      pa: { label: 'Prog A', color: '#4a7', billingCode: 'T-1', subCodes: [{ id: 'sc1', code: '1', label: 'Design' }, { id: 'sc2', code: '2', label: 'Permits' }, { id: 'sc3', code: '3', label: 'Spare' }] },
      pb: { label: 'Prog B', color: '#a47', billingCode: 'T-2', subCodes: [{ id: 'sb1', code: '1', label: 'Main' }] },
      pc: { label: 'Prog C', color: '#47a', billingCode: 'T-3', subCodes: [{ id: 'sx1', code: '1', label: 'Old' }] },
      pd: { label: 'Prog D', color: '#7a4', billingCode: 'T-4', subCodes: [{ id: 'sd1', code: '1', label: 'Wrap' }] }
    },
    wt_tasks: [
      T('_p', 'Plain task'),
      T('_q', 'Second plain task'),
      T('_r', 'Weekly sync', { due: day(2), priority: 'meeting', recurrence: { type: 'weekly', daysOfWeek: [dow(day(2))], skips: [], overrides: {} } }),
      T('_s2a', 'Permit memo', { subCode: 'sc2' }),
      T('_s2b', 'Permit call', { subCode: 'sc2', due: '' }),
      T('_w1', 'Waits on Josh', { blocks: [{ id: '_k1', desc: 'Josh drafts', date: '', hours: 1, done: false, delegatedTo: ['Josh'] }, { id: '_k2', desc: 'I review', date: '', hours: 1, done: false }] }),
      T('_w2', 'My step first', { blocks: [{ id: '_k3', desc: 'I start', date: '', hours: 1, done: false }, { id: '_k4', desc: 'Josh after', date: '', hours: 1, done: false, delegatedTo: ['Josh'] }] }),
      T('_b1', 'Open on B', { project: 'pb', subCode: 'sb1' }),
      T('_c1', 'Done on C', { project: 'pc', subCode: 'sx1', completed: true, completedAt: day(-20) }),
      T('_d1', 'Overdue on D', { project: 'pd', subCode: 'sd1', due: day(-4) }),
      T('_d2', 'Undated on D', { project: 'pd', subCode: 'sd1', due: '' }),
      T('_d3', 'Future on D', { project: 'pd', subCode: 'sd1', due: day(9) })
    ],
    wt_team: [
      { id: '_t2', name: 'Permit package', owner: 'Josh', owners: ['Josh'], project: 'pa', subCode: 'sc2', due: day(6), status: 'in-progress', est: 2 },
      { id: '_td', name: 'Late deliverable on D', owner: 'Josh', owners: ['Josh'], project: 'pd', subCode: 'sd1', due: day(-2), status: 'in-progress', est: 2 }
    ],
    wt_allocations: { [`pc|sx1|${day(-20).slice(0, 7)}`]: 8 },
    wt_boards: [{ id: '_bd', projKey: 'pa', scId: 'sc1', createdAt: day(-30) }],
    wt_board_cards: [{ id: '_n1', boardId: '_bd', kind: 'note', x: 16, y: 16, w: 200, h: 140, color: 'yellow', z: 1, text: LONG, urgent: null, important: null }],
    wt_completed: [{ id: '_e1', name: 'Old C work', project: 'pc', subCode: 'sx1', dateCompleted: day(-20), estHours: 2, actualHours: 2, category: '' }],
    wt_bigprojs: []
  });
  await page.evaluate(() => { window.__confirms = []; window.__answer = true; window.confirm = m => { window.__confirms.push(m); return window.__answer; }; });
  const stored = k => page.evaluate(k => JSON.parse(localStorage.getItem(k)), k);

  // ── 1. Undo: one slot, always the action the toast names ──
  let r = await page.evaluate(() => {
    const due0 = tasks.find(t => t.id === '_r').due;
    openEditModal('_p'); deleteEditTask();
    const afterDelete = document.getElementById('undoToastMsg').textContent;
    skipRecurOccurrence('_r', due0);
    const afterSkip = document.getElementById('undoToastMsg').textContent;
    document.getElementById('undoToastBtn').click();
    const st = JSON.parse(localStorage.getItem('wt_tasks'));
    const rr = st.find(t => t.id === '_r');
    const out = { afterDelete, afterSkip, skips: rr.recurrence.skips, dueBack: rr.due === due0, pGone: !st.some(t => t.id === '_p'),
      hidden: document.getElementById('undoToast').style.display === 'none' };
    // A second click (stale button / Ctrl+Z equivalent) must not undo the earlier delete.
    document.getElementById('undoToastBtn').click();
    out.pStillGone = !JSON.parse(localStorage.getItem('wt_tasks')).some(t => t.id === '_p');
    return out;
  });
  step('delete then skip: the toast names the skip, and Undo reverts the SKIP (the deleted task stays deleted)',
    /Task deleted/.test(r.afterDelete) && /Skipped occurrence/.test(r.afterSkip) && r.skips.length === 0 && r.dueBack && r.pGone && r.hidden && r.pStillGone, r);
  r = await page.evaluate(() => {
    const due0 = tasks.find(t => t.id === '_r').due;
    skipRecurOccurrence('_r', due0);
    openEditModal('_q'); deleteEditTask();
    const msg = document.getElementById('undoToastMsg').textContent;
    document.getElementById('undoToastBtn').click();
    const st = JSON.parse(localStorage.getItem('wt_tasks'));
    return { msg, qBack: st.some(t => t.id === '_q'), skips: st.find(t => t.id === '_r').recurrence.skips.length };
  });
  step('skip then delete: Undo restores the task and leaves the skip in place', /Task deleted/.test(r.msg) && r.qBack && r.skips === 1, r);

  // ── 2. Sub-code delete: ask with a count, keep items visible, undo ──
  r = await page.evaluate(() => {
    window.__confirms = []; window.__answer = false;
    deleteSubCode('pa', 'sc2');
    const cancelled = { msg: window.__confirms[0] || '', still: getSubCodes('pa').some(s => s.id === 'sc2') };
    window.__confirms = []; window.__answer = true;
    deleteSubCode('pa', 'sc3');   // unused → no question needed
    const unusedAsked = window.__confirms.length;
    return { cancelled, unusedAsked, sc3gone: !getSubCodes('pa').some(s => s.id === 'sc3') };
  });
  step('deleting a sub-code that items use asks first and says how many (cancel keeps it); an unused one goes without a question',
    r.cancelled.still && /3 items?/.test(r.cancelled.msg) && r.unusedAsked === 0 && r.sc3gone, r);
  r = await page.evaluate(() => {
    deleteSubCode('pa', 'sc2');
    const meta = JSON.parse(localStorage.getItem('wt_projects_meta'));
    const st = JSON.parse(localStorage.getItem('wt_tasks')), tm = JSON.parse(localStorage.getItem('wt_team'));
    selectedProjCode = 'pa'; _projHorizon = 'all'; _setProjView('list');
    const txt = document.getElementById('projCodeContent').innerText;
    return { gone: !meta.pa.subCodes.some(s => s.id === 'sc2'), taskSc: st.filter(t => t.id === '_s2a' || t.id === '_s2b').map(t => t.subCode), teamSc: tm.find(d => d.id === '_t2').subCode,
      removedGroup: /Removed sub-code/i.test(txt), memo: txt.includes('Permit memo'), call: txt.includes('Permit call'), pkg: txt.includes('Permit package'),
      undoMsg: document.getElementById('undoToastMsg').textContent };
  });
  step('after deleting, its items keep pointing at it and stay visible in ☰ List under a "Removed sub-code" group (nothing hidden)',
    r.gone && r.taskSc.every(s => s === 'sc2') && r.teamSc === 'sc2' && r.removedGroup && r.memo && r.call && r.pkg, r);
  r = await page.evaluate(() => {
    document.getElementById('undoToastBtn').click();
    const meta = JSON.parse(localStorage.getItem('wt_projects_meta'));
    _setProjView('list');
    const txt = document.getElementById('projCodeContent').innerText;
    return { back: meta.pa.subCodes.map(s => s.id), removedGroup: /Removed sub-code/i.test(txt), memo: txt.includes('Permit memo') };
  });
  step('Undo brings the sub-code back (same id, same place) and its items fall back under it', JSON.stringify(r.back) === '["sc1","sc2"]' && !r.removedGroup && r.memo, r);
  r = await page.evaluate(() => typeof reactivateSubCode === 'undefined');
  step('the unreachable reactivateSubCode is gone (Restore in the sub-code manager is the recovery path)', r);

  // ── 3. Project delete ──
  r = await page.evaluate(() => {
    window.__confirms = [];
    deleteProjectCode('pb');
    return { kept: !!JSON.parse(localStorage.getItem('wt_projects_meta')).pb, asked: window.__confirms.length, toast: document.getElementById('syncToastMsg').textContent };
  });
  step('a project with open items cannot be deleted; the message counts them and points to Archive', r.kept && r.asked === 0 && /1 open/.test(r.toast) && /Archive/.test(r.toast), r);
  r = await page.evaluate(() => {
    window.__confirms = []; window.__answer = true;
    deleteProjectCode('pc');
    const meta = JSON.parse(localStorage.getItem('wt_projects_meta')), alloc = JSON.parse(localStorage.getItem('wt_allocations'));
    return { msg: window.__confirms[0] || '', gone: !meta.pc, allocGone: !Object.keys(alloc).some(k => k.startsWith('pc|')), order: JSON.parse(localStorage.getItem('wt_project_order')).includes('pc'),
      ledger: JSON.parse(localStorage.getItem('wt_completed')).filter(e => e.project === 'pc').length, undo: document.getElementById('undoToastMsg').textContent };
  });
  step('a project with only history warns with counts (completed items, logged entries) and leaves the ledger as it was',
    /1 completed/.test(r.msg) && /1 logged/.test(r.msg) && r.gone && r.allocGone && !r.order && r.ledger === 1 && /Prog C/.test(r.undo), r);
  r = await page.evaluate(() => {
    document.getElementById('undoToastBtn').click();
    const meta = JSON.parse(localStorage.getItem('wt_projects_meta')), alloc = JSON.parse(localStorage.getItem('wt_allocations'));
    return { back: !!meta.pc, allocBack: Object.keys(alloc).some(k => k.startsWith('pc|')), order: JSON.parse(localStorage.getItem('wt_project_order')).includes('pc') };
  });
  step('Undo restores the project, its place in the order and its allocations', r.back && r.allocBack && r.order, r);

  // ── 4. Archive → Mark complete closes overdue and undated work too ──
  r = await page.evaluate(() => {
    archiveProject('pd');
    const summary = document.getElementById('archiveProjSummary').textContent;
    _confirmArchive('complete');
    const st = JSON.parse(localStorage.getItem('wt_tasks')), tm = JSON.parse(localStorage.getItem('wt_team'));
    return { summary, open: st.filter(t => t.project === 'pd' && !t.completed).map(t => t.name), team: tm.find(d => d.id === '_td').status,
      archived: !!JSON.parse(localStorage.getItem('wt_projects_meta')).pd.archivedAt };
  });
  step('Archive → Mark complete closes every open item: overdue, undated and future tasks and an overdue deliverable',
    r.open.length === 0 && r.team === 'complete' && r.archived && /3 tasks/.test(r.summary) && /1 team item/.test(r.summary), r);

  r = await page.evaluate(() => {
    archiveProject('pb'); _confirmArchive('delete');
    const gone = !JSON.parse(localStorage.getItem('wt_tasks')).some(t => t.id === '_b1');
    const msg = document.getElementById('undoToastMsg').textContent;
    document.getElementById('undoToastBtn').click();
    return { gone, msg, back: JSON.parse(localStorage.getItem('wt_tasks')).some(t => t.id === '_b1'), archived: !!JSON.parse(localStorage.getItem('wt_projects_meta')).pb.archivedAt };
  });
  step('Archive → Delete forever (which now reaches overdue/undated work too) can be undone', r.gone && /Prog B/.test(r.msg) && r.back && !r.archived, r);

  // ── 5. Promoting a long sticky keeps all its text ──
  r = await page.evaluate(LONG => {
    const t = boardPromoteCard('_n1');
    const st = JSON.parse(localStorage.getItem('wt_tasks')).find(x => x.id === t.id);
    return { name: st.name, nameLen: st.name.length, notesHasAll: st.notes.includes(LONG.split('\n')[0]) && LONG.split('\n').slice(1).every(l => st.notes.includes(l)) };
  }, LONG);
  step('promoting a long sticky: name is the first line shortened with …, notes hold the full text (nothing lost)',
    r.nameLen <= 160 && r.name.endsWith('…') && r.name.startsWith('LLLL') && r.notesHasAll, r);

  // ── 6. "Waiting on…" filter reads the next open step ──
  r = await page.evaluate(() => {
    document.querySelector('.tabs [data-tab="tasks"]').click();
    const f = document.getElementById('filterWaiting');
    const opts = [...f.options].map(o => o.textContent);
    f.value = 'waiting'; renderTasks();
    const rows = [...document.querySelectorAll('#taskList .task-row')].map(x => x.textContent);
    const waiting = { w1: rows.some(t => t.includes('Waits on Josh')), w2: rows.some(t => t.includes('My step first')), plain: rows.some(t => t.includes('Second plain task')) };
    f.value = 'active'; renderTasks();
    const rows2 = [...document.querySelectorAll('#taskList .task-row')].map(x => x.textContent);
    const active = { w1: rows2.some(t => t.includes('Waits on Josh')), w2: rows2.some(t => t.includes('My step first')), plain: rows2.some(t => t.includes('Second plain task')) };
    f.value = 'all'; renderTasks();
    return { opts, waiting, active };
  });
  step('"Waiting on…" shows tasks whose next open step is someone else\'s; "Not waiting" shows the rest',
    r.waiting.w1 && !r.waiting.w2 && !r.waiting.plain && !r.active.w1 && r.active.w2 && r.active.plain, r);

  await done(browser);
})();
