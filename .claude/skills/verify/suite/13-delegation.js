// Delegation (Assign-to) invariants: tagging a task to someone else moves it
// off My Tasks (it renders on Team Deliverables); co-assigning with Me keeps
// it on My Tasks BY DESIGN; the assign dropdown never leaks one task's target
// or checked state into the next task's dropdown; the Projects-tab row
// updates live.
const { launch, step, done } = require('./_lib');

(async () => {
  const { browser, page } = await launch({
    wt_active_tab: 'projects',
    wt_proj_view: '"list"',   // asserts on the ☰ List ledger rows (Boards is the default view)
    wt_persons: ['Jordan K'],
    wt_projects_meta: { overhead: { label: 'Overhead', color: '#4a7', billingCode: 'T-0', subCodes: [], tags: [] } },
    wt_tasks: [
      { id: '_t1', name: 'TaskAlpha', project: 'overhead', subCode: '', priority: 'med', due: '2027-01-20', est: 2, timer: 0, timerStart: null, completed: false },
      // The former work item — a plain task with a step since sessions retired (Dec 2026).
      { id: '_t2', name: 'Rollout: TaskGamma', project: 'overhead', subCode: '', priority: 'med', due: '2027-01-22', est: 3, timer: 0, timerStart: null, completed: false,
        blocks: [{ id: '_k1', desc: 'Outline', date: '', hours: 1, done: false }] }
    ],
    wt_bigprojs: []
  });
  // Weeks beyond next week park as one-line stubs on My Tasks: peek them all
  // open the way a user would, so "on My Tasks" means reachable there.
  await page.evaluate(() => {
    window.peekAllWeeks = () => { let s, n = 0; while ((s = document.querySelector('#taskList .week-stub:not(.open)')) && n++ < 50) s.click(); };
  });
  // 1. Assign the task to a teammate via the Projects-tab ↗ flow.
  let r = await page.evaluate(() => {
    showTaskAssignDropdown({ stopPropagation() {}, currentTarget: document.body }, '_t1');
    toggleTaskPersonAssignment('Jordan K');
    const tagSpan = document.getElementById('task-tags-_t1');
    peekAllWeeks();
    return {
      del: JSON.stringify(tasks.find(t => t.id === '_t1').delegatedTo),
      rowTagLive: !!tagSpan && tagSpan.innerHTML.includes('Jordan'),
      inMyTasks: document.getElementById('panel-tasks').innerHTML.includes('TaskAlpha'),
      onTeam: (renderTeam(), document.getElementById('panel-team').innerHTML.includes('TaskAlpha')),
      planned: plannedItems('2027-01-01', '2027-01-31').some(p => p.name === 'TaskAlpha')
    };
  });
  step('task → teammate: delegatedTo set', r.del === '["Jordan K"]', r.del);
  step('Projects row pill updates live (no re-render needed)', r.rowTagLive, r.rowTagLive);
  step('task leaves My Tasks', !r.inMyTasks, r.inMyTasks);
  step('task appears on Team Deliverables', r.onTeam, r.onTeam);
  step('task leaves Capacity (plannedItems)', !r.planned, r.planned);

  // 2. Dropdown hygiene: opening ANOTHER task's dropdown right after must
  //    target that task and show its own (empty) checks — a stale
  //    _assignTaskId used to retarget the old item.
  r = await page.evaluate(() => {
    showTaskAssignDropdown({ stopPropagation() {}, currentTarget: document.body }, '_t2');
    const items = [...document.querySelectorAll('#assignDropdown .assign-dd-item')];
    const checks = items.map(e => e.querySelector('.assign-dd-check').textContent.trim());
    const targetsT2 = _assignTaskId === '_t2' && items.length === 2 && items.every(e => (e.getAttribute('onclick') || '').startsWith('toggleTaskPersonAssignment('));
    toggleTaskPersonAssignment('Jordan K');
    const tagSpan = document.getElementById('task-tags-_t2');
    return {
      targetsT2, noStaleChecks: checks.every(c => c === ''),
      t2Del: JSON.stringify(tasks.find(t => t.id === '_t2').delegatedTo),
      t1DelUntouched: JSON.stringify(tasks.find(t => t.id === '_t1').delegatedTo),
      rowTagLive: !!tagSpan && tagSpan.innerHTML.includes('Jordan')
    };
  });
  step('second task\'s dropdown targets that task with its own (empty) checks, not the stale one', r.targetsT2 && r.noStaleChecks, r);
  step('second task gets the assignment; earlier task assignment untouched; its row pill updates live',
    r.t2Del === '["Jordan K"]' && r.t1DelUntouched === '["Jordan K"]' && r.rowTagLive, r);

  // 3. Co-assigning Me keeps the task on My Tasks — deliberate design.
  r = await page.evaluate(() => {
    showTaskAssignDropdown({ stopPropagation() {}, currentTarget: document.body }, '_t1');
    toggleTaskPersonAssignment('Me');
    peekAllWeeks();
    return {
      del: JSON.stringify(tasks.find(t => t.id === '_t1').delegatedTo),
      inMyTasks: document.getElementById('panel-tasks').innerHTML.includes('TaskAlpha'),
      planned: plannedItems('2027-01-01', '2027-01-31').some(p => p.name === 'TaskAlpha')
    };
  });
  step('Me + teammate = co-assigned: stays on My Tasks and in Capacity',
    r.del === '["Jordan K","Me"]' && r.inMyTasks && r.planned, r);

  // 4. Toggling the person off returns the task fully to Me.
  r = await page.evaluate(() => {
    toggleTaskPersonAssignment('Me');
    toggleTaskPersonAssignment('Jordan K');
    peekAllWeeks();
    return {
      del: JSON.stringify(tasks.find(t => t.id === '_t1').delegatedTo || null),
      inMyTasks: document.getElementById('panel-tasks').innerHTML.includes('TaskAlpha')
    };
  });
  step('clearing the assignment brings the task back to My Tasks', r.del === 'null' && r.inMyTasks, r);

  await done(browser);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });
