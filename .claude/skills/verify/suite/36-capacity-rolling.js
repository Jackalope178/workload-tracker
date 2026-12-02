// Capacity is a rolling 12 months (Dec 2026): the overview lists the 12
// months starting at the current month, crossing the year boundary; › / ‹
// move by 12 months and never into the past; each month's numbers come from
// the same sources as before (plannedItems for the month window, logged from
// wt_completed); the summary sums exactly the listed rows. Rendering writes
// nothing. Allocations hides past months by default; the toggle shows them
// and the YTD column is identical either way.
const { launch, step, done } = require('./_lib');

const pad = n => String(n).padStart(2, '0');
const now = new Date();
const ymOf = (y, m0) => { const d = new Date(y, m0, 1); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
const Y = now.getFullYear(), M0 = now.getMonth();
const WIN = Array.from({ length: 12 }, (_, i) => ymOf(Y, M0 + i));
const NEXT = Array.from({ length: 12 }, (_, i) => ymOf(Y, M0 + 12 + i));
const lastDay = ym => { const [y, m] = ym.split('-').map(Number); return ym + '-' + pad(new Date(y, m, 0).getDate()); };
const todayStr = Y + '-' + pad(M0 + 1) + '-' + pad(now.getDate());
const curYM = WIN[0], nextYM = WIN[1], farYM = WIN[11]; // farYM is in the next calendar year unless it is January
const pastYM = M0 > 0 ? ymOf(Y, 0) : null;              // January of this year, past unless it is January

(async () => {
  const { browser, page } = await launch({
    wt_active_tab: 'capacity',
    wt_ts_capacity: 8,
    wt_projects_meta: { pa: { label: 'Prog A', color: '#4a7', billingCode: 'T-1', subCodes: [{ id: 'sc1', code: '01', label: 'Design' }] } },
    wt_tasks: [
      { id: '_cur', name: 'Current month work', project: 'pa', subCode: 'sc1', priority: 'med', due: lastDay(curYM), est: 6, completed: false, timer: 0, timerStart: null },
      { id: '_nxt', name: 'Next month work', project: 'pa', subCode: 'sc1', priority: 'med', due: nextYM + '-15', est: 5, completed: false, timer: 0, timerStart: null },
      { id: '_far', name: 'Far month work', project: 'pa', subCode: 'sc1', priority: 'med', due: farYM + '-10', est: 7, completed: false, timer: 0, timerStart: null },
      { id: '_nxtwin', name: 'Second window work', project: 'pa', subCode: 'sc1', priority: 'med', due: NEXT[2] + '-12', est: 3, completed: false, timer: 0, timerStart: null }
    ],
    wt_completed: [
      { id: '_c1', name: 'Logged today', project: 'pa', subCode: 'sc1', dateCompleted: todayStr, estHours: 2, actualHours: 2.5, category: '' },
      { id: '_c2', name: 'Logged next month', project: 'pa', subCode: 'sc1', dateCompleted: nextYM + '-03', estHours: 1, actualHours: 1, category: '' },
      { id: '_c3', name: 'Logged far month', project: 'pa', subCode: 'sc1', dateCompleted: farYM + '-04', estHours: 1, actualHours: 1.25, category: '' }
    ].concat(pastYM ? [{ id: '_cp', name: 'Logged in January', project: 'pa', subCode: 'sc1', dateCompleted: pastYM + '-12', estHours: 3, actualHours: 3, category: '' }] : []),
    wt_allocations: Object.assign({ ['pa|sc1|' + curYM]: 20 }, pastYM ? { ['pa|sc1|' + pastYM]: 10 } : {})
  });

  // Reads the overview: the listed months, each row's text, the expected
  // figures from the app's own sources, and the summary.
  const readView = () => page.evaluate(() => {
    renderCapacity();
    const rows = [...document.querySelectorAll('#capContent .cap-month-row')];
    const exp = rows.map(r => {
      const ym = r.dataset.ym; const [y, m] = ym.split('-').map(Number);
      const ms = ym + '-01', me = localDateStr(new Date(y, m, 0));
      const logged = completed.filter(c => c.dateCompleted >= ms && c.dateCompleted <= me).reduce((a, c) => a + (c.actualHours || 0), 0);
      const planned = plannedItems(ms, me).reduce((a, p) => a + p.hours, 0);
      const cap = workingDays(ms, me) * tsCapacity;
      return { ym, logged, planned, cap, lTxt: fmtQ(logged) + 'h logged', pTxt: fmtQ(planned) + 'h planned', text: r.textContent.replace(/\s+/g, ' ') };
    });
    const sum = exp.reduce((a, e) => ({ logged: a.logged + e.logged, planned: a.planned + e.planned, cap: a.cap + e.cap }), { logged: 0, planned: 0, cap: 0 });
    const summary = document.querySelector('#capContent .cap-summary');
    return {
      yms: exp.map(e => e.ym), exp, sum,
      sumText: { logged: fmtQ(sum.logged) + 'h', planned: fmtQ(sum.planned) + 'h', committed: fmtQ(sum.logged + sum.planned) + 'h', cap: sum.cap.toFixed(0) + 'h' },
      summary: summary ? summary.textContent.replace(/\s+/g, ' ') : '',
      label: document.getElementById('capYearLabel').textContent,
      prevDisabled: document.getElementById('capYearPrevBtn').disabled,
      offset: _capWinOffset
    };
  });

  // 1. Default window = 12 consecutive months from the current month.
  let v = await readView();
  step('default view lists exactly the 12 months starting at the current month', JSON.stringify(v.yms) === JSON.stringify(WIN), v.yms);
  if (M0 !== 0) step('a month in the NEXT calendar year is listed (old view stopped at December)', v.yms.some(ym => ym.startsWith(String(Y + 1))), v.yms);
  else step('January: the window is this whole calendar year', v.yms[11] === Y + '-12', v.yms);
  const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const lbl = ym => MN[+ym.slice(5) - 1] + ' ' + ym.slice(0, 4);
  step('label names the window', v.label === `${lbl(WIN[0])} – ${lbl(WIN[11])}`, v.label);
  step('‹ is disabled at the current window', v.prevDisabled === true && v.offset === 0);

  // 2. Each row's figures equal what the sources say.
  const rowOk = e => {
    const t = e.text;
    const wantL = e.logged > 0 ? t.includes(e.lTxt) : !t.includes('h logged');
    const wantP = e.planned > 0 ? t.includes(e.pTxt) : !t.includes('h planned');
    return wantL && wantP && t.includes('/ ' + e.cap.toFixed(0) + 'h');
  };
  const bad = v.exp.filter(e => !rowOk(e));
  step('every row shows its own logged / planned / capacity figures', bad.length === 0, bad.map(b => b.ym + ': ' + b.text));
  const byYm = Object.fromEntries(v.exp.map(e => [e.ym, e]));
  step('seeded work lands: current month 6h planned + 2.5h logged', byYm[curYM].planned >= 6 && byYm[curYM].logged === 2.5, byYm[curYM]);
  step('seeded work lands: next month 5h planned + 1h logged', byYm[nextYM].planned === 5 && byYm[nextYM].logged === 1, byYm[nextYM]);
  step('seeded work lands: month +11 7h planned + 1.25h logged', byYm[farYM].planned === 7 && byYm[farYM].logged === 1.25, byYm[farYM]);
  step('January\'s past log is not in the window totals', v.sum.logged === 2.5 + 1 + 1.25, v.sum);

  // 3. Summary totals = the sum of the 12 rows, with no "YTD" claim.
  const s = v.summary;
  step('summary totals equal the sum of the listed rows',
    s.includes(v.sumText.logged + ' logged') && s.includes(v.sumText.planned + ' planned') && s.includes(v.sumText.committed + ' committed') && s.includes(v.sumText.cap + ' capacity'),
    { summary: s, want: v.sumText });
  step('summary no longer says YTD and names the window', !/YTD/.test(s) && s.includes(v.label), s);

  // 4. › moves 12 months; ‹ returns; never into the past.
  await page.evaluate(() => document.getElementById('capYearNextBtn').click());
  v = await readView();
  step('› shows the following 12 months', JSON.stringify(v.yms) === JSON.stringify(NEXT), v.yms);
  step('second window carries its own seeded work only', (Object.fromEntries(v.exp.map(e => [e.ym, e]))[NEXT[2]] || {}).planned === 3 && v.sum.logged === 0, v.sum);
  step('‹ is enabled away from the current window', v.prevDisabled === false);
  await page.evaluate(() => document.getElementById('capYearPrevBtn').click());
  v = await readView();
  step('‹ returns to the current window', JSON.stringify(v.yms) === JSON.stringify(WIN), v.yms);
  await page.evaluate(() => { capYearPrev(); capYearPrev(); });
  v = await readView();
  step('‹ at the current window is a no-op (no past windows)', JSON.stringify(v.yms) === JSON.stringify(WIN) && v.offset === 0, v.yms);
  const r0 = await page.evaluate(ym => { capOpenMonth(ym); return _capWinOffset; }, ymOf(Y - 1, M0));
  step('opening a past month lands on the current window, not a past one', r0 === 0, r0);

  // 5. Drill-down for a month in the next year lists its item; nothing written.
  let r = await page.evaluate(ym => {
    const snap = () => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (!k.startsWith('_ts_')) o[k] = localStorage.getItem(k); } return o; };
    const before = snap();
    _capExpandedMonths.add(ym);
    _capExpandedProjects.add(ym + '|pa');
    renderCapacity(); renderCapacity();
    const row = document.querySelector(`#capContent .cap-month-row[data-ym="${ym}"]`);
    const detail = row && row.nextElementSibling;
    const items = [...document.querySelectorAll('#capContent .cap-item-row')].map(el => el.textContent);
    const after = snap();
    const changed = Object.keys(Object.assign({}, before, after)).filter(k => before[k] !== after[k]);
    return { hasDetail: !!detail && detail.classList.contains('cap-month-detail'), farItem: items.some(t => t.includes('Far month work')), changed };
  }, farYM);
  step(`drill-down opens for ${farYM} and lists its seeded item`, r.hasDetail && r.farItem, r);
  step('rendering Capacity writes nothing', r.changed.length === 0, r.changed);

  // 6. Allocations: past months hidden by default; toggle shows them; YTD identical.
  const readAlloc = () => page.evaluate(() => {
    renderAllocations();
    const ths = [...document.querySelectorAll('#allocGrid table.alloc-table thead th')];
    const monthThs = ths.slice(1, 13);
    const visible = monthThs.filter(th => getComputedStyle(th).display !== 'none').map(th => th.textContent.trim());
    const ytd = [...document.querySelectorAll('#allocGrid .alloc-ytd-col')].map(el => el.textContent.replace(/\s+/g, ' ').trim());
    const btn = document.getElementById('allocPastToggle');
    return { visible, ytd, btnText: btn.textContent, btnShown: btn.style.display !== 'none' };
  });
  await page.evaluate(() => _switchTab(document.querySelector('.tab[data-tab="allocations"]')));
  const a1 = await readAlloc();
  if (M0 > 0) {
    step('allocations: past months hidden on first render', a1.visible.length === 12 - M0 && a1.btnText === 'Show past' && a1.btnShown, a1);
    await page.evaluate(() => document.getElementById('allocPastToggle').click());
    const a2 = await readAlloc();
    step('allocations: Show past reveals all 12 months', a2.visible.length === 12 && a2.btnText === 'Hide past', a2);
    step('allocations: YTD figures identical whether past is hidden or shown', a1.ytd.length > 1 && JSON.stringify(a1.ytd) === JSON.stringify(a2.ytd), { a1: a1.ytd, a2: a2.ytd });
    // Prog A / Design row: YTD actual = January's 3h (hidden column) + today's 2.5h (+ next month's 1h if still this year).
    const wantYtd = (3 + 2.5 + (nextYM.startsWith(String(Y)) ? 1 : 0)) + 'h';
    step('allocations: YTD still counts the hidden January log', /^30h/.test(a1.ytd[1]) && a1.ytd[1].includes(wantYtd), { row: a1.ytd[1], wantYtd });
    await page.evaluate(() => _toggleAllocPastMonths()); // back to hidden
  } else {
    step('allocations (January): nothing is past, all 12 months show and the toggle is hidden', a1.visible.length === 12 && !a1.btnShown, a1);
  }
  const a3 = await page.evaluate(() => { allocYear--; const o = (renderAllocations(), [...document.querySelectorAll('#allocGrid table.alloc-table thead th')].slice(1, 13).filter(th => getComputedStyle(th).display !== 'none').length); allocYear++; renderAllocations(); return o; });
  step('allocations: a wholly past year still shows all 12 months', a3 === 12, a3);

  await done(browser);
})();
