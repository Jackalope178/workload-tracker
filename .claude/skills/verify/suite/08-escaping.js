// Security invariant #1: user data is stored raw and escaped at render.
// Seed hostile strings into every major store and assert none of them
// executes or injects an element on any tab.
const { launch, step, done } = require('./_lib');

const XSS = '<img src=x onerror="window.__xss=1">';
const NAME = `Evil ${XSS} & "quotes" 'apostrophes'`;

(async () => {
  // Steps dated in the app's current month so they render on Capacity / Timesheet.
  const [ey, em, ed] = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' }).split('-');
  const dayStr = `${ey}-${em}-${ed}`;
  const { browser, page } = await launch({
    wt_persons: [`Jord"an' K ${XSS}`],
    wt_projects_meta: {
      evil_proj: { label: `Lab${XSS}el`, color: '#4a7', billingCode: `B"C${XSS}`, subCodes: [{ id: 'sc1', code: `c"1`, label: `Sub${XSS}` }], tags: [`tag${XSS}`] }
    },
    wt_tasks: [
      { id: '_t1', name: NAME, project: 'evil_proj', subCode: 'sc1', priority: 'med', due: '2026-07-10',
        est: 1, waiting: `wait${XSS}`, notes: `note${XSS}`, completed: false, timer: 0, timerStart: null,
        delegatedTo: [`Jord"an' K ${XSS}`] },
      // What a migrated work item looks like now (sessions retired Dec 2026):
      // "<project name>: <desc>" with hostile steps — one dated with hours, one bare.
      { id: '_t2', name: `BP${XSS}: ${NAME}`, project: 'evil_proj', subCode: 'sc1', priority: 'med', due: dayStr,
        est: 2, notes: `⏳ w${XSS}`, completed: false, timer: 0, timerStart: null,
        blocks: [
          { id: '_k1', desc: `step${XSS}`, date: dayStr, hours: 1, done: false },
          { id: '_k2', desc: `bare${XSS}`, date: '', hours: 0, done: false }
        ] }
    ],
    wt_team: [
      { id: '_d1', name: NAME, owner: `Jord"an' K ${XSS}`, owners: [`Jord"an' K ${XSS}`], project: 'evil_proj',
        subCode: 'sc1', due: '2026-07-12', status: 'in-progress', priority: 'med', est: 1, waiting: `wait${XSS}`, notes: '' }
    ],
    wt_bigprojs: [],
    wt_completed: [
      { id: '_c1', name: NAME, project: 'evil_proj', subCode: 'sc1', dateCompleted: '2026-07-06', estHours: 1, actualHours: 1, category: '' }
    ]
  });

  // Open the task's inline steps checklist on My Tasks (session-only toggle) and
  // expand this month on Capacity so the step rows actually render.
  await page.evaluate(ym => {
    _stepsOpen.add('_t2');
    _capYear = parseInt(ym.slice(0, 4), 10);
    _capExpandedMonths.add(ym);
    _capExpandedProjects.add(ym + '|evil_proj');
  }, `${ey}-${em}`);

  const tabs = ['tasks', 'projects', 'team', 'timesheet', 'capacity', 'allocations'];
  for (const t of tabs) {
    const r = await page.evaluate(tab => {
      _switchTab(document.querySelector(`.tab[data-tab="${tab}"]`));
      if (tab === 'projects' && typeof selectProjCode === 'function') selectProjCode('evil_proj');
      return { fired: !!window.__xss, injected: document.querySelectorAll('img[src="x"]').length };
    }, t);
    step(`tab "${t}": hostile strings render inert (no onerror fired, no injected element)`,
      !r.fired && r.injected === 0, r);
  }

  // Step descriptions and the "<project>: <desc>" task name reach real sinks:
  // the My Tasks checklist, ☰ List child rows, ▬ Timeline step rows and the
  // Capacity drill-down. Each must show the payload as TEXT, never an element.
  const rs = await page.evaluate(() => {
    const out = {};
    const probe = (label, root) => {
      const txt = (root && root.textContent) || '';
      out[label] = { stepText: txt.includes('step<img'), injected: document.querySelectorAll('img[src="x"]').length, fired: !!window.__xss };
    };
    _switchTab(document.querySelector('.tab[data-tab="tasks"]'));
    renderTasks();
    probe('tasks', document.getElementById('panel-tasks'));
    out.tasks.bareText = document.getElementById('panel-tasks').textContent.includes('bare<img');
    out.tasks.nameText = document.getElementById('panel-tasks').textContent.includes('BP<img');
    _switchTab(document.querySelector('.tab[data-tab="projects"]'));
    selectProjCode('evil_proj');
    _setProjView('list');
    probe('list', document.getElementById('projCodeContent'));
    _setProjView('timeline');
    probe('timeline', document.getElementById('panel-projects'));
    _switchTab(document.querySelector('.tab[data-tab="capacity"]'));
    renderCapacity();
    probe('capacity', document.getElementById('panel-capacity'));
    return out;
  });
  for (const [k, v] of Object.entries(rs)) {
    step(`step desc renders as inert text on ${k}`, v.stepText && v.injected === 0 && !v.fired, v);
  }
  step('bare step + "<project>: <desc>" task name render as inert text on My Tasks', rs.tasks.bareText && rs.tasks.nameText, rs.tasks);

  // Board view with the hostile person's board — hits card owner pills + handlers
  const rb = await page.evaluate(() => {
    _switchTab(document.querySelector('.tab[data-tab="team"]'));
    setTeamView('board');
    return { fired: !!window.__xss, injected: document.querySelectorAll('img[src="x"]').length };
  });
  step('team board view renders hostile owners inert', !rb.fired && rb.injected === 0, rb);

  await done(browser);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });
