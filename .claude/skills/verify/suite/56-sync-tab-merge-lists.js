// Sync engine — third independent review (Dec 2026), finding Z1 / Z2: when two
// tabs both changed a store that cannot be merged record by record, the merge
// emptied the whole store (and uploaded the empty copy) while saying "this
// tab's change was saved". Name lists now merge as sets; a list that cannot be
// merged is written exactly as this tab holds it; and the in-memory Sets
// behind name-list stores follow a merge. SIMULATED Supabase.
const L = require('./_fakesb');
const { step, done } = require('./_lib');

const DAY = Date.now() - 86400000;
const P = { cwc: { label: 'CWC', color: '#22c55e', billingCode: 'T-21-010', subCodes: [], tags: [] } };
const sess = u => ({ 'sb-fake-auth-token': { user: { id: u, email: 'kim@example.com', user_metadata: {} }, access_token: u }, wt_last_user: u, wt_onboarded: '1' });
const stored = (page, k) => page.evaluate(k => JSON.parse(localStorage.getItem(k) || 'null'), k);

(async () => {
  const browser = await L.launchBrowser();
  const close = [];
  try {
    const be = L.makeBackend();
    const u = be.seedUser('kim@example.com', 'secret123');
    be.put(u, 'wt_tasks', [L.T('_a', 'Task A'), L.T('_b', 'Task B')], DAY);
    be.put(u, 'wt_persons', ['Ann', 'Bob'], DAY);
    be.put(u, 'wt_projects_meta', P, DAY);
    be.put(u, 'wt_project_order', ['cwc'], DAY);
    be.put(u, 'wt_xlsx_alloc_imported', '1', DAY);
    be.put(u, 'wt_onboarded', '1', DAY);
    const A = await L.device(browser, be, 'A', { seed: sess(u) }); close.push(A.ctx);
    await A.page.waitForTimeout(500);
    const t2 = await A.ctx.newPage(); t2.on('dialog', d => d.accept());
    await t2.goto(A.page.url()); await L.settle(t2); await t2.waitForTimeout(500);
    // Tab 2 keeps a dialog open throughout, so its reload from storage is deferred.
    await t2.evaluate(() => openSettingsModal());

    // ── Z1: the people roster, changed in both tabs ───────────────────────
    await A.page.evaluate(() => { PERSONS.push('Cara'); save('wt_persons', PERSONS); });
    await A.page.waitForTimeout(1500);
    await t2.evaluate(() => { PERSONS.push('Dan'); save('wt_persons', PERSONS); });
    await t2.waitForTimeout(1500);
    let st = await stored(t2, 'wt_persons');
    let cloud = be.get(u, 'wt_persons');
    step('Z1: both tabs add a person — the roster keeps everyone, on the device and in the cloud (it used to be emptied)',
      ['Ann', 'Bob', 'Cara', 'Dan'].every(n => st.includes(n) && cloud.includes(n)) && st.length === 4, { st, cloud });
    const mem = await t2.evaluate(() => PERSONS.slice());
    step('Z1: …and tab 2’s memory holds the merged roster', ['Ann', 'Bob', 'Cara', 'Dan'].every(n => mem.includes(n)), mem);

    await A.page.waitForTimeout(800);
    await A.page.evaluate(() => { reloadStateFromLocalStorage(); PERSONS.splice(PERSONS.indexOf('Bob'), 1); save('wt_persons', PERSONS); });
    await A.page.waitForTimeout(1500);
    await t2.evaluate(() => { PERSONS.push('Eve'); save('wt_persons', PERSONS); });
    await t2.waitForTimeout(1500);
    st = await stored(t2, 'wt_persons');
    step('Z1: a person removed in one tab stays removed when the other tab adds someone', !st.includes('Bob') && ['Ann', 'Cara', 'Dan', 'Eve'].every(n => st.includes(n)), st);
    const aside0 = await t2.evaluate(() => JSON.parse(localStorage.getItem('wt_sync_conflicts') || '[]').filter(c => c.key === 'wt_persons').length);
    step('Z1: a roster merge is not a conflict — nothing is set aside for it', aside0 === 0, aside0);

    // ── Z1: a list that cannot be merged per record (duplicate id) ─────────
    await A.page.evaluate(() => { reloadStateFromLocalStorage(); tasks.push({ id: '_a', name: 'Duplicate id from tab 1', project: 'cwc', subCode: '', priority: 'med', due: '', est: 1 }); save('wt_tasks', tasks); });
    await A.page.waitForTimeout(1500);
    await t2.evaluate(() => { tasks.push({ id: '_c', name: 'Added in tab 2', project: 'cwc', subCode: '', priority: 'med', due: '', est: 1 }); save('wt_tasks', tasks); });
    await t2.waitForTimeout(1500);
    const tk = (await stored(t2, 'wt_tasks')).map(t => t.name);
    const tmem = await t2.evaluate(() => tasks.map(t => t.name));
    const aside = await t2.evaluate(() => JSON.parse(localStorage.getItem('wt_sync_conflicts') || '[]').filter(c => c.key === 'wt_tasks').map(c => c.value));
    step('Z1: a list that cannot be merged is written as this tab holds it — never emptied',
      tk.length === 3 && ['Task A', 'Task B', 'Added in tab 2'].every(n => tk.includes(n)) && tmem.length === 3, { tk, tmem });
    step('Z1: …and the other tab’s version is really set aside, so the notice is true', aside.some(v => /Duplicate id from tab 1/.test(v)), aside.length);
    step('Z1: the cloud never received an empty task list', (be.get(u, 'wt_tasks') || []).length >= 3, (be.get(u, 'wt_tasks') || []).length);

    // ── Z2: a store saved from a copy of a Set ─────────────────────────────
    await A.page.evaluate(() => { hiddenProjs.add('x'); save('wt_hidden_projs', [...hiddenProjs]); });
    await A.page.waitForTimeout(1500);
    await t2.evaluate(() => { hiddenProjs.add('y'); save('wt_hidden_projs', [...hiddenProjs]); });
    await t2.waitForTimeout(600);
    const setNow = await t2.evaluate(() => [...hiddenProjs]);
    step('Z2: after a merge, the in-memory set behind a name-list store holds the other tab’s entry', setNow.includes('x') && setNow.includes('y'), setNow);
    await t2.evaluate(() => { hiddenProjs.add('z'); save('wt_hidden_projs', [...hiddenProjs]); });
    await t2.waitForTimeout(1500);
    st = await stored(t2, 'wt_hidden_projs');
    step('Z2: …so the tab’s next save does not drop it', ['x', 'y', 'z'].every(n => st.includes(n)) && ['x', 'y', 'z'].every(n => (be.get(u, 'wt_hidden_projs') || []).includes(n)), { st, cloud: be.get(u, 'wt_hidden_projs') });

    // ── the helper itself ─────────────────────────────────────────────────
    const unit = await t2.evaluate(() => {
      const a = [1, 2, 3];
      const same = _intoPlace(a, a);
      const n = _mergeNames(['a', 'b'], ['b', 'a', 'c'], ['a', 'd']);
      return { same: same === a && a.length === 3, names: n && n.value, conflict: n && n.conflict };
    });
    step('_intoPlace(x, x) leaves x alone; _mergeNames keeps this tab’s order, adds theirs, drops what they removed',
      unit.same && JSON.stringify(unit.names) === JSON.stringify(['a', 'c', 'd']) && unit.conflict === false, unit);
    await t2.evaluate(() => closeSettingsModal());
  } finally {
    for (const c of close) await c.close().catch(() => {});
  }
  await done(browser);
})();
