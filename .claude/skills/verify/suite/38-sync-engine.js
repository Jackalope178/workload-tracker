// Cloud sync engine (Dec 2026 audit — S1, S2, S3, S4, S5, S7, S11).
// Runs against a SIMULATED Supabase (_fakesb.js: each device is its own
// Chromium context, the user_data table lives in Node). It proves the
// client's rules, not the real service: reading never writes; a device with
// no history never beats the cloud; ties never re-upload; pending keys are
// pushed only while the cloud is unchanged since this device last saw it;
// true conflicts keep the losing copy; failed saves retry; a stale tab
// re-pulls on focus; nothing is applied under an open modal.
const L = require('./_fakesb');
const { step, done } = require('./_lib');

const DAY = Date.now() - 86400000;
const rowTime = (be, u, k) => { const r = be.rows.get(u + '|' + k); return r ? r.updated_at : null; };
const snapTimes = (be, u) => { const o = {}; for (const k of be.keys(u)) o[k] = rowTime(be, u, k); return o; };
const P = name => ({ label: name, color: '#123456', billingCode: 'X-1', subCodes: [], tags: [] });

// A signed-in device whose local copy matches the cloud (as after a sync).
function syncedSeed(u, be) {
  const s = { 'sb-fake-auth-token': { user: { id: u, email: 'kim@example.com', user_metadata: {} }, access_token: u }, wt_last_user: u, wt_onboarded: '1' };
  for (const k of be.keys(u)) { s[k] = be.get(u, k); s['_ts_' + k] = String(DAY); }
  return s;
}
function seedAccount(be, u) {
  be.put(u, 'wt_tasks', [L.T('_a', 'Cloud task 1'), L.T('_b', 'Cloud task 2')], DAY);
  be.put(u, 'wt_completed', [{ id: '_e1', name: 'Billed', project: 'myproj', subCode: '', dateCompleted: '2026-12-01', estHours: 2, actualHours: 2 }], DAY);
  be.put(u, 'wt_team', [{ id: '_d1', name: 'Deliverable', owner: 'Ann', owners: ['Ann'], project: 'myproj', status: 'in-progress' }], DAY);
  be.put(u, 'wt_projects_meta', { myproj: P('My Own Project') }, DAY);
  be.put(u, 'wt_project_order', ['myproj'], DAY);
  be.put(u, 'wt_allocations', { 'myproj||2026-12': 40 }, DAY);
  be.put(u, 'wt_xlsx_alloc_imported', '1', DAY);
  be.put(u, 'wt_onboarded', '1', DAY);
}

(async () => {
  const browser = await L.launchBrowser();
  const close = [];
  try {
    // ── 1. Fresh device signs in: the cloud account is untouched ─────────────
    {
      const be = L.makeBackend(); const u = be.seedUser('kim@example.com', 'secret123');
      seedAccount(be, u);
      const before = snapTimes(be, u);
      const { ctx, page } = await L.device(browser, be, 'fresh'); close.push(ctx);
      const pre = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('_ts_') || (SYNC_KEYS.includes(k))));
      step('page load on a fresh device writes and stamps nothing synced (reading never writes)', pre.length === 0, pre);
      await L.signIn(page, 'kim@example.com', 'secret123');
      await page.waitForTimeout(800);
      const dev = await page.evaluate(() => ({ tasks: tasks.map(t => t.name), completed: completed.length, team: teamItems.length, my: !!PROJECTS.myproj, alloc: allocations['myproj||2026-12'] }));
      step('fresh device shows the cloud data after sign-in', dev.tasks.length === 2 && dev.completed === 1 && dev.team === 1 && dev.my && dev.alloc === 40, dev);
      step('cloud data intact after a fresh-device sign-in', L.names(be.get(u, 'wt_tasks')).length === 2 && (be.get(u, 'wt_completed') || []).length === 1 &&
        !!(be.get(u, 'wt_projects_meta') || {}).myproj && (be.get(u, 'wt_allocations') || {})['myproj||2026-12'] === 40);
      const after = snapTimes(be, u);
      const moved = Object.keys(before).filter(k => before[k] !== after[k]);
      step('no cloud row was rewritten (no tie re-upload, no default push)', moved.length === 0, moved);
      const ups = be.log.filter(l => l.op === 'upsert').map(l => l.key);
      step('signing in uploaded nothing', ups.length === 0, ups);
    }

    // ── 2. Fresh device that holds its own unsynced data: set aside, cloud wins ─
    {
      const be = L.makeBackend(); const u = be.seedUser('kim@example.com', 'secret123');
      seedAccount(be, u);
      const seed = { wt_onboarded: '1', wt_tasks: [L.T('_loc', 'Typed on this device before signing in')], _ts_wt_tasks: String(Date.now()),
        wt_sync_pending: { wt_tasks: Date.now() }, wt_time_off: [{ id: '_to', from: '2026-12-24', to: '2026-12-26', label: 'Hols' }], _ts_wt_time_off: String(Date.now()) };
      const { ctx, page } = await L.device(browser, be, 'fresh2', { seed }); close.push(ctx);
      await L.signIn(page, 'kim@example.com', 'secret123');
      // Dec 2026 (S6): both sides hold real data, so the device asks first;
      // the recommended answer is the cloud copy.
      await page.waitForSelector('#firstSyncUseCloud', { timeout: 5000 });
      await page.click('#firstSyncUseCloud');
      await page.waitForTimeout(1200);
      const r = await page.evaluate(() => ({ tasks: tasks.map(t => t.name), snaps: JSON.parse(localStorage.getItem('wt_local_snapshots') || '[]'), toast: document.getElementById('syncToastMsg').textContent }));
      const snap = r.snaps.find(s => s.user === null);
      step('device with no account history never beats the cloud', r.tasks.join() === 'Cloud task 1,Cloud task 2' && L.names(be.get(u, 'wt_tasks')).length === 2, r.tasks);
      step('its own copy was set aside first (wt_local_snapshots) and the user told', !!(snap && snap.data && /Typed on this device/.test(snap.data.wt_tasks || '')) && /set aside/.test(r.toast), r.toast);
      step('a key the cloud does not have at all is uploaded (offline-first path)', Array.isArray(be.get(u, 'wt_time_off')) && be.get(u, 'wt_time_off').length === 1);
    }

    // ── 3. Offline edit on B survives A being opened; "synced" is truthful ────
    {
      const be = L.makeBackend(); const u = be.seedUser('kim@example.com', 'secret123');
      be.put(u, 'wt_tasks', [L.T('_a', 'Shared task')], DAY);
      const seed = syncedSeed(u, be);
      const B = await L.device(browser, be, 'B', { seed }); close.push(B.ctx);
      const orig = be.handle; let bOffline = true;
      be.handle = async (d, op, a) => (d === 'B' && bOffline) ? { error: { message: 'Failed to fetch' } } : orig(d, op, a);
      await B.page.context().setOffline(true);
      await B.page.evaluate(() => { tasks.push({ ...tasks[0], id: '_off', name: 'Written offline on laptop' }); save('wt_tasks', tasks); });
      await B.page.waitForTimeout(400);
      const pend = await B.page.evaluate(() => (typeof _syncPendingKeys === 'function' ? _syncPendingKeys() : ['(no pending tracking)']));
      step('an edit that could not upload is recorded as pending', pend.includes('wt_tasks'), pend);
      const A = await L.device(browser, be, 'A', { seed }); close.push(A.ctx);
      await A.page.waitForTimeout(500);
      step('opening another device rewrites nothing in the cloud', rowTime(be, u, 'wt_tasks') === new Date(DAY).toISOString(), rowTime(be, u, 'wt_tasks'));
      bOffline = false; await B.page.context().setOffline(false); await B.page.waitForTimeout(1500);
      const r = await B.page.evaluate(() => ({ toast: document.getElementById('syncToastMsg').textContent, pend: (typeof _syncPendingKeys === 'function' ? _syncPendingKeys() : ['(no pending tracking)']), btn: document.getElementById('syncStatusBtn').textContent }));
      step('B’s offline edit reaches the cloud when it comes back online', L.names(be.get(u, 'wt_tasks')).includes('Written offline on laptop'), L.names(be.get(u, 'wt_tasks')));
      step('"All changes synced" only once nothing is pending', /All changes synced/.test(r.toast) && r.pend.length === 0 && r.btn === '☁', r);
      await L.reload(A.page);
      step('A picks the offline edit up on its next load', (await A.page.evaluate(() => tasks.map(t => t.name))).includes('Written offline on laptop'));
    }

    // ── 4. Stale devices / tabs ──────────────────────────────────────────────
    {
      const be = L.makeBackend(); const u = be.seedUser('kim@example.com', 'secret123');
      be.put(u, 'wt_tasks', [L.T('_a', 'Shared task')], DAY);
      be.put(u, 'wt_projects_meta', { cwc: P('CWC') }, DAY);
      be.put(u, 'wt_project_order', ['cwc'], DAY);
      be.put(u, 'wt_xlsx_alloc_imported', '1', DAY);
      const seed = syncedSeed(u, be);
      const A = await L.device(browser, be, 'A', { seed }); close.push(A.ctx);
      const B = await L.device(browser, be, 'B', { seed }); close.push(B.ctx);
      // (a) a reload on a stale device never pushes its project list
      await A.page.evaluate(() => { PROJECTS.newp = { label: 'New project from A', color: '#000', billingCode: 'N-1', subCodes: [], tags: [] }; saveProjects(); projOrder.push('newp'); saveProjOrder(); });
      await A.page.waitForTimeout(400);
      await L.reload(B.page);
      step('a stale device that merely reloads does not overwrite a newer project list', !!be.get(u, 'wt_projects_meta').newp);
      step('…and it picks the new project up', await B.page.evaluate(() => !!PROJECTS.newp && projOrder.includes('newp')));
      // (b) a stale open tab: the key it did not change is never overwritten,
      //     and coming back into view re-pulls before it is edited
      await A.page.evaluate(() => { PROJECTS.newp.label = 'Renamed on A'; saveProjects(); tasks.push({ ...tasks[0], id: '_fromA', name: 'Added on A' }); save('wt_tasks', tasks); });
      await A.page.waitForTimeout(400);
      await B.page.evaluate(() => { timeOff.push({ id: '_x', from: '2026-12-30', to: '2026-12-30', label: 'B day off' }); save('wt_time_off', timeOff); });
      await B.page.waitForTimeout(500);
      step('a stale tab editing one store leaves the others’ newer cloud copies alone', be.get(u, 'wt_projects_meta').newp.label === 'Renamed on A' && L.names(be.get(u, 'wt_tasks')).includes('Added on A'));
      await B.page.evaluate(() => { _lastPullAt = 0; window.dispatchEvent(new Event('focus')); });   // past the focus throttle
      await B.page.waitForTimeout(800);
      const bState = await B.page.evaluate(() => ({ tasks: tasks.map(t => t.name), label: PROJECTS.newp && PROJECTS.newp.label, dom: document.body.innerText.includes('Added on A') }));
      step('tab focus re-pulls and re-renders the newer cloud data', bState.tasks.includes('Added on A') && bState.label === 'Renamed on A', bState);
      await B.page.evaluate(() => { tasks.push({ ...tasks[0], id: '_fromB', name: 'Added on B' }); save('wt_tasks', tasks); });
      await B.page.waitForTimeout(500);
      step('an edit after the re-pull keeps both devices’ work', ['Added on A', 'Added on B'].every(n => L.names(be.get(u, 'wt_tasks')).includes(n)), L.names(be.get(u, 'wt_tasks')));
      // (c) nothing is applied under an open modal; it lands once the modal closes
      await A.page.evaluate(() => { tasks.push({ ...tasks[0], id: '_fromA2', name: 'Second from A' }); save('wt_tasks', tasks); });
      await A.page.waitForTimeout(400);
      await B.page.evaluate(() => { document.getElementById('timeOffModal').classList.add('open'); _lastPullAt = 0; window.dispatchEvent(new Event('focus')); });
      await B.page.waitForTimeout(1000);
      step('a re-pull waits while a modal is open', !(await B.page.evaluate(() => tasks.some(t => t.name === 'Second from A'))));
      await B.page.evaluate(() => document.getElementById('timeOffModal').classList.remove('open'));
      await B.page.waitForTimeout(3500);
      step('…and applies once the modal closes', await B.page.evaluate(() => tasks.some(t => t.name === 'Second from A')));
      // (d) a true conflict: both change the same store with no pull between
      await A.page.evaluate(() => { tasks.push({ ...tasks[0], id: '_cA', name: 'Conflict A' }); save('wt_tasks', tasks); });
      await A.page.waitForTimeout(400);
      await B.page.evaluate(() => { tasks.push({ ...tasks[0], id: '_cB', name: 'Conflict B' }); save('wt_tasks', tasks); });
      await B.page.waitForTimeout(1500);
      const c = await B.page.evaluate(() => ({ stash: JSON.parse(localStorage.getItem('wt_sync_conflicts') || '[]'), toast: document.getElementById('syncToastMsg').textContent }));
      const cloudNames = L.names(be.get(u, 'wt_tasks'));
      const loser = cloudNames.includes('Conflict B') ? 'Conflict A' : 'Conflict B';
      step('a true conflict keeps one copy in the cloud (last writer wins)', cloudNames.includes('Conflict A') !== cloudNames.includes('Conflict B'), cloudNames);
      step('…and the losing copy is kept on the device, with a plain toast naming the store',
        c.stash.some(s => s.key === 'wt_tasks' && (s.value || '').includes(loser)) && /My Tasks/.test(c.toast) && /two devices/.test(c.toast), c.toast);
    }

    // ── 5. Clock skew cannot pick the older edit ─────────────────────────────
    {
      const be = L.makeBackend(); const u = be.seedUser('kim@example.com', 'secret123');
      be.put(u, 'wt_tasks', [L.T('_a', 'Shared task')], DAY);
      const seed = syncedSeed(u, be);
      const A = await L.device(browser, be, 'A', { seed, skew: 10 * 60000 }); close.push(A.ctx);
      const B = await L.device(browser, be, 'B', { seed }); close.push(B.ctx);
      await A.page.evaluate(() => { tasks[0].name = 'Renamed on A (first)'; save('wt_tasks', tasks); });
      await A.page.waitForTimeout(400);
      await L.reload(B.page);
      await B.page.evaluate(() => { tasks[0].name = 'Renamed on B (later)'; save('wt_tasks', tasks); });
      await B.page.waitForTimeout(400);
      await L.reload(A.page);
      const a = await A.page.evaluate(() => tasks[0].name);
      step('a device whose clock is 10 min fast takes the later edit from the cloud', a === 'Renamed on B (later)' && L.names(be.get(u, 'wt_tasks'))[0] === 'Renamed on B (later)', a);
    }

    // ── 6. A failed save is retried, and the status never lies ────────────────
    {
      const be = L.makeBackend(); const u = be.seedUser('kim@example.com', 'secret123');
      be.put(u, 'wt_tasks', [L.T('_a', 'Shared task')], DAY);
      const A = await L.device(browser, be, 'A', { seed: syncedSeed(u, be) }); close.push(A.ctx);
      be.failUpsert = true;
      await A.page.evaluate(() => { tasks.push({ ...tasks[0], id: '_f', name: 'Saved during outage' }); save('wt_tasks', tasks); });
      await A.page.waitForTimeout(400);
      let r = await A.page.evaluate(() => ({ btn: document.getElementById('syncStatusBtn').textContent, pend: (typeof _syncPendingKeys === 'function' ? _syncPendingKeys() : ['(no pending tracking)']) }));
      step('a failed upload shows ⚠ and stays pending', r.btn === '⚠' && r.pend.includes('wt_tasks'), r);
      await A.page.evaluate(() => syncToCloud());
      await A.page.waitForTimeout(400);
      r = await A.page.evaluate(() => document.getElementById('syncToastMsg').textContent);
      step('☁ during an outage says "Not synced yet" (never "All changes synced")', /Not synced yet/.test(r) && /My Tasks/.test(r) && !/All changes synced/.test(r), r);
      be.failUpsert = false;   // server recovers — no browser "online" event
      await A.page.waitForFunction(() => !(typeof _syncPendingKeys === 'function' ? _syncPendingKeys() : ['(no pending tracking)']).length, null, { timeout: 25000 }).catch(() => {});
      r = await A.page.evaluate(() => ({ btn: document.getElementById('syncStatusBtn').textContent, pend: (typeof _syncPendingKeys === 'function' ? _syncPendingKeys() : ['(no pending tracking)']) }));
      step('the failed save is retried on its own and lands', L.names(be.get(u, 'wt_tasks')).includes('Saved during outage') && r.pend.length === 0 && r.btn === '☁', r);
      // board save chip only says "synced" for a confirmed upload
      be.failUpsert = true;
      const chip = await A.page.evaluate(async () => { const p = save('wt_board_cards', [{ id: '_c', boardId: '_b', kind: 'note', text: 'x' }]); let ok = null; try { await p; ok = true; } catch (e) { ok = false; } return ok; });
      step('save() resolves only when the cloud confirmed it (board chip truth)', chip === false);
      be.failUpsert = false;
    }

    // ── 7. Full device storage: never pretend a cloud value was applied ──────
    {
      const be = L.makeBackend(); const u = be.seedUser('kim@example.com', 'secret123');
      be.put(u, 'wt_tasks', [L.T('_a', 'Shared task')], DAY);
      const A = await L.device(browser, be, 'A', { seed: syncedSeed(u, be) }); close.push(A.ctx);
      // another device writes a big newer copy; this device's storage is full
      const big = [L.T('_a', 'Shared task'), L.T('_n', 'Newer from other device')];
      big[1].notes = 'z'.repeat(400000);
      be.put(u, 'wt_tasks', big, Date.now());
      const r = await A.page.evaluate(() => {
        let sz = 4 * 1024 * 1024, n = 0;
        while (sz >= 1024) { try { localStorage.setItem('zz_fill' + n, 'y'.repeat(sz)); n++; } catch (e) { sz = Math.floor(sz / 2); } }
        return n;
      });
      await A.page.evaluate(() => { _lastPullAt = 0; window.dispatchEvent(new Event('focus')); });
      await A.page.waitForTimeout(800);
      const s = await A.page.evaluate(() => ({ toast: document.getElementById('syncToastMsg').textContent, blocked: typeof _syncBlocked !== 'undefined' && _syncBlocked.has('wt_tasks'), names: tasks.map(t => t.name) }));
      step('a cloud copy that does not fit is reported plainly', /storage is full/.test(s.toast) && /My Tasks/.test(s.toast) && s.blocked, s.toast);
      await A.page.evaluate(() => { tasks[0].name = 'Edited old copy'; save('wt_tasks', tasks); });
      await A.page.waitForTimeout(600);
      step('…and the stale copy is never pushed over the newer cloud data', L.names(be.get(u, 'wt_tasks')).includes('Newer from other device'), L.names(be.get(u, 'wt_tasks')));
      await A.page.evaluate(() => { Object.keys(localStorage).filter(k => k.startsWith('zz_fill')).forEach(k => localStorage.removeItem(k)); });
    }

    // ── 8. A device upgrading from timestamp-only sync (no seen record) ─────
    {
      const be = L.makeBackend(); const u = be.seedUser('kim@example.com', 'secret123');
      const t0 = Date.now() - 3 * 86400000;
      be.put(u, 'wt_tasks', [L.T('_a', 'Cloud tasks (older)')], t0);
      be.put(u, 'wt_persons', ['Cloud roster (newer)'], Date.now() - 3600000);
      be.put(u, 'wt_time_off', [], t0);
      const seed = { 'sb-fake-auth-token': { user: { id: u, email: 'kim@example.com' }, access_token: u }, wt_last_user: u, wt_onboarded: '1',
        wt_tasks: [L.T('_a', 'Edited offline on the old version')], _ts_wt_tasks: String(Date.now() - 86400000),
        wt_persons: ['Old local roster'], _ts_wt_persons: String(t0),
        wt_time_off: [{ id: '_x', from: '2027-01-02', to: '2027-01-02', label: 'Same stamp' }], _ts_wt_time_off: String(t0) };
      const { ctx, page } = await L.device(browser, be, 'U', { seed }); close.push(ctx);
      await page.waitForTimeout(600);
      const r = await page.evaluate(() => ({ tasks: tasks.map(t => t.name), persons: PERSONS.slice(), off: timeOff.length }));
      step('upgrade: a key edited locally after the cloud copy is uploaded once', L.names(be.get(u, 'wt_tasks'))[0] === 'Edited offline on the old version' && r.tasks[0] === 'Edited offline on the old version', r.tasks);
      step('upgrade: an older local key takes the newer cloud copy', r.persons.join() === 'Cloud roster (newer)', r.persons);
      step('upgrade: a tie goes to the cloud', r.off === 0 && be.get(u, 'wt_time_off').length === 0, r.off);
    }

    // ── 9. Bookkeeping stays device-local ───────────────────────────────────
    {
      const be = L.makeBackend(); be.seedUser('kim@example.com', 'secret123');
      const { ctx, page } = await L.device(browser, be, 'K'); close.push(ctx);
      const r = await page.evaluate(() => SYNC_KEYS.filter(k => /^wt_sync_|wt_local_snapshot|wt_last_user|^_ts_/.test(k)));
      step('wt_sync_pending / wt_sync_seen / wt_sync_conflicts are never synced', r.length === 0, r);
    }
  } finally {
    for (const c of close) { try { await c.close(); } catch (e) { /* ignore */ } }
  }
  await done(browser);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });
