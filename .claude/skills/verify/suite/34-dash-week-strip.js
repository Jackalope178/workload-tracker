// ⌂ Dash "This week" strip (Dec 2026): one calm line of chips above the
// program tiles — Late, Due this week, Capacity, Waiting on you, Waiting on
// others, Inbox — built ONLY from numbers the app already computes, so the
// strip can never disagree with the screens behind it:
//   Late      = Σ _projSignals(k, null, ym).overdue over the dash's programs
//   Due       = plannedItems(today, Saturday) minus month holds (spread
//               chunks count as one item)
//   Capacity  = forwardFill(): atRisk.length, else bookedThrough
//   Batons    = _boardBatonOf (relay stage who / activeOwner)
//   Others    = deliverables with someone else's baton + my tasks whose first
//               open step is someone else's (_taskWaitingOn)
//   Inbox     = inbox: true, not completed
// Zero chips are omitted where stated, an all-quiet week is still one line,
// names are escaped, chips navigate with _switchTab, and nothing writes.
const { launch, step, done } = require('./_lib');

const pad = n => String(n).padStart(2, '0');
const ds = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const now = new Date();
const t0 = ds(now);
const ym = t0.slice(0, 7);
const plus = n => { const d = new Date(now); d.setDate(d.getDate() + n); return ds(d); };
const EVIL = '<img src=x onerror="window.__xss=1">Eve';

const task = (o) => Object.assign({ priority: 'med', est: 1, completed: false, timer: 0, timerStart: null, subCode: '' }, o);

(async () => {
  let { browser, page } = await launch({
    wt_active_tab: 'projects',
    wt_proj_view: '"dash"',
    wt_persons: ['Josh', 'Priya', EVIL],
    wt_projects_meta: {
      alpha: { label: 'Alpha', color: '#c33', billingCode: 'T-26-101', subCodes: [{ id: 'a1', code: '1', label: 'One' }] },
      beta:  { label: 'Beta',  color: '#36c', billingCode: 'T-26-102', subCodes: [] },
      hid:   { label: 'Hidden', color: '#999', billingCode: 'T-26-103', subCodes: [] }
    },
    wt_project_order: ['alpha', 'beta', 'hid'],
    wt_hidden_projs: ['hid'],
    wt_tasks: [
      task({ id: '_l1', name: 'Late alpha', project: 'alpha', subCode: 'a1', due: '2020-01-01', est: 0.5 }),
      task({ id: '_l2', name: 'Late beta', project: 'beta', due: '2020-02-01', est: 0.5 }),
      task({ id: '_l3', name: 'Late but theirs', project: 'beta', due: '2020-02-01', delegatedTo: ['Josh'] }),
      task({ id: '_w1', name: 'Due today', project: 'alpha', subCode: 'a1', due: t0, est: 1.5 }),
      task({ id: '_w2', name: 'Spread over days', project: 'beta', workDate: t0, due: plus(12), workSpread: true, est: 2 }),
      task({ id: '_h1', name: 'Month hold', project: 'beta', due: '', allocMonth: ym, est: 3 }),
      task({ id: '_s1', name: 'Waits on Josh', project: 'alpha', due: plus(20), est: 1,
        blocks: [{ id: '_b1', desc: 'Josh drafts', date: '', hours: 0, done: false, delegatedTo: ['Josh'] }, { id: '_b2', desc: 'I review', date: '', hours: 0, done: false }] }),
      task({ id: '_s2', name: 'Waits on Eve', project: 'beta', due: plus(21), est: 1,
        blocks: [{ id: '_b3', desc: 'Eve step', date: '', hours: 0, done: false, delegatedTo: [EVIL] }] }),
      task({ id: '_s3', name: 'Delegated away — not mine', project: 'beta', due: plus(22), delegatedTo: ['Priya'],
        blocks: [{ id: '_b4', desc: 'x', date: '', hours: 0, done: false, delegatedTo: ['Josh'] }] }),
      task({ id: '_i1', name: 'Inbox one', project: '', due: '', est: 0, inbox: true }),
      task({ id: '_i2', name: 'Inbox two', project: 'alpha', due: '', est: 0, inbox: true }),
      task({ id: '_i3', name: 'Inbox done', project: 'alpha', due: '', est: 0, inbox: true, completed: true }),
      task({ id: '_x1', name: 'Hidden program late', project: 'hid', due: '2020-01-01' })
    ],
    wt_team: [
      { id: '_d1', name: 'Relay at my review', owner: 'Josh', owners: ['Josh'], project: 'alpha', subCode: 'a1', due: plus(30), status: 'in-progress',
        relayStage: 1, relay: [{ id: '_r1', kind: 'work', who: 'Josh', est: 2, due: plus(-1) }, { id: '_r2', kind: 'review', who: 'Me', est: 0, due: plus(30) }] },
      { id: '_d2', name: 'With Josh', owner: 'Josh', owners: ['Josh'], project: 'beta', due: plus(30), status: 'in-progress', activeOwner: 'Josh' },
      { id: '_d3', name: 'With Priya', owner: 'Priya', owners: ['Priya'], project: '', due: plus(30), status: 'in-progress', activeOwner: 'Priya' },
      { id: '_d4', name: 'Evil baton', owner: EVIL, owners: [EVIL], project: 'alpha', due: plus(30), status: 'in-progress', activeOwner: EVIL },
      { id: '_d5', name: 'Done one', owner: 'Josh', owners: ['Josh'], project: 'alpha', due: plus(30), status: 'complete', activeOwner: 'Josh' },
      { id: '_d6', name: 'Hidden program deliverable', owner: 'Josh', owners: ['Josh'], project: 'hid', due: plus(30), status: 'in-progress', activeOwner: 'Josh' }
    ]
  });

  // 1. The numbers equal their sources.
  let r = await page.evaluate(({ t0 }) => {
    const keys = projOrder.filter(k => PROJECTS[k] && !PROJECTS[k].archivedAt && !hiddenProjs.has(k));
    const w = _weekStrip();
    const ym = t0.slice(0, 7);
    const lateSum = keys.reduce((a, k) => a + _projSignals(k, null, ym).overdue, 0);
    const we = addDays(t0, 6 - new Date(t0 + 'T00:00:00').getDay());
    const rows = plannedItems(t0, we).filter(p => !p._allocHold);
    const ids = new Set(rows.map(p => p._spread ? p.id.replace(/_\d{4}-\d{2}-\d{2}$/, '') : p.id));
    const hrs = rows.reduce((a, p) => a + (p.hours || 0), 0);
    const spreadChunks = rows.filter(p => p._spread).length;
    const holdInWeek = plannedItems(t0, we).some(p => p._allocHold);
    const ff = forwardFill();
    return { w, lateSum, we, ids: ids.size, hrs, spreadChunks, holdInWeek, ffRisk: ff.atRisk.length, ffThrough: ff.bookedThrough };
  }, { t0 });
  step('Late = Σ tiles\' overdue (hidden program and delegated-away excluded) = 2', r.w.late === r.lateSum && r.w.late === 2, { late: r.w.late, sum: r.lateSum });
  step('Due this week = plannedItems(today..Saturday) minus holds: count of items + hours', r.w.weekEnd === r.we && r.w.dueCount === r.ids && Math.abs(r.w.dueHours - r.hrs) < 1e-9 && r.w.dueCount >= 1, { w: [r.w.dueCount, r.w.dueHours], src: [r.ids, r.hrs], spreadChunks: r.spreadChunks, holdInWeek: r.holdInWeek });
  step('a spread task\'s day chunks count as one item', r.spreadChunks < 2 || r.w.dueCount === r.ids, r.spreadChunks);
  step('Capacity (fits case) = forwardFill(): 0 at risk, placed through bookedThrough', r.w.cap.atRisk === 0 && r.ffRisk === 0 && r.w.cap.placedThrough === (r.ffThrough || ''), r.w.cap);
  step('Waiting on you = 1 (relay stage at Me); completed and hidden-program deliverables ignored', r.w.waitingOnMe === 1, r.w.waitingOnMe);
  const names = Object.fromEntries(r.w.othersNames.map(x => [x.name, x.n]));
  step('Waiting on others = 3 deliverables + 2 of my tasks waiting on a step (delegated-away task ignored)', r.w.waitingOnOthers === 5 && names.Josh === 2 && names.Priya === 1 && names['<img src=x onerror="window.__xss=1">Eve'] === 2 && r.w.othersNames[0].n === 2, r.w.othersNames);
  step('Inbox = 2 open inbox tasks (completed one ignored)', r.w.inbox === 2, r.w.inbox);

  // 2. Capacity at-risk case: a big task due tomorrow cannot fit.
  r = await page.evaluate(({ t1 }) => {
    tasks.push({ id: '_big', name: 'Huge', project: 'alpha', subCode: 'a1', priority: 'high', due: t1, est: 200, completed: false, timer: 0, timerStart: null });
    const w = _weekStrip(); const ff = forwardFill();
    renderProjDash();
    const capChip = [...document.querySelectorAll('.wk-chip')].find(c => c.getAttribute('onclick').includes("'capacity'"));
    const out = { risk: w.cap.atRisk, ffRisk: ff.atRisk.length, txt: capChip.textContent, cls: capChip.className };
    tasks.pop(); renderProjDash();
    return out;
  }, { t1: plus(1) });
  step('Capacity (at-risk case) = forwardFill().atRisk.length, shown as "⚠ N at risk" in amber', r.risk === r.ffRisk && r.risk >= 1 && r.txt.includes(`${r.ffRisk} at risk`) && r.cls.includes('amber'), r);

  // 3. The DOM: order, labels, escaping, one strip above the tiles.
  r = await page.evaluate(() => {
    const strip = document.querySelector('#projBoardsWrap .wk-strip');
    const chips = [...strip.querySelectorAll('.wk-chip')];
    const grid = document.querySelector('.dash-grid');
    return {
      n: document.querySelectorAll('.wk-strip').length,
      before: !!(strip.compareDocumentPosition(grid) & Node.DOCUMENT_POSITION_FOLLOWING),
      tabs: chips.map(c => c.getAttribute('onclick').match(/'(\w+)'/)[1]),
      txt: chips.map(c => c.textContent.replace(/\s+/g, ' ').trim()),
      titles: chips.every(c => (c.title || '').length > 20),
      lateCls: chips[0].className, imgs: strip.querySelectorAll('img').length, xss: !!window.__xss,
      whoW: Math.round(strip.querySelector(".wk-who").getBoundingClientRect().width)
    };
  });
  step('one strip, above the tiles, chips in order Late · Due · Capacity · Waiting on you · Waiting on others · Inbox', r.n === 1 && r.before && r.tabs.join() === 'tasks,tasks,capacity,team,team,tasks', r.tabs);
  step('chip texts: red "2 late", "N due · Xh", "✓ fits", "1 waiting on you", names with counts, "2 to triage"', r.lateCls.includes('red') && /2 late/.test(r.txt[0]) && /\d+ due · [\d.]+h/.test(r.txt[1]) && r.txt[2].startsWith('✓ fits') && /1 waiting on you/.test(r.txt[3]) && /5 waiting on others/.test(r.txt[4]) && r.txt[4].includes('Josh 2') && r.txt[4].includes('Priya 1') && /2 to triage/.test(r.txt[5]), r.txt);
  step('every chip has a plain-words title', r.titles);
  step('a hostile person name renders as text (no <img>, no script ran)', r.imgs === 0 && !r.xss && r.txt[4].includes('<img src=x'), r.txt[4]);
  step("a long name list is clipped (full list in the chip title), so the strip stays compact", r.whoW <= 200, r.whoW);

  // 4. Read-only.
  r = await page.evaluate(() => {
    const snap = () => JSON.stringify(Object.keys(localStorage).sort().map(k => [k, localStorage.getItem(k)]));
    const before = snap();
    _weekStrip(); renderProjDash(); _weekStrip();
    return before === snap();
  });
  step('computing and rendering the strip writes nothing to localStorage', r);

  // 5. Each chip navigates to the screen that explains it.
  const clickTo = async (i) => page.evaluate(i => {
    _switchTab(document.querySelector('.tab[data-tab="projects"]')); _setProjView('dash');
    document.querySelectorAll('.wk-strip .wk-chip')[i].click();
    return document.querySelector('.tab.active').dataset.tab;
  }, i);
  const went = [];
  for (let i = 0; i < 6; i++) went.push(await clickTo(i));
  step('clicks: Late/Due/Inbox → My Tasks, Capacity → Capacity, Waiting → Team', went.join() === 'tasks,tasks,capacity,team,team,tasks', went);
  await browser.close();

  // 6. An all-quiet week: chips at zero are omitted, the strip is still one calm line.
  ({ browser, page } = await launch({
    wt_active_tab: 'projects', wt_proj_view: '"dash"',
    wt_tasks: [], wt_team: [], wt_bigprojs: []
  }));
  r = await page.evaluate(() => {
    const w = _weekStrip();
    const strip = document.querySelector('.wk-strip');
    const chips = [...strip.querySelectorAll('.wk-chip')];
    return { w, n: chips.length, txt: chips.map(c => c.textContent.trim()), red: chips.some(c => c.classList.contains('red')),
      rows: new Set(chips.map(c => Math.round(c.getBoundingClientRect().top))).size };
  });
  step('quiet week: only Late / Due / Capacity chips, "✓ nothing late", no red, one line', r.n === 3 && r.txt[0] === '✓ nothing late' && r.txt[1] === 'nothing due this week' && r.txt[2].startsWith('✓ fits') && !r.red && r.rows === 1, r.txt);
  step('quiet week numbers are all zero', r.w.late === 0 && r.w.dueCount === 0 && r.w.waitingOnMe === 0 && r.w.waitingOnOthers === 0 && r.w.inbox === 0, r.w);

  await done(browser);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });
