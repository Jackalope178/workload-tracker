// Keyboard, contrast, labels and phone layout (Dec 2026 audit F12, F13, the
// Enter-to-submit gap, contrast, unlinked labels, 390px Projects tab).
//  • Escape closes ONE layer per press, topmost first — every modal (including
//    the five opened with style.display='flex'), the help panel, the row ⋯
//    menu / dropdowns — always through the modal's own Cancel/Close button.
//  • Ctrl/Cmd+Z inside a text field is the browser's text undo only; the app's
//    "undo last delete" fires only when focus is not in an editable field.
//  • Enter in a single-line field submits the completion and log-time forms
//    and the add-person box (attached at the modal level); never from a
//    textarea, never in other modals.
//  • Light-theme priority badges, the wins chip and primary buttons ≥ 4.5:1.
//  • Modal labels are linked to their fields (clicking focuses the field).
//  • At 390px the Projects list stacks above the content; 1024px unchanged.
const { launch, step, done } = require('./_lib');

(async () => {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const T = (id, extra) => Object.assign({ id, name: 'Task ' + id, project: 'cwc', subCode: '', priority: 'med', due: today, est: 1, notes: '', completed: false, timer: 0, timerStart: null }, extra || {});
  const { browser, page } = await launch({
    wt_tasks: [
      T('_del'), T('_comp'), T('_comp2'),
      T('_rec', { recurrence: { type: 'weekly', weekdays: [1, 2, 3, 4, 5] } }),
      ...['urgent', 'high', 'med', 'low', 'meeting'].map(p => T('_p' + p, { priority: p }))
    ],
    wt_persons: ['Ann'],
    wt_team: [{ id: '_rl', name: 'Relay deliv', owner: 'Me', owners: ['Me', 'Ann'], project: 'cwc', subCode: '', due: today, status: 'in-progress', priority: 'med', est: 2, waiting: '', notes: '',
      relay: [{ id: '_s0', kind: 'work', who: 'Ann', est: 1, due: today, note: '' }, { id: '_s1', kind: 'review', who: 'Me', est: 0.5, due: today, note: '' }, { id: '_s2', kind: 'send', who: 'Ann', est: 0.5, due: today, note: '' }],
      relayStage: 1, relayStarted: true, activeOwner: 'Me', relayLog: [] }],
    wt_completed: [{ id: '_c0', name: 'earlier', project: 'cwc', subCode: '', dateCompleted: today, estHours: 1, actualHours: 1, category: '' }]
  });
  const isShown = id => page.evaluate(id => { const el = document.getElementById(id); return !!el && getComputedStyle(el).display !== 'none'; }, id);
  const esc = async () => { await page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur()); await page.keyboard.press('Escape'); await page.waitForTimeout(50); };

  // ── F12: the five display:flex modals ──
  const opened = await page.evaluate(today => {
    const out = {};
    const show = id => { document.getElementById(id).style.display = 'flex'; };
    try { openRescheduleModal('_rec', tasks.find(t => t.id === '_rec').due); } catch (e) { show('rescheduleModal'); }
    out.reschedule = getComputedStyle(document.getElementById('rescheduleModal')).display;
    return out;
  }, today);
  step('reschedule modal opens (display:flex)', opened.reschedule === 'flex', opened);
  await esc();
  step('Escape closes the reschedule modal', !(await isShown('rescheduleModal')));

  for (const id of ['deleteRecurModal', 'archiveProjModal', 'allocImportPreviewModal', 'tsAuditPreviewModal']) {
    await page.evaluate(id => { document.getElementById(id).style.display = 'flex'; }, id);
    await esc();
    step(`Escape closes ${id} (opened with style.display='flex')`, !(await isShown(id)));
  }
  // A real deleteRecur flow: Escape = Cancel, nothing deleted.
  await page.evaluate(() => deleteTaskInline('_rec', tasks.find(t => t.id === '_rec').due));
  const drOpen = await isShown('deleteRecurModal');
  await esc();
  const recStill = await page.evaluate(() => !!tasks.find(t => t.id === '_rec'));
  step('delete-recurring dialog: Escape cancels and deletes nothing', drOpen && !(await isShown('deleteRecurModal')) && recStill, { drOpen, recStill });

  // ── Help panel and the row ⋯ menu ──
  await page.evaluate(() => toggleHelpPanel());
  const helpOpen = await page.evaluate(() => document.getElementById('helpPanel').classList.contains('open'));
  await esc();
  step('Escape closes the help panel', helpOpen && !(await page.evaluate(() => document.getElementById('helpPanel').classList.contains('open'))));

  await page.evaluate(() => { _switchTab(document.querySelector('.tab[data-tab="tasks"]')); });
  const menuOpen = await page.evaluate(() => {
    const b = document.querySelector('.row-more-btn');
    if (!b) return 'no ⋯ button';
    b.click();
    return document.getElementById('dropdownMenu').classList.contains('open');
  });
  await esc();
  step('Escape closes the row ⋯ menu', menuOpen === true && !(await page.evaluate(() => document.getElementById('dropdownMenu').classList.contains('open'))), menuOpen);

  // ── One layer per press: a dropdown over a modal over the help panel ──
  await page.evaluate(() => {
    toggleHelpPanel();
    openEditModal('_comp');
    showDropdown(document.getElementById('editName'), [{ value: 'a', label: 'A' }], 'a', () => {});
  });
  const layers = async () => page.evaluate(() => ({
    dd: document.getElementById('dropdownMenu').classList.contains('open'),
    modal: document.getElementById('editTaskModal').classList.contains('open'),
    help: document.getElementById('helpPanel').classList.contains('open')
  }));
  const l0 = await layers();
  await esc(); const l1 = await layers();
  await esc(); const l2 = await layers();
  await esc(); const l3 = await layers();
  // Help panel (z 10000) paints over the modal (z 1000), so it is the next layer after the dropdown.
  step('Escape peels one layer per press, topmost first (dropdown → help panel → modal)',
    l0.dd && l0.modal && l0.help && !l1.dd && l1.modal && l1.help && !l2.help && l2.modal && !l3.modal,
    { l0, l1, l2, l3 });

  // A combo button such as "↩ Back" (relayBack(…);closeEditTeamModal()) is
  // never mistaken for the modal's Cancel.
  const rl0 = await page.evaluate(() => { openEditTeamModal('_rl'); return { open: document.getElementById('editTeamModal').classList.contains('open'), back: !!document.querySelector('#editTeamModal [onclick*="relayBack"]') }; });
  await esc();
  const rl1 = await page.evaluate(() => ({ open: document.getElementById('editTeamModal').classList.contains('open'), stage: teamItems.find(t => t.id === '_rl').relayStage }));
  step('Escape on a relay deliverable closes it via Cancel and never sends the baton back', rl0.open && !rl1.open && rl1.stage === 1, { rl0, rl1 });

  // A field that handles its own Escape keeps it (inline hours edit stays local).
  await page.evaluate(() => openEditModal('_comp'));
  const ownEsc = await page.evaluate(() => {
    const inp = document.getElementById('editName');
    inp.addEventListener('keydown', e => { if (e.key === 'Escape') e.preventDefault(); }, { once: true });
    inp.focus();
    return true;
  });
  await page.keyboard.press('Escape');
  step('an Escape a field handles itself closes nothing else', ownEsc && await page.evaluate(() => document.getElementById('editTaskModal').classList.contains('open')));
  await esc();

  // ── F13: Ctrl+Z ──
  await page.evaluate(() => { _switchTab(document.querySelector('.tab[data-tab="tasks"]')); deleteTaskInline('_del', tasks.find(t => t.id === '_del').due); });
  const deleted = await page.evaluate(() => !tasks.find(t => t.id === '_del'));
  await page.click('#quickCapture');
  await page.keyboard.type('hello');
  await page.keyboard.press('Control+z');
  const afterTyping = await page.evaluate(() => ({ restored: !!tasks.find(t => t.id === '_del'), value: document.getElementById('quickCapture').value }));
  step('Ctrl+Z inside a text box does NOT undo the deletion (and undoes the typing)', deleted && !afterTyping.restored && afterTyping.value === '', afterTyping);

  await page.evaluate(() => { openEditModal('_comp'); document.getElementById('editNotes').focus(); });
  await page.keyboard.type('note text');
  await page.keyboard.press('Control+z');
  const inTa = await page.evaluate(() => ({ restored: !!tasks.find(t => t.id === '_del'), value: document.getElementById('editNotes').value }));
  step('Ctrl+Z inside a textarea does NOT undo the deletion', !inTa.restored && inTa.value === '', inTa);
  await esc();

  await page.evaluate(() => { document.activeElement && document.activeElement.blur(); });
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(50);
  step('Ctrl+Z outside a text field still undoes the last delete', await page.evaluate(() => !!tasks.find(t => t.id === '_del')));

  // ── Enter submits ──
  await page.evaluate(() => openCompletionModal('_comp'));
  await page.fill('#compBillable', '1');
  await page.focus('#compBillable');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(80);
  const comp = await page.evaluate(() => ({
    open: document.getElementById('completionModal').classList.contains('open'),
    stillOpenTask: !!tasks.find(t => t.id === '_comp' && !t.completed),
    logged: completed.some(c => c.name === 'Task _comp')
  }));
  step('Enter in the completion hours field completes the task', !comp.open && !comp.stillOpenTask && comp.logged, comp);

  await page.evaluate(() => openCompletionModal('_comp2'));
  await page.fill('#compBillable', '0.5');
  await page.focus('#compDate');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(80);
  step('Enter in the completion date field completes the task', await page.evaluate(() => !document.getElementById('completionModal').classList.contains('open') && completed.some(c => c.name === 'Task _comp2')));

  await page.evaluate(() => openAddTsEntryModal());
  await page.fill('#tsEntryName', 'Logged by Enter');
  await page.fill('#tsEntryActual', '1.5');
  await page.focus('#tsEntryActual');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(80);
  const ts = await page.evaluate(() => ({ open: document.getElementById('tsEntryModal').classList.contains('open'), n: completed.filter(c => c.name === 'Logged by Enter').length }));
  step('Enter in the log-time hours field saves the entry once', !ts.open && ts.n === 1, ts);

  await page.evaluate(() => openManagePersonsModal());
  await page.fill('#newPersonName', 'Enter Person');
  await page.focus('#newPersonName');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(80);
  const ppl = await page.evaluate(() => ({ n: PERSONS.filter(p => p === 'Enter Person').length, open: document.getElementById('managePersonsModal').classList.contains('open') }));
  step('Enter in the add-person box adds the person once and keeps the dialog open', ppl.n === 1 && ppl.open, ppl);
  await esc();

  await page.evaluate(() => openEditModal('_p' + 'low'));
  await page.focus('#editName');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(50);
  step('Enter in other modals does nothing new (task form stays open)', await page.evaluate(() => document.getElementById('editTaskModal').classList.contains('open')));
  await esc();

  // ── Contrast (light theme) ──
  const ratios = await page.evaluate(() => {
    _switchTab(document.querySelector('.tab[data-tab="tasks"]'));
    const parse = c => { const p = c.match(/rgba?\(([^)]+)\)/)[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
    const blend = (t, b) => ({ r: t.r * t.a + b.r * (1 - t.a), g: t.g * t.a + b.g * (1 - t.a), b: t.b * t.a + b.b * (1 - t.a), a: 1 });
    const bgOf = el => { const st = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c.a > 0) { st.push(c); if (c.a >= 1) break; } } let col = { r: 255, g: 255, b: 255, a: 1 }; for (let i = st.length - 1; i >= 0; i--) col = blend(st[i], col); return col; };
    const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
    const ratio = el => { const bg = bgOf(el); const fg = blend(parse(getComputedStyle(el).color), bg); const a = lum(fg), b = lum(bg); return +((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2); };
    const out = { theme: document.documentElement.getAttribute('data-theme') };
    ['urgent', 'high', 'med', 'low', 'meeting'].forEach(p => { const el = document.querySelector('.priority-badge.p-' + p); out[p] = el ? ratio(el) : null; });
    const wins = document.getElementById('tasksWinsChip'); out.wins = wins && wins.textContent ? ratio(wins) : null;
    const sp = document.createElement('span'); sp.className = 'streak'; sp.textContent = 'x'; if (wins) { wins.appendChild(sp); out.streak = ratio(sp); sp.remove(); }
    const pb = document.querySelector('.btn.primary'); out.primaryBtn = pb ? ratio(pb) : null;
    return out;
  });
  const vals = ['urgent', 'high', 'med', 'low', 'meeting', 'wins', 'streak', 'primaryBtn'].map(k => ratios[k]);
  step('light theme: priority badges, wins chip, streak and primary buttons are ≥ 4.5:1', ratios.theme === 'light' && vals.every(v => v !== null && v >= 4.5), ratios);

  // ── Labels ──
  const lab = await page.evaluate(() => {
    const out = {};
    const tryLabel = (modalOpen, forId) => { modalOpen(); const l = document.querySelector(`label[for="${forId}"]`); if (!l) return 'no label'; document.activeElement && document.activeElement.blur(); l.click(); return document.activeElement && document.activeElement.id === forId; };
    out.editName = tryLabel(() => openEditModal('_plow'), 'editName');
    out.editDue = tryLabel(() => {}, 'editDue');
    const ms = document.getElementById('editMilestone').checked;
    out.editEst = tryLabel(() => {}, 'editEst');
    out.estLabelLeavesMilestone = document.getElementById('editMilestone').checked === ms;
    closeEditModal();
    out.compBillable = tryLabel(() => openCompletionModal('_plow'), 'compBillable');
    out.compDate = tryLabel(() => {}, 'compDate');
    closeCompletionModal();
    out.tsEntryActual = tryLabel(() => openAddTsEntryModal(), 'tsEntryActual');
    closeTsEntryModal();
    out.teamAddName = tryLabel(() => openAddTeamModal(), 'teamAddName');
    closeAddTeamModal();
    // every for= points at an element that exists
    out.dangling = [...document.querySelectorAll('label[for]')].map(l => l.htmlFor).filter(id => !document.getElementById(id));
    return out;
  });
  step('modal labels are linked: clicking one focuses its field (and "Est. Hours" no longer ticks milestone)',
    ['editName', 'editDue', 'editEst', 'compBillable', 'compDate', 'tsEntryActual', 'teamAddName'].every(k => lab[k] === true) && lab.estLabelLeavesMilestone && lab.dangling.length === 0, lab);

  // ── Phone width ──
  const geo = async w => {
    await page.setViewportSize({ width: w, height: 860 });
    return page.evaluate(() => {
      _switchTab(document.querySelector('.tab[data-tab="projects"]'));
      const r = document.getElementById('projRightPanel').getBoundingClientRect();
      const l = document.getElementById('projLeftPanel').getBoundingClientRect();
      return { right: Math.round(r.width), left: Math.round(l.width), stacked: r.top >= l.bottom - 1, hscroll: document.documentElement.scrollWidth - window.innerWidth };
    });
  };
  const g390 = await geo(390);
  step('390px: the Projects list stacks above full-width content, no sideways page scroll', g390.stacked && g390.right >= 340 && g390.hscroll <= 0, g390);
  const g1024 = await geo(1024);
  step('1024px: Projects keeps its side-by-side layout (230px list)', !g1024.stacked && g1024.left === 230 && g1024.right > 700, g1024);
  const g1440 = await geo(1440);
  step('1440px: Projects keeps its side-by-side layout (230px list)', !g1440.stacked && g1440.left === 230, g1440);

  await done(browser);
})();
