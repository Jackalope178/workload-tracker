// Sync engine — second independent review (Dec 2026): N1 a held key is
// settled exactly as recorded (and survives a reload), N2 one toast per held /
// storage-full state, N3 a tab with a form open never saves over another
// tab's change, N4 an account switch that cannot store the new account's data
// changes nothing, N5 a NUL character never stops a store syncing, and two
// tabs never give contradictory first-sign-in answers. SIMULATED Supabase.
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
const sess = u => ({ 'sb-fake-auth-token': { user: { id: u, email: 'kim@example.com', user_metadata: {} }, access_token: u }, wt_last_user: u, wt_onboarded: '1' });
const E = (id, name, h, notes) => ({ id, name, project: 'cwc', subCode: '', dateCompleted: '2026-12-0' + (h || 1), estHours: h || 1, actualHours: h || 1, notes: notes || '' });
const focus = page => page.evaluate(() => { _lastPullAt = 0; window.dispatchEvent(new Event('focus')); });
const names = page => page.evaluate(() => ({ tasks: tasks.map(t => t.name), completed: completed.map(c => c.name) }));
async function download(page) {
  await page.evaluate(() => openSettingsModal());
  const ok = await page.evaluate(() => { const b = document.getElementById('setAsideBtn'); return !!b && getComputedStyle(b).display !== 'none'; });
  if (!ok) { await page.evaluate(() => closeSettingsModal()); return null; }
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }), page.evaluate(() => document.getElementById('setAsideBtn').click())]);
  const json = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  await page.evaluate(() => closeSettingsModal());
  return json;
}
const heldKeys = page => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('wt_sync_held') || '{}')));
const captureToasts = page => page.evaluate(() => { window.__toasts = []; const t = showSyncToast; showSyncToast = (m, k) => { window.__toasts.push(m); return t(m, k); }; });
const toasts = page => page.evaluate(() => window.__toasts || []);

(async () => {
  const browser = await L.launchBrowser();
  const close = [];
  try {
    // ── N1 (p7): first sign-in, own data too big to set aside, "use my cloud data"
    {
      const be = L.makeBackend(); be.jsonb = true; be.pgfmt = true;
      const u = be.seedUser('kim@example.com', 'secret123');
      seedAcct(be, u);
      const big = [L.T('_l1', 'Device-only task')]; big[0].notes = 'x'.repeat(1100000);
      const D = await L.device(browser, be, 'D', { seed: { wt_onboarded: '1', wt_tasks: big, _ts_wt_tasks: String(Date.now()) } }); close.push(D.ctx);
      await L.signIn(D.page, 'kim@example.com', 'secret123');
      await D.page.waitForSelector('#firstSyncUseCloud', { timeout: 4000 }).catch(() => {});
      await D.page.evaluate(() => { const b = document.getElementById('firstSyncUseCloud'); if (b) b.click(); });
      await D.page.waitForTimeout(1200);
      const held = await heldKeys(D.page);
      step('N1: the chosen cloud copy is held (not applied) while the device copy cannot be set aside', held.includes('wt_tasks') && L.names(be.get(u, 'wt_tasks')).join() === 'Cloud task 1,Cloud task 2', held);
      const file = await download(D.page);
      await D.page.waitForTimeout(3500);
      const r = await names(D.page);
      step('N1: after the download the first-sign-in choice is carried out — the cloud copy, at any size',
        r.tasks.join() === 'Cloud task 1,Cloud task 2' && L.names(be.get(u, 'wt_tasks')).join() === 'Cloud task 1,Cloud task 2', { dev: r.tasks, cloud: L.names(be.get(u, 'wt_tasks')) });
      step('N1: …and the device’s copy is in the downloaded file', !!(file && JSON.stringify(file.heldBack).includes('Device-only task')));
    }

    // ── N1: the release is durable (download, reload before it is applied) ─
    {
      const be = L.makeBackend();
      const u = be.seedUser('kim@example.com', 'secret123');
      seedAcct(be, u);
      const A = await L.device(browser, be, 'A', { seed: sess(u) }); close.push(A.ctx);
      await A.page.waitForTimeout(500);
      be.failUpsert = true;
      await A.page.evaluate(() => { tasks.push({ id: '_huge', name: 'Huge local edit', project: 'cwc', subCode: '', priority: 'med', due: '', est: 1, notes: 'n'.repeat(1100000) }); save('wt_tasks', tasks); });
      await A.page.waitForTimeout(400);
      be.failUpsert = false;
      be.put(u, 'wt_tasks', [L.T('_a', 'Cloud task 1'), L.T('_z', 'Newer from the phone')], Date.now());   // newer, not future-stamped
      await focus(A.page); await A.page.waitForTimeout(1000);
      await A.page.evaluate(() => openSettingsModal());
      await Promise.all([A.page.waitForEvent('download'), A.page.evaluate(() => document.getElementById('setAsideBtn').click())]);
      await L.reload(A.page); await A.page.waitForTimeout(1500);      // closed before the release pull
      const r = await names(A.page);
      step('N1: a download followed by a reload still settles the hold as recorded (release stored, not in memory)',
        r.tasks.includes('Newer from the phone') && !r.tasks.includes('Huge local edit') && (await heldKeys(A.page)).length === 0, r.tasks);
    }

    // ── N1 (p10) + N2: an edit made while held; one toast per state ────────
    {
      const be = L.makeBackend(); be.jsonb = true; be.pgfmt = true;
      const u = be.seedUser('kim@example.com', 'secret123');
      seedAcct(be, u);
      const pad = 'p'.repeat(1100000);
      const ledgerOld = [E('_e1', 'Old entry', 1, pad)];
      be.put(u, 'wt_completed', ledgerOld.concat([E('_e2', 'Logged on laptop today', 3)]), Date.now() - 3600000);
      const seed = sess(u);
      seed.wt_completed = ledgerOld; seed._ts_wt_completed = String(DAY + 3000);
      seed.wt_tasks = [L.T('_a', 'Cloud task 1'), L.T('_b', 'Cloud task 2')]; seed._ts_wt_tasks = String(DAY + 3000);
      const D = await L.device(browser, be, 'D', { seed }); close.push(D.ctx);
      await D.page.waitForTimeout(1500);
      step('N1: a stale ledger too big to set aside is held (nothing replaced)', (await heldKeys(D.page)).includes('wt_completed') &&
        L.names(be.get(u, 'wt_completed')).includes('Logged on laptop today'));
      await captureToasts(D.page);
      await focus(D.page); await D.page.waitForTimeout(900);
      await focus(D.page); await D.page.waitForTimeout(900);
      let t = await toasts(D.page);
      step('N2: re-pulls of an unchanged held key repeat no toast (the ⚠ carries it)', t.length === 0 &&
        (await D.page.evaluate(() => document.getElementById('syncStatusBtn').textContent)) === '⚠', t);
      await D.page.evaluate(() => { completed.push({ id: '_e3', name: 'Logged on stale device', project: 'cwc', subCode: '', dateCompleted: '2026-12-08', estHours: 1, actualHours: 1 }); save('wt_completed', completed); });
      await D.page.evaluate(() => { completed.push({ id: '_e4', name: 'Second edit', project: 'cwc', subCode: '', dateCompleted: '2026-12-08', estHours: 1, actualHours: 1 }); save('wt_completed', completed); });
      await D.page.waitForTimeout(400);
      t = await toasts(D.page);
      step('N1: an edit to a held store is kept here and said plainly, once', t.filter(m => /not syncing until you download/.test(m)).length === 1 &&
        (await names(D.page)).completed.includes('Second edit'), t);
      const f1 = await download(D.page);
      await D.page.waitForTimeout(3500);
      const r1 = await names(D.page);
      t = await toasts(D.page);
      step('N1: a copy that changed while held is never replaced on the strength of the earlier hold — nothing replaced, cloud keeps the laptop entry',
        r1.completed.includes('Second edit') && L.names(be.get(u, 'wt_completed')).includes('Logged on laptop today') && !L.names(be.get(u, 'wt_completed')).includes('Second edit'), { dev: r1.completed, cloud: L.names(be.get(u, 'wt_completed')) });
      step('N1: …the toast says so truthfully (no "set aside on this device")', t.some(m => /changed while it was waiting/.test(m)) && !t.some(m => /set aside on this device/.test(m)), t.slice(-1));
      const f2 = await download(D.page);
      await D.page.waitForTimeout(3500);
      const r2 = await names(D.page);
      step('N1: the second download settles it in the recorded direction (cloud copy used), and this device’s version with its edits is in that file',
        r2.completed.includes('Logged on laptop today') && L.names(be.get(u, 'wt_completed')).includes('Logged on laptop today') &&
        !!(f2 && JSON.stringify(f2.heldBack).includes('Second edit')) && !!f1, { dev: r2.completed });
    }
    // N2: storage-full message once per key
    {
      const be = L.makeBackend();
      const u = be.seedUser('kim@example.com', 'secret123');
      seedAcct(be, u);
      const A = await L.device(browser, be, 'A', { seed: sess(u) }); close.push(A.ctx);
      await A.page.waitForTimeout(500);
      await captureToasts(A.page);
      await A.page.evaluate(() => {
        const orig = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) { if (k === 'wt_tasks') { const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e; } return orig.call(this, k, v); };
      });
      be.put(u, 'wt_tasks', [L.T('_a', 'Cloud task 1'), L.T('_n', 'Newer')], Date.now());
      for (let i = 0; i < 3; i++) { await focus(A.page); await A.page.waitForTimeout(800); }
      const t = await toasts(A.page);
      step('N2: the storage-full message is shown once, not on every re-pull', t.filter(m => /storage is full/.test(m)).length === 1, t.length);
    }

    // ── N3: a tab with a form open never saves over another tab's change ────
    {
      const be = L.makeBackend();
      const u = be.seedUser('kim@example.com', 'secret123');
      seedAcct(be, u);
      be.put(u, 'wt_completed', [E('_e1', 'Entry one', 1)], DAY);
      const A = await L.device(browser, be, 'A', { seed: sess(u) }); close.push(A.ctx);
      await A.page.waitForTimeout(500);
      const t2 = await A.ctx.newPage(); t2.on('dialog', d => d.accept());
      await t2.goto(A.page.url()); await L.settle(t2); await t2.waitForTimeout(500);
      // tasks: tab 2 is editing a task in the form
      await t2.evaluate(() => openEditModal('_a'));
      await A.page.evaluate(() => { tasks.push({ id: '_t1', name: 'Added in tab 1', project: 'cwc', subCode: '', priority: 'med', due: '', est: 1 }); save('wt_tasks', tasks); });
      await A.page.waitForTimeout(1500);
      await t2.evaluate(() => { document.getElementById('editName').value = 'Cloud task 1 (renamed in tab 2)'; saveEditTask(); });
      await t2.waitForTimeout(1500);
      let stored = await t2.evaluate(() => JSON.parse(localStorage.getItem('wt_tasks')).map(t => t.name));
      step('N3: tab 2 saving from an open form keeps tab 1’s new task (tasks)',
        ['Added in tab 1', 'Cloud task 1 (renamed in tab 2)'].every(n => stored.includes(n) && L.names(be.get(u, 'wt_tasks')).includes(n)), { stored, cloud: L.names(be.get(u, 'wt_tasks')) });
      const mem = await t2.evaluate(() => tasks.map(t => t.name));
      step('N3: …and tab 2’s memory now holds it too (a later save cannot drop it)', mem.includes('Added in tab 1'), mem);
      // ledger: tab 2 has the Log form open while tab 1 logs time
      await t2.evaluate(() => openSettingsModal());
      await A.page.evaluate(() => { completed.push({ id: '_e2', name: 'Logged in tab 1', project: 'cwc', subCode: '', dateCompleted: '2026-12-07', estHours: 2, actualHours: 2 }); save('wt_completed', completed); });
      await A.page.waitForTimeout(1500);
      await t2.evaluate(() => { completed.push({ id: '_e3', name: 'Logged in tab 2', project: 'cwc', subCode: '', dateCompleted: '2026-12-08', estHours: 1, actualHours: 1 }); save('wt_completed', completed); });
      await t2.waitForTimeout(1500);
      stored = await t2.evaluate(() => JSON.parse(localStorage.getItem('wt_completed')).map(t => t.name));
      step('N3: tab 2 logging time with a form open keeps tab 1’s entry (ledger)',
        ['Entry one', 'Logged in tab 1', 'Logged in tab 2'].every(n => stored.includes(n) && L.names(be.get(u, 'wt_completed')).includes(n)), { stored, cloud: L.names(be.get(u, 'wt_completed')) });
      // both tabs change the same task: this tab's change wins, the other version is set aside, one notice
      await t2.evaluate(() => { closeSettingsModal(); openEditModal('_b'); });
      await A.page.evaluate(() => { const t = tasks.find(x => x.id === '_b'); t.name = 'Edited in tab 1'; save('wt_tasks', tasks); });
      await A.page.waitForTimeout(1500);
      await captureToasts(t2);
      await t2.evaluate(() => { document.getElementById('editName').value = 'Edited in tab 2'; saveEditTask(); });
      await t2.waitForTimeout(800);
      const c = await t2.evaluate(() => ({ stored: JSON.parse(localStorage.getItem('wt_tasks')).map(t => t.name), stash: JSON.parse(localStorage.getItem('wt_sync_conflicts') || '[]'), toasts: window.__toasts }));
      step('N3: the same task changed in both tabs — this tab’s change is saved, the other tab’s version is set aside, one notice',
        c.stored.includes('Edited in tab 2') && !c.stored.includes('Edited in tab 1') && c.stash.some(s => s.key === 'wt_tasks' && /Edited in tab 1/.test(s.value)) &&
        c.toasts.some(m => /Another tab of this app changed/.test(m)), c.toasts);
      // a task this tab deleted never comes back; a task the other tab deleted stays deleted
      await t2.evaluate(() => openSettingsModal());
      await A.page.evaluate(() => { tasks = tasks.filter(x => x.id !== '_t1'); save('wt_tasks', tasks); });
      await A.page.waitForTimeout(1200);
      await t2.evaluate(() => { tasks = tasks.filter(x => x.id !== '_b'); save('wt_tasks', tasks); });
      await t2.waitForTimeout(800);
      stored = await t2.evaluate(() => JSON.parse(localStorage.getItem('wt_tasks')).map(t => t.name));
      step('N3: deletions in either tab stick (nothing resurrected)', !stored.includes('Added in tab 1') && !stored.includes('Edited in tab 2') && stored.includes('Cloud task 1 (renamed in tab 2)'), stored);
      await t2.evaluate(() => closeSettingsModal());
    }

    // ── N4: account switch whose cloud copy cannot be stored ───────────────
    {
      const be = L.makeBackend();
      const a = be.seedUser('kim@example.com', 'secret123');
      const b = be.seedUser('kim.work@example.com', 'secret123');
      seedAcct(be, a); be.put(b, 'wt_tasks', [L.T('_w', 'Work acct task')], DAY);
      const D = await L.device(browser, be, 'D', { seed: sess(a) }); close.push(D.ctx);
      await D.page.waitForTimeout(500);
      await D.page.evaluate(() => handleLogout()); await D.page.waitForTimeout(800);
      const snapState = () => D.page.evaluate(() => JSON.stringify(Object.keys(localStorage).sort().filter(k => k !== 'sb-fake-auth-token').map(k => [k, localStorage.getItem(k)])));
      const before = await snapState();
      await D.page.evaluate(() => {
        const orig = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) { if (k === 'wt_tasks' && String(v).includes('Work acct task')) { const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e; } return orig.call(this, k, v); };
      });
      await L.signIn(D.page, 'kim.work@example.com', 'secret123'); await D.page.waitForTimeout(1000);
      const r = await D.page.evaluate(() => ({ user: !!_currentUser, app: document.getElementById('appWrapper').style.display !== 'none', err: document.getElementById('authError').textContent }));
      step('N4: a switch whose new data cannot be stored is refused — not signed in, told why', !r.user && !r.app && /not enough room/.test(r.err), r);
      step('N4: …and every stored key is exactly as it was', (await snapState()) === before);
    }

    // ── N5: a NUL character never stops a store syncing ─────────────────────
    {
      const be = L.makeBackend();
      const u = be.seedUser('kim@example.com', 'secret123');
      seedAcct(be, u);
      const A = await L.device(browser, be, 'A', { seed: sess(u) }); close.push(A.ctx);
      await A.page.waitForTimeout(500);
      // the fake refuses NUL like the JSONB column does
      const orig = be.handle;
      be.handle = async (d, op, x) => (op !== 'select' && JSON.stringify(x).includes('\\u0000')) ? { error: { message: 'unsupported Unicode escape sequence' } } : orig(d, op, x);
      await A.page.evaluate(() => { tasks.push({ id: '_nul', name: 'Pasted\u0000text', project: 'cwc', subCode: '', priority: 'med', due: '', est: 1 }); save('wt_tasks', tasks); });
      await A.page.waitForTimeout(800);
      const r = await A.page.evaluate(() => ({ pend: _syncPendingKeys(), local: localStorage.getItem('wt_tasks').includes('\\u0000') }));
      step('N5: a NUL character is stripped before it is stored or uploaded, so the store still syncs',
        r.pend.length === 0 && !r.local && L.names(be.get(u, 'wt_tasks')).includes('Pastedtext'), r);
      be.handle = orig;
    }

    // ── Minor: two tabs on a fresh device answer the first-sign-in question once
    {
      const be = L.makeBackend();
      const u = be.seedUser('kim@example.com', 'secret123');
      seedAcct(be, u);
      const seed = { wt_onboarded: '1', wt_tasks: [L.T('_mine', 'Mine before signing in')], _ts_wt_tasks: String(Date.now() - 3600000) };
      const A = await L.device(browser, be, 'A', { seed }); close.push(A.ctx);
      const t2 = await A.ctx.newPage(); t2.on('dialog', d => d.accept());
      await t2.goto(A.page.url()); await L.settle(t2);
      await L.signIn(A.page, 'kim@example.com', 'secret123');
      await L.signIn(t2, 'kim@example.com', 'secret123');
      const both = await Promise.all([A.page, t2].map(p => p.evaluate(() => !!document.getElementById('firstSyncChoice'))));
      await A.page.evaluate(() => document.getElementById('firstSyncKeepDevice').click());
      await A.page.waitForTimeout(2500);
      const r2 = await t2.evaluate(() => ({ open: !!document.getElementById('firstSyncChoice'), tasks: tasks.map(t => t.name) }));
      step('Minor: the first answer on a device wins — the other tab’s dialog closes and follows it',
        both[0] && both[1] && !r2.open && L.names(be.get(u, 'wt_tasks')).join() === 'Mine before signing in' && r2.tasks.join() === 'Mine before signing in', { both, r2, cloud: L.names(be.get(u, 'wt_tasks')) });
    }
  } finally {
    for (const c of close) { try { await c.close(); } catch (e) { /* ignore */ } }
  }
  await done(browser);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });
