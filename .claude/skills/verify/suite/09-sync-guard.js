// Sync safety: save() stamps per-key timestamps (what the cloud merge keys
// off), and _syncGuardUser only lets local data shadow the cloud when it
// belongs to the signing-in account — an account switch stashes a snapshot
// and drops the stamps so the cloud wins. (Network paths aren't drivable
// headless; this covers the pure logic those paths rely on.)
const { launch, step, done } = require('./_lib');

(async () => {
  const { browser, page } = await launch({
    wt_last_user: 'user-A',
    wt_tasks: [{ id: '_t1', name: 'Someone else\'s task', project: 'overhead', subCode: '', priority: 'med', due: '', est: 1, completed: false, timer: 0, timerStart: null }]
  });

  // 1. save() stamps the per-key timestamp the merge relies on
  let r = await page.evaluate(() => {
    localStorage.removeItem('_ts_wt_tasks');
    tasks[0].notes = 'changed';   // an unchanged save is a no-op since Dec 2026 (scenario 38)
    save('wt_tasks', tasks);
    return { ts: parseInt(localStorage.getItem('_ts_wt_tasks') || '0', 10) };
  });
  step('save() stamps _ts_<key> (the merge’s freshness signal)', r.ts > 0, r.ts);

  // 2. Account SWITCH (Dec 2026, S2): the guard only DECIDES — it changes
  //    nothing, so a failed pull leaves the device as it was. The switch
  //    steps (_syncSwitchApply, run by the pull after it succeeded) stash a
  //    snapshot and drop the stamps; the pull then records the new user.
  r = await page.evaluate(() => {
    _currentUser = { id: 'user-B' };
    const g = _syncGuardUser();
    const untouched = localStorage.getItem('_ts_wt_tasks') !== null && localStorage.getItem('wt_last_user') === 'user-A';
    _syncSwitchApply(g.prev);
    _syncRecordUser('user-B');
    const snap = (JSON.parse(localStorage.getItem('wt_local_snapshots') || '[]')).find(s => s.user === 'user-A');
    return {
      mode: g.mode, untouched,
      tsCleared: localStorage.getItem('_ts_wt_tasks') === null,
      snapUser: snap && snap.user,
      snapHasTasks: !!(snap && snap.data && snap.data.wt_tasks),
      lastUser: localStorage.getItem('wt_last_user')
    };
  });
  step('the guard alone changes nothing (no stamps dropped, user not recorded)', r.mode === 'switch' && r.untouched, r);
  step('account switch drops _ts_ stamps so cloud wins', r.tsCleared);
  step('previous account’s data stashed in wt_local_snapshots', r.snapUser === 'user-A' && r.snapHasTasks, { user: r.snapUser });
  step('wt_last_user updated after the switch', r.lastUser === 'user-B', r.lastUser);

  // 3. SAME user signing in again: stamps untouched (offline edits stay defended)
  r = await page.evaluate(() => {
    tasks[0].notes = 'changed again';
    save('wt_tasks', tasks);   // re-stamp
    const before = localStorage.getItem('_ts_wt_tasks');
    _syncGuardUser();          // _currentUser still user-B
    return { same: localStorage.getItem('_ts_wt_tasks') === before };
  });
  step('same-user sign-in leaves timestamps intact (offline work defended)', r.same);

  // 4. First-ever sign-in on a device (no recorded user): the guard keeps
  //    stamps and records nothing (the pull records the user once it worked).
  r = await page.evaluate(() => {
    localStorage.removeItem('wt_last_user');
    const before = localStorage.getItem('_ts_wt_tasks');
    _currentUser = { id: 'user-C' };
    const g = _syncGuardUser();
    return { mode: g.mode, same: localStorage.getItem('_ts_wt_tasks') === before, lastUser: localStorage.getItem('wt_last_user') };
  });
  step('first sign-in on a device keeps stamps and records nothing before the pull (scenario 38/51)', r.mode === 'first' && r.same && r.lastUser === null, r);

  // 5. wt_last_user / wt_local_snapshot / _ts_ must stay OUT of SYNC_KEYS
  r = await page.evaluate(() => SYNC_KEYS.filter(k => k === 'wt_last_user' || /^wt_local_snapshot|^wt_sync_/.test(k) || k.startsWith('_ts_')));
  step('device-local sync bookkeeping is never itself synced', r.length === 0, r);

  await done(browser);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });
