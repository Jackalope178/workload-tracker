// Forward-looking numbers (Dec 2026 audit, lane C — P2, P3, P8, P9, TZ).
// The clock is pinned to Tue 2026-12-08 12:00 America/New_York, so every
// number below is exact.
//   P2  The forward fill sees ALL open work of mine dated before today: the
//       passed shares of a spread task, a past-dated open step, my step inside
//       a task handed to others, a no-program task — as overdue work due
//       today (or flexible up to a live deadline), each counted once.
//       The auditor's "false fits" case: 29h owed, the fill held 9h and said
//       "✓ fits".
//   P3  plannedItems(from, to) keeps its window. Open work placed before the
//       CURRENT month is shown on that month as "overdue carried in" — the
//       Capacity row + summary, the header's booked %, the Timesheet month
//       row, Allocations (cells, Reconcile) and the Dash tiles, which agree
//       with Reconcile. Never on pay-period / week / day bars, never in the
//       ledger, never on another month.
//   P8  One "late" rule (_lateWork): a passed DEADLINE, not a passed work
//       date; past-dated open steps and no-program tasks count; the strip =
//       Σ tiles + no-program; every overdue forward-fill row is late.
//   P9  A what-if under a quarter hour gets a plain answer; 1.1h says it was
//       counted as 1.0h; overhead above capacity shows 0h room, never
//       negative; room per day rounds DOWN to a quarter.
//   TZ  Allocations reads "this month" from today() (America/New_York), not
//       the device clock.
const path = require('path');
const { chromium } = require('playwright-core');
const { step, done } = require('./_lib');

const APP = process.env.WT_APP || ('file://' + path.resolve(__dirname, '..', '..', '..', '..', 'index.html'));
const NOW = '2026-12-08T12:00:00-05:00';   // Tue, ET
async function launchAt(seed, opts = {}) {
  const browser = await chromium.launch({ executablePath: process.env.WT_CHROME, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 1000 }, timezoneId: opts.tz || 'America/New_York' });
  const page = await ctx.newPage();
  page.on('pageerror', e => step('no page error', false, e.message));
  page.on('dialog', d => d.accept(opts.prompt));
  await page.clock.install({ time: new Date(opts.time || NOW) });
  await page.addInitScript(s => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); },
    Object.assign({ wt_onboarded: '1', wt_ts_capacity: 8 }, seed));
  await page.goto(APP, { waitUntil: 'domcontentloaded' });
  await page.clock.runFor(2500);
  return { browser, page };
}
const P = {
  pa: { label: 'Prog A', color: '#4a7', billingCode: 'T-1', subCodes: [{ id: 's1', code: '01', label: 'One' }] },
  pb: { label: 'Prog B', color: '#a47', billingCode: 'T-2', subCodes: [] }
};
const T = o => Object.assign({ project: 'pa', subCode: '', priority: 'med', est: 0, completed: false, timer: 0, timerStart: null }, o);
const near = (a, b) => Math.abs(a - b) < 1e-6;

(async () => {
  // ── A. The forward fill sees past-dated open work (P2) and "late" is one rule (P8) ──
  let { browser, page } = await launchAt({
    wt_active_tab: 'projects', wt_proj_view: '"dash"', wt_projects_meta: P, wt_project_order: ['pa', 'pb'], wt_persons: ['Jo'],
    wt_tasks: [
      T({ id: '_sp', name: 'Spread past start', due: '2026-12-11', workDate: '2026-12-01', workSpread: true, est: 9 }),
      T({ id: '_sx', name: 'Spread wholly past', due: '2026-11-27', workDate: '2026-11-23', workSpread: true, est: 10 }),
      T({ id: '_st', name: 'Past step', due: '2026-12-31', est: 8, blocks: [{ id: 'b1', desc: 'draft', date: '2026-12-03', hours: 3, done: false }] }),
      T({ id: '_dl', name: 'Delegated w/ my step', due: '2026-12-31', est: 6, delegatedTo: ['Jo'], blocks: [{ id: 'b2', desc: 'my review', date: '2026-12-04', hours: 2, done: false, delegatedTo: ['Me'] }] }),
      T({ id: '_np', name: 'No program', project: '', due: '2026-12-01', est: 2 })
    ]
  });
  let r = await page.evaluate(() => {
    const ff = forwardFill();
    const rows = Object.fromEntries(ff.results.map(x => [x.key, { h: x.hours, over: x.overdue, dl: x.deadline, risk: x.atRisk, root: x.root || x.id }]));
    const fixedSum = Object.values(ff.fixed).reduce((a, b) => a + b, 0);
    const late = (typeof _lateWork === 'function' ? _lateWork(today()) : []);
    const w = _weekStrip();
    const tiles = _projSignals('pa', null, '2026-12').overdue + _projSignals('pb', null, '2026-12').overdue;
    return { rows, fixedSum, flex: ff.totalFlex, through: ff.bookedThrough, risk: ff.atRisk.length,
      late: late.map(l => l.root).sort(), stripLate: w.late, tiles, noProg: w.lateNoProgram, capRisk: w.cap.atRisk,
      overdueRoots: ff.results.filter(x => x.overdue).map(x => x.root || x.id) };
  });
  step('P2 forward fill holds all 31h owed: 4h pinned (this week\'s spread shares) + 27h to place', near(r.fixedSum, 4) && near(r.flex, 27), { fixed: r.fixedSum, flex: r.flex });
  step('P2 passed spread shares: 5h of "Spread past start" flexible up to its live deadline Dec 11 (not overdue)', r.rows._sp && near(r.rows._sp.h, 5) && !r.rows._sp.over && r.rows._sp.dl === '2026-12-11', r.rows._sp);
  step('P2 a spread wholly in the past enters as 10h overdue, due today', r.rows._sx && near(r.rows._sx.h, 10) && r.rows._sx.over && r.rows._sx.dl === '2026-12-08', r.rows._sx);
  step('P2 a past-dated open step enters as its own 3h overdue row; the task\'s 5h remainder keeps its Dec 31 deadline', r.rows._st_b1 && near(r.rows._st_b1.h, 3) && r.rows._st_b1.over && r.rows._st && near(r.rows._st.h, 5) && r.rows._st.dl === '2026-12-31', [r.rows._st_b1, r.rows._st]);
  step('P2 my 2h step inside a task handed to Jo enters as overdue', r.rows._dl_b2 && near(r.rows._dl_b2.h, 2) && r.rows._dl_b2.over, r.rows._dl_b2);
  step('P2 the auditor\'s false "fits": 15h is overdue today with 7h of room → 4 at risk, and the strip says so (not "✓ fits")', r.risk === 4 && r.capRisk === 4 && r.through === '2026-12-11', { risk: r.risk, strip: r.capRisk, through: r.through });
  step('P8 late = the 4 items whose deadline passed (wholly-past spread, past step, my step in Jo\'s task, no-program task); a passed work date with a live deadline is NOT late', JSON.stringify(r.late) === JSON.stringify(['_dl', '_np', '_st', '_sx']), r.late);
  step('P8 strip Late = Σ tiles (3) + no-program (1) = 4', r.stripLate === 4 && r.tiles === 3 && r.noProg === 1, { strip: r.stripLate, tiles: r.tiles, noProg: r.noProg });
  step('P8 every overdue forward-fill row is a late item (they cannot disagree)', r.overdueRoots.length === 4 && r.overdueRoots.every(x => r.late.includes(x)), r.overdueRoots);
  await browser.close();

  // ── B. Overdue work carried into the current month (P3) ──
  ({ browser, page } = await launchAt({
    wt_active_tab: 'capacity', wt_projects_meta: P, wt_project_order: ['pa', 'pb'],
    wt_tasks: [
      T({ id: '_w', name: 'Past workdate, live deadline', subCode: 's1', workDate: '2026-11-30', due: '2027-01-15', est: 20 }),
      T({ id: '_o', name: 'Overdue from Nov', due: '2026-11-20', est: 16 }),
      T({ id: '_m', name: 'Spread across the month line', project: 'pb', workDate: '2026-11-25', due: '2026-12-04', workSpread: true, est: 8 }),
      T({ id: '_f', name: 'Future in Dec', due: '2026-12-20', est: 6 })
    ],
    wt_completed: [{ id: 'c1', name: 'logged', project: 'pa', subCode: '', dateCompleted: '2026-12-02', estHours: 1, actualHours: 1, category: '' }]
  }));
  r = await page.evaluate(() => {
    const ledger = JSON.stringify(completed);
    renderCapacity();
    const rows = [...document.querySelectorAll('#capContent .cap-month-row')].slice(0, 2).map(e => e.innerText.replace(/\s+/g, ' '));
    const summary = document.querySelector('#capContent .cap-summary').innerText.replace(/\s+/g, ' ');
    _capExpandedMonths.add('2026-12'); _capExpandedProjects.add('2026-12|pa'); renderCapacity();
    const detail = (document.querySelector('#capContent .cap-month-detail') || {}).innerText || '';
    _capExpandedMonths.delete('2026-12');
    updateHeaderMeta();
    const header = document.getElementById('headerMeta').textContent;
    tsView = 'month'; renderTimesheet();
    const tsDec = [...document.querySelectorAll('.ts-month-row')].map(e => e.textContent.replace(/\s+/g, ' ').trim()).find(t => /^Dec/.test(t)) || '';
    const tsNov = [...document.querySelectorAll('.ts-month-row')].map(e => e.textContent.replace(/\s+/g, ' ').trim()).find(t => /^Nov/.test(t)) || '';
    const dec = plannedItems('2026-12-01', '2026-12-31').reduce((a, p) => a + p.hours, 0);
    const wk = computeWeekCapacity('2026-12-06', '2026-12-12').planned;
    const sigPa = _projSignals('pa', null, '2026-12'), sigS1 = _projSignals('pa', 's1', '2026-12');
    const rec = _allocProjMonthTotals('pa', PROJECTS.pa, '2026-12');
    const allocJan = (typeof allocGetAllProjectCarryIn === 'function' ? allocGetAllProjectCarryIn : () => 0)('pa', '2027-01');
    _switchTab(document.querySelector('.tab[data-tab="allocations"]'));
    const allocTxt = document.getElementById('allocContent') ? document.getElementById('allocContent').innerText : document.body.innerText;
    return { rows, summary, detail, header, tsDec, tsNov, dec, wk, ledgerSame: ledger === JSON.stringify(completed),
      carryPaS1: (typeof allocGetCarryIn === 'function' ? allocGetCarryIn : () => 0)('pa', 's1', '2026-12'), carryPaNone: (typeof allocGetCarryIn === 'function' ? allocGetCarryIn : () => 0)('pa', '', '2026-12'), carryPa: (typeof allocGetAllProjectCarryIn === 'function' ? allocGetAllProjectCarryIn : () => 0)('pa', '2026-12'),
      carryPb: (typeof allocGetAllProjectCarryIn === 'function' ? allocGetAllProjectCarryIn : () => 0)('pb', '2026-12'), allocJan,
      sigPa: { planned: sigPa.planned, carry: sigPa.carry, overdue: sigPa.overdue }, sigS1: { carry: sigS1.carry, overdue: sigS1.overdue },
      rec, allocHasCarry: /\+36\.0h overdue/.test(allocTxt) };
  });
  step('P3 plannedItems keeps its window: December = 10h (4h of the spread\'s Dec days + 6h), week of Dec 6 = 0h', near(r.dec, 10) && near(r.wk, 0), { dec: r.dec, wk: r.wk });
  step('P3 Capacity Dec row: 1h logged + 10h planned + 40h overdue carried in (20 + 16 + 4 Nov spread days) → 51h / 184h, 28%', /1\.0h logged \+ 10\.0h planned \+ 40\.0h overdue carried in \/ 184h · 133\.0h free/.test(r.rows[0]) && /28%/.test(r.rows[0]), r.rows[0]);
  step('P3 Capacity Jan row carries nothing', /Jan 2027 0% No items/.test(r.rows[1]), r.rows[1]);
  step('P3 summary names the carry-in separately and includes it in committed', /40\.0h overdue carried in/.test(r.summary) && /51\.0h committed/.test(r.summary), r.summary);
  const det = r.detail.replace(/\s+/g, ' ');
  step('P3 Dec drill-down lists the carried work as "⏰ Overdue since …" and labels it apart from planned per sub-code', /⏰ Overdue since Nov 20: Overdue from Nov/.test(det) && /⏰ Overdue since Nov 30: Past workdate/.test(det)
    && /One 20\.0h overdue carried in/.test(det) && /Unassigned 1\.0h logged 6\.0h planned 16\.0h overdue carried in/.test(det), det.slice(0, 400));
  step('P3 header booked: Dec 28% (incl. 40h overdue) / Jan 0%', /booked: Dec 28% \(incl\. 40\.0h overdue\) \/ Jan 0%/.test(r.header), r.header);
  step('P3 Timesheet month view: Dec shows 40h overdue carried in; Nov (a past month) shows none', /10\.0h planned \+ 40\.0h overdue carried in/.test(r.tsDec) && !/overdue/.test(r.tsNov), { dec: r.tsDec, nov: r.tsNov });
  step('P3 Allocations carry-in per sub-code / project: pa·s1 20h, pa·(none) 16h, pa 36h, pb 4h; January 0h', r.carryPaS1 === 20 && r.carryPaNone === 16 && r.carryPa === 36 && near(r.carryPb, 4) && r.allocJan === 0, r);
  step('P3 Dash tile and Reconcile agree (planned 6h + 36h overdue on pa); the tile counts only the passed DEADLINE as overdue (1)', r.sigPa.planned === r.rec.planned && r.sigPa.carry === r.rec.carry && r.rec.carry === 36 && r.sigPa.overdue === 1 && r.sigS1.carry === 20 && r.sigS1.overdue === 0, { sig: r.sigPa, rec: r.rec, s1: r.sigS1 });
  step('P3 the Allocations grid labels the current month\'s carry-in', r.allocHasCarry);
  step('P3 the ledger is untouched by any of it', r.ledgerSame);
  await browser.close();

  // ── C. What-if and room per day (P9) ──
  ({ browser, page } = await launchAt({ wt_active_tab: 'capacity', wt_projects_meta: P, wt_tasks: [T({ id: '_a', name: 'A', due: '2026-12-11', est: 10 })] }));
  r = await page.evaluate(() => {
    const ans = () => (document.querySelector('#capContent .ff-answer') || {}).innerText || '';
    const basis = () => ((document.querySelector('#capContent .ff-basis') || {}).innerText || '').replace(/\s+/g, ' ');
    _ffLastWhatIf = { hours: 0.1, by: '' }; renderCapacity(); const tiny = ans();
    _ffLastWhatIf = { hours: 1.1, by: '2026-12-20' }; renderCapacity(); const odd = ans();
    _ffLastWhatIf = null;
    overheadWeekly = 45; renderCapacity(); const ov = basis(); const ovCap = _ffDayCap('2026-12-09');
    tsCapacity = 7.5; overheadWeekly = 3; const r75 = _ffDayCap('2026-12-09');
    return { tiny, odd, ov, ovCap, r75 };
  });
  step('P9 a what-if under a quarter hour gets a plain answer', /Under a quarter hour/.test(r.tiny), r.tiny);
  step('P9 1.1h says it was counted as 1.0h', /Yes/.test(r.odd) && /1\.1h counted as 1\.0h/.test(r.odd), r.odd);
  step('P9 overhead 45h/wk on an 8h day shows 0.0h room, never negative', /= 0\.0h/.test(r.ov) && !/−1\.0h|-1\.0h/.test(r.ov) && r.ovCap === 0, r.ov);
  step('P9 room per day rounds DOWN: 7.5h − 0.6h overhead = 6.75h (not 7.0h)', r.r75 === 6.75, r.r75);
  await browser.close();

  // ── E. A future relay leg of mine whose stage date has passed (P2/P8) ──
  ({ browser, page } = await launchAt({ wt_projects_meta: P, wt_persons: ['Jo'], wt_tasks: [], wt_team: [
    { id: '_d', name: 'Relay D', owner: 'Jo', owners: ['Jo'], project: 'pa', subCode: '', due: '2026-12-20', status: 'in-progress', relayStage: 0,
      relay: [{ id: 'r1', kind: 'work', who: 'Jo', est: 4, due: '2026-12-01' }, { id: 'r2', kind: 'review', who: 'Me', est: 3, due: '2026-12-02' }] }
  ] }));
  r = await page.evaluate(() => {
    const ff = forwardFill();
    const leg = ff.results.find(x => x.key === '_d_leg_r2');
    return { leg: leg && { h: leg.hours, over: leg.overdue, relay: leg.relay }, n: ff.results.length,
      fwd: plannedItems(today(), '2027-06-30').filter(p => p._relayFuture).length,
      dec: plannedItems('2026-12-01', '2026-12-31').filter(p => p._relayFuture).reduce((a, p) => a + p.hours, 0),
      carry: (typeof _carryInHours === 'function' ? _carryInHours('2026-12', null, null) : 0),
      late: (typeof _lateWork === 'function' ? _lateWork(today()) : []).map(l => l.root) };
  });
  step('P2 my review leg dated Dec 2 (baton still with Jo) enters the fill once: 3h overdue, marked as a relay leg', r.leg && r.leg.h === 3 && r.leg.over && r.leg.relay && r.n === 1 && r.fwd === 0, r);
  step('P8 …it counts as late; December already holds its 3h, so nothing is carried in twice', JSON.stringify(r.late) === JSON.stringify(['_d_leg_r2']) && r.dec === 3 && r.carry === 0, r);
  await browser.close();

  // ── D. Allocations' "this month" follows today() (TZ) ──
  // Tokyo, Fri 1 Jan 2027 09:00 local = Thu 31 Dec 2026 19:00 in New York.
  ({ browser, page } = await launchAt({ wt_projects_meta: P }, { tz: 'Asia/Tokyo', time: '2027-01-01T09:00:00+09:00' }));
  r = await page.evaluate(() => { const y0 = allocYear; _allocReconToday(); return { today: today(), y0, y: allocYear, m: _allocReconM }; });
  step('TZ Allocations opens on the app\'s today (Dec 2026), not the device\'s (Jan 2027)', r.today === '2026-12-31' && r.y0 === 2026 && r.y === 2026 && r.m === 12, r);

  await done(browser);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });
