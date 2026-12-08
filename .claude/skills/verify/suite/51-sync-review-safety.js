// Sync engine — the "should fix" items from the Dec 2026 independent review
// (S1 set-aside copies recoverable and never the only casualty, S2 account
// switch, S3 stale numbers after a pull, S5 bookkeeping writes that fail and
// the set-aside size budget, S6 first sign-in on a device with its own data)
// plus a backup restore surviving a pull. SIMULATED Supabase (_fakesb.js).
const fs = require('fs');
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
const sess = (u, email) => ({ 'sb-fake-auth-token': { user: { id: u, email: email || 'kim@example.com', user_metadata: {} }, access_token: u }, wt_last_user: u, wt_onboarded: '1' });
const addTask = (page, n, extra) => page.evaluate(([n, extra]) => { tasks.push(Object.assign({ id: '_' + n.replace(/\W/g, '').slice(0, 20), name: n, project: 'cwc', subCode: '', priority: 'med', due: '', est: 1 }, extra || {})); save('wt_tasks', tasks); }, [n, extra]);
const focus = page => page.evaluate(() => { _lastPullAt = 0; window.dispatchEvent(new Event('focus')); });
const toast = page => page.evaluate(() => document.getElementById('syncToastMsg').textContent);
async function downloadSetAside(page) {
  await page.evaluate(() => openSettingsModal());
  const visible = await page.evaluate(() => { const b = document.getElementById('setAsideBtn'); return !!b && getComputedStyle(b).display !== 'none'; });
  if (!visible) { await page.evaluate(() => closeSettingsModal()); return { visible, json: null }; }
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }), page.evaluate(() => document.getElementById('setAsideBtn').click())]);
  const json = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  await page.evaluate(() => closeSettingsModal());
  return { visible, json };
}

(async () => {
  const browser = await L.launchBrowser();
  const close = [];
  try {
    // ── S1: the losing copy cannot be stored → the cloud must NOT overwrite ──
    {
      const be = L.makeBackend();
      const u = be.seedUser('kim@example.com', 'secret123');
      seedAcct(be, u);
      const A = await L.device(browser, be, 'A', { seed: sess(u) }); close.push(A.ctx);
      await A.page.waitForTimeout(500);
      const d0 = await downloadSetAside(A.page);
      step('S1: “Download set-aside copies” is hidden when there is nothing to download', d0.visible === false);
      be.failUpsert = true;
      await addTask(A.page, 'Huge local edit', { notes: 'n'.repeat(1100000) });   // bigger than the set-aside budget
      await A.page.waitForTimeout(400);
      be.failUpsert = false;
      be.put(u, 'wt_tasks', [L.T('_a', 'Cloud task 1'), L.T('_z', 'Newer from the phone')], Date.now());   // true conflict: written on the phone after this edit (not future-stamped)
      await focus(A.page);
      await A.page.waitForTimeout(1200);
      const r = await A.page.evaluate(() => ({ tasks: tasks.map(t => t.name), btn: document.getElementById('syncStatusBtn').textContent, toast: document.getElementById('syncToastMsg').textContent }));
      step('S1: no room for a spare copy — this device’s edit is kept, not overwritten', r.tasks.includes('Huge local edit') && !r.tasks.includes('Newer from the phone'), r.tasks);
      step('S1: …and the newer cloud copy is not overwritten either', L.names(be.get(u, 'wt_tasks')).includes('Newer from the phone') && !L.names(be.get(u, 'wt_tasks')).includes('Huge local edit'));
      step('S1: the message is truthful (says nothing was replaced, how to carry on; never "set aside, nothing is lost")',
        /no room/.test(r.toast) && /Download set-aside copies/.test(r.toast) && !/nothing is lost/.test(r.toast) && r.btn === '⚠', r.toast);
      // the owner keeps working on the held store before downloading
      await addTask(A.page, 'Edited while held');
      await A.page.waitForTimeout(400);
      const d1 = await downloadSetAside(A.page);
      const held = d1.json && d1.json.heldBack && d1.json.heldBack[0];
      step('S1: the download holds both current versions (including the edit made while held)', !!(held && JSON.stringify(held.thisDevice).includes('Edited while held') && JSON.stringify(held.cloud).includes('Newer from the phone')), d1.json && Object.keys(d1.json));
      await A.page.waitForTimeout(4000);   // the re-check waits until Settings is closed
      const r1 = await A.page.evaluate(() => ({ tasks: tasks.map(t => t.name), btn: document.getElementById('syncStatusBtn').textContent }));
      step('S1: a store edited while held is not replaced on the strength of the earlier hold (nothing replaced either way)',
        r1.tasks.includes('Edited while held') && L.names(be.get(u, 'wt_tasks')).join() === 'Cloud task 1,Newer from the phone' && r1.btn === '⚠', { r1, cloud: L.names(be.get(u, 'wt_tasks')) });
      const d2 = await downloadSetAside(A.page);
      await A.page.waitForTimeout(4000);
      const r2 = await A.page.evaluate(() => ({ tasks: tasks.map(t => t.name), btn: document.getElementById('syncStatusBtn').textContent }));
      step('S1: after downloading those copies, syncing carries on in the announced direction (the newer cloud copy is used; the edit is in the file)',
        r2.tasks.includes('Newer from the phone') && !r2.tasks.includes('Edited while held') && r2.btn === '☁' && !!(d2.json && JSON.stringify(d2.json.heldBack).includes('Edited while held')), r2);
    }

    // ── S1 + S2: more than one snapshot; a second switch keeps the first ────
    {
      const be = L.makeBackend();
      const a = be.seedUser('kim@example.com', 'secret123');
      const b = be.seedUser('kim.work@example.com', 'secret123');
      seedAcct(be, a); be.put(b, 'wt_tasks', [L.T('_w', 'Work acct task')], DAY);
      const D = await L.device(browser, be, 'D', { seed: sess(a) }); close.push(D.ctx);
      await D.page.waitForTimeout(500);
      be.failUpsert = true;
      await addTask(D.page, 'Unsynced on account A');
      await D.page.waitForTimeout(400);
      const dialogs = []; D.page.on('dialog', d => dialogs.push(d.message()));
      await D.page.evaluate(() => handleLogout()); await D.page.waitForTimeout(7000);
      be.failUpsert = false;
      step('S2: the sign-out warning says only what is true (another account first → not uploaded, kept as a set-aside copy)',
        dialogs.some(m => /not reached the cloud/.test(m) && /different account/.test(m) && /set-aside copy/.test(m)), dialogs);
      await L.signIn(D.page, 'kim.work@example.com', 'secret123'); await D.page.waitForTimeout(800);
      const t1 = await toast(D.page);
      await D.page.evaluate(() => handleLogout()); await D.page.waitForTimeout(800);
      await L.signIn(D.page, 'kim@example.com', 'secret123'); await D.page.waitForTimeout(800);
      const snaps = await D.page.evaluate(() => JSON.parse(localStorage.getItem('wt_local_snapshots') || '[]'));
      step('S2: the switch toast is truthful', /different account/.test(t1) && /set aside/.test(t1), t1);
      step('S1: a second account switch does not destroy the first snapshot (one per switch, bounded)',
        snaps.some(s => s.user === a && /Unsynced on account A/.test((s.data || {}).wt_tasks || '')) && snaps.some(s => s.user === b), snaps.map(s => s.user));
      const d = await downloadSetAside(D.page);
      step('S1: the download includes the snapshots', !!(d.json && d.json.deviceSnapshots.some(s => JSON.stringify(s.data).includes('Unsynced on account A'))));
    }

    // ── S2: a failed pull for the new account changes nothing (probe p6) ────
    {
      const be = L.makeBackend();
      const a = be.seedUser('kim@example.com', 'secret123');
      const b = be.seedUser('kim.work@example.com', 'secret123');
      seedAcct(be, a); be.put(b, 'wt_tasks', [L.T('_w', 'Work acct task')], DAY);
      const D = await L.device(browser, be, 'D', { seed: sess(a) }); close.push(D.ctx);
      await D.page.waitForTimeout(500);
      be.failUpsert = true;
      await addTask(D.page, 'Unsynced edit (account A)');
      await D.page.waitForTimeout(400);
      await D.page.evaluate(() => handleLogout()); await D.page.waitForTimeout(7000);
      be.failUpsert = false;
      const before = await D.page.evaluate(() => JSON.stringify(Object.keys(localStorage).sort().filter(k => k !== 'sb-fake-auth-token').map(k => [k, localStorage.getItem(k)])));
      be.failSelect = true;
      await L.signIn(D.page, 'kim.work@example.com', 'secret123');
      await D.page.waitForTimeout(1000);
      be.failSelect = false;
      const mid = await D.page.evaluate(() => ({ all: JSON.stringify(Object.keys(localStorage).sort().filter(k => k !== 'sb-fake-auth-token').map(k => [k, localStorage.getItem(k)])),
        app: document.getElementById('appWrapper').style.display !== 'none', user: !!_currentUser, err: document.getElementById('authError').textContent }));
      step('S2: a failed pull for another account leaves every stored key exactly as it was', mid.all === before);
      step('S2: …and does not show the previous account’s data under the new one (signed back out, told why)', !mid.app && !mid.user && /not been signed in/.test(mid.err), mid.err);
      if (mid.user) { await D.page.evaluate(() => handleLogout()); await D.page.waitForTimeout(800); }
      await L.signIn(D.page, 'kim@example.com', 'secret123');
      await D.page.waitForTimeout(1500);
      step('S2: signing back in as the first account uploads its unsynced edit', L.names(be.get(a, 'wt_tasks')).includes('Unsynced edit (account A)') &&
        (await D.page.evaluate(() => tasks.some(t => t.name === 'Unsynced edit (account A)'))));
    }

    // ── S3: numbers right immediately after a pull (probe p5) ───────────────
    {
      const be = L.makeBackend();
      const u = be.seedUser('kim@example.com', 'secret123');
      seedAcct(be, u);
      be.put(u, 'wt_completed', [{ id: '_e1', name: 'Billed', project: 'cwc', subCode: '', dateCompleted: '2026-12-01', estHours: 2, actualHours: 2 }], DAY);
      const A = await L.device(browser, be, 'A', { seed: sess(u) }); close.push(A.ctx);
      await A.page.waitForTimeout(500);
      const before = await A.page.evaluate(() => _getActualsIndex().byProject['cwc|2026-12']);
      be.put(u, 'wt_completed', [{ id: '_e1', name: 'Billed', project: 'cwc', subCode: '', dateCompleted: '2026-12-01', estHours: 2, actualHours: 2 },
        { id: '_e2', name: 'Logged on phone', project: 'cwc', subCode: '', dateCompleted: '2026-12-02', estHours: 3, actualHours: 3 }], Date.now());
      await focus(A.page); await A.page.waitForTimeout(1000);
      const after = await A.page.evaluate(() => _getActualsIndex().byProject['cwc|2026-12']);
      step('S3: logged hours pulled from another device show at once (no stale actuals cache)', before === 2 && after === 5, { before, after });
    }

    // ── S5: a pending mark that cannot be written does not vanish ───────────
    {
      const be = L.makeBackend();
      const u = be.seedUser('kim@example.com', 'secret123');
      seedAcct(be, u);
      const A = await L.device(browser, be, 'A', { seed: sess(u) }); close.push(A.ctx);
      await A.page.waitForTimeout(500);
      be.failUpsert = true;
      await A.page.evaluate(() => {
        const orig = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) { if (k === 'wt_sync_pending') { const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e; } return orig.call(this, k, v); };
        window.__restoreSet = () => { Storage.prototype.setItem = orig; };
        window.__toasts = []; const t = showSyncToast; showSyncToast = (m, k) => { window.__toasts.push(m); return t(m, k); };
      });
      await addTask(A.page, 'Pending mark not storable');
      await A.page.waitForTimeout(400);
      const r = await A.page.evaluate(() => ({ pend: _syncPendingKeys(), toasts: window.__toasts }));
      step('S5: a pending mark the browser refused is still tracked and the user is told plainly',
        r.pend.includes('wt_tasks') && r.toasts.some(t => /could not write down/.test(t)), r);
      await A.page.evaluate(() => window.__restoreSet());
      const lostMark = await A.page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('wt_sync_pending') || '{}')));
      be.failUpsert = false;
      await L.reload(A.page);            // memory lost: the mark exists nowhere now
      await A.page.waitForTimeout(1500);
      step('S5: …the mark itself was never stored, yet a later load still uploads the change (the local copy differs from the last-synced one)',
        !lostMark.includes('wt_tasks') && L.names(be.get(u, 'wt_tasks')).includes('Pending mark not storable'), { lostMark, cloud: L.names(be.get(u, 'wt_tasks')) });
    }
    // ── S5: set-aside copies stay within budget; only downloaded copies are dropped
    {
      const be = L.makeBackend(); be.seedUser('kim@example.com', 'secret123');
      const A = await L.device(browser, be, 'A'); close.push(A.ctx);
      const r = await A.page.evaluate(() => {
        if (typeof _asideAdd !== 'function') return { missing: 'no bounded set-aside store' };
        const big = c => JSON.stringify([{ id: '_x', name: c.repeat(380000) }]);
        const ok1 = _asideAdd('conflict', { key: 'wt_tasks', from: 'this device', value: big('a') });
        const ok2 = _asideAdd('conflict', { key: 'wt_team', from: 'this device', value: big('b') });
        const ok3 = _asideAdd('conflict', { key: 'wt_completed', from: 'this device', value: big('c') });
        const kept = JSON.parse(localStorage.getItem('wt_sync_conflicts') || '[]').map(e => e.key);
        return { ok1, ok2, ok3, kept, budget: _ASIDE_BUDGET };
      });
      step('S5: a copy that does not fit is refused rather than dropping an only copy', r.ok1 && r.ok2 && !r.ok3 && r.kept.join() === 'wt_tasks,wt_team', r);
      await A.page.evaluate(() => { document.getElementById('appWrapper').style.display = ''; document.getElementById('authScreen').style.display = 'none'; });
      const d = await downloadSetAside(A.page);
      const r2 = await A.page.evaluate(() => {
        if (typeof _asideAdd !== 'function') return { missing: true };
        const ok3 = _asideAdd('conflict', { key: 'wt_completed', from: 'this device', value: JSON.stringify([{ id: '_x', name: 'c'.repeat(380000) }]) });
        const size = (localStorage.getItem('wt_sync_conflicts') || '').length + (localStorage.getItem('wt_local_snapshots') || '').length;
        return { ok3, kept: JSON.parse(localStorage.getItem('wt_sync_conflicts') || '[]').map(e => e.key), size, budget: _ASIDE_BUDGET };
      });
      step('S5: once downloaded, the oldest copy makes room (oldest first) and the store stays within budget',
        !!d.json && r2.ok3 && r2.kept.join() === 'wt_team,wt_completed' && r2.size <= r2.budget, r2);
    }

    // ── S6: first sign-in on a device that holds its own real data ──────────
    {
      const be = L.makeBackend();
      const u = be.seedUser('kim@example.com', 'secret123');
      seedAcct(be, u);
      const seed = { wt_onboarded: '1', wt_tasks: [L.T('_mine', 'Months of signed-out work')], _ts_wt_tasks: String(Date.now() - 3600000) };
      const A = await L.device(browser, be, 'A', { seed }); close.push(A.ctx);
      await L.signIn(A.page, 'kim@example.com', 'secret123');
      const asked = await A.page.waitForSelector('#firstSyncKeepDevice', { timeout: 4000 }).then(() => true, () => false);
      const wait = await A.page.evaluate(() => ({ last: localStorage.getItem('wt_last_user'), local: JSON.parse(localStorage.getItem('wt_tasks')).map(t => t.name) }));
      step('S6: both sides hold real data → one plain choice is shown', asked);
      step('S6: …and nothing happens until the user picks', wait.last === null && wait.local.join() === 'Months of signed-out work' &&
        L.names(be.get(u, 'wt_tasks')).join() === 'Cloud task 1,Cloud task 2' && be.log.filter(l => l.op === 'upsert').length === 0, wait);
      if (asked) await A.page.click('#firstSyncKeepDevice');
      await A.page.waitForTimeout(1500);
      const r = await A.page.evaluate(() => ({ tasks: tasks.map(t => t.name), stash: JSON.parse(localStorage.getItem('wt_sync_conflicts') || '[]'), toast: document.getElementById('syncToastMsg').textContent }));
      step('S6: “Keep this device’s data” uploads it', r.tasks.join() === 'Months of signed-out work' && L.names(be.get(u, 'wt_tasks')).join() === 'Months of signed-out work', { dev: r.tasks, cloud: L.names(be.get(u, 'wt_tasks')) });
      step('S6: …and the cloud copy it replaced is set aside', r.stash.some(s => s.key === 'wt_tasks' && /Cloud task 1/.test(s.value)) && /set aside/.test(r.toast), r.toast);
    }
    {
      // a fresh device takes the cloud without asking; local data going up to an empty account needs no question
      const be = L.makeBackend();
      const u = be.seedUser('kim@example.com', 'secret123');
      const v = be.seedUser('new@example.com', 'secret123');
      seedAcct(be, u);
      const F = await L.device(browser, be, 'F', { seed: { wt_onboarded: '1' } }); close.push(F.ctx);
      await L.signIn(F.page, 'kim@example.com', 'secret123'); await F.page.waitForTimeout(600);
      const f = await F.page.evaluate(() => ({ asked: !!document.getElementById('firstSyncChoice'), tasks: tasks.map(t => t.name) }));
      step('S6: a fresh device with nothing of its own takes the cloud without asking', !f.asked && f.tasks.join() === 'Cloud task 1,Cloud task 2', f);
      const seed = { wt_onboarded: '1', wt_tasks: [L.T('_mine', 'Mine before any account')], _ts_wt_tasks: String(Date.now() - 3600000) };
      const G = await L.device(browser, be, 'G', { seed }); close.push(G.ctx);
      await L.signIn(G.page, 'new@example.com', 'secret123'); await G.page.waitForTimeout(800);
      const g = await G.page.evaluate(() => !!document.getElementById('firstSyncChoice'));
      step('S6: local data going up to an empty account needs no question', !g && L.names(be.get(v, 'wt_tasks')).join() === 'Mine before any account');
    }
    {
      // defaults written after a pull never replace real cloud values
      const be = L.makeBackend();
      const u = be.seedUser('kim@example.com', 'secret123');
      be.put(u, 'wt_projects_meta', { mine: { label: 'Mine', color: '#123456', billingCode: 'X-1', subCodes: [], tags: [] } }, DAY);
      be.put(u, 'wt_project_order', ['mine'], DAY);
      be.put(u, 'wt_allocations', { 'mine||2026-12': 10 }, DAY);   // no wt_xlsx_alloc_imported flag in this account
      const F = await L.device(browser, be, 'F2', { seed: { wt_onboarded: '1' } }); close.push(F.ctx);
      await L.signIn(F.page, 'kim@example.com', 'secret123'); await F.page.waitForTimeout(1000);
      step('S6: the built-in defaults are not written over the account’s own projects / allocations',
        Object.keys(be.get(u, 'wt_projects_meta')).join() === 'mine' && JSON.stringify(be.get(u, 'wt_allocations')) === '{"mine||2026-12":10}',
        { projects: Object.keys(be.get(u, 'wt_projects_meta')), alloc: Object.keys(be.get(u, 'wt_allocations') || {}).length });
    }

    // ── Restore: "replace" sticks when signed in ────────────────────────────
    {
      const be = L.makeBackend();
      const u = be.seedUser('kim@example.com', 'secret123');
      seedAcct(be, u);
      be.put(u, 'wt_ts_capacity', 6, DAY);
      const A = await L.device(browser, be, 'A', { seed: sess(u) }); close.push(A.ctx);
      await A.page.waitForTimeout(600);
      const file = '/tmp/wt-restore-' + process.pid + '.json';
      fs.writeFileSync(file, JSON.stringify({ wt_tasks: [L.T('_r', 'Restored task')], _version: 1 }));
      await A.page.evaluate(() => openSettingsModal());
      await A.page.setInputFiles('input[type=file][onchange="importBackup(event)"]', file);
      await A.page.waitForTimeout(2000);
      await A.page.evaluate(() => closeSettingsModal());
      await L.reload(A.page); await A.page.waitForTimeout(1200);
      const r = await A.page.evaluate(() => ({ cap: tsCapacity, tasks: tasks.map(t => t.name) }));
      fs.unlinkSync(file);
      step('Restore: a value the file lacks is reset and stays reset after a pull (not brought back from the cloud)',
        r.cap === 8 && Number(be.get(u, 'wt_ts_capacity')) === 8 && r.tasks.join() === 'Restored task', { cap: r.cap, cloud: be.get(u, 'wt_ts_capacity'), tasks: r.tasks });
    }
  } finally {
    for (const c of close) { try { await c.close(); } catch (e) { /* ignore */ } }
  }
  await done(browser);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });
