// Meetings on the timeline (Dec 2026). A task with Meeting priority is a
// point in time: it draws as a round bubble on its day (workDate || due) with
// its name — never a bar, even when it has a start/entry date, and never the
// ◆ deadline mark. A repeating meeting shows its next occurrence with ↻ in
// the bubble. A past open meeting turns red. A collapsed program shows
// meetings as mini bubbles. A milestone stays a diamond even if its priority
// is Meeting. Ordinary tasks are unchanged. Read-only like the rest of the
// timeline.
const { launch, step, done } = require('./_lib');

const pad = n => String(n).padStart(2, '0');
const ds = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const isWd = d => d.getDay() !== 0 && d.getDay() !== 6;
function wd(n) { const d = new Date(); d.setHours(0, 0, 0, 0); while (!isWd(d)) d.setDate(d.getDate() + 1); let k = 0; while (k < n) { d.setDate(d.getDate() + 1); if (isWd(d)) k++; } return ds(d); }
const W = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(wd);
const PAST = (() => { const d = new Date(); d.setDate(d.getDate() - 3); return ds(d); })();
const T = (id, name, extra) => Object.assign({ id, name, project: 'pa', subCode: 'sc1', priority: 'med', due: '', est: 1, completed: false, timer: 0, timerStart: null }, extra || {});

(async () => {
  const { browser, page } = await launch({
    wt_active_tab: 'projects',
    wt_proj_view: '"timeline"',
    wt_projects_meta: { pa: { label: 'Prog A', color: '#4a7', billingCode: 'T-1', subCodes: [{ id: 'sc1', code: '1', label: 'Design' }] } },
    wt_tasks: [
      T('_mt', 'Design review <b>x</b>', { priority: 'meeting', due: W[4], createdAt: W[0], est: 1.5 }),      // has an entry date → would have been a bar
      T('_plain', 'Plain task', { due: W[4], createdAt: W[0], est: 3 }),                                      // same dates, ordinary task
      T('_rec', 'Weekly sync', { priority: 'meeting', due: W[1], est: 0.5, recurrence: { type: 'weekly', endDate: null, daysOfWeek: [new Date(W[1] + 'T12:00:00').getDay()] } }),
      T('_old', 'Missed meeting', { priority: 'meeting', due: PAST }),
      T('_wd', 'Moved meeting', { priority: 'meeting', due: W[8], workDate: W[6] }),
      T('_ms', 'Board approval', { priority: 'meeting', milestone: true, due: W[5], est: 0 }),
      T('_und', 'Undated meeting', { priority: 'meeting' })
    ],
    wt_team: [], wt_completed: [], wt_bigprojs: []
  });
  await page.waitForTimeout(300);

  let r = await page.evaluate(() => {
    const before = localStorage.getItem('wt_tasks');
    const row = k => document.querySelector(`.tl-item[data-key="task:${k}"]`);
    const g = k => { const el = row(k); if (!el) return null; const m = el.querySelector('.tl-mtg');
      return { bubble: !!m, left: m ? m.style.left : null, cls: m ? m.className : '', lbl: m ? m.querySelector('.tl-mtg-lbl').textContent : '', glyph: m ? m.querySelector('.tl-mtg-shape').textContent : '',
        round: m ? getComputedStyle(m.querySelector('.tl-mtg-shape')).borderRadius : '', bar: !!el.querySelector('.tl-bar'), dl: !!el.querySelector('.tl-dl'), dlLeft: el.querySelector('.tl-dl') ? el.querySelector('.tl-dl').style.left : null,
        ms: !!el.querySelector('.tl-ms'), undated: !!el.querySelector('.tl-undated'), name: el.querySelector('.tl-name').textContent, imgs: el.querySelectorAll('b').length };
    };
    const next = _nextUpcomingRecurrence(tasks.find(t => t.id === '_rec'));
    return { mt: g('_mt'), plain: g('_plain'), rec: g('_rec'), old: g('_old'), wd: g('_wd'), ms: g('_ms'), und: g('_und'), next, same: before === localStorage.getItem('wt_tasks') };
  });
  step('a meeting draws as a round bubble on its day — no bar and no ◆, even though it has an entry date; an ordinary task with the same dates keeps its bar and ◆',
    r.mt.bubble && !r.mt.bar && !r.mt.dl && r.mt.round === '50%' && r.plain.bar && r.plain.dl && !r.plain.bubble && r.mt.left === r.plain.dlLeft, { mt: r.mt, plain: r.plain });
  step('the bubble carries the name, date and hours as text (escaped), and the row name is marked 📅',
    /Design review <b>x<\/b> · .+ · 1\.5h/.test(r.mt.lbl) && r.mt.imgs === 0 && r.mt.name.startsWith('📅 '), r.mt);
  step('a repeating meeting shows its next occurrence with ↻ in the bubble', r.rec.bubble && r.rec.glyph === '↻' && !r.rec.dl && !!r.next, r.rec);
  step('a past open meeting is red; a meeting with a work date sits on the work date', /overdue/.test(r.old.cls) && !/overdue/.test(r.mt.cls) && r.wd.bubble && r.wd.left !== null, { old: r.old.cls, wd: r.wd.left });
  step('a milestone stays a diamond; an undated meeting keeps its "no date" chip; nothing is written',
    r.ms.ms && !r.ms.bubble && r.und.undated && !r.und.bubble && r.same, { ms: r.ms, und: r.und });

  // The work-date bubble sits where a ▲ work-date mark of an ordinary task on that day would.
  r = await page.evaluate(([d]) => {
    tasks.push({ id: '_p2', name: 'Plain 2', project: 'pa', subCode: 'sc1', priority: 'med', due: d, est: 1, completed: false, timer: 0, timerStart: null });
    renderProjTimeline();
    const a = document.querySelector('.tl-item[data-key="task:_wd"] .tl-mtg').style.left, b = document.querySelector('.tl-item[data-key="task:_p2"] .tl-dl').style.left;
    tasks = tasks.filter(t => t.id !== '_p2');
    return { a, b };
  }, [W[6]]);
  step('…and that is the same x as any other mark on that day', r.a === r.b, r);

  // Collapsed program: meetings are mini bubbles, other rows mini ◆.
  r = await page.evaluate(() => {
    _tlToggleProj('pa');
    const head = document.querySelector('#panel-projects .tl-prog, #panel-projects .tl-row.tl-proj, #panel-projects [data-proj="pa"]') || document.getElementById('panel-projects');
    const out = { minis: head.querySelectorAll('.tl-mtg.mini').length, diamonds: head.querySelectorAll('.tl-dl.mini').length, items: document.querySelectorAll('.tl-item').length };
    _tlToggleProj('pa');
    return out;
  });
  step('a collapsed program shows its dated open meetings as mini bubbles (4) and its other work as ◆ (1)', r.minis === 4 && r.diamonds === 1 && r.items === 0, r);

  await done(browser);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });
