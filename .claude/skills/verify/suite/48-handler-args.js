// Security invariant #2 (Dec 2026 audit X1, X7, X6-partial): a free-text value
// written into an inline handler is passed as a JSON string literal that is
// then HTML-escaped (jsArg), never with the old hand-rolled quote recipe —
// which `Kim&#39;);alert(1);//` and `Robin\');alert(1);//` both broke out of.
// Every people control is clicked with hostile names; nothing may run, nothing
// may be injected, and each action must still receive the exact name.
// Also: the dead Brain Dump code is gone (and with it the wt_api_key secret),
// the settings connection test escapes its error text, and the page sends no
// Referer.
const fs = require('fs');
const path = require('path');
const { launch, step, done } = require('./_lib');

const NAMES = [
  'Kim&#39;);alert(1);//',
  "Robin\\');alert(1);//",
  `Q"uo'te`,
  'Back\\slash\\\'',
  'Tick`${alert(1)}`',
  '</script><img src=x onerror=alert(1)>',
  'Line\nBreak',
  'Ends with backslash\\'
];

(async () => {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const { browser, page } = await launch({
    wt_persons: NAMES,
    wt_api_key: '"sk-ant-leftover"',
    wt_projects_meta: {
      hp: { label: 'Hostile Proj', color: '#4a7', billingCode: 'H-1', subCodes: [{ id: 'sc1', code: '1', label: 'One' }], tags: [NAMES[0], NAMES[1], NAMES[3]] }
    },
    wt_tasks: [
      { id: '_t1', name: 'Assign me', project: 'hp', subCode: 'sc1', priority: 'med', due: today, est: 1, notes: '', completed: false, timer: 0, timerStart: null },
      { id: '_t2', name: 'Has a step', project: 'hp', subCode: 'sc1', priority: 'med', due: today, est: 2, notes: '', completed: false, timer: 0, timerStart: null,
        blocks: [{ id: '_b1', desc: 'step one', date: '', hours: 0, done: false }] }
    ],
    wt_team: NAMES.map((n, i) => ({ id: '_d' + i, name: 'Deliv ' + i, owner: n, owners: [n, NAMES[(i + 1) % NAMES.length]], project: 'hp', subCode: 'sc1',
      due: today, status: 'in-progress', priority: 'med', est: 1, waiting: '', notes: '' }))
  });
  let alerts = 0;
  page.on('dialog', d => { if (d.type() === 'alert') alerts++; });

  // Compile every inline handler on the page that mentions a hostile name: it
  // must parse as JS (a breakout leaves a syntax error or extra statements).
  const sweep = async label => {
    const r = await page.evaluate(names => {
      const marks = ['Kim', 'Robin', 'Q"uo', 'Back\\', 'Tick', 'onerror', 'Line', 'Ends with'];
      let checked = 0; const bad = [];
      document.querySelectorAll('*').forEach(el => {
        for (const a of el.getAttributeNames()) {
          if (!a.startsWith('on')) continue;
          const code = el.getAttribute(a);
          if (!marks.some(m => code.includes(m))) continue;
          checked++;
          try { new Function('event', code); } catch (e) { bad.push(code.slice(0, 120)); }
          if (/alert\(1\)/.test(code.replace(/"(?:[^"\\]|\\.)*"/g, '""'))) bad.push('alert outside a string: ' + code.slice(0, 120));
        }
      });
      return { checked, bad, injected: document.querySelectorAll('img[src="x"]').length };
    }, NAMES);
    step(`${label}: every inline handler carrying a hostile name parses, with the name inside a string`, r.bad.length === 0 && r.injected === 0, r);
    return r.checked;
  };
  const clickAll = async (selector, label) => {
    const n = await page.evaluate(sel => {
      const els = [...document.querySelectorAll(sel)];
      els.forEach(el => { if (el.isConnected) el.click(); });
      return els.length;
    }, selector);
    return n;
  };

  // ── My Tasks: task assign dropdown ──
  await page.evaluate(() => _switchTab(document.querySelector('.tab[data-tab="tasks"]')));
  await page.evaluate(() => {
    const btn = document.body;
    showTaskAssignDropdown({ currentTarget: btn, target: btn, stopPropagation() {} }, '_t1');
  });
  await sweep('Assign dropdown (task)');
  // Click each name once, re-opening the dropdown each time (a toggle re-renders it).
  for (let i = 0; i < NAMES.length; i++) {
    await page.evaluate(i => {
      showTaskAssignDropdown({ currentTarget: document.body, target: document.body, stopPropagation() {} }, '_t1');
      const items = [...document.querySelectorAll('#assignDropdown .assign-dd-item')];
      items[i + 1].click();   // item 0 is 📌 Me
    }, i);
  }
  const t1 = await page.evaluate(() => (tasks.find(t => t.id === '_t1') || {}).delegatedTo || []);
  step('task assign: every hostile name lands on the task exactly as typed',
    NAMES.every(n => t1.includes(n)) && t1.length === NAMES.length, t1);
  await page.evaluate(() => closeAssignDropdown());

  // ── Step people picker ──
  await page.evaluate(() => {
    showStepAssignDropdown({ currentTarget: document.body, target: document.body, stopPropagation() {} }, '_t2', '_b1');
  });
  await sweep('Step people picker');
  await page.evaluate(() => {
    for (let i = 1; i <= 3; i++) {
      const items = [...document.querySelectorAll('#assignDropdown .assign-dd-item')];
      items[i].click();
    }
  });
  const stepWho = await page.evaluate(() => (tasks.find(t => t.id === '_t2').blocks[0].delegatedTo) || []);
  step('step people: hostile names land on the step exactly as typed',
    JSON.stringify(stepWho) === JSON.stringify(NAMES.slice(0, 3)), stepWho);
  await page.evaluate(() => closeAssignDropdown());

  // ── Team tab: list, by person, and every person's board ──
  await page.evaluate(() => { _switchTab(document.querySelector('.tab[data-tab="team"]')); setTeamView('person'); });
  await sweep('Team → By Person');
  const collapsed = await page.evaluate(() => {
    [...document.querySelectorAll('.team-person-header')].forEach(h => h.click());
    return [..._collapsedTeamPersons];
  });
  step('By Person headers: collapsing uses each exact name', NAMES.every(n => collapsed.includes(n)), collapsed.length);
  await page.evaluate(() => { _collapsedTeamPersons.clear(); renderTeam(); });

  await page.evaluate(() => setTeamView('board'));
  for (let i = 0; i < NAMES.length; i++) {
    await page.evaluate(n => { _setTeamBoardPerson(n); }, NAMES[i]);
    await sweep(`Board of person #${i + 1}`);
    const r = await page.evaluate(n => {
      const out = {};
      const alloc = [...document.querySelectorAll('[onclick*="openPersonAllocModal"]')][0];
      if (alloc) { alloc.click(); out.paPerson = _paPerson; closePersonAllocModal(); }
      const stat = [...document.querySelectorAll('.team-board-card [onclick*="showPersonStatusDropdown"]')][0];
      if (stat) { stat.click(); out.statusMenu = document.getElementById('dropdownMenu').classList.contains('open'); closeDropdown(); }
      const re = [...document.querySelectorAll('[onclick*="showReassignDropdown"]')][0];
      if (re) {
        re.click();
        const items = [...document.querySelectorAll('#dropdownMenu .dropdown-item')].map(e => e.textContent.trim());
        out.reassignExcludesSelf = !items.includes('→ ' + n);
        closeDropdown();
      }
      return out;
    }, NAMES[i]);
    step(`Board of person #${i + 1}: allocation, status and reassign controls receive the exact name`,
      r.paPerson === NAMES[i] && r.statusMenu === true && r.reassignExcludesSelf === true, r);
  }

  // ── Add Deliverable owner pills, task modal assign pills + hand-off picker ──
  await page.evaluate(() => openAddTeamModal());
  await sweep('Add Deliverable owner pills');
  await clickAll('#addTeamModal .delegate-pill:not(.selected)', 'owner pills');   // the open board's person starts pre-selected
  const owners = await page.evaluate(() => {
    const wrap = document.querySelector('#addTeamModal .delegate-pill')?.parentElement;
    return wrap ? getSelectedTeamOwners(wrap.id) : [];
  });
  step('Add Deliverable: every owner pill toggles its exact name', NAMES.every(n => owners.includes(n.trim())), owners.length);
  await page.evaluate(() => closeAddTeamModal());

  await page.evaluate(() => openEditModal('_t2'));
  await sweep('Task modal assign pills');
  await clickAll('#editTaskDelegateWrap .delegate-pill:not(.selected)', 'delegate pills');
  const del = await page.evaluate(() => getSelectedDelegatees('editTaskDelegateWrap'));
  step('Task modal: every assign pill toggles its exact name', NAMES.every(n => del.includes(n.trim())), del.length);
  await page.evaluate(() => {
    // un-tag the step's people so the hand-off is allowed, then open the picker
    _blockDraft.forEach(b => { delete b.delegatedTo; });
    showTaskHandoffDropdown({ currentTarget: document.body, target: document.body, stopPropagation() {} });
  });
  await sweep('Hand-off picker');
  const handed = await page.evaluate(n => {
    const items = [...document.querySelectorAll('#assignDropdown .assign-dd-item')];
    const it = items.find(e => e.textContent.includes('Robin'));
    if (it) it.click();
    const d = teamItems.find(x => x.name === 'Has a step');
    return d ? (d.relay || []).map(s => s.who || s.person || s.assignee) .concat(d.owners || []) : null;
  }, NAMES[1]);
  step('Hand-off picker: the deliverable is created for the exact name', !!handed && handed.includes(NAMES[1]), handed);
  await page.evaluate(() => { try { closeEditModal(); } catch (e) {} });

  // ── Manage Project Codes: tag chips ──
  await page.evaluate(() => openManageProjectsModal());
  await page.evaluate(() => { try { _toggleProjMetaRow && _toggleProjMetaRow('hp'); } catch (e) {} });
  await sweep('Project tag chips');
  const tagsLeft = await page.evaluate(() => {
    [...document.querySelectorAll('[onclick*="removeProjTag"]')].filter(b => b.getAttribute('onclick').includes("'hp'")).forEach(b => b.click());
    return PROJECTS.hp.tags;
  });
  step('Project tags: removing a hostile tag removes exactly that tag', Array.isArray(tagsLeft) && tagsLeft.length === 0, tagsLeft);
  await page.evaluate(() => closeManageProjectsModal());

  step('no alert dialog fired and no element was injected anywhere', alerts === 0 &&
    (await page.evaluate(() => document.querySelectorAll('img[src="x"]').length)) === 0, { alerts });

  // ── No hand-rolled recipe left in the source ──
  const src = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', '..', 'index.html'), 'utf8');
  const recipe = (src.match(/\.replace\(\/'\/g, ?"\\\\'"\)/g) || []).length;
  const htmlInJs = (src.match(/on[a-z]+="[^"]*'\$\{(escHtml|_aipEsc)\(/g) || []).length;
  step('source: no .replace(/\'/g,"\\\\\'") recipe and no HTML-escape inside a quoted handler argument', recipe === 0 && htmlInJs === 0, { recipe, htmlInJs });

  // ── X7: Brain Dump gone, API key gone, error text escaped ──
  const bd = await page.evaluate(() => ({
    modal: !!document.getElementById('brainDumpModal') || !!document.getElementById('reviewModal'),
    fns: ['openBrainDumpModal', 'submitBrainDump', 'confirmImport', 'saveApiKeyFromModal', 'loadApiKey'].filter(f => typeof window[f] === 'function'),
    key: localStorage.getItem('wt_api_key'),
    synced: SYNC_KEYS.includes('wt_api_key')
  }));
  step('Brain Dump code removed; a leftover wt_api_key is deleted and never synced',
    !bd.modal && bd.fns.length === 0 && bd.key === null && !bd.synced, bd);

  const st = await page.evaluate(async () => {
    window.supabase = { createClient: () => ({ auth: { getSession: async () => ({ error: { message: '<img src=x onerror="window.__xss7=1">bad key' } }) } }) };
    openSettingsModal();
    document.getElementById('settingsSupabaseUrl').value = 'https://example.supabase.co';
    document.getElementById('settingsSupabaseKey').value = 'k';
    await saveSupabaseConfigFromSettings();
    const el = document.getElementById('settingsSupabaseStatus');
    const out = { injected: el.querySelectorAll('img').length, text: el.textContent, fired: !!window.__xss7 };
    closeSettingsModal();
    return out;
  });
  step('settings connection test shows the error as text, never as HTML',
    st.injected === 0 && !st.fired && st.text.includes('<img'), st);

  const ref = await page.evaluate(() => document.querySelector('meta[name="referrer"]')?.content);
  step('a referrer policy is set (no-referrer)', ref === 'no-referrer', ref);

  await done(browser);
})();
