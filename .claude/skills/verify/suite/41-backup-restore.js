// F2 / X2 / S10 / S13 / X4 / X5 — backup restore is validated, atomic and a
// true replace; nothing is left out of a backup; a non-default Supabase
// address is impossible to miss on the sign-in screen; reserved project keys
// are never produced or mistaken for projects.
//  - restore refuses a file whose ids are outside the uid() alphabet or whose
//    stores have the wrong shape; enums / colours / numbers are coerced to
//    safe values; nothing in a hostile file ever runs
//  - a storage-full failure mid-restore rolls every key back and says so
//  - export → clear → restore is lossless, including wt_person_capacity
//  - a store the file lacks is emptied (restore = replace)
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');
const { step, done } = require('./_lib');

const APP = 'file://' + path.resolve(__dirname, '..', '..', '..', '..', 'index.html');
const PWN = `<img src=x onerror="window.__pwn=(window.__pwn||0)+1" data-pwn="1">');window.__pwn=1;//"`;

async function open(seed, opts = {}) {
  const browser = await chromium.launch({ executablePath: process.env.WT_CHROME, headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, acceptDownloads: true });
  const ctx = { browser, page, errs: [], dialogs: [], dismissNext: false };
  page.on('pageerror', e => ctx.errs.push(e.message));
  page.on('dialog', d => {
    ctx.dialogs.push(d.type() + ':' + d.message());
    if (ctx.dismissNext) { ctx.dismissNext = false; d.dismiss(); } else d.accept();
  });
  if (opts.init) await page.addInitScript(opts.init);
  await page.addInitScript(s => {
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  }, Object.assign({ wt_onboarded: '1' }, seed));
  await page.goto(APP, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2000);
  return ctx;
}

const restore = (page, obj) => page.evaluate(o => new Promise(res => {
  const f = new File([typeof o === 'string' ? o : JSON.stringify(o)], 'b.json', { type: 'application/json' });
  importBackup({ target: { files: [f], value: '' } });
  setTimeout(() => res(document.getElementById('backupStatus').textContent), 600);
}), obj);

const sweep = page => page.evaluate(() => {
  const errs = [];
  try {
    ['projects', 'team', 'timesheet', 'capacity', 'allocations', 'tasks'].forEach(t => _switchTab(document.querySelector(`.tab[data-tab="${t}"]`)));
    _switchTab(document.querySelector('.tab[data-tab="projects"]'));
    selectedProjCode = 'overhead';
    ['dash', 'boards', 'list', 'timeline'].forEach(v => { try { _setProjView(v); } catch (e) { errs.push(v + ':' + e.message); } });
    try { _setProjView('boards'); _boardOpen.overhead = '_bd1'; _boardViewPref._bd1 = 'grid'; renderProjCodeContent('overhead'); } catch (e) { errs.push('grid:' + e.message); }
    try { openTimeOffModal(); } catch (e) { errs.push('timeoff:' + e.message); }
    try { openManagePersonsModal(); } catch (e) { errs.push('persons:' + e.message); }
  } catch (e) { errs.push(e.message); }
  return new Promise(r => setTimeout(() => r({
    errs, pwn: window.__pwn || 0,
    injected: document.querySelectorAll('[data-pwn], img[src="x"]').length
  }), 400));
});

const TASKS = [
  { id: '_t1', name: 'Write report', project: 'overhead', subCode: '', priority: 'high', due: '2026-12-15', est: 4, completed: false, timer: 0, timerStart: null,
    blocks: [{ id: '_b1', desc: 'Outline', date: '2026-12-10', hours: 1, done: false }], createdAt: '2026-12-01' },
  { id: '_t2', name: 'Weekly sync', project: 'overhead', subCode: '', priority: 'meeting', due: '2026-12-09', est: 1, completed: false, timer: 0, timerStart: null,
    recurrence: { type: 'weekly', dows: [3], skips: [], overrides: {} } }
];
const TEAM = [{ id: '_d1', name: 'Survey', owner: 'Josh', owners: ['Josh'], project: 'overhead', subCode: '', due: '2026-12-20', status: 'in-progress', waiting: '', notes: '',
  relay: [{ who: 'Josh', kind: 'work', est: 3, due: '2026-12-12' }, { who: 'Me', kind: 'review', est: 1, due: '2026-12-14' }], relayStage: 0 }];
const COMPLETED = [{ id: '_e1', name: 'Old work', project: 'overhead', subCode: '', dateCompleted: '2026-12-01', estHours: 2, actualHours: 2, category: '' }];

(async () => {
  // ── 1. Round trip: export → clear → restore is lossless (S13) ──
  {
    const c = await open({
      wt_tasks: TASKS, wt_team: TEAM, wt_completed: COMPLETED,
      wt_persons: ['Josh', 'Priya'], wt_person_colors: { Josh: '#0ea5e9' },
      wt_person_capacity: { Josh: 32, Priya: 20 },
      wt_time_off: [{ id: '_o1', from: '2026-12-24', to: '2026-12-26', label: 'Holiday' }],
      wt_overhead_weekly: 3, wt_ts_capacity: 7,
      wt_api_key: '"sk-never-export"'
    });
    const inSync = await c.page.evaluate(() => SYNC_KEYS.includes('wt_person_capacity') && !SYNC_KEYS.includes('wt_api_key') && !SYNC_KEYS.includes('wt_quarantine'));
    step('wt_person_capacity is in SYNC_KEYS; wt_api_key / wt_quarantine are not', inSync);
    const exp = async () => {
      const [dl] = await Promise.all([c.page.waitForEvent('download'), c.page.evaluate(() => exportBackup())]);
      const j = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
      delete j._exportedAt;
      return j;
    };
    const first = await exp();
    step('export carries wt_person_capacity and never the API key', first.wt_person_capacity && first.wt_person_capacity.Josh === 32 && !('wt_api_key' in first),
      { cap: first.wt_person_capacity, api: 'wt_api_key' in first });
    // Export checks its own file against the restore rules while the data
    // is still here, and says so either way.
    const okMsg = await c.page.evaluate(() => (document.getElementById('backupStatus') || {}).textContent || '');
    const badMsg = await c.page.evaluate(() => {
      const keep = tasks[0].id; tasks[0].id = "x');alert(1)//";
      localStorage.setItem('wt_tasks', JSON.stringify(tasks));
      const a = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () {};
      try { exportBackup(); } finally { HTMLAnchorElement.prototype.click = a; tasks[0].id = keep; localStorage.setItem('wt_tasks', JSON.stringify(tasks)); }
      return (document.getElementById('backupStatus') || {}).textContent || '';
    });
    step('export says whether its own file can be restored (good file: yes; a file restore would refuse: a clear warning)',
      /can be restored/.test(okMsg) && /would refuse to restore/.test(badMsg), { okMsg, badMsg: badMsg.slice(0, 120) });
    await c.page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('wt_') && k !== 'wt_onboarded' && k !== 'wt_api_key').forEach(k => localStorage.removeItem(k)));
    const msg = await restore(c.page, first);
    const second = await exp();
    const diff = Object.keys(Object.assign({}, first, second)).filter(k => JSON.stringify(first[k]) !== JSON.stringify(second[k]));
    step('restore of an exported file succeeds', /Restored/.test(msg), msg);
    step('round trip is lossless (every exported key identical)', diff.length === 0, diff);
    const live = await c.page.evaluate(() => ({ cap: personWeeklyCap('Josh'), n: tasks.length, api: localStorage.getItem('wt_api_key') }));
    // The Brain Dump feature is gone: a leftover API key is deleted at
    // start-up, and a restore must never bring one back.
    step('restored state is live (person capacity, tasks) and no API key exists on the device', live.cap === 32 && live.n === first.wt_tasks.length && live.api === null, live);

    // ── 2. Restore = replace: a store missing from the file is emptied ──
    c.dialogs.length = 0;
    const msg2 = await restore(c.page, { wt_tasks: TASKS.slice(0, 1) });
    const r2 = await c.page.evaluate(() => ({ off: load('wt_time_off', null), cap: load('wt_person_capacity', null), team: teamItems.length, onb: localStorage.getItem('wt_onboarded') }));
    step('restore of a file lacking time off / team / capacity empties them', Array.isArray(r2.off) && r2.off.length === 0 && r2.team === 0 && r2.cap && !Object.keys(r2.cap).length, r2);
    step('the confirmation says what will be emptied', c.dialogs.some(d => /will be emptied/.test(d) && /time off/.test(d)), c.dialogs.map(d => d.slice(0, 200)));
    step('one-time markers (wt_onboarded) are not cleared', r2.onb !== null);
    step('restore reports what it emptied', /emptied/.test(msg2), msg2);
    if (c.errs.length) step('no page errors (round trip)', false, c.errs.slice(0, 3));
    await c.browser.close();
  }

  // ── 3. Hostile backups (F2 / X2) ──
  {
    const c = await open({ wt_tasks: TASKS, wt_team: TEAM, wt_completed: COMPLETED });
    const before = await c.page.evaluate(() => localStorage.getItem('wt_tasks'));

    // 3a. id outside the uid() alphabet → refused, nothing written
    let msg = await restore(c.page, { wt_tasks: [Object.assign({}, TASKS[0], { id: `x');window.__pwn=1;//` })], wt_team: [] });
    let after = await c.page.evaluate(() => localStorage.getItem('wt_tasks'));
    step('hostile task id → refused with a plain message', /can.t be restored/.test(msg) && /ID/.test(msg), msg);
    step('refused file changes nothing', after === before);
    // a hostile step id / time-off id / sub-code id / board id are refused the same way
    for (const [what, bk] of [
      ['step id', { wt_tasks: [Object.assign({}, TASKS[0], { blocks: [{ id: '"><b>', desc: 's', hours: 1 }] })] }],
      ['time-off id', { wt_time_off: [{ id: `a');__x()//`, from: '2026-12-01', to: '2026-12-02', label: 'x' }] }],
      ['sub-code id', { wt_projects_meta: { overhead: { label: 'O', color: '#123456', subCodes: [{ id: 'a b', code: '1', label: 'x' }] } } }],
      ['board card boardId', { wt_board_cards: [{ id: '_c1', boardId: `<svg onload=1>`, kind: 'note', text: 't' }] }],
      ['allocation key', { wt_allocations: { "overhead|_s1');alert(1)//|2026-12": 4 } }]
    ]) {
      msg = await restore(c.page, bk);
      step(`hostile ${what} → refused`, /can.t be restored/.test(msg), msg.slice(0, 90));
    }

    // 3b. wrong shapes → refused, never "Restored"
    for (const [what, bk] of [
      ['tasks as an object', { wt_tasks: { a: 1 } }],
      ['team as text', { wt_team: 'oops' }],
      ['ledger with junk elements', { wt_completed: [null, 1] }],
      ['persons with an object', { wt_persons: [{ n: 1 }] }]
    ]) {
      msg = await restore(c.page, bk);
      step(`wrong shape (${what}) → refused`, /not in the format/.test(msg), msg.slice(0, 90));
    }
    after = await c.page.evaluate(() => localStorage.getItem('wt_tasks'));
    step('after every refusal the stored tasks are untouched', after === before);

    // 3c. bad enums / colours / string numbers → neutralised, nothing executes
    c.dialogs.length = 0;
    const hostile = {
      wt_tasks: [Object.assign({}, TASKS[0], { priority: PWN, est: '3', blocks: [{ id: '_b1', desc: 'Outline', date: PWN, hours: 'abc', done: false }] })],
      wt_team: [Object.assign({}, TEAM[0], { status: PWN, relay: [{ who: 'Josh', kind: PWN, est: '2', due: '2026-12-12' }], relayStage: '0' })],
      wt_completed: [Object.assign({}, COMPLETED[0], { actualHours: '1.5', estHours: 'Infinity' })],
      wt_projects_meta: { overhead: { label: 'Overhead', color: `red;" data-pwn="pcolor" x="`, billingCode: 'T-09-999', subCodes: [], tags: [] } },
      wt_person_colors: { Josh: `x" data-pwn="personcolor`, Priya: '#22c55e' },
      wt_persons: ['Josh', 'Priya'],
      wt_boards: [{ id: '_bd1', projKey: 'overhead', scId: '', createdAt: '2026-12-01' }],
      wt_board_cards: [
        { id: '_c1', boardId: '_bd1', kind: PWN, x: '10', y: 10, w: 180, h: 96, color: PWN, z: 1, text: 'sticky' },
        { id: '_c2', boardId: '_bd1', kind: 'ref', x: 220, y: 10, w: 180, h: 96, color: 'white', z: 2, ref: { type: PWN, id: '_t1', label: 'x' } }
      ],
      wt_time_off: [{ id: '_o1', from: PWN, to: '2026-12-26', label: 'Holiday' }],
      wt_ts_capacity: '6', wt_overhead_weekly: 'lots', wt_theme: PWN
    };
    msg = await restore(c.page, hostile);
    step('hostile enums/colours/numbers → restored with safe values', /Restored/.test(msg), msg);
    step('the confirmation says how many values were reset', c.dialogs.some(d => /reset to a safe default/.test(d)), c.dialogs.map(d => d.slice(0, 60)));
    const st = await c.page.evaluate(() => ({
      pri: tasks[0].priority, est: tasks[0].est, bh: tasks[0].blocks[0].hours, bd: tasks[0].blocks[0].date,
      status: teamItems[0].status, kind: teamItems[0].relay[0].kind, stEst: teamItems[0].relay[0].est, stage: teamItems[0].relayStage,
      act: completed[0].actualHours, estH: completed[0].estHours,
      pcol: PROJECTS.overhead.color, josh: PERSON_COLORS.Josh, priya: PERSON_COLORS.Priya,
      ck: boardCards[0].kind, cc: boardCards[0].color, cx: boardCards[0].x, rt: boardCards[1].ref.type,
      from: timeOff[0].from, cap: tsCapacity, ovh: overheadWeekly, theme: load('wt_theme', null)
    }));
    step('priority / status / stage kind / card kind+colour / ref.type coerced to allowed values',
      st.pri === 'med' && st.status === 'in-progress' && st.kind === 'work' && st.ck === 'note' && st.cc === 'yellow' && st.rt === 'task', st);
    step('string numbers coerced; non-finite → 0',
      st.est === 3 && st.bh === 0 && st.stEst === 2 && st.stage === 0 && st.act === 1.5 && st.estH === 0 && st.cx === 10 && st.cap === 6 && st.ovh === 0, st);
    step('colours must be real colours (project → neutral, person → auto); dates checked',
      st.pcol === '#64748b' && st.josh === undefined && st.priya === '#22c55e' && st.bd === '' && st.from === '' && st.theme === 'light', st);
    const sw = await sweep(c.page);
    const noScript = c.dialogs.every(d => d.startsWith('confirm:'));
    step('nothing in the hostile file executed or was injected (every tab, boards, modals)',
      sw.pwn === 0 && sw.injected === 0 && noScript && !sw.errs.length, { sw, dialogs: c.dialogs.filter(d => !d.startsWith('confirm:')) });

    // 3d. reserved project keys are remapped, never treated as projects (X5)
    msg = await restore(c.page, JSON.stringify({
      // JSON.parse so "__proto__" is an own key, exactly as in a crafted file
      wt_projects_meta: JSON.parse('{"constructor":{"label":"Ctor","color":"#111111","subCodes":[],"tags":[]},"__proto__":{"label":"Proto","color":"#222222","subCodes":[],"tags":[]},"overhead":{"label":"Overhead","color":"#333333","subCodes":[],"tags":[]}}'),
      wt_tasks: [Object.assign({}, TASKS[0], { project: 'constructor' })],
      wt_project_order: ['constructor', 'overhead']
    }));
    const r = await c.page.evaluate(() => ({
      keys: Object.keys(PROJECTS).filter(k => /constructor|proto/i.test(k)),
      taskProj: tasks[0].project, order: projOrder.filter(k => /constructor/.test(k)),
      own: Object.prototype.hasOwnProperty.call(PROJECTS, 'constructor')
    }));
    step('backup project keys "constructor" / "__proto__" are remapped (refs follow)',
      /Restored/.test(msg) && r.keys.includes('p_constructor') && r.keys.some(k => k.startsWith('p_proto')) && !r.own && r.taskProj === 'p_constructor' && r.order[0] === 'p_constructor', { msg: msg.slice(0, 60), r });
    const sw2 = await sweep(c.page);
    step('Projects / Capacity render after a reserved-key restore', !sw2.errs.length, sw2.errs);
    msg = await restore(c.page, { wt_tasks: [Object.assign({}, TASKS[0], { project: 'toString' })] });
    step('a record pointing at a reserved project name with no project → refused', /can.t be restored/.test(msg), msg.slice(0, 80));

    // creation paths never produce a reserved key; lookups ignore inherited props
    const x5 = await c.page.evaluate(() => {
      const a = _findOrCreateProject('', 'Constructor');
      document.getElementById('newProjLabel').value = 'toString';
      document.getElementById('newProjBillingCode').value = '';
      addNewProjectCode();
      return { a, own: Object.prototype.hasOwnProperty.call(PROJECTS, a), ts: Object.keys(PROJECTS).filter(k => /tostring/.test(k)) };
    });
    step('import "Constructor" creates a real own project, not the built-in', x5.a === 'p_constructor' && x5.own, x5);
    step('add-project "toString" never produces a reserved key', x5.ts.length === 1 && x5.ts[0] !== 'tostring', x5.ts);
    if (c.errs.length) step('no page errors (hostile restores)', false, c.errs.slice(0, 3));
    await c.browser.close();
  }

  // ── 4. Storage full mid-restore → every key rolled back (S10) ──
  {
    const c = await open({ wt_tasks: TASKS, wt_team: TEAM, wt_completed: COMPLETED, wt_time_off: [{ id: '_o1', from: '2026-12-24', to: '2026-12-26', label: 'Holiday' }] });
    const before = await c.page.evaluate(() => Object.fromEntries(SYNC_KEYS.map(k => [k, localStorage.getItem(k)])));
    await c.page.evaluate(() => {
      const orig = Storage.prototype.setItem;
      window.__restoreSetItem = () => { Storage.prototype.setItem = orig; };
      Storage.prototype.setItem = function (k, v) {
        if (k === 'wt_completed' && String(v).includes('New entry')) throw new DOMException('quota', 'QuotaExceededError');
        return orig.call(this, k, v);
      };
    });
    const msg = await restore(c.page, {
      wt_tasks: [Object.assign({}, TASKS[0], { name: 'From backup' })],
      wt_team: [],
      wt_completed: [Object.assign({}, COMPLETED[0], { name: 'New entry' })]
    });
    await c.page.evaluate(() => window.__restoreSetItem());
    const after = await c.page.evaluate(() => Object.fromEntries(SYNC_KEYS.map(k => [k, localStorage.getItem(k)])));
    const changed = Object.keys(before).filter(k => before[k] !== after[k]);
    step('quota error mid-restore → every key exactly as before', changed.length === 0, changed);
    step('message says storage is full (not "Invalid backup file")', /storage is full/.test(msg) && !/Invalid backup/.test(msg), msg);
    const mem = await c.page.evaluate(() => tasks.map(t => t.name));
    step('memory still holds the previous data', mem.includes('Write report') && !mem.includes('From backup'), mem);
    if (c.errs.length) step('no page errors (quota)', false, c.errs.slice(0, 3));
    await c.browser.close();
  }

  // ── 5. Non-default Supabase address on the sign-in screen (X4) ──
  {
    const stub = () => {
      window.supabase = { createClient: (url) => ({
        __url: url,
        auth: { getSession: async () => ({ data: { session: null }, error: null }), onAuthStateChange: () => {} }
      }) };
    };
    const c = await open({ wt_supabase_config: { url: 'https://evil.example.com', anonKey: 'k' } }, { init: stub });
    const w = await c.page.evaluate(() => {
      const box = document.getElementById('authSbWarning');
      const auth = document.getElementById('authScreen');
      return { auth: getComputedStyle(auth).display !== 'none', shown: !!box && getComputedStyle(box).display !== 'none', text: box ? box.textContent : '' };
    });
    step('sign-in screen shows a plain warning naming the non-default host', w.auth && w.shown && /evil\.example\.com/.test(w.text) && /password/.test(w.text), w.text.slice(0, 140));
    await c.page.click('#authSbWarning button');
    const r = await c.page.evaluate(() => ({ cfg: localStorage.getItem('wt_supabase_config'), shown: getComputedStyle(document.getElementById('authSbWarning')).display !== 'none', url: getSupabaseConfig().url, client: _supabase && _supabase.__url }));
    step('one click on "Use the built-in server" resets it and the warning goes away', r.cfg === null && !r.shown && r.url === _DEFAULT_URL_PLACEHOLDER(r) && r.client === r.url, r);

    // changing it from the sign-in screen needs an explicit confirmation; only https://
    const s1 = await c.page.evaluate(async () => {
      showSupabaseSetup();
      document.getElementById('setupSupabaseUrl').value = 'http://plain.example.com';
      document.getElementById('setupSupabaseKey').value = 'k';
      await saveSupabaseConfig();
      return { err: document.getElementById('setupError').textContent, cfg: localStorage.getItem('wt_supabase_config') };
    });
    step('an http:// address is refused', /https/.test(s1.err) && s1.cfg === null, s1);
    c.dialogs.length = 0;
    c.dismissNext = true;
    const s2 = await c.page.evaluate(async () => {
      document.getElementById('setupSupabaseUrl').value = 'https://other.example.com';
      await saveSupabaseConfig();
      return { cfg: localStorage.getItem('wt_supabase_config') };
    });
    step('sign-in-screen change asks for confirmation naming the host; cancel keeps the built-in server',
      c.dialogs.some(d => /other\.example\.com/.test(d) && /password/.test(d)) && s2.cfg === null, { dialogs: c.dialogs, s2 });
    await c.browser.close();
  }
  {
    // a stored non-https override is ignored outright
    const c = await open({ wt_supabase_config: { url: 'http://evil.example.com', anonKey: 'k' } });
    const u = await c.page.evaluate(() => getSupabaseConfig().url === _DEFAULT_SB_URL);
    step('a stored non-https:// address is ignored (built-in server used)', u);
    await c.browser.close();
  }

  await done();
})();

function _DEFAULT_URL_PLACEHOLDER() { return 'https://cgxqwgdtgxzegneasocx.supabase.co'; }
