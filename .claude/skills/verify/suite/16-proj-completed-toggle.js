// Projects tab ✓ Completed toggle: hides done rows (team deliverables — the
// ledger lists open tasks only, and done steps never get a row) while
// sub-code header counts still count everything; a section whose
// items are ALL done says so instead of looking empty; the preference is
// device-local (wt_proj_show_completed, never in SYNC_KEYS) and persists
// across reloads.
const { launch, step, done } = require('./_lib');

(async () => {
  const { browser, page } = await launch({
    wt_proj_view: '"list"',   // this scenario tests the ☰ List ledger (Boards is the default view)
    wt_projects_meta: {
      proj1: { label: 'Toggle Proj', color: '#4a7', billingCode: 'T-26-001', subCodes: [
        { id: 'sc1', code: '1', label: 'Mixed' },
        { id: 'sc2', code: '2', label: 'AllDone' }
      ] }
    },
    wt_tasks: [
      { id: '_t1', name: 'OpenTask', project: 'proj1', subCode: 'sc1', priority: 'med', due: '2026-08-03', est: 1, completed: false, timer: 0, timerStart: null },
      // The former open work item — a plain task since sessions retired (Dec 2026).
      { id: '_t2', name: 'BigProj: OpenWork', project: 'proj1', subCode: 'sc1', priority: 'med', due: '2026-08-04', est: 2, completed: false, timer: 0, timerStart: null }
    ],
    wt_bigprojs: [],
    wt_team: [
      { id: '_d1', name: 'DoneDeliv', owner: 'Jordan K', owners: ['Jordan K'], project: 'proj1', subCode: 'sc1', due: '2026-07-05', status: 'complete', est: 1 },
      { id: '_d2', name: 'DoneItem', owner: 'Jordan K', owners: ['Jordan K'], project: 'proj1', subCode: 'sc1', due: '2026-07-01', status: 'complete', est: 1 },
      { id: '_d3', name: 'DoneItemSc2', owner: 'Jordan K', owners: ['Jordan K'], project: 'proj1', subCode: 'sc2', due: '2026-07-02', status: 'complete', est: 1 }
    ]
  });

  const readProj = () => page.evaluate(() => {
    _switchTab(document.querySelector('.tab[data-tab="projects"]'));
    selectProjCode('proj1');
    const c = document.getElementById('projCodeContent');
    return {
      text: c.textContent,
      counts: [...c.querySelectorAll('.subcode-count')].map(e => e.textContent.trim()),
      pref: localStorage.getItem('wt_proj_show_completed'),
      synced: SYNC_KEYS.includes('wt_proj_show_completed')
    };
  });

  let r = await readProj();
  step('default: completed rows are visible',
    r.text.includes('DoneItem') && r.text.includes('DoneDeliv') && r.text.includes('DoneItemSc2'), r.counts);
  step('sc1 header counts everything (2 open / 4 total)', r.counts.includes('2 open / 4 total'), r.counts);

  await page.evaluate(() => _toggleProjShowCompleted());
  r = await readProj();
  step('toggled off: done deliverable rows are hidden',
    !r.text.includes('DoneItem') && !r.text.includes('DoneDeliv'), undefined);
  step('open rows survive the toggle', r.text.includes('OpenTask') && r.text.includes('OpenWork'), undefined);
  step('header counts unchanged while rows are hidden', r.counts.includes('2 open / 4 total'), r.counts);
  step('all-done section explains itself instead of looking empty',
    r.text.includes('completed — hidden by the ✓ Completed toggle'), undefined);
  step('preference stored device-local, never synced', r.pref === 'false' && !r.synced,
    { pref: r.pref, synced: r.synced });

  // Headless Chromium on file:// intermittently drops a just-written
  // localStorage key across page.reload() (seen in this scenario and in 22,
  // alone and under load; the app never removes these keys). That is the
  // browser's storage, not the app — so carry what the app WROTE across the
  // reload explicitly and test the app's half: it boots from the stored pref.
  const _wrote = await page.evaluate(() => localStorage.getItem('wt_proj_show_completed'));
  await page.addInitScript(v => { if (v !== null) localStorage.setItem('wt_proj_show_completed', v); }, _wrote);
  await page.reload({ waitUntil: 'domcontentloaded' });
  // Wait for the app to finish booting rather than a fixed sleep — under a
  // full-suite run the fixed wait raced the boot (same fix as scenario 22).
  await page.waitForFunction(() => typeof _projShowCompleted !== 'undefined' && typeof _projView !== 'undefined' && document.querySelector('.tab.active') && document.getElementById('projCodeContent'), null, { timeout: 15000 });
  await page.waitForTimeout(800);
  r = await readProj();
  step('hidden state persists across reload', !r.text.includes('DoneItem') && r.counts.includes('2 open / 4 total'), r.counts);

  await page.evaluate(() => _toggleProjShowCompleted());
  r = await readProj();
  step('toggling back on restores completed rows', r.text.includes('DoneItem') && r.text.includes('DoneDeliv'), undefined);

  await done(browser);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });
