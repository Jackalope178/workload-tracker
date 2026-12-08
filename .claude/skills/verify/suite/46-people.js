// People (Dec 2026 audit, lane D). Invariants: renaming a person rewrites
// EVERY stored reference in one pass — task and step delegatedTo, per-person
// status maps, deliverable owner / owners / activeOwner, relay stage
// assignees, relayLog / handoffLog, wt_person_allocs keys (parsed from the
// END: names may contain '|'), colour, weekly capacity and the device-local
// selected board person — and refuses an empty name, a duplicate
// (case-insensitive) and the reserved names Me / KME. Deleting a person who
// holds an open relay stage or owns an open deliverable is refused (naming
// the items); otherwise, after a warning with counts, they leave open items'
// people lists, history (completed items, relayLog) stays as it was, and the
// delete can be undone. Team → By Person shows every person's name ("KME"
// for Me); a person's weekly capacity is settable from the people list;
// Enter in the add-person box adds the person; Settings never says
// "Connected" while the app is offline; the baton self-heal toast speaks
// plainly and appears only when it changed something.
const path = require('path');
const { chromium } = require('playwright-core');
const { launch, step, done } = require('./_lib');

const pad = n => String(n).padStart(2, '0');
const ds = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const day = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return ds(d); };
const YM = day(0).slice(0, 7);
const OLD = "O'Brien|Pat", NEW = "O'Brien|Patricia";
const T = (id, name, extra) => Object.assign({ id, name, project: 'pa', subCode: 'sc1', priority: 'med', due: day(5), est: 2, completed: false, timer: 0, timerStart: null }, extra || {});

const SEED = {
  wt_active_tab: 'team',
  wt_persons: [OLD, 'Josh', 'Priya'],
  wt_projects_meta: { pa: { label: 'Prog A', color: '#4a7', billingCode: 'T-1', subCodes: [{ id: 'sc1', code: '1', label: 'Design' }] } },
  wt_tasks: [
    T('_t1', 'Tagged to Pat', { delegatedTo: [OLD], ownerStatus: { [OLD]: 'in-progress' }, ownerStatusAt: { [OLD]: day(-1) } }),
    T('_t2', 'Shared task', { delegatedTo: ['Me', OLD], est: 4, blocks: [
      { id: '_b1', desc: 'Pat step', date: '', hours: 1, done: false, delegatedTo: [OLD], ownerStatus: { [OLD]: 'in-progress' } },
      { id: '_b2', desc: 'Priya step', date: '', hours: 1, done: false, delegatedTo: ['Priya'] },
      { id: '_b3', desc: 'Priya done step', date: '', hours: 1, done: true, completedAt: day(-2), delegatedTo: ['Priya'] }] }),
    T('_t3', 'Priya open task', { delegatedTo: ['Priya'] }),
    T('_t4', 'Priya finished task', { delegatedTo: ['Priya'], completed: true, completedAt: day(-3) })
  ],
  wt_team: [
    { id: '_d1', name: 'Relay with Pat', owner: OLD, owners: [OLD, 'Me'], activeOwner: OLD, project: 'pa', subCode: 'sc1', due: day(9), status: 'in-progress', est: 3,
      relay: [{ id: '_s0', kind: 'work', who: 'Josh', est: 1, due: day(1) }, { id: '_s1', kind: 'work', who: OLD, est: 2, due: day(4) }, { id: '_s2', kind: 'review', who: 'Me', est: 1, due: day(8) }],
      relayStage: 1, relayLog: [{ from: 'Josh', at: day(-1), action: 'pass', hours: 1 }] },
    { id: '_d2', name: 'Shared deliverable', owner: 'Josh', owners: ['Josh', OLD], activeOwner: OLD, project: 'pa', subCode: 'sc1', due: day(6), status: 'in-progress', est: 2,
      ownerStatus: { [OLD]: 'complete' }, ownerStatusAt: { [OLD]: day(-1) }, handoffLog: [{ from: 'Me', to: OLD, at: day(-2) }] },
    { id: '_d3', name: 'Done relay', owner: 'Priya', owners: ['Priya'], project: 'pa', subCode: 'sc1', due: day(-5), status: 'complete', est: 1,
      relay: [{ id: '_s9', kind: 'work', who: 'Priya', est: 1, due: day(-6) }], relayStage: 1, relayLog: [{ from: 'Priya', at: day(-6), action: 'pass', hours: 1 }] }
  ],
  wt_person_allocs: { [`${OLD}|pa|sc1|${YM}`]: 10, [`Josh|pa|sc1|${YM}`]: 5 },
  wt_person_colors: { [OLD]: '#ff0000' },
  wt_person_capacity: { [OLD]: 30 },
  wt_team_board_person: JSON.stringify(OLD),
  wt_completed: [], wt_bigprojs: []
};

(async () => {
  const { browser, page } = await launch(SEED);
  await page.evaluate(() => { window.__confirms = []; window.__answer = true; window.confirm = m => { window.__confirms.push(m); return window.__answer; }; });

  // ── 1. Rename through the real input (apostrophe + pipe in both names) ──
  await page.evaluate(() => openManagePersonsModal());
  await page.waitForTimeout(150);
  let inp = await page.$('#pmr-person-0 input.proj-meta-input');
  await inp.fill(NEW);
  await inp.evaluate(e => e.blur());
  await page.waitForTimeout(200);
  let r = await page.evaluate(([OLD, NEW, YM]) => {
    const raw = k => localStorage.getItem(k) || '';
    const keys = ['wt_persons', 'wt_tasks', 'wt_team', 'wt_person_allocs', 'wt_person_colors', 'wt_person_capacity', 'wt_team_board_person', 'wt_bigprojs'];
    const oldQ = JSON.stringify(OLD);
    const stale = keys.filter(k => raw(k).includes(oldQ));
    const allocs = JSON.parse(raw('wt_person_allocs'));
    const parsedAllocs = Object.keys(allocs).filter(k => k.startsWith(OLD + '|'));
    const tk = JSON.parse(raw('wt_tasks')), tm = JSON.parse(raw('wt_team'));
    const t1 = tk.find(t => t.id === '_t1'), t2 = tk.find(t => t.id === '_t2'), d1 = tm.find(d => d.id === '_d1'), d2 = tm.find(d => d.id === '_d2');
    return {
      stale, parsedAllocs,
      persons: JSON.parse(raw('wt_persons')),
      alloc: allocs[`${NEW}|pa|sc1|${YM}`], allocCount: Object.keys(allocs).length,
      t1: t1.delegatedTo, t1s: Object.keys(t1.ownerStatus), t1a: Object.keys(t1.ownerStatusAt),
      t2: t2.delegatedTo, b1: t2.blocks[0].delegatedTo, b1s: Object.keys(t2.blocks[0].ownerStatus),
      d1: [d1.owner, d1.owners, d1.activeOwner, d1.relay[1].who],
      d2: [d2.owners, d2.activeOwner, Object.keys(d2.ownerStatus), Object.keys(d2.ownerStatusAt), d2.handoffLog[0].to],
      color: JSON.parse(raw('wt_person_colors'))[NEW], cap: JSON.parse(raw('wt_person_capacity'))[NEW],
      boardPerson: JSON.parse(raw('wt_team_board_person')), capFn: personWeeklyCap(NEW)
    };
  }, [OLD, NEW, YM]);
  step('rename rewrites every store: no stored value still names the old person', r.stale.length === 0, r.stale);
  step('roster, task + step delegatedTo and per-person status maps carry the new name',
    JSON.stringify(r.persons) === JSON.stringify([NEW, 'Josh', 'Priya']) && r.t1[0] === NEW && r.t1s[0] === NEW && r.t1a[0] === NEW
    && r.t2.includes(NEW) && r.t2.includes('Me') && r.b1[0] === NEW && r.b1s[0] === NEW, r);
  step('deliverable owner / owners / activeOwner / relay stage / status maps / hand-off log carry the new name',
    r.d1[0] === NEW && r.d1[1].includes(NEW) && r.d1[2] === NEW && r.d1[3] === NEW
    && r.d2[0].includes(NEW) && r.d2[1] === NEW && r.d2[2][0] === NEW && r.d2[3][0] === NEW && r.d2[4] === NEW, r);
  step('person allocation key re-keyed (parsed from the end — the name holds a "|"), colour, weekly capacity and selected board person follow',
    r.alloc === 10 && r.allocCount === 2 && r.color === '#ff0000' && r.cap === 30 && r.capFn === 30 && r.boardPerson === NEW, r);

  // relayLog: rename Josh → Joshua (Josh is in a relayLog entry and a relay stage)
  r = await page.evaluate(() => {
    updatePersonName(1, 'Joshua');
    const tm = JSON.parse(localStorage.getItem('wt_team'));
    const d1 = tm.find(d => d.id === '_d1'), d2 = tm.find(d => d.id === '_d2');
    return { log: d1.relayLog[0].from, stage: d1.relay[0].who, d2: [d2.owner, d2.owners], allocs: Object.keys(JSON.parse(localStorage.getItem('wt_person_allocs'))), stale: ['wt_tasks', 'wt_team', 'wt_person_allocs', 'wt_persons'].filter(k => localStorage.getItem(k).includes('"Josh"')) };
  });
  step('relayLog history and relay stages follow a rename too (and the other person\'s keys are untouched)',
    r.log === 'Joshua' && r.stage === 'Joshua' && r.d2[0] === 'Joshua' && r.d2[1][0] === 'Joshua' && r.stale.length === 0
    && r.allocs.some(k => k.startsWith('Joshua|')) && r.allocs.some(k => k.startsWith("O'Brien|Patricia|")), r);

  // ── 2. Refusals ──
  r = await page.evaluate(() => {
    const before = JSON.stringify(PERSONS);
    const tries = ['priya', 'PRIYA ', 'Me', 'kme', '   '].map(n => { updatePersonName(1, n); return JSON.stringify(PERSONS) === before; });
    renderPersonMetaList();
    const shown = document.querySelector('#pmr-person-1 input.proj-meta-input').value;
    return { tries, persons: PERSONS.slice(), shown, toast: document.getElementById('syncToastMsg').textContent };
  });
  step('rename to a duplicate (any case), Me, KME or nothing is refused and the roster is unchanged',
    r.tries.every(Boolean) && r.persons[1] === 'Joshua' && r.shown === 'Joshua', r);
  r = await page.evaluate(() => {
    const inp = document.querySelector('#pmr-person-1 input.proj-meta-input');
    inp.value = 'Priya'; inp.dispatchEvent(new Event('blur'));
    return { shown: document.querySelector('#pmr-person-1 input.proj-meta-input').value, toast: document.getElementById('syncToastMsg').textContent };
  });
  step('a refused rename puts the old name back in the box and says why', r.shown === 'Joshua' && /already/i.test(r.toast), r);

  // ── 3. Delete person: blocked while holding open work ──
  r = await page.evaluate(() => {
    window.__confirms = [];
    deletePerson(PERSONS.indexOf("O'Brien|Patricia"));
    const a = { persons: PERSONS.slice(), toast: document.getElementById('syncToastMsg').textContent, confirms: window.__confirms.length };
    deletePerson(PERSONS.indexOf('Joshua'));
    a.persons2 = PERSONS.slice(); a.toast2 = document.getElementById('syncToastMsg').textContent;
    return a;
  });
  step('a person holding an open relay stage / owning an open deliverable cannot be deleted; the message names the items',
    r.persons.length === 3 && r.persons2.length === 3 && /Relay with Pat/.test(r.toast) && /Shared deliverable/.test(r.toast) && r.confirms === 0, r);

  // Delete Priya: owns only a COMPLETED deliverable; has open + done tasks/steps.
  r = await page.evaluate(() => {
    window.__confirms = []; window.__answer = false;
    deletePerson(PERSONS.indexOf('Priya'));
    const cancelled = { persons: PERSONS.slice(), msg: window.__confirms[0] || '' };
    window.__answer = true;
    deletePerson(PERSONS.indexOf('Priya'));
    const tk = JSON.parse(localStorage.getItem('wt_tasks')), tm = JSON.parse(localStorage.getItem('wt_team'));
    const g = id => tk.find(t => t.id === id);
    return { cancelled, persons: JSON.parse(localStorage.getItem('wt_persons')), t3: g('_t3').delegatedTo, t4: g('_t4').delegatedTo,
      b2: g('_t2').blocks[1].delegatedTo, b3: g('_t2').blocks[2].delegatedTo, d3: tm.find(d => d.id === '_d3'),
      undoMsg: document.getElementById('undoToastMsg').textContent, undoShown: document.getElementById('undoToast').style.display !== 'none' };
  });
  step('deleting a person with open assignments warns with counts first (cancel keeps them)',
    r.cancelled.persons.includes('Priya') && /1 open task/.test(r.cancelled.msg) && /1 open step/.test(r.cancelled.msg), r.cancelled);
  step('on confirm they leave open items\' people lists; completed items, done steps and relay history stay as they were',
    !r.persons.includes('Priya') && (!r.t3 || r.t3.length === 0) && (!r.b2 || r.b2.length === 0)
    && r.t4[0] === 'Priya' && r.b3[0] === 'Priya' && r.d3.owners[0] === 'Priya' && r.d3.relayLog[0].from === 'Priya' && r.undoShown && /Priya/.test(r.undoMsg), r);
  r = await page.evaluate(() => {
    document.getElementById('undoToastBtn').click();
    const tk = JSON.parse(localStorage.getItem('wt_tasks'));
    return { persons: JSON.parse(localStorage.getItem('wt_persons')), t3: tk.find(t => t.id === '_t3').delegatedTo, b2: tk.find(t => t.id === '_t2').blocks[1].delegatedTo };
  });
  step('Undo puts the person back AND their open assignments', r.persons.includes('Priya') && r.t3[0] === 'Priya' && r.b2[0] === 'Priya', r);

  // ── 4. Weekly capacity from the people list; Enter adds a person ──
  r = await page.evaluate(() => {
    renderPersonMetaList();
    const capInp = document.querySelector('#pmr-person-0 input[type=number]');
    if (!capInp) return { capInp: false };
    capInp.value = '24'; capInp.dispatchEvent(new Event('change'));
    return { capInp: true, cap: personWeeklyCap(PERSONS[0]), stored: JSON.parse(localStorage.getItem('wt_person_capacity'))[PERSONS[0]] };
  });
  step('each person row has a weekly-capacity box that sets personWeeklyCap (the "who has room" line reads it)', r.capInp && r.cap === 24 && r.stored === 24, r);
  await page.focus('#newPersonName');
  await page.keyboard.type('Dana Lee');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  r = await page.evaluate(() => ({ persons: JSON.parse(localStorage.getItem('wt_persons')), box: document.getElementById('newPersonName').value }));
  step('Enter in the add-person box adds the person', r.persons.includes('Dana Lee') && r.box === '', r);
  await page.evaluate(() => closeManagePersonsModal());

  // ── 5. Team → By Person shows names (KME for Me) ──
  r = await page.evaluate(() => {
    document.querySelector('.tabs [data-tab="team"]').click(); setTeamView('person');
    const heads = [...document.querySelectorAll('.team-person-header')];
    return { n: heads.length, visible: heads.filter(h => h.offsetParent !== null && h.getBoundingClientRect().height > 0).length, names: heads.map(h => h.querySelector('.team-person-name').textContent) };
  });
  step('Team → By Person shows a visible name header for every person, and the owner as KME',
    r.n > 0 && r.visible === r.n && r.names.includes("O'Brien|Patricia") && r.names.includes('KME') && !r.names.includes('Me'), r);

  // ── 6. Settings status while offline ──
  r = await page.evaluate(() => { openSettingsModal(); const t = document.getElementById('settingsSupabaseStatus').textContent; closeSettingsModal(); return { t, user: !!_currentUser }; });
  step('Settings does not say "Connected" while the app is offline', !r.user && !/^Connected$/.test(r.t.trim()) && /not signed in|offline/i.test(r.t), r);
  await browser.close();

  // ── 7. Baton self-heal toast: plain words, only when something changed ──
  const b2 = await chromium.launch({ executablePath: process.env.WT_CHROME, headless: true });
  const pg = await b2.newPage();
  pg.on('pageerror', e => { console.log('  💥 PAGE ERROR:', e.message); });
  const APP = 'file://' + path.resolve(__dirname, '..', '..', '..', '..', 'index.html');
  await pg.addInitScript(s => {
    window.__toasts = [];
    new MutationObserver(() => { const m = document.getElementById('syncToastMsg'); if (m && m.textContent && window.__toasts[window.__toasts.length - 1] !== m.textContent) window.__toasts.push(m.textContent); })
      .observe(document, { subtree: true, childList: true, characterData: true });
    if (sessionStorage.getItem('__seeded')) return; sessionStorage.setItem('__seeded', '1');
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  }, {
    wt_onboarded: '1', wt_active_tab: 'tasks', wt_persons: ['Josh'], wt_completed: [], wt_bigprojs: [],
    wt_projects_meta: { pa: { label: 'Prog A', color: '#4a7', billingCode: 'T-1', subCodes: [{ id: 'sc1', code: '1', label: 'Design' }] } },
    wt_tasks: [],
    wt_team: [{ id: '_r1', name: 'Needs my review', owner: 'Josh', owners: ['Josh', 'Me'], project: 'pa', subCode: 'sc1', due: day(5), status: 'in-review', est: 1,
      relay: [{ id: '_x0', kind: 'work', who: 'Josh', est: 1, due: day(1) }, { id: '_x1', kind: 'review', who: 'Me', est: 1, due: day(4) }], relayStage: 1, relayLog: [] }]
  });
  await pg.goto(APP, { waitUntil: 'domcontentloaded' });
  await pg.waitForTimeout(2200);
  const first = await pg.evaluate(() => ({ toasts: window.__toasts.slice(), mirrors: tasks.filter(t => t._deliverableId === '_r1' && !t.completed).length }));
  // Headless Chromium on file:// sometimes drops a just-written key across
  // reload — carry the healed state over with an init script instead.
  const carried = await pg.evaluate(() => ({ wt_tasks: JSON.stringify(tasks), wt_team: JSON.stringify(teamItems) }));
  await pg.addInitScript(c => { for (const [k, v] of Object.entries(c)) localStorage.setItem(k, v); }, carried);
  await pg.reload({ waitUntil: 'domcontentloaded' });
  await pg.waitForTimeout(2200);
  const second = await pg.evaluate(() => ({ toasts: window.__toasts.slice(), mirrors: tasks.filter(t => t._deliverableId === '_r1' && !t.completed).length }));
  const healMsg = first.toasts.find(t => /My Tasks/.test(t)) || '';
  step('the self-heal toast is plain English (no "Baton sync", no "1 of your … leg") when it restores a missing leg',
    first.mirrors === 1 && healMsg && !/Baton sync/.test(healMsg) && !/1 of your/.test(healMsg), first);
  step('…and does not appear again on the next load, when nothing needed fixing',
    second.mirrors === 1 && !second.toasts.some(t => /My Tasks/.test(t) && /(added|restored|closed|cleared)/i.test(t)), second);
  await done(b2);
})();
