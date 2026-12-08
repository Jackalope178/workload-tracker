// Accounts and the project store at page load (Dec 2026 audit — S6, S8, S9,
// F4, F5). SIMULATED Supabase (_fakesb.js) for the account paths; real email
// delivery, token refresh and the server's own messages are not provable here.
const L = require('./_fakesb');
const { launch, step, done } = require('./_lib');

const P = name => ({ label: name, color: '#123456', billingCode: 'X-1', subCodes: [], tags: [] });
const signupForm = page => page.evaluate(() => { document.getElementById('authLoginForm').style.display = 'none'; document.getElementById('authSignupForm').style.display = ''; });
const pend = page => page.evaluate(() => (typeof _syncPendingKeys === 'function' ? _syncPendingKeys() : ['(no pending tracking)']));

(async () => {
  const browser = await L.launchBrowser();
  const close = [];
  try {
    // ── 1. Sign-up on a device that held another account's data ─────────────
    {
      const be = L.makeBackend();
      const kim = be.seedUser('kim@example.com', 'secret123');
      be.put(kim, 'wt_tasks', [L.T('_k0', 'Kim synced task')], Date.now() - 86400000);
      const seed = { wt_onboarded: '1', wt_last_user: kim, wt_tasks: [L.T('_k1', 'Kim PRIVATE: salary negotiation')], _ts_wt_tasks: String(Date.now()),
        wt_sync_pending: { wt_tasks: Date.now() }, wt_persons: ['Priya'], _ts_wt_persons: String(Date.now()) };
      const { ctx, page } = await L.device(browser, be, 'D', { seed }); close.push(ctx);
      await signupForm(page);
      await page.fill('#authDisplayName', 'Bob'); await page.fill('#authSignupEmail', 'bob@example.com'); await page.fill('#authSignupPassword', 'bobpass1');
      await page.click('#authSignupBtn'); await page.waitForTimeout(2000);
      const bob = be.users['bob@example.com'].id;
      const bobCloud = JSON.stringify([...be.rows.values()].filter(r => r.user_id === bob).map(r => r.data));
      step('sign-up uploads none of the previous account’s data', !/salary negotiation|Priya/.test(bobCloud), be.keys(bob));
      // Dec 2026 (S1): snapshots are a list (one per account change, bounded), not one key.
      const r = await page.evaluate(() => ({ tasks: tasks.map(t => t.name), persons: PERSONS.slice(), snap: (JSON.parse(localStorage.getItem('wt_local_snapshots') || '[]')).find(s => s.user), app: document.getElementById('appWrapper').style.display !== 'none' }));
      step('the new account does not inherit it on screen', r.app && !r.tasks.some(n => /Kim/.test(n)) && !r.persons.includes('Priya'), r.tasks);
      step('…it was set aside in the device-local snapshot, not lost', !!(r.snap && r.snap.user === kim && /salary negotiation/.test((r.snap.data || {}).wt_tasks || '')));
      step('Kim’s own cloud copy is untouched', L.names(be.get(kim, 'wt_tasks')).join() === 'Kim synced task');
    }

    // ── 2. Sign-up messages (S9) ────────────────────────────────────────────
    {
      const be = L.makeBackend(); be.seedUser('kim@example.com', 'secret123');
      be.confirmRequired = true;
      const { ctx, page } = await L.device(browser, be, 'S', { seed: { wt_onboarded: '1' } }); close.push(ctx);
      await signupForm(page);
      await page.fill('#authSignupEmail', 'carol@example.com'); await page.fill('#authSignupPassword', 'carol123');
      await page.click('#authSignupBtn'); await page.waitForTimeout(800);
      let t = await L.authText(page);
      step('"check your email" stays visible after sign-up with confirmation', /Check your email/.test(t.ok), t);
      await signupForm(page);
      await page.fill('#authSignupEmail', 'kim@example.com'); await page.fill('#authSignupPassword', 'whatever1');
      await page.click('#authSignupBtn'); await page.waitForTimeout(800);
      t = await L.authText(page);
      const st = await page.evaluate(() => ({ user: _currentUser, app: document.getElementById('appWrapper').style.display !== 'none' }));
      step('an already-registered email gets a plain message, no ghost sign-in', /already has an account/.test(t.err) && !/row-level security/.test(t.err) && !st.user && !st.app, { err: t.err, st });
      be.confirmRequired = false;
      const orig = be.handle;
      be.handle = async (d, op, a) => { if (op === 'signUp' || op === 'signIn') throw new TypeError('Failed to fetch'); return orig(d, op, a); };
      await signupForm(page);
      await page.fill('#authSignupEmail', 'dan@example.com'); await page.fill('#authSignupPassword', 'danpass1');
      await page.click('#authSignupBtn'); await page.waitForTimeout(600);
      t = await L.authText(page);
      step('a network failure on sign-up says so in plain words', /Could not reach the server/.test(t.err), t.err);
      await L.signIn(page, 'kim@example.com', 'secret123');
      t = await L.authText(page);
      step('…and on sign-in', /Could not reach the server/.test(t.err), t.err);
      be.handle = orig;
    }

    // ── 3. Session ends while the app is open (session existed at boot) ─────
    {
      const be = L.makeBackend(); const u = be.seedUser('kim@example.com', 'secret123');
      be.put(u, 'wt_tasks', [L.T('_a', 'Shared')], Date.now() - 86400000);
      const seed = { 'sb-fake-auth-token': { user: { id: u, email: 'kim@example.com' }, access_token: u }, wt_last_user: u, wt_onboarded: '1' };
      const { ctx, page } = await L.device(browser, be, 'E', { seed }); close.push(ctx);
      step('boot with a saved session shows the app', await L.appVisible(page));
      await page.evaluate(() => window.__fireAuth('SIGNED_OUT'));
      await page.waitForTimeout(300);
      const r = await page.evaluate(() => ({ app: document.getElementById('appWrapper').style.display !== 'none', user: _currentUser, err: document.getElementById('authError').textContent }));
      step('an ended session is noticed and shown (not silently "signed in")', !r.app && !r.user && /signed out/i.test(r.err), r);
    }

    // ── 4. Sign-out flushes first and keeps offline mode; next account inherits nothing
    {
      const be = L.makeBackend(); const u = be.seedUser('kim@example.com', 'secret123');
      be.seedUser('eve@example.com', 'evepass1');
      be.put(u, 'wt_tasks', [L.T('_a', 'Shared')], Date.now() - 86400000);
      const seed = { 'sb-fake-auth-token': { user: { id: u, email: 'kim@example.com' }, access_token: u }, wt_last_user: u, wt_onboarded: '1' };
      const { ctx, page } = await L.device(browser, be, 'F', { seed }); close.push(ctx);
      const dialogs = []; page.on('dialog', d => dialogs.push(d.message()));
      be.failUpsert = true;
      await page.evaluate(() => { tasks.push({ ...tasks[0], id: '_p', name: 'Unsynced at sign-out' }); save('wt_tasks', tasks); });
      await page.waitForTimeout(300);
      be.failUpsert = false;   // reachable again by the time the owner signs out
      await page.evaluate(() => handleLogout());
      await page.waitForTimeout(500);
      step('sign-out sends pending changes first', L.names(be.get(u, 'wt_tasks')).includes('Unsynced at sign-out') && dialogs.length === 0, dialogs);
      await page.evaluate(() => continueOffline()); await page.waitForTimeout(400);
      step('offline mode still works on the device after sign-out', await page.evaluate(() => tasks.some(t => t.name === 'Unsynced at sign-out') && document.getElementById('offlineBanner').style.display !== 'none'));
      await page.evaluate(() => backToSignIn());
      await L.signIn(page, 'eve@example.com', 'evepass1'); await page.waitForTimeout(800);
      const eve = be.users['eve@example.com'].id;
      step('the next account to sign in inherits none of it', !(await page.evaluate(() => tasks.some(t => t.name === 'Unsynced at sign-out'))) &&
        !JSON.stringify([...be.rows.values()].filter(r => r.user_id === eve)).includes('Unsynced at sign-out'));
    }

    // ── 5. A failed flush at sign-out asks before leaving ───────────────────
    {
      const be = L.makeBackend(); const u = be.seedUser('kim@example.com', 'secret123');
      be.put(u, 'wt_tasks', [L.T('_a', 'Shared')], Date.now() - 86400000);
      const seed = { 'sb-fake-auth-token': { user: { id: u, email: 'kim@example.com' }, access_token: u }, wt_last_user: u, wt_onboarded: '1' };
      const { ctx, page } = await L.device(browser, be, 'G', { seed }); close.push(ctx);
      const dialogs = []; page.on('dialog', d => dialogs.push(d.message()));
      be.failUpsert = true;
      await page.evaluate(() => { tasks.push({ ...tasks[0], id: '_q', name: 'Stuck' }); save('wt_tasks', tasks); });
      await page.waitForTimeout(300);
      await page.evaluate(() => handleLogout());
      await page.waitForTimeout(500);
      step('signing out with changes that could not upload warns, naming the store', dialogs.some(m => /not reached the cloud/.test(m) && /My Tasks/.test(m)), dialogs);
      step('…and keeps them queued on the device', (await pend(page)).includes('wt_tasks'));
      be.failUpsert = false;
    }

    // ── 6. F4 / F5: the project store at page load ──────────────────────────
    {
      const be = L.makeBackend(); const u = be.seedUser('kim@example.com', 'secret123');
      const t0 = Date.now() - 86400000;
      be.put(u, 'wt_projects_meta', { admin: P('Admin'), src: P('SRC'), mine: P('Mine') }, t0);   // cwc etc. deleted by the owner
      be.put(u, 'wt_project_order', ['admin', 'src', 'mine'], t0);
      be.put(u, 'wt_xlsx_alloc_imported', '1', t0);
      be.put(u, 'wt_tasks', [Object.assign(L.T('_t', 'Admin task'), { project: 'admin' })], t0);
      const seed = { 'sb-fake-auth-token': { user: { id: u, email: 'kim@example.com' }, access_token: u }, wt_last_user: u, wt_onboarded: '1' };
      const { ctx, page } = await L.device(browser, be, 'H', { seed }); close.push(ctx);
      let r = await page.evaluate(() => ({ keys: Object.keys(PROJECTS).sort(), order: projOrder.slice() }));
      step('a user project keyed like a retired built-in (admin, src) survives load', r.keys.includes('admin') && r.keys.includes('src') && r.order.includes('admin'), r.keys);
      step('built-in projects the user deleted are not brought back', !r.keys.includes('cwc') && !r.keys.includes('meetings'), r.keys);
      await page.evaluate(() => { window.confirm = () => true; deleteProjectCode('mine'); });
      await page.waitForTimeout(400);
      await L.reload(page);
      r = await page.evaluate(() => ({ keys: Object.keys(PROJECTS).sort() }));
      step('…they survive a reload, and a project deleted here stays deleted', r.keys.join() === 'admin,src', r.keys);
      step('…in the cloud too', Object.keys(be.get(u, 'wt_projects_meta')).sort().join() === 'admin,src');
    }
    // offline (no account): same rules, and nothing stamped at load
    {
      const { browser: b2, page } = await launch({
        wt_projects_meta: { admin: P('Admin'), p2: P('P2 team') }, wt_project_order: ['admin', 'p2'], wt_xlsx_alloc_imported: '1'
      });
      const r = await page.evaluate(() => ({ keys: Object.keys(PROJECTS).sort(), stamped: Object.keys(localStorage).filter(k => k.startsWith('_ts_')),
        stored: Object.keys(JSON.parse(localStorage.getItem('wt_projects_meta'))).sort() }));
      step('offline: admin/p2 projects survive load and no default is re-added', r.keys.join() === 'admin,p2' && r.stored.join() === 'admin,p2', r);
      step('offline: page load stamps nothing (no raw writes, no default saves)', r.stamped.length === 0, r.stamped);
      await b2.close();
    }
  } finally {
    for (const c of close) { try { await c.close(); } catch (e) { /* ignore */ } }
  }
  await done(browser);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });
