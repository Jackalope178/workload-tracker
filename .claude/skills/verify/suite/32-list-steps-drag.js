// ☰ List: a task HOLDS its steps, and drag-and-drop moves what you dropped
// (Dec 2026). Invariants: every open step renders directly under its own task,
// in the order the steps are written — never sorted on its own date, even
// when the task has no date and the step does; no group header is wedged
// between a task and its steps; a step row is draggable and reorders WITHIN
// its task (dropped on a sibling it takes that place, dropped on its own
// task's row it goes first), never into another task or sub-code; dragging a
// task moves it from where it is ON SCREEN (the old reorder worked in raw
// array order and re-shuffled the whole section) and its steps travel with
// it; a task dropped on a step lands at that step's task; the 30-day view
// keeps a far-off task while one of its open steps is inside the window; a
// step dropped on a Capacity day takes that date.
const { launch, step, done } = require('./_lib');

const pad = n => String(n).padStart(2, '0');
const ds = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const isWd = d => d.getDay() !== 0 && d.getDay() !== 6;
function wd(n) { const d = new Date(); d.setHours(0, 0, 0, 0); while (!isWd(d)) d.setDate(d.getDate() + 1); let k = 0; while (k < n) { d.setDate(d.getDate() + 1); if (isWd(d)) k++; } return ds(d); }
const W = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(wd);
const FAR = (() => { const d = new Date(); d.setDate(d.getDate() + 70); return ds(d); })();
const T = (id, name, due, extra) => Object.assign({ id, name, project: 'pa', subCode: 'sc1', priority: 'med', due, est: 4, completed: false, timer: 0, timerStart: null }, extra || {});

(async () => {
  const { browser, page } = await launch({
    wt_active_tab: 'projects',
    wt_proj_view: '"list"',
    wt_persons: ['Josh'],
    wt_projects_meta: { pa: { label: 'Prog A', color: '#4a7', billingCode: 'T-1', subCodes: [{ id: 'sc1', code: '1', label: 'Design' }, { id: 'sc2', code: '2', label: 'Build' }] } },
    // Array order (A, B, C, E, F) is deliberately NOT the on-screen (date) order.
    wt_tasks: [
      T('_A', 'Task A', W[5], { blocks: [
        { id: '_a1', desc: 'A one', date: W[9], hours: 1, done: false },      // dated AFTER the task's own due
        { id: '_a2', desc: 'A two', date: '', hours: 1, done: false },
        { id: '_a3', desc: 'A three', date: W[1], hours: 1, done: false },    // dated BEFORE every other row
        { id: '_a4', desc: 'A done', date: W[0], hours: 0, done: true } ] }),
      T('_B', 'Task B', '', { blocks: [{ id: '_b1', desc: 'B one', date: W[0], hours: 1, done: false }] }),   // no date, but its step is dated today
      T('_C', 'Task C', W[2]),
      T('_E', 'Task E far', FAR, { blocks: [{ id: '_e1', desc: 'E near step', date: W[3], hours: 1, done: false }] }),
      T('_F', 'Task F far', FAR)
    ],
    wt_team: [{ id: '_D', name: 'Deliverable D', owner: 'Josh', owners: ['Josh'], project: 'pa', subCode: 'sc1', due: W[3], status: 'in-progress', est: 2 }],
    wt_completed: [], wt_bigprojs: []
  });

  const order = () => page.evaluate(() => [...document.querySelectorAll('#projCodeContent .proj-item-row')]
    .map(r => r.dataset.reorderId || (r.textContent.includes('Deliverable D') ? '_D' : '?')));
  await page.evaluate(() => { selectedProjCode = 'pa'; _projHorizon = 'all'; _setProjView('list'); });
  await page.waitForTimeout(300);

  // 1. Grouping.
  let o = await order();
  let r = await page.evaluate(() => ({ labels: [...document.querySelectorAll('#projCodeContent .proj-group-label')].map(x => x.textContent.trim()),
    stepDrag: [...document.querySelectorAll('#projCodeContent .proj-step-row')].every(x => x.getAttribute('draggable') === 'true' && x.dataset.reorderType === 'block'),
    nStep: document.querySelectorAll('#projCodeContent .proj-step-row').length }));
  step('each task holds its open steps directly beneath it, in written order — not by the step\'s own date (a dateless task keeps its dated step)',
    JSON.stringify(o) === JSON.stringify(['_C', '_D', '_A', '_a1', '_a2', '_a3', '_E', '_e1', '_F', '_B', '_b1']), o);
  step('no group header between a task and its steps; every step row is draggable', r.labels.length === 0 && r.stepDrag && r.nStep === 5, r);

  // 2. A step shifts within its task — through a real drag.
  await page.dragAndDrop('#projCodeContent [data-reorder-id="_a3"]', '#projCodeContent [data-reorder-id="_a1"]');
  await page.waitForTimeout(300);
  o = await order();
  r = await page.evaluate(() => ({ mem: tasks.find(t => t.id === '_A').blocks.map(b => b.id), stored: JSON.parse(localStorage.getItem('wt_tasks')).find(t => t.id === '_A').blocks.map(b => b.id) }));
  step('dragging a step onto a sibling moves it to that place (saved), and the rows follow',
    JSON.stringify(r.mem) === JSON.stringify(['_a3', '_a1', '_a2', '_a4']) && JSON.stringify(r.stored) === JSON.stringify(r.mem)
    && JSON.stringify(o.slice(2, 6)) === JSON.stringify(['_A', '_a3', '_a1', '_a2']), { blocks: r.mem, rows: o });

  // 3. Steps never leave their task.
  r = await page.evaluate(() => {
    const snap = JSON.stringify(tasks.map(t => [t.id, t.subCode, (t.blocks || []).map(b => b.id)]));
    _dragItemData = { type: 'block', taskId: '_A', id: '_a1', fromSc: 'sc1', fromProj: 'pa' };
    _projDropOnStep('pa', 'sc1', '_B', '_b1');                       // onto another task's step
    const t1 = document.getElementById('syncToastMsg').textContent;
    _dragItemData = { type: 'block', taskId: '_A', id: '_a1', fromSc: 'sc1', fromProj: 'pa' };
    reorderItemInSection('pa', 'sc1', 'task', '_C');                 // onto another task's row
    _dragItemData = { type: 'block', taskId: '_A', id: '_a1', fromSc: 'sc1', fromProj: 'pa' };
    dropItemToSubCode('pa', 'sc2');                                   // onto another sub-code
    const t2 = document.getElementById('syncToastMsg').textContent;
    return { same: snap === JSON.stringify(tasks.map(t => [t.id, t.subCode, (t.blocks || []).map(b => b.id)])), t1, t2 };
  });
  step('a step dropped on another task, another task\'s step, or another sub-code goes nowhere (toast explains)',
    r.same && /stay inside their own task/.test(r.t1) && /moves with its task/.test(r.t2), r);
  r = await page.evaluate(() => {
    _dragItemData = { type: 'block', taskId: '_A', id: '_a2', fromSc: 'sc1', fromProj: 'pa' };
    reorderItemInSection('pa', 'sc1', 'task', '_A');                 // onto its OWN task's row → first
    return tasks.find(t => t.id === '_A').blocks.map(b => b.id);
  });
  step('a step dropped on its own task\'s row becomes the first step', JSON.stringify(r) === JSON.stringify(['_a2', '_a3', '_a1', '_a4']), r);

  // 4. Dragging a task moves it from where it is on screen, with its steps — through a real drag.
  await page.dragAndDrop('#projCodeContent [data-reorder-id="_B"]', '#projCodeContent [data-reorder-id="_C"]');
  await page.waitForTimeout(300);
  o = await order();
  step('dragging the last task onto the first puts it there with its step; every other row keeps its on-screen order',
    JSON.stringify(o) === JSON.stringify(['_B', '_b1', '_C', '_D', '_A', '_a2', '_a3', '_a1', '_E', '_e1', '_F']), o);

  // 5. A task dropped on a step lands at that step's task.
  r = await page.evaluate(() => {
    _dragItemData = { type: 'task', id: '_F', fromSc: 'sc1', fromProj: 'pa' };
    _projDropOnStep('pa', 'sc1', '_A', '_a3');
    return true;
  });
  await page.waitForTimeout(200);
  o = await order();
  step('a task dropped on a step row takes the place of that step\'s task (and never splits it from its steps)',
    JSON.stringify(o) === JSON.stringify(['_B', '_b1', '_C', '_D', '_F', '_A', '_a2', '_a3', '_a1', '_E', '_e1']), o);

  // 6. Order survives a reload of state from storage.
  r = await page.evaluate(() => { tasks = JSON.parse(localStorage.getItem('wt_tasks')); teamItems = JSON.parse(localStorage.getItem('wt_team')); renderProjects(); return true; });
  const o2 = await order();
  step('the arrangement is what was saved', JSON.stringify(o2) === JSON.stringify(o), o2);

  // 7. 30-day view: a far-off task stays while one of its open steps is inside the window.
  r = await page.evaluate(() => { _setProjHorizon('30d'); return true; });
  await page.waitForTimeout(200);
  o = await order();
  step('30-day view keeps the far task that has a near step (with the step) and drops the far task that has none',
    o.includes('_E') && o.indexOf('_e1') === o.indexOf('_E') + 1 && !o.includes('_F') && o.includes('_A'), o);
  await page.evaluate(() => _setProjHorizon('all'));

  // 8. A step dropped on a Capacity day takes that date; a done step does not move.
  r = await page.evaluate(([d]) => {
    _dragItemData = { type: 'block', taskId: '_A', id: '_a2', fromSc: 'sc1', fromProj: 'pa' };
    _projCapDropAssign(d);
    _dragItemData = { type: 'block', taskId: '_A', id: '_a4', fromSc: 'sc1', fromProj: 'pa' };
    _projCapDropAssign(d);
    const t = tasks.find(x => x.id === '_A');
    return { a2: t.blocks.find(b => b.id === '_a2').date, a4: t.blocks.find(b => b.id === '_a4').date, due: t.due,
      planned: plannedItems(d, d).filter(p => p.id === '_A__a2').map(p => p.hours) };
  }, [W[7]]);
  step('a step dragged onto a day takes that date (and plans there); the task\'s own due date and a done step are untouched',
    r.a2 === W[7] && r.a4 === W[0] && r.due === W[5] && JSON.stringify(r.planned) === '[1]', r);

  await done(browser);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });
