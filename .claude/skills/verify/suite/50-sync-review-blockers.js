// Sync engine — the four shipping blockers from the Dec 2026 independent
// review (B1–B4), turned into checks. SIMULATED Supabase (_fakesb.js) with
// the opt-in "real-ish" switches: Postgres JSONB key order, a trigger that
// rewrites updated_at on the server clock (ahead / behind), microsecond
// "+00:00" stamps, delayed and lost replies. Each part runs with the real
// client shape (update / insert returning rows → compare-and-swap) and, where
// it matters, with the older client shape ({ cas: false } → check-then-upsert).
const L = require('./_fakesb');
const { step, done } = require('./_lib');

const DAY = Date.now() - 86400000;
const P = { cwc: { label: 'CWC', color: '#22c55e', billingCode: 'T-21-010', subCodes: [], tags: [] } };
function seedAcct(be, u) {
  be.put(u, 'wt_tasks', [L.T('_a', 'Cloud task 1'), L.T('_b', 'Cloud task 2')], DAY);
  be.put(u, 'wt_persons', ['Ann', 'Bob'], DAY);
  be.put(u, 'wt_projects_meta', P, DAY);
  be.put(u, 'wt_project_order', ['cwc'], DAY);
  be.put(u, 'wt_xlsx_alloc_imported', '1', DAY);
  be.put(u, 'wt_onboarded', '1', DAY);
}
const sess = u => ({ 'sb-fake-auth-token': { user: { id: u, email: 'kim@example.com', user_metadata: {} }, access_token: u }, wt_last_user: u, wt_onboarded: '1' });
// A device last used with the OLD engine: values as the app wrote them, _ts_ stamps, no seen record.
function oldSeed(u, values, stamps) {
  const s = sess(u);
  for (const k of Object.keys(values)) { s[k] = values[k]; s['_ts_' + k] = String(stamps[k]); }
  return s;
}
const base = () => ({ wt_tasks: [L.T('_a', 'Cloud task 1'), L.T('_b', 'Cloud task 2')], wt_persons: ['Ann', 'Bob'], wt_projects_meta: P, wt_project_order: ['cwc'], wt_xlsx_alloc_imported: '1' });
const writes = (be, dev) => be.log.filter(l => l.op === 'upsert' && (!dev || l.dev === dev)).map(l => l.dev + ':' + l.key);
const state = page => page.evaluate(() => ({
  tasks: tasks.map(t => t.name),
  stored: JSON.parse(localStorage.getItem('wt_tasks') || '[]').map(t => t.name),
  pend: _syncPendingKeys(),
  stash: JSON.parse(localStorage.getItem('wt_sync_conflicts') || '[]'),
  toast: document.getElementById('syncToastMsg').textContent,
  btn: document.getElementById('syncStatusBtn').textContent
}));
const addTask = (page, n) => page.evaluate(n => { tasks.push({ id: '_' + n.replace(/\W/g, ''), name: n, project: 'cwc', subCode: '', priority: 'med', due: '', est: 1 }); save('wt_tasks', tasks); }, n);
const focus = page => page.evaluate(() => { _lastPullAt = 0; window.dispatchEvent(new Event('focus')); });

(async () => {
  const browser = await L.launchBrowser();
  const close = [];
  try {
    // ── B3: upgrade from the old engine with real JSONB key order (probe p1) ──
    for (const cas of [true, false]) {
      const tag = cas ? '' : ' [older client]';
      const be = L.makeBackend(); be.jsonb = true; be.pgfmt = true;
      const u = be.seedUser('kim@example.com', 'secret123');
      seedAcct(be, u);
      const st = {}; Object.keys(base()).forEach(k => { st[k] = DAY + 3000; });
      // A is in sync and upgrades first
      const A = await L.device(browser, be, 'A', { seed: oldSeed(u, base(), st), cas }); close.push(A.ctx);
      await A.page.waitForTimeout(1200);
      step('B3: an in-sync device upgrading re-uploads nothing (key order ignored)' + tag, writes(be, 'A').length === 0, writes(be, 'A'));
      const aStash = await A.page.evaluate(() => JSON.parse(localStorage.getItem('wt_sync_conflicts') || '[]').length);
      step('B3: …and sets nothing aside (identical content is identical)' + tag, aStash === 0, aStash);
      // B holds a real offline edit from the old code, upgrades second
      const bv = Object.assign(base(), { wt_tasks: base().wt_tasks.concat([L.T('_c', 'Offline on B (old code)')]) });
      const bs = Object.assign({}, st, { wt_tasks: DAY + 3600000 });
      const B = await L.device(browser, be, 'B', { seed: oldSeed(u, bv, bs), cas }); close.push(B.ctx);
      await B.page.waitForTimeout(1500);
      const b = await state(B.page);
      step('B3 (case d): B’s offline edit survives on B and reaches the cloud' + tag,
        b.tasks.includes('Offline on B (old code)') && L.names(be.get(u, 'wt_tasks')).includes('Offline on B (old code)'), { b: b.tasks, cloud: L.names(be.get(u, 'wt_tasks')) });
      step('B3: the cloud copy B replaced is set aside, and B is told' + tag,
        b.stash.some(s => s.key === 'wt_tasks' && !/Offline on B/.test(s.value)) && /set aside/.test(b.toast), b.toast);
    }
    // upgrade where the CLOUD is newer and the local copy differs: never a silent take
    {
      const be = L.makeBackend(); be.jsonb = true; be.pgfmt = true;
      const u = be.seedUser('kim@example.com', 'secret123');
      seedAcct(be, u);
      be.put(u, 'wt_tasks', [L.T('_a', 'Cloud task 1'), L.T('_z', 'Newer on another device')], Date.now() - 60000);
      const st = {}; Object.keys(base()).forEach(k => { st[k] = DAY + 3000; });
      const v = Object.assign(base(), { wt_tasks: base().wt_tasks.concat([L.T('_l', 'Only on this device')]) });
      const C = await L.device(browser, be, 'C', { seed: oldSeed(u, v, st) }); close.push(C.ctx);
      await C.page.waitForTimeout(1200);
      const c = await state(C.page);
      step('B3: upgrade, cloud newer — the cloud copy is used', c.tasks.includes('Newer on another device'), c.tasks);
      step('B3: …and the differing local copy is set aside and the user told (never a silent take)',
        c.stash.some(s => s.key === 'wt_tasks' && /Only on this device/.test(s.value)) && /set aside/.test(c.toast), c.toast);
    }

    // ── B4: a server that rewrites updated_at, clock ahead / behind (probe p2) ─
    for (const [skew, cas] of [[0, true], [60000, true], [-60000, true], [60000, false], [-60000, false]]) {
      const tag = ' [server clock ' + (skew > 0 ? '+' : '') + skew / 1000 + ' s' + (cas ? '' : ', older client') + ']';
      const be = L.makeBackend(); be.trigger = true; be.serverSkew = skew; be.pgfmt = true; be.jsonb = true;
      const u = be.seedUser('kim@example.com', 'secret123');
      seedAcct(be, u);
      const A = await L.device(browser, be, 'A', { cas }); close.push(A.ctx);
      await L.signIn(A.page, 'kim@example.com', 'secret123');
      await A.page.waitForTimeout(800);
      const toasts = [];
      for (let i = 1; i <= 3; i++) {
        await addTask(A.page, 'Edit ' + i);
        await A.page.waitForTimeout(900);
        toasts.push(await A.page.evaluate(() => document.getElementById('syncToastMsg').textContent));
      }
      await focus(A.page);
      await A.page.waitForTimeout(900);
      const r = await state(A.page);
      const all = ['Edit 1', 'Edit 2', 'Edit 3'];
      step('B4: single-device saves — every edit on the device and in the cloud' + tag,
        all.every(n => r.tasks.includes(n) && L.names(be.get(u, 'wt_tasks')).includes(n)), { dev: r.tasks, cloud: L.names(be.get(u, 'wt_tasks')) });
      step('B4: …no conflict, no set-aside copy, no warning toast, nothing pending' + tag,
        r.stash.length === 0 && !toasts.concat([r.toast]).some(t => /two devices|set aside/.test(t)) && r.pend.length === 0 && r.btn === '☁', { toasts, last: r.toast, stash: r.stash.length, btn: r.btn });
      if (cas) {
        const seen = await A.page.evaluate(() => { const s = _syncSeen('wt_tasks'); return s && typeof s === 'object' ? s : { t: String(s) }; });
        const row = be.rows.get(u + '|wt_tasks');
        step('B4: the remembered stamp is the one the server stored (returned row)' + tag, seen && seen.t === row.updated_at, { seen: seen && seen.t, row: row.updated_at });
        step('B4: writes are compare-and-swap (update/insert), not blind upserts' + tag,
          be.log.filter(l => l.op === 'upsert' && l.dev === 'A').every(l => l.via === 'update' || l.via === 'insert'), be.log.filter(l => l.op === 'upsert').map(l => l.via));
      }
    }

    // ── B4 / S4: two writers cannot both pass the check ─────────────────────
    // Compare-and-swap only: the older client's check-then-upsert has an
    // unavoidable gap (that is why the real client uses update … where
    // updated_at = seen / insert).
    for (const cas of [true]) {
      const tag = '';
      const be = L.makeBackend();
      const u = be.seedUser('kim@example.com', 'secret123');
      seedAcct(be, u);
      const A = await L.device(browser, be, 'A', { seed: sess(u), cas }); close.push(A.ctx);
      const B = await L.device(browser, be, 'B', { seed: sess(u), cas }); close.push(B.ctx);
      await A.page.waitForTimeout(500); await B.page.waitForTimeout(500);
      be.delay = { select: 300, write: 300 };
      await Promise.all([addTask(A.page, 'Edit A'), addTask(B.page, 'Edit B')]);
      await A.page.waitForTimeout(2500);
      be.delay = { select: 0, write: 0 };
      await A.page.waitForTimeout(6000);
      const a = await state(A.page), b = await state(B.page);
      const cloud = L.names(be.get(u, 'wt_tasks'));
      const somewhere = n => cloud.includes(n) || a.stash.concat(b.stash).some(s => s.key === 'wt_tasks' && (s.value || '').includes(n));
      step('B4/S4: two devices saving the same store at once — neither edit vanishes (cloud or set aside)' + tag,
        somewhere('Edit A') && somewhere('Edit B'), { cloud, aStash: a.stash.length, bStash: b.stash.length });
    }

    // ── B2: a pull during this device's own in-flight upload (probe p3) ──────
    for (const cas of [true, false]) {
      const tag = cas ? '' : ' [older client]';
      const be = L.makeBackend();
      const u = be.seedUser('kim@example.com', 'secret123');
      seedAcct(be, u);
      const A = await L.device(browser, be, 'A', { cas }); close.push(A.ctx);
      await L.signIn(A.page, 'kim@example.com', 'secret123');
      await A.page.waitForTimeout(800);
      be.delay = { select: 300, write: 600 };   // a write commits on arrival; its reply takes 600 ms
      await A.page.evaluate(async () => {
        const add = n => { tasks.push({ id: '_' + n, name: n, project: 'cwc', subCode: '', priority: 'med', due: '', est: 1 }); save('wt_tasks', tasks); };
        add('X');
        await new Promise(r => setTimeout(r, 100));
        add('Y');                                   // saved while the first upload is out
        await new Promise(r => setTimeout(r, 250));
        _lastPullAt = 0; window.dispatchEvent(new Event('focus'));
      });
      await A.page.waitForTimeout(3500);
      be.delay = { select: 0, write: 0 };
      await A.page.waitForTimeout(1500);
      const r = await state(A.page);
      step('B2: an edit made during an upload ends up on the device AND in the cloud' + tag,
        ['X', 'Y'].every(n => r.stored.includes(n) && L.names(be.get(u, 'wt_tasks')).includes(n)), { dev: r.stored, cloud: L.names(be.get(u, 'wt_tasks')) });
      step('B2: …this device’s own write is never called a conflict (no stash, no "two devices")' + tag,
        r.stash.length === 0 && !/two devices|other device/.test(r.toast) && r.pend.length === 0, { toast: r.toast, stash: r.stash.length, pend: r.pend });
    }
    // a reply lost after the write committed: recognised on the next load
    for (const cas of [true, false]) {
      const tag = cas ? '' : ' [older client]';
      const be = L.makeBackend(); be.trigger = true; be.pgfmt = true; be.jsonb = true;
      const u = be.seedUser('kim@example.com', 'secret123');
      seedAcct(be, u);
      const A = await L.device(browser, be, 'A', { seed: sess(u), cas }); close.push(A.ctx);
      await A.page.waitForTimeout(500);
      be.loseWrite = 1;
      await addTask(A.page, 'Reply lost');
      await A.page.waitForTimeout(500);
      const mid = await A.page.evaluate(() => ({ pend: _syncPendingKeys(), sent: typeof _syncSent === 'function' && !!_syncSent('wt_tasks') }));
      await L.reload(A.page);
      await A.page.waitForTimeout(1200);
      const r = await state(A.page);
      step('B2: a lost reply leaves the change pending, with what was sent recorded first' + tag, mid.pend.includes('wt_tasks') && mid.sent, mid);
      step('B2: …the next load recognises the committed write as its own (no conflict, nothing pending)' + tag,
        r.stash.length === 0 && !/two devices/.test(r.toast) && r.pend.length === 0 && L.names(be.get(u, 'wt_tasks')).includes('Reply lost'), { toast: r.toast, pend: r.pend });
    }
    // a tab closed while its upload is in flight
    {
      const be = L.makeBackend(); be.trigger = true; be.jsonb = true;
      const u = be.seedUser('kim@example.com', 'secret123');
      seedAcct(be, u);
      const A = await L.device(browser, be, 'A', { seed: sess(u) }); close.push(A.ctx);
      await A.page.waitForTimeout(500);
      const url = A.page.url();
      be.delay = { select: 0, write: 1500 };
      await addTask(A.page, 'Tab closed mid-push');
      await A.page.waitForTimeout(300);
      await A.page.close();
      be.delay = { select: 0, write: 0 };
      await new Promise(r => setTimeout(r, 1600));
      const p2 = await A.ctx.newPage(); p2.on('dialog', d => d.accept());
      await p2.goto(url, { waitUntil: 'domcontentloaded' });
      await L.settle(p2); await p2.waitForTimeout(1200);
      const r = await state(p2);
      step('B2: a tab closed mid-upload — the reopened app recognises its own write (no conflict)',
        r.tasks.includes('Tab closed mid-push') && r.stash.length === 0 && !/two devices/.test(r.toast) && r.pend.length === 0, { toast: r.toast, pend: r.pend, stash: r.stash.length });
    }

    // ── B1: two tabs on one device (probe p4) ───────────────────────────────
    {
      const be = L.makeBackend();
      const u = be.seedUser('kim@example.com', 'secret123');
      seedAcct(be, u);
      const A = await L.device(browser, be, 'A'); close.push(A.ctx);
      await L.signIn(A.page, 'kim@example.com', 'secret123');
      await A.page.waitForTimeout(800);
      const url = A.page.url();
      const t2 = await A.ctx.newPage(); t2.on('dialog', d => d.accept());
      await t2.goto(url); await L.settle(t2);
      be.failUpsert = true;
      await addTask(A.page, 'Typed in tab 1');
      await A.page.waitForTimeout(500);
      be.failUpsert = false;
      await A.page.close();                                  // closed before its retry
      await t2.evaluate(() => { save('wt_time_off', [{ id: '_to', from: '2026-12-24', to: '2026-12-26', label: 'Hols' }]); });
      await t2.waitForTimeout(800);
      const mid = await t2.evaluate(() => JSON.parse(localStorage.getItem('wt_sync_pending') || '{}'));
      step('B1: another tab’s successful upload does not erase tab 1’s pending mark', mid.wt_tasks != null, mid);
      await t2.waitForTimeout(6000);
      step('B1: …and tab 2 uploads tab 1’s change on its own (no reload needed)', L.names(be.get(u, 'wt_tasks')).includes('Typed in tab 1'), L.names(be.get(u, 'wt_tasks')));
      const btn = await t2.evaluate(() => document.getElementById('syncStatusBtn').textContent);
      step('B1: "synced" only once that is true', btn === '☁', btn);
    }
    // a tab never saves from stale memory over another tab's change
    {
      const be = L.makeBackend();
      const u = be.seedUser('kim@example.com', 'secret123');
      seedAcct(be, u);
      const A = await L.device(browser, be, 'A', { seed: sess(u) }); close.push(A.ctx);
      await A.page.waitForTimeout(500);
      const t2 = await A.ctx.newPage(); t2.on('dialog', d => d.accept());
      await t2.goto(A.page.url()); await L.settle(t2);
      await t2.evaluate(() => openEditModal('_b'));         // tab 2 has a form open, so it cannot reload yet
      await addTask(A.page, 'From tab 1');
      await t2.waitForTimeout(1500);
      await t2.evaluate(() => { document.getElementById('editName').value = 'From tab 2'; saveEditTask(); });
      await t2.waitForTimeout(1200);
      const both = ['From tab 1', 'From tab 2'];
      const stored = await t2.evaluate(() => JSON.parse(localStorage.getItem('wt_tasks')).map(t => t.name));
      step('B1/N3: a second tab with a form open saves without losing the first tab’s save',
        both.every(n => stored.includes(n) && L.names(be.get(u, 'wt_tasks')).includes(n)), { stored, cloud: L.names(be.get(u, 'wt_tasks')) });
    }
  } finally {
    for (const c of close) { try { await c.close(); } catch (e) { /* ignore */ } }
  }
  await done(browser);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });
