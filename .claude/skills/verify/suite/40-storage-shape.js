// F1 — a wrong-shaped value in storage must never blank the app. load()
// carries a per-key shape guard: a value of the wrong shape (object where a
// list belongs, text where a number belongs, `null`, junk elements inside a
// list) reads as the fallback, the raw text is kept in the device-local
// quarantine key `wt_quarantine` (never synced), and the user is told once in
// plain words. If initApp still fails, a recovery screen offers a raw-data
// download and a backup restore instead of a blank page.
const { chromium } = require('playwright-core');
const path = require('path');
const { step, done } = require('./_lib');

const APP = 'file://' + path.resolve(__dirname, '..', '..', '..', '..', 'index.html');
const TASK = { id: '_t1', name: 'Survivor task', project: 'overhead', subCode: '', priority: 'med', due: '', est: 1, completed: false, timer: 0, timerStart: null };

let pageErrors = 0;
async function open(seed) {
  const browser = await chromium.launch({ executablePath: process.env.WT_CHROME, headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = [];
  page.on('pageerror', e => { errs.push(e.message); });
  page.on('dialog', d => d.accept());
  await page.addInitScript(s => {
    if (sessionStorage.getItem('__seeded')) return;   // seed once; reloads keep app writes
    sessionStorage.setItem('__seeded', '1');
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
  }, Object.assign({ wt_onboarded: '1' }, seed));
  await page.goto(APP, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2000);
  return { browser, page, errs };
}

const state = () => {
  const w = document.getElementById('appWrapper');
  const n = document.getElementById('storeNotice');
  let q = null; try { q = JSON.parse(localStorage.getItem('wt_quarantine') || 'null'); } catch (e) {}
  return {
    visible: !!w && getComputedStyle(w).display !== 'none',
    survivor: (document.getElementById('panel-tasks')?.textContent || '').includes('Survivor task'),
    notice: n && getComputedStyle(n).display !== 'none' ? n.textContent : '',
    q
  };
};

(async () => {
  // [key, raw stored text, label the notice should name]
  const cases = [
    ['wt_tasks', JSON.stringify({ a: 1 }), /tasks/i],
    ['wt_team', '"oops"', /deliverables/i],
    ['wt_completed', '42', /logged time/i],
    ['wt_projects_meta', '"oops"', /projects/i],
    ['wt_persons', '{}', /people/i],
    ['wt_allocations', 'null', null],
    ['wt_project_order', '{}', /project order/i],
    ['wt_person_colors', 'null', null],
    ['wt_person_allocs', '[1,2]', /people allocations/i],
    ['wt_time_off', '[null]', /time off/i],
    ['wt_board_cards', JSON.stringify([null, 1, 'x', { id: '_c1', boardId: '_b1', kind: 'note', x: 0, y: 0, w: 180, h: 96, color: 'yellow', z: 1, text: 'kept sticky' }]), /board/i],
    ['wt_ts_capacity', '"abc"', /hours per day/i],
    ['wt_stale_subcodes', '42', /sub-codes/i]
  ];
  for (const [key, raw, label] of cases) {
    const seed = { [key]: raw };
    if (key !== 'wt_tasks') seed.wt_tasks = JSON.stringify([TASK]);
    const { browser, page, errs } = await open(seed);
    const r = await page.evaluate(state);
    // every tab still renders
    const tabErr = await page.evaluate(() => {
      try {
        ['projects', 'team', 'timesheet', 'capacity', 'allocations', 'tasks'].forEach(t => {
          const el = document.querySelector(`.tab[data-tab="${t}"]`); if (el) _switchTab(el);
        });
        return '';
      } catch (e) { return e.message; }
    });
    const qe = r.q && r.q[key];
    const kept = Array.isArray(qe) && qe.some(e => e.raw === raw);
    step(`${key} = ${raw.slice(0, 40)} → app boots and renders`, r.visible && (key === 'wt_tasks' || r.survivor) && !tabErr && !errs.length,
      { visible: r.visible, survivor: r.survivor, tabErr, errs: errs.slice(0, 2) });
    if (label) {
      step(`${key}: raw value kept in wt_quarantine (not destroyed)`, kept, qe ? qe.map(e => e.raw.slice(0, 30)) : null);
      step(`${key}: plain-words notice names the store`, /set (it )?aside/i.test(r.notice) && label.test(r.notice), r.notice.slice(0, 160));
    } else {
      // a stored `null` holds nothing: plain fallback, nothing to set aside, no nagging
      step(`${key} = null reads as the fallback quietly`, !qe && !r.notice, r.notice.slice(0, 80));
    }
    if (key === 'wt_board_cards') {
      const cards = await page.evaluate(() => boardCards.map(c => c && c.text));
      step('wt_board_cards: junk elements dropped, the real sticky kept', cards.length === 1 && cards[0] === 'kept sticky', cards);
    }
    if (key === 'wt_tasks') {
      // told ONCE: a reload with the same bad value does not nag again
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1800);
      const r2 = await page.evaluate(state);
      step('wt_tasks: notice shown once — not again on the next load', r2.visible && !r2.notice, r2.notice.slice(0, 80));
    }
    pageErrors += errs.length;
    await browser.close();
  }

  // Quarantine is device-local; never synced.
  {
    const { browser, page } = await open({ wt_tasks: JSON.stringify([TASK]), wt_api_key: '"sk-secret"' });
    const r = await page.evaluate(() => ({ inSync: SYNC_KEYS.includes('wt_quarantine') }));
    step('wt_quarantine is device-local (not in SYNC_KEYS)', !r.inSync);

    // A good value is returned untouched and the fallback still applies to missing keys
    const g = await page.evaluate(() => ({
      t: load('wt_tasks', null).length, miss: load('wt_nope_missing', 7), n: load('wt_ts_capacity', 8)
    }));
    step('good values load unchanged; missing keys still get the fallback', g.t === 1 && g.miss === 7 && g.n === 8, g);

    // If initApp still fails, a recovery screen replaces the blank page
    const rec = await page.evaluate(() => {
      const orig = renderTasks;
      renderTasks = () => { throw new Error('boom'); };
      try { initApp(); } finally { renderTasks = orig; }
      const el = document.getElementById('wtRecovery');
      return el && getComputedStyle(el).display !== 'none'
        ? { text: el.textContent, btns: [...el.querySelectorAll('button,label')].map(b => b.textContent.trim()) } : null;
    });
    step('initApp failure → plain recovery screen (not a blank page)', !!rec && /couldn.t start|could not start/i.test(rec.text), rec && rec.text.slice(0, 120));
    step('recovery screen offers download-raw-data and restore-backup', !!rec && rec.btns.some(b => /download/i.test(b)) && rec.btns.some(b => /restore/i.test(b)), rec && rec.btns);
    if (rec) {
      const [dl] = await Promise.all([
        page.waitForEvent('download', { timeout: 3000 }).catch(() => null),
        page.evaluate(() => { const b = [...document.querySelectorAll('#wtRecovery button')].find(b => /download/i.test(b.textContent)); b && b.click(); })
      ]);
      let ok = false, hasKey = false;
      if (dl) {
        const fs = require('fs');
        const p = await dl.path();
        const j = JSON.parse(fs.readFileSync(p, 'utf8'));
        ok = typeof j.wt_tasks === 'string' && j.wt_tasks.includes('Survivor task');
        hasKey = 'wt_api_key' in j;
      }
      step('raw-data download holds the stored text, never the API key', ok && !hasKey, { ok, hasKey });
    }
    await browser.close();
  }

  if (pageErrors) step('no uncaught page errors across the corrupt boots', false, pageErrors);
  await done();
})();
