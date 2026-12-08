# PM Workload Tracker

A personal project-management cockpit for a PM ("KME") coordinating their own
billable work, a team's deliverables, timesheets, and forward capacity
planning — all in **one HTML file**.

- **GitHub repo:** Jackalope178/workload-tracker — push all changes directly using git push. Develop on main branch unless otherwise specified.
- **Live site:** https://jackalope178.github.io/workload-tracker/ (GitHub Pages deploys from `main` — work on unmerged branches is invisible in the app)
- **Supabase project:** cgxqwgdtgxzegneasocx (user-owned; config baked into the app — the anon/publishable key is public by design, RLS is the boundary)

**If you change only one habit:** navigate by grepping function names (there
are ~520), not by line numbers — they drift. The grep-anchor table below maps
tasks to entry points.

## Setup

No build step, no framework, no tests, no package manager, no dependencies to
install. The `package.json` exists only to satisfy the Claude Code on the web
environment setup script — never add dependencies to it. The environment
setup script (claude.ai/code settings) should be empty or `exit 0`.

**Run the invariant suite before shipping:** `.claude/skills/verify/run.sh`
drives the app in headless Chromium and asserts the documented invariants
(billing/recurrence/capacity math, relay bill-once, hand-off hours-move-once,
board rules, XSS escaping). Add a scenario under
`.claude/skills/verify/suite/` when you add an invariant. There is no other
test suite, linter, or build. For ad-hoc end-to-end checks,
`.claude/skills/verify/SKILL.md` records a working Playwright + Chromium
recipe (seed `wt_*` localStorage, drive the real UI, assert on state) —
including the gotcha that `load()` JSON-parses, so seeded string values must
be JSON-encoded. For pure calculation changes, extracting the touched
functions into a Node harness and simulating them is an effective check (see
`docs/math-audit-2026-07.md` for worked examples).

## The 30-second mental model

Everything is client-side vanilla JS operating on a handful of arrays in
`localStorage` (keys prefixed `wt_`), mirrored to a Supabase key-value table
when signed in. Each UI tab is a `render*()` function that rebuilds its panel
from state. Mutations go through `save(key, data)`, which writes localStorage
and queues the key for the cloud (see Sync architecture).

```
state (localStorage wt_*)  ⇄  Supabase user_data (per-user KV of JSON blobs)
        │
        ▼
render*() rebuilds DOM per tab  ←  user actions mutate state → save() → re-render
```

External code comes from three CDNs: `@supabase/supabase-js@2.110.0` (sync),
`xlsx@0.18.5` (BigTime Excel import, with a fallback CDN retry), and Google
Fonts (Inter, Syne). The two `<script>` tags are **version-pinned with
Subresource Integrity** (`integrity="sha384-…"`) — see Security invariants
before bumping either version.

## File map — where things live in `index.html` (~16,700 lines)

Line numbers drift as the file grows; use them as landmarks and confirm with grep.

| Region | Approx. lines | Contents |
|---|---|---|
| CSS | 7–2,730 | One `<style>` block. **Light-only** (dark retired July 2026): permanent `data-theme="light"`; the dark `:root` variables remain as the base layer the light overrides sit on — don't remove either side. |
| CDN loads | 2,732–2,741 | Supabase, XLSX. |
| HTML body | 2,743–4,080 | Tab bar (`class="tabs"`, ~2,856), six tab panels, all modals. |
| Sync + auth | ~4,082–4,600 | `_supabase` client, login, `SYNC_KEYS` (~4,451), `cloudSave`/`cloudLoad`/`loadFromSupabase`. |
| Core helpers | ~5,139 | `uid()`, `load(key, fallback)`, `save(key, data)`. |
| Date/recurrence/timer helpers | ~5,280–5,760 | Timers, quarter-hour billing, `nextRecurrenceAfter`, pay periods. |
| Tab renderers + logic | ~5,900–end | The bulk of the app; see the tab table below. |

## The six tabs

| Tab | Purpose | Entry function(s) |
|---|---|---|
| **My Tasks** | Personal billable tasks: recurrence, timers, priority, week planner. | `renderTasks()`, `renderWeekPlanner()` |
| **Projects** | Lands on **⌂ Dash** (Sep 2026): one tile per active program, worst first, each saying burn vs plan for the month, my next deadline or the attention reason, and baton holders; quiet programs compress to chips. **▬ Timeline**: rows program → sub-code → item, a bar from start (explicit `start`, else `createdAt`) to the ◆ deadline, relay deliverables as one segment per stage in the assignee's colour, `dependsOn` lead-ins, undated/held rows as chips, the forward-fill load band and a today line in the header. **▦ Boards**: one sticky-note whiteboard per sub-code plus 💭 Loose thoughts — the thinking surface — with a command panel of sub-code tiles carrying the same three signals above the board, a free-arrange view and a ⊞ Sort 2×2 view. **☰ List** is the per-sub-code ledger of every task (with its steps) and deliverable (metadata, bulk moves, close-outs); **+ Add Task** is its one add button. | `renderProjects()`, `renderProjDash()`, `_projSignals()`, `renderProjTimeline()`, `_tlItems()`, `renderProjBoards()`, `renderProjCodeContent()` |
| **Team Deliverables** | Cross-team assignments with multi-stage **relay** hand-offs and per-person boards. | `renderTeam()`, `renderTeamBoard()` |
| **Timesheet** | Logged time per project; pay-period view (backward-looking) and month/year view (forward-looking). Spreadsheet reconciliation via **Import & Audit**. | `renderTimesheet()`, `renderTsCapacityBar()`, `handleTsAuditImport()` |
| **Capacity** | **Rolling 12-month** personal headroom planner (from the current month, crossing the year boundary — Dec 2026: `_capWinOffset` / `_capWindowMonths`; ‹ › move 12 months, never into the past; the summary line totals exactly the months on screen): logged + planned vs capacity, drill-down, scheduler board, move/delegate. Answers "someone needs this by May — do I have time?" All recurrences expand so future load is true. **⏩ Forward fill** (Sep 2026, top card): packs every flexible dated item earliest-deadline-first into coming working days → "placed through <date>", at-risk deadlines, a **What if: N h by date** box, time off + weekly overhead inputs, and 📅 Plan to commit one item. | `renderCapacity()`, `_renderForwardFill()`, `forwardFill()`, `ffWhatIf()`, `_renderCapMonthDetail()`, `_renderCapItemList()`, `capMoveItem()`, `capDelegateItem()` |
| **Allocations** | Budgeted vs actual hours per project/sub-code per month (BigTime import). Past months are hidden by default (`_allocHidePast`, session-only; never in a wholly past year; YTD always counts every month). Distinct from Capacity: Allocations = budget tracking, Capacity = personal headroom. | `renderAllocations()`, `handleAllocImport()` |

Tab switching: `_switchTab(tab)`; active tab persists in `wt_active_tab`.

## Data model

### Primary stores (localStorage, synced via `SYNC_KEYS`)

| Key | Contents |
|---|---|
| `wt_tasks` | Personal tasks: `{ id, name, project, subCode, priority, due, est, category, notes, recurrence, timer, timerStart, completed }`. **`waiting` retired (Sep 2026)** — `_migrateTaskWaitingNotes` folds any legacy value into `notes` at every init (`⏳ `-prefixed), and notes render **inline on the task row** in the old waiting-chip yellow (`task-note-inline`); sessions/subtasks/deliverables keep their own `waiting` field. Quick-captured tasks additionally carry `inbox: true` (awaiting triage in the 📥 Inbox section; cleared by saving the edit modal or setting a date inline). Delegation fields: `delegatedTo[]` (lightweight tag — task stays here but renders on the Team tab and leaves your Capacity) and `_deliverableId` (this task IS a relay-mirror leg of that `wt_team` item). Timeline-only fields (Sep 2026): `createdAt` (entry date, stamped on user-facing create paths — the bar's default start), `start` (explicit bar start) and `dependsOn` (a task id — the bar starts no earlier than that task's `due`); nothing in hours or placement math reads them. `milestone: true` (Dec 2026) marks a date with no hours — est is forced 0, it refuses steps and recurrence, completes at 0h, and draws as its own ◆ shape on the timeline. **Steps** (Dec 2026 — the old "work blocks", same store): `blocks[]` = `{ id, desc, date, hours, done, entryId? }` — the bites that get the task done. A step may be a bare checklist line (no date, no hours) or a dated/houred bite; only a step that is **dated or done** takes its hours out of the parent's remainder (`_childPlannedHours`), so an undated step's hours keep riding the due date. A logged block's `wt_completed` entry carries `_blockRef` (`taskId_blockId`) and the block stores `entryId` — the linkage that lets un-ticking retract the entry (see Math invariant #8). **Step people** (Dec 2026): a step may carry `delegatedTo[]` (same `'Me'` rule as tasks), plus `completedAt` (stamped when a step with people is done — feeds the person meters) and the Team-tab fields `status` / `ownerStatus` / `ownerStatusAt`; see Math invariant #13. The ORDER of `blocks[]` is meaningful — it is the order steps render everywhere and what "waiting on" reads. |
| `wt_team` | Team deliverables: `{ id, name, owner, owners[], project, subCode, due, status, waiting, notes }` + relay fields (`relay[]`, `relayStage`, `activeOwner`, `reviewTaskId`, `relayLog[]`) |
| `wt_bigprojs` | **Retired Dec 2026** — "big projects" (sessions and their subtasks). Normally `[]`: `_migrateBigProjsToTasks` converts anything left into tasks with steps at every init (Math invariant #12) and nothing in the UI creates them any more. The key **stays in `SYNC_KEYS`** so the emptied value reaches other devices. The only thing that can remain is a done session that still has open subtasks (the owner resolves it in ☰ List). The session/subtask code paths still exist for those rows until the dead-code removal (Stage C of `docs/session-retirement-plan-2026-12.md`). |
| `wt_completed` | Archive of completed items — also the **billing ledger** (Timesheet/Allocations actuals read from here). Entry shape: `{ id, name, project, subCode, dateCompleted, estHours, actualHours, category }`. Provenance markers link an entry back to what billed it: `_blockRef` (work block), `_srcRef` (session/subtask), `_tsaRef` (created by a timesheet audit import), and `_relayRef` (`<deliverableId>#<stageId>`) + `_deliverableId` on every relay / baton leg (Dec 2026) — `_blockRef` / `_srcRef` make an entry **locked at source**, the relay pair makes it **code-locked** (see Math invariants #8, #10 and #14) |
| `wt_projects_meta` | Project definitions: `{ label, color, billingCode, subCodes[], tags[] }` |
| `wt_persons` | Team roster |
| `wt_allocations` | Monthly budget allocations, keyed `projKey|scId|YYYY-MM` |
| `wt_person_allocs` | Per-person monthly hour allocations by billing code, keyed `person|projKey|scId|YYYY-MM` (drives the person-board allocation meters; parse keys from the END — names may contain `|`) |
| `wt_boards` | Whiteboards: `{ id, projKey, scId, createdAt }` — one per sub-code plus `scId: ''` (the project's **Loose thoughts** board). Auto-created by `_ensureBoards` the first time a project's boards render; boards of inactive/removed sub-codes stay listed while they hold cards (never hide a thought). **Meeting boards** (Sep 2026) add `meetingTaskId` (a meeting-priority task's id) plus `title`/`date` snapshots: created on first open from the 📅 Meetings list, never listed as sub-code tiles (`_boardsForProject` filters them), and kept reachable under "Past" while they hold cards even after the meeting task is deleted. |
| `wt_time_off` | Time-off ranges `{ id, from, to, label }` — 0h room in the forward fill only (see Math invariant #11). |
| `wt_overhead_weekly` | Hours per week of meetings/admin churn that never become tasks — subtracted (÷5 per day) from forward-fill room only. |
| `wt_person_capacity` | `{ name: hoursPerWeek }` — set from the "h/wk" box in the People dialog (`setPersonWeeklyCapByIdx`), read by `personWeeklyCap` / `_teamRoomWeek`. Synced and in backups since Dec 2026. |
| `wt_board_cards` | Stickies: `{ id, boardId, kind: 'note' \| 'heading' \| 'ref' \| 'meeting', x, y, w, h, color, z, text, urgent, important, createdAt, updatedAt }`. `color` is a palette NAME (`BOARD_COLORS`), never a hex — it is rendered as a CSS class. `urgent`/`important` (`null` = unsorted) drive the ⊞ Sort 2×2 view (`_boardQuadOf`). **`ref` cards** (Sep 2026) carry `ref: { type: 'task' \| 'team' \| 'session' \| 'subtask', id, projId?, sessionId?, label }` and NO text — `_boardRefResolve` looks the item up on every render (due/status/who are never copied); `label` is only the fallback name shown when the item no longer exists. **`meeting` cards** carry `date` and `url` (rendered as a link only when `_boardSafeUrl` accepts an http(s) URL). **Cards carry no hours** — a task created from a card keeps est/dates/code on the task, and the task carries `_boardCard` (the sticky it came from; 💭 chip → `boardRevealCard`). |

Plus ~20 smaller preference/UI keys (`wt_theme`, `wt_ts_capacity`, collapse
states, …). Anything that must survive across devices belongs in `SYNC_KEYS`.
Board view state is device-local like `wt_focus_mode`: `wt_proj_view`
(`dash` | `boards` | `list`, default `dash`), `wt_board_open` (`{projKey:
boardId}`), `wt_board_view` (`{boardId: 'free' | 'grid'}`), `wt_board_panel`
(`tiles` | `chips` — the command panel above a board), `wt_ff_open` (the
forward-fill details toggle), `wt_tl_collapsed` / `wt_tl_show_done` /
`wt_tl_steps` (the timeline's collapsed programs, ✓ Done toggle and ☑ Steps
toggle).

### Conventions
- **IDs:** `uid()` = `'_' + Math.random().toString(36).slice(2, 11)`
- **Statuses:** `need-delegate`, `in-progress`, `ready-review`, `in-review`, `blocked`, `complete`
- **Priorities:** `urgent`, `high`, `med`, `low` (+ `meeting` in My Tasks)
- **Billing codes:** `T-21-010`, `W-24-022` style; sub-codes live under projects
- **Internal composite objects** (used by planners): `_type` (`task` | `session` | `team` — `session`/`subtask` only for un-converted legacy rows, see `wt_bigprojs`) with `_date`, `_src`, `_delegated`, `_taskDelegated`. The Team tab builds composite rows for delegated tasks/sessions/subtasks **and for steps with people** (`_taskDelegated` + `_stepId`, row key `stepdel:<taskId>:<stepId>`) — any field the board/list/chips read (e.g. `notes`, `est`, `priority`) must be copied into those composites in `renderTeam()` or it silently vanishes from the Team tab.
- **The `'Me'` sentinel:** the app owner is stored as `'Me'` everywhere, displayed as **"KME"** on the Team tab
- **Render pattern:** after mutating state, call the owning tab's `render*()`; don't patch DOM incrementally

## The relay / KME flow — read before touching Team, My Tasks mirroring, or billing

The single most interconnected subsystem. A Team deliverable can carry a
**relay**: an ordered list of stages (`kind ∈ work | review | send`), each
with an assignee, estimate, and due date. When the baton reaches a `'Me'`
stage, the app creates a **mirror task** in `wt_tasks` so the owner's leg
shows in My Tasks, counts in Capacity, and bills once (never twice) to
`wt_completed` on pass or checkbox-complete.

The bridge runs both ways: **⇄ Hand off as deliverable** (task and work-item
edit modals) converts a personal item INTO a `wt_team` relay pre-seeded
`Work — <person>` → `Review — Me`, deleting the source so the hours have
exactly one home (see Math invariant #7 and the delegation SOP below).

**Mirror lifecycle rules (July 2026):** every path that completes or deletes
a deliverable closes/removes its Me-leg mirror (status dropdown, person-status
roll-up, edit-modal save, project close-out, `deleteTeamItem`); completing a
NON-relay baton mirror stamps `ownerStatus/ownerStatusAt['Me']` on the
deliverable (and completes it when all owners resolve complete); and
`_auditBatonMirrors()` self-heals any drift at every app init — missing
mirrors for in-flight Me legs are re-created, stale mirrors are closed. A new
complete/delete path for team items MUST call `_closeBatonMirror` (or delete
the mirror) — scenario 14 enforces this.

**Full documentation and design-intent log: `docs/team-relay-and-kme-flow.md`.**
Keep its intent log updated when changing relay behavior.

## ADHD ergonomics (My Tasks) — deliberate design layer, don't strip as "clutter"

- **Quick capture → Inbox:** the box above the toolbar (`quickCaptureAdd`, `N`
  key; `Shift+N` opens the full form) creates bare `inbox: true` tasks; the 📥
  Inbox section holds them for later triage. Capture must stay one-field,
  zero-decision; inbox tasks carry no date/estimate so they can't pollute
  Capacity or day-fit math before triage — and **no project** (Dec 2026: they
  used to be pre-filed under the overhead code and could bill there
  unnoticed). The project decision is forced at exactly one moment: logging
  hours against a task with no project is refused (`_compNeedsProject`);
  closing it at 0h is always allowed.
- **Completion celebration:** `_celebrateWin` (confetti + win toast +
  wins/streak chip via `_updateWinsChip`) fires from every `confirmComplete`
  path. Completing work must never be visually silent.
- **Focus mode:** `_focusMode` (`wt_focus_mode`, 🎯 toolbar button) shows
  Overdue + Today in full, urgent first. Everything else renders as dimmed
  one-line **parked stubs** with live counts (`_focusStubs`), click-to-peek via
  `_focusPeek`/`_focusPeekToggle` — **never fully hidden** (hiding sections
  outright caused real object-permanence panic; keep the whole map on screen).
  `_startNextQueue`/`_focusStartNext` power the "▶ Start next" chip in the
  Today header (starts the timer on the most urgent item — kills task-picking
  paralysis). `wt_focus_mode` is deliberately **not** in `SYNC_KEYS` — it's a
  device-local view mode (like `wt_task_view`), so one machine's focus state
  never hides tasks on another.
- **The list is short on purpose** (Dec 2026 — a 20-task list was 5.5
  screens tall). Normal mode keeps Inbox, Overdue, Today, the rest of this
  week and NEXT week open, and **parks weeks beyond next week as one-line
  stubs** with live counts and hours — the same parked-stub code Focus mode
  uses (`renderParkedStub`; peek state is the session-only `_focusPeek`,
  keys `far:<week>`). **Never hidden:** a stub carries DOESN'T FIT /
  after-deadline alerts, and a week renders fully open whenever a search or
  any filter is active or a timer is running in it. Column headings render
  **once** for the list (`listHeadEl`; clicking one sorts inside every
  section). An empty weekday gets no line of its own — one muted
  `.week-free-days` line per week names them ("Free: Tue · Thu"); a day
  with rows keeps its header and day-fit text. Row extras (pin to board,
  assign, skip / move / catch up an occurrence) live in ONE labelled **⋯**
  menu per row (`taskRowMenu` / `stepRowMenu` — the index-addressed
  generic dropdown; a second popup such as the assign picker opens on the
  next tick or the first dropdown's close would shut it). Each menu item
  calls the same function the old icon did. Presentation only — week and
  day totals are computed exactly as before. Scenario 35 enforces this.
- **Log from anywhere, one form** (Dec 2026): `tsEntryModal` is the one Log
  form, opened by **⏱ Log time** in the header (every tab), the **L** key
  (never inside a field), the timer strip's **⏹ Stop & log**
  (`logFromTimer` — cancel leaves the timer exactly as it was), "⏱ Log
  time…" in the My Tasks and ☰ List row ⋯ menus (`taskRowMenu`) and on
  linked task cards, and the Timesheet's per-day **+ Log** (pre-fills that
  day). One search box picks one of my open tasks (mine or co-assigned) or
  one of my steps inside a task delegated away; a running timer's task or
  the row it was opened from is pre-picked; leaving it empty logs a plain
  entry. The project is locked to the picked task; an Inbox task asks for
  one and stores it. **Log time keeps the task open** (Math invariant
  #16); **Log & finish task** goes through `confirmComplete`. The old
  green "Log" on My Tasks and the Timesheet toolbar's "+ Log time" are
  retired — don't re-add per-screen log buttons. Scenarios 52 and 53.
- **Day-fit lens:** `_fitStatus(logged, planned, cap)` drives day/week section
  status text ("DOESN'T FIT" / "FREE AFTER PLAN" / "CLEAR"). This is a
  *planning* lens; the pay-period bar above the list stays a *billing* lens
  (logged vs target, "banked" framing) — keep the two framings distinct (this
  mirrors invariant #1 below).

## Invariants — deliberate design, do NOT "fix"

These look like inconsistencies or bugs but are intentional. Violating them is a regression:

1. **Timesheet pay-period view ≠ month view math.** Period bars = **logged
   only** vs capacity (backward-looking record). Month/year bars = **logged +
   planned** vs capacity (forward-looking headroom), with class-based
   green/yellow/red coloring (`mCls`/`wCls`) that differs from period view's
   inline color logic. Never unify them.
2. **A KME relay item appears twice by design** — on the team board (stage
   `est` rollups) and as a My-Tasks mirror (which is what Capacity counts).
   The two meters are intentionally non-additive; `plannedItems()` excludes
   `wt_team` items to prevent double-counting, with ONE deliberate
   exception: **future Me legs of in-flight relays** (stages strictly after
   the baton) emit synthetic `_relayFuture` entries so committed review/send
   time holds its dates in Capacity before the baton arrives. No double
   count: those legs have no mirror yet, and as each becomes current the
   mirror takes over and the synthetic entry retires. The My Tasks LIST
   shows the same dated future legs as grey read-only ◖ rows (`relayleg`
   items in `renderTasks`, naming who holds the baton; click opens the
   deliverable editor) — display only, the hours still count via the
   synthetic entries.
3. **Checkbox-completing a relay mirror advances the relay with 0 extra
   hours** — the completion modal already logged them; the 0 prevents
   double-billing.
4. **Relay stages have no label field** and `ready-review` + `in-review`
   share one merged board column (`BOARD_COLS` in `renderTeamBoard`).
5. **Relay → mirror sync is one-way.** Editing the mirror task never updates
   the relay stage. For that reason, opening a mirror for editing
   (`openEditModal` on a task with `_deliverableId`) redirects to the
   **deliverable** editor — stage hours/dates/assignees are edited there.
   And the mirror's **Pass → chip renders only when a next stage exists**;
   on the final leg the ✓ checkbox logs the hours and closes the relay
   (all pass affordances relabel to "✓ Finish" at the end of the chain).
6. **One billing code per deliverable.** All relay legs bill to the
   deliverable's `project`+`subCode`; stages don't carry their own code.
7. **Month holds** (`allocMonth` set, no date) count in month totals but are
   deliberately excluded from period/week/day bars and never pin to a day.
8. **Meetings are priority-routed and status-less on the board** (July 2026).
   Anything meeting-priority routes to the board's **Meetings** column;
   active meeting cards render **no status badge** at all (a meeting has no
   settable status — completed ones show Complete in the Complete column).
   The Blocked column is gone (blocked cards fold into In Progress with a 🚫
   badge) and the person-cockpit deliberately has **no Blocked chip** — the
   toolbar status filter is how you isolate blocked. Don't "restore" any of
   these.
9. **Person-board solo cards show no baton line.** On X's board, a non-relay
   card X solely owns renders "Solo" without "◖ X's turn" — the missing
   baton is deliberate de-duplication, not a bug. It still shows with
   co-owners and when the ball is elsewhere. The board is always a
   **person's** view (the 👥 Everyone board was retired Aug 2026 — the list
   view is the neutral all-items reading; `renderTeamBoard`'s neutral branch
   survives only as the empty-roster fallback), and **+ Add Deliverable from
   a person's board pre-selects that person as owner** (editable default).
10. **Board view preferences are device-local**, never in `SYNC_KEYS` — same
   rule as `wt_focus_mode`/`wt_task_view`: `wt_team_view`,
   `wt_team_board_person`, `wt_team_board_sort` (🗂 project-grouped with
   headers vs 📅 nearest-due flat, where each card carries a project
   dot + name line instead), and `wt_proj_show_completed` (the Projects
   tab's ✓ Completed toggle — hides done rows while the sub-code headers'
   open/total counts still count everything).
11. **A co-assigned item (delegatedTo includes `'Me'` plus others) stays on
   My Tasks and in Capacity.** Only items delegated entirely to others
   leave. Every assignment toggle (dropdown or pills) fires `_assignToast`
   naming the outcome — the dropdown stays open for multi-select, so the
   toast is the primary feedback; don't remove it. The same rule and the
   same toast convention (`_stepAssignToast`) apply to **steps** (Math
   invariant #13).
12. **The task modal is timeline-shaped and still compact** (Sep 2026,
   reshaped Dec 2026). The core form is what the timeline draws: name,
   project/sub-code, priority, est (+ the ◆ milestone tick), **Start → Due**
   side by side, a preview strip (`_syncEditPreview` — exactly what the
   timeline will draw), the **Steps** list, and notes. Scheduling extras
   (work date / spread / hold month / After), recurrence, and team
   (assign-to / hand-off) live behind the 📅 🔁 👥 toggle buttons
   (`_editSecToggle`). Step field edits update the draft **without
   re-rendering the list** (`_blkUpd`) — a re-render on change destroyed
   the input being tabbed into. Collapsing hides fields, **never clears them** —
   `saveEditTask` reads every field by id whether or not its section is
   open — and each button carries a live summary of anything set inside
   (`_syncEditSecButtons`), so collapsed state is never invisible. Tasks
   have **no Waiting On field** anymore (notes are the one free-text field,
   shown inline on the row); don't re-add it, and don't make the board's
   ⏳ Waiting chip count task notes — only true `waiting` on team/session
   items. Scenario 21 enforces this.
13. **Boards are a thinking surface, not a planner** (Sep 2026 — Phase 0 of
   `docs/vision-2026-09-boards.md`). Stickies never carry hours or dates and
   are invisible to `plannedItems`, the Timesheet, Capacity and Allocations;
   a thought becomes work only by becoming a task (Phase 1 links them). The
   capture box is **one field + Enter** with no other decisions (same rule as
   quick capture → Inbox). The board strip **never hides a board** — sliding
   changes which one is open, the strip stays; the ⊞ Sort 2×2 view keeps
   unsorted stickies in a visible tray, and headings stay out of the grid
   (structure, not to-dos). Quadrant labels are verbs (Do now / Up next /
   Steady / Park) on purpose. Press-and-release on a sticky edits, moving
   more than 6px drags — one gesture set for mouse, touch and pencil. Every
   board mutation goes through `_boardSave`, which drives the save-state chip
   (synced / saved-on-this-device / failed) — the trust signal after the
   Aug 2026 data-loss incident; `save()` now returns its cloud promise for
   that reason. Scenario 22 enforces all of this.
   **A sticky becomes work only by promotion** (Phase 1): `boardPromoteCard`
   / `_boardTaskFromSelection` create the task with `inbox: true` and no
   date/estimate (so it cannot touch Capacity until triaged), priority
   seeded from the quadrant (`_boardQuadPriority` — Do now → urgent,
   Up next → high, Steady → med, Park → low; a sticky flagged for the
   **👥 Delegate bin** promotes to med **and the modal opens on the Team
   section**), `createdAt` stamped, and the card becomes a
   `ref`. Linked cards are **live and never copy fields**; a deleted item
   leaves a dashed "no longer exists" card whose ⋯ Unlink turns it back
   into a sticky (never lose the thought). `boardPinItem` pins an existing
   item to its own project/sub-code board and refuses duplicates. Heading
   rollups are **spatial** (`_boardHeadingRollup`: same column, below the
   heading, above the next heading) — there is no grouping field. Meeting
   cards keep their text when a task is pulled out of them. `createdAt` is
   now stamped on every user-facing task create path (quick capture,
   inline add, task modal, promotion) — it is the timeline's derived start
   (Phase 4); legacy tasks have none. Scenario 23 enforces all of this.
   **The dash and command-panel tiles are read-only signals** (Phase 2 —
   `_projSignals(projKey, scId | null, ym)`): burn = the month's allocation
   vs logged + planned using the SAME helpers as the Allocations Reconcile
   view (`allocGetActuals` / `allocGetPlanned` and their project-level
   twins) so the two never disagree; "my next deadline" counts only work
   that is mine (invariant #11 — an item delegated entirely to others is not
   my deadline) and reads relay legs through their mirror tasks so a
   deliverable is never counted twice; attention order is fixed: overdue >
   over budget > blocked > to delegate > waiting > inbox-to-triage. The
   dash sorts worst-first and **compresses quiet programs (nothing open, no
   hours, no batons) into chips** rather than hiding them. **The "This
   week" strip above the tiles is the one-glance status and can never
   disagree with the screens behind it** (Dec 2026 — `_weekStrip()` is a
   pure read): Late = the sum of the tiles' `_projSignals(...).overdue`;
   Due = `plannedItems(today, Saturday)` without month holds (a spread
   task's day chunks count once); Fits / at risk = `forwardFill()` read the
   way the Capacity card reads it — never a second capacity formula;
   Waiting on you / on others = baton holders via `_boardBatonOf` plus my
   tasks whose next open step is someone else's (`_taskWaitingOn`); Inbox =
   untriaged captures. Chips at zero are omitted (except Late, which says
   "nothing late"), each chip navigates with `_switchTab`, and rendering
   writes nothing. Scenario 34 enforces this. Picking a
   program (dash tile or left list) switches the view to Boards. Scenario
   24 enforces this.
   **The timeline is a read-only drawing of existing dates** (Phase 4 —
   `_tlItems` / `renderProjTimeline`). A bar's start is `start`, else
   `createdAt`, else none (legacy rows draw the ◆ deadline alone — never a
   guessed bar); recurring tasks draw their next occurrence only; mirror
   tasks are skipped because their leg is drawn on the deliverable's relay
   bar; a relay's first stage with no known start is derived from its
   estimate and drawn **dashed** so a derived edge never reads as a real
   date; `dependsOn` only pulls the dependent bar's start to the
   predecessor's `due` (no scheduling side effect); undated items and month
   holds keep their rows as chips (never hidden); ⇄ routes through
   `capMoveItem`, so every recurrence/placement rule holds. Scenario 26
   enforces this.
   **Steps and milestones on the timeline** (Dec 2026). Each task's steps
   draw as rows beneath it in the order they were written (`☑ Steps`
   toggle, device-local `wt_tl_steps`, folds them into ticks on the bar);
   a dated step shows a mark at its date, an undated one a chip — never
   hidden; the row's checkbox ticks the step through
   `openBlockCompletionModal` like every other surface (Math invariant #8).
   A **◆ milestone** draws a bold diamond + label instead of a bar and
   repeats on its program's header line, expanded or collapsed. ＋ on a
   program or sub-code row opens the add-task form prefilled.
   **A meeting is a bubble** (Dec 2026): a task with Meeting priority (and
   not a milestone) draws as a round `.tl-mtg` bubble with its name on
   its day (`workDate || due`; a recurring one on its next occurrence,
   with ↻ inside) — **never a bar and never the ◆**, even when it has a
   start or entry date, because a meeting is a point in time. Collapsed
   programs show meetings as mini bubbles. Three shapes, three meanings:
   bar = work over time, ◆ = milestone, ● = meeting. Timeline step rows
   show people as one compact chip (`_stepWhoCompact`) so the step name
   keeps its room. Scenario 33 enforces the bubble.
   **Pinch points are forward-fill numbers grouped by deadline week**
   (`_tlPinch`): room vs pinned load + the hours of flexible items whose
   deadline falls in that Sun–Sat week. Red = the fill says something due
   that week cannot fit (or pinned alone exceeds room); amber = due that
   week exceeds the week itself, so it only works by starting early.
   `_teamRoomWeek` shows who has slack — weekly cap minus tracked dated
   load, deliberately labelled "tracked load only". Read-only. Scenario 29
   enforces all of this.
   **Meetings are doorways, not cards** (Sep 2026). Every meeting-priority
   task on a program appears in the 📅 Meetings list beside the sub-code
   tiles (`_projMeetings` — upcoming by date, undated last, past and
   completed folded behind "Past (n)", session-only toggle); clicking one
   opens a board owned by that meeting (`boardOpenMeeting`, created once).
   No pre-seeded headings, no summaries on the row beyond a sticky count.
   A meeting board is never a sub-code tile and → from it lands on the
   first sub-code board. The My Tasks row of a meeting carries a 📅💭 chip
   (`boardGoMeeting`) straight onto its board. Scenario 27 enforces this.
   **A sub-code board is an idea board AND the docket** (Sep 2026 —
   `_boardDocket`). Every open task / work item / subtask that is mine or
   co-assigned on that code, plus a deliverable in my court with no mirror
   task, renders as a **virtual** linked card (id `v:<type>:<id>`, dashed,
   in `_boardVirtual`, never stored): on the 📋 docket strip in the free
   view, and inside the 2×2 box its **priority** maps to in ⊞ Sort 2×2
   (`BOARD_PRI_QUAD` / `BOARD_QUAD_PRI`: urgent/high/med/low ↔ Do now /
   Up next / Steady / Park — the same rule promotion uses). Dropping a
   linked card in a box **sets the item's priority**
   (`_boardSetItemPriority`; relay legs and deliverables refuse with a
   toast); dropping one on the canvas **materialises** a stored card
   (`_boardMaterialize`); removing a stored docket card sends it back to the
   strip (`_boardIsDocketItem`). Items already stored as cards are never
   doubled (a stored deliverable card also hides its mirror leg). Meetings,
   completed and delegated-away items never enter. The tray is **💭 Ideas**
   — unsorted stickies only; linked cards never sit there. Every lookup
   that may hit a docket card goes through `_boardCardById`. Scenario 28
   enforces this.
   **👥 Delegate is a bin, not a level** (Sep 2026). It sits beside 💭 Ideas
   under the 2×2. A sticky dropped there gets `delegate: true` (any
   quadrant drop clears it); a task / work item dropped there opens the
   assignment picker on the spot (relay legs and deliverables refuse — use
   ◖); once an item is handed entirely to others it leaves the docket and
   the bin lists it as a virtual `delegated` card ("handed to X"), together
   with deliverables on that code whose baton is elsewhere
   (`_boardDelegated`). The assignment toggles refresh a visible board so
   docket ↔ bin moves show immediately.
   **Assign and baton from anywhere** (Sep 2026): `showBatonMenu(e, id)`
   is the one "whose court" control for deliverables (relay: Pass → /
   ✓ Finish / ↩ Send back for my leg, open otherwise; non-relay: the
   existing `showHandoffDropdown`), and `_assignBtnFor(ref)` /
   `_batonBtn(id)` put ↗ Assign / ◖ Baton on linked cards, ☰ List
   deliverable rows and ▬ Timeline rows, all routing to the existing
   dropdowns — never a second assignment path.

14. **In ☰ List a task holds its steps, and a drag moves what you dropped**
   (Dec 2026 — user report: steps drifting away from their task, drag
   re-shuffling the section). `getItemsForSubCode` sorts tasks /
   deliverables only (`_projRowCmp` over `_projRowKeys`) and then places
   every open step **directly under its own task in `blocks[]` order** —
   a step is never sorted on its own date (a dateless task used to lose
   its dated step to the top of the section), and step rows get **no
   group label** (a "TASK" header used to wedge in between). Step rows
   are draggable: dropped on a sibling it takes that place, dropped on its
   own task's row it goes first (`reorderStepInTask`), and it never leaves
   its task or sub-code (toast). `reorderItemInSection` starts from the
   **on-screen order** — the same comparator as the list — before moving;
   working in raw array order re-shuffled the whole section on the first
   drag. A task dropped on a step row lands at that step's task. The
   30-day view keeps a far-off task while any of its open steps is inside
   the window. A step dropped on a Capacity-split day takes that date.
   Scenario 32 enforces this. Because a step always sits under its task,
   its row carries **only its own name** (plus people / waiting chips) —
   no repeated task name, "step" badge or copy of the task's priority; the
   toolbar (`.proj-list-tools`) wraps rather than squeezing its buttons
   (scenario 37).

15. **People, projects, sub-codes and Undo never leave orphans** (Dec 2026
   audit). **Renaming a person rewrites every reference in one pass**
   (`_renamePersonEverywhere`: task and step `delegatedTo` /
   `ownerStatus` / `ownerStatusAt`, deliverable `owner` / `owners` /
   `activeOwner`, `relay[].who`, `relayLog`, `handoffLog`,
   `wt_person_allocs` keys parsed from the END, colours, capacity,
   `wt_team_board_person`); `_personNameProblem` refuses an empty name, a
   case-insensitive duplicate, and `Me` / `KME`. **Deleting a person** is
   refused while they hold a current or later relay stage or own an open
   non-relay deliverable (`_personBlockingItems` names the items);
   otherwise it warns with counts, takes them off open tasks and steps (an
   item left with nobody becomes mine again), leaves history alone, and is
   undoable. **Deleting a sub-code never rewrites items**: it asks when
   anything uses it (`_subCodeUsage`), is undoable, and its items stay
   visible in ☰ List under "Removed sub-code — move these items to a
   current one" (never hidden, not draggable, not a drop target).
   **A project with open items cannot be deleted** — the toast points to
   Archive; otherwise delete warns with counts, keeps the ledger and
   completed items, and is undoable. **Archive works on every open item**
   of the project whatever its date (overdue and undated included).
   **Undo is one slot** (`_registerUndo(label, restore)` / `_undoLast()`):
   every undoable action registers its own restore, the toast always names
   what Undo / Ctrl+Z will reverse, and the slot clears when the toast
   hides — the old separate mechanisms could undo the wrong action.
   **Promoting a sticky loses no text** (`_boardTaskName`: first line as
   the name, the rest — or the whole text when the name was shortened —
   in notes, joined with " · " because the notes field is single-line).
   The My Tasks "Waiting on someone's step" filter reads `_taskWaitingOn`
   (the retired task `waiting` field filtered everything out). Scenarios
   46 and 47 enforce this.
16. **Keyboard and readability** (Dec 2026 audit). **Escape closes one
   layer per press, topmost first** (`_escCloseTopmost` / `_escLayers`):
   small popups, then the highest modal / help panel / tour. A modal is
   closed by clicking its own button whose handler ONLY closes or cancels
   (`_escCloseModal`) — never a combined "act + close" button (Escape in
   a relay deliverable's editor used to fire ↩ Back). A field that
   handles Escape itself calls `preventDefault`. **Ctrl/Cmd+Z runs the
   app's Undo only outside editable fields** (`_isTextEditable`); inside
   one it is the browser's text undo. **Enter submits** the completion
   and Log Time forms and the add-person box from a single-line field
   (`_ENTER_SUBMIT`; never from a textarea). Light-theme text stays at
   4.5:1 contrast or better via `[data-theme="light"]` overrides (the
   priority badges were 1.6–2.5:1). Modal labels carry `for=` (ids never
   renamed — code reads fields by id). At ≤ 600px the Projects split
   stacks. Scenario 49 enforces this.

17. **One word per hours quantity, one name per setup screen, one form per
   add** (Dec 2026 audit). The math lenses stay separate (invariant #1);
   the WORDS are fixed so two screens can never look as if they disagree:
   logged + planned against capacity is **"booked"**; capacity minus
   booked is **"free"** (header, Capacity, Timesheet month and week rows);
   capacity minus *logged only* (Timesheet pay-period and whole-month
   bars) is **"not yet logged"**; allocation minus booked is **"budget
   left"**; a person's allocation minus done + planned is **"allocation
   left"**; **"banked / to target"** stays on the pay-period bar. Never
   "committed", bare "left" or "open" for hours. Setup screens: **"Project
   codes"** (header button + dialog), **"People"** (dialog + every button
   that opens it), **"Sub-codes"**. Every add-task door opens the full
   form through `openAddTaskForProject`, labelled **"+ Add Task"**, with
   the project and sub-code it was opened from (the per-sub-code inline
   quick add in ☰ List was removed; quick capture → Inbox is the one
   zero-decision door). In ☰ List the dashed square **selects for a bulk
   move** and the green circle **completes** — different actions, each
   titled. Icon-only controls carry a `title` and an `aria-label`
   (`_labelIconControls` fills any that lack one from the title). No
   user-facing text names a storage key. Scenario 54 enforces this.

## Math Invariants (July 2026 audit)

`docs/math-audit-2026-07.md` is the full audit record — 11 verified findings,
what was fixed and how, and which behaviors are intentional. **Read it before
changing any calculation.** The fixes established invariants later work must
preserve:

1. **Recurrence must strictly advance.** `nextRecurrenceAfter` wraps
   `_nextRecurrenceAfterRaw` with a monotonic guard (non-advancing result →
   `null`) — never call the raw function directly. When advancing a stored
   anchor (completion, skip, reschedule) use `nextActiveRecurrenceAfter`,
   which also steps past `recurrence.skips`; expansion loops use
   `nextRecurrenceAfter` and filter skips themselves. Two follow-on rules:
   **always call it with an occurrence as `from`** (monthly/monthly-weekday
   start at the next month; biweekly parity anchors to `from`'s week), and
   **plain-monthly builders stamp `dayOfMonth`** via `_monthlyIntentDay` so
   a short month's clamp doesn't drift the anchor (Jan 31 → Feb 28 → Mar 31,
   not Mar 28 forever).
2. **`plannedItems(from, to)` only returns items dated inside the window.**
   Rescheduled occurrences are windowed by their override date, and
   occurrences moved INTO the window are picked up from the overrides map.
   Aggregate callers rely on this and sum without re-filtering. Exception:
   month holds (`_allocHold`) carry a placeholder `allocMonth + '-15'` date
   and are filtered/handled specially by every consumer. **A task with
   `completed: true` plans nothing** (Dec 2026): most completions remove the
   task from `wt_tasks`, but a delegated task marked complete from the Team
   tab, a project close-out, a closed baton mirror and a done item
   converted from a retired session stay in the array — they must never
   count as planned load. (☰ List shows open tasks only, so such a task is
   visible on the Team tab when delegated and on ▬ Timeline with ✓ Done.)
3. **Placement = `workDate || due` everywhere.** Anything that moves or
   schedules an item must go through `_capAssignOne` / `_applyWorkPick` (or
   explicitly clear `workDate`); writing `due`/`date` directly strands the
   hours on the old work date.
4. **Billing is quarter-hours, never negative.** `enforceQuarter` guards
   every saved hours value and clamps at 0 (typed negatives would silently
   subtract from capacity/billing sums). `roundToQuarter` has a 0.25 FLOOR —
   never use it on a possibly-zero quantity (use `snapQuarter` clamped at 0,
   as `packIntoFreeDays` and the completion-modal remainder prefill do).
   **Zero means "bill nothing", never a forced 0.25** (July 2026 —
   `confirmComplete` used to clamp typed 0 to 0.25, planting phantom
   quarter-hours in `wt_completed` that skewed Allocations actuals): a work
   block closed at 0h is cancelled with NO ledger entry; a task/session/
   subtask closed at 0h archives a 0h entry (the archive row survives,
   sums are untouched); `_logRelayLeg` at 0 writes nothing. The 0.25 floor
   applies only to hours actually > 0. Don't reintroduce the minimum.
   **The completion modal's "date worked" defaults to today** (Dec 2026
   audit — `_compDefaultDate` returns `today()`; it used to keep a past
   planned day, which billed an overdue task to its old due date and the
   wrong pay period). Today / Yesterday / the planned day (only when that
   is a different, past day — never a future one) are one-click chips
   (`_dateChipsHtml` / `_setDateChips`); the relay pass form has the same
   field and chips. And **time is never logged against a task with no
   project** (`_compNeedsProject`; 0h still closes it).
   **Every typed hours value goes through one parser** (Dec 2026 audit —
   `_parseHours(val, {max})` / `_readHoursInput(id, opts)`): it accepts
   `1.5`, `1,5`, `1:30`, `90m`, `1h 30m`; refuses anything else, negatives
   and more than `max` (`HOURS_MAX_ENTRY` 24 per log entry,
   `HOURS_MAX_EST` 1000 for estimates and stages, `HOURS_MAX_ALLOC` 744
   for allocations) with a plain sentence; `enforceQuarter` applies after
   it. Hours boxes are `type="text" inputmode="decimal"`, **never
   `type="number"`** — the number input silently turned `1,5` into 15 and
   `1:30` into 130. A zero estimate pre-fills an empty box (not 0.25) and
   the Log form refuses 0h. Timer pre-fill is `_timerPrefill`: under one
   minute → nothing from the timer; over 12h (`TIMER_FORGOTTEN_SECS`) →
   the estimate plus a one-line warning; otherwise the quarter-rounded
   reading with no 0.25 floor.
5. **Person-board meters are allocation meters** (July 2026 — replaced the
   weekly-capacity gauge): bar = `wt_person_allocs` for the selected month,
   solid fill = `_personCompletedHoursByCode` (relay `relayLog` pass hours —
   teammate legs record stage est, KME legs record logged hours — plus
   `completedAt`/`ownerStatusAt`-stamped completions), overlay = active
   planned est. A no-sub-code allocation is a **catch-all**: it absorbs the
   project's hours not claimed by a sub-code-specific bar that month. Card
   badges still show the person's total stage hours (`_relayPersonEst`);
   remaining-legs math (`_relayPersonRemainingEst`) still feeds the backlog
   line. Don't unify any of these.
6. **Timesheet month-view week rows use the true Sun–Sat week** for logged,
   planned, AND capacity. Boundary weeks intentionally pull from the adjacent
   month and appear under both months — week bars don't sum to the month bar.
7. **Hand-off moves hours exactly once** (July 2026). Converting a
   task/session/subtask into a deliverable (`_handoffCreateDeliverable`
   callers) **deletes the source item** — Capacity drops it, the person's
   board gains the work leg, and the Me review leg re-enters later via the
   baton mirror. Three guards keep the totals honest: a handed-off
   **subtask's hours are subtracted from its parent session's total**
   (otherwise the parent's un-subtasked remainder grows back and the hours
   count twice); **done work blocks / done subtasks are excluded** from the
   deliverable's est (they were billed at completion); a session with
   **open subtasks refuses** to convert, and so does a task while
   **someone else still has an open step** on it (Math invariant #13). Recurring items never convert —
   recurring involvement is the `delegatedTo` tag, which keeps the person
   on every occurrence.
8. **Work blocks bill exactly once and stay locked** (July 2026). A logged
   block's ledger entry is linked to it (`_blockRef` on the entry,
   `entryId` on the block); **un-ticking a done block retracts the entry**
   (undo toast) so hours are never simultaneously logged AND planned.
   `saveEditTask` never re-rounds a done block's hours (billed = frozen)
   and **refuses recurrence conversion while logged blocks exist**. Every
   surface that renders a ▣ block row (Timesheet outstanding, Capacity
   drill-down, week planner, My Tasks/Projects child rows) routes ✓ to
   `openBlockCompletionModal` and Move to the block's own date — routing to
   the PARENT completion modal from a block row was the bug that closed the
   whole task and silently cancelled sibling blocks. Closing a parent with
   open blocks is allowed but warns and toasts that their hours are
   cancelled unbilled. **Sessions and subtasks follow the same lock-in**:
   completion stamps `_srcRef` on the entry + `entryId` on the record,
   un-ticking retracts the entry (undo toast), and deleting a done
   block/subtask is refused (un-tick first) — deletion would re-grow the
   parent's remainder while the entry stays billed. Deleting a whole done
   session/task re-grows nothing, so it stays allowed. **Steps extend
   blocks without loosening any of this** (Dec 2026): a step with ≥ 0.25h
   still logs through the completion modal and links `_blockRef`/`entryId`;
   a **0h step ticks on the spot with no modal and no ledger entry**
   (nothing to bill — Math invariant #4); `plannedItems` emits a row only
   for a dated step with hours; `_childPlannedHours` counts only dated or
   done steps, so an undated step's hours stay in the parent's remainder
   and capacity never loses them; `saveEditTask` raises `est` to the sum
   of step hours when smaller (otherwise the remainder clamps at 0 and the
   task plans more than it says), snaps open steps with
   `Math.max(0, snapQuarter())`, and drops only rows that are empty (no
   name, not done, not dated-with-hours).
9. **Recurring anchors only move along natural occurrence dates** (Aug 2026 —
   `docs/recurrence-audit-2026-08.md`). The stored anchor (`due`/`date`) is
   the earliest unresolved occurrence; rewriting it to an arbitrary date
   re-rolls the series (biweekly parity flips, stray off-pattern occurrences,
   earlier occurrences vanish). One-off moves go in `recurrence.overrides`,
   one-off cancels in `recurrence.skips` — both keyed by the ORIGINAL natural
   date (occurrence rows carry it as `_occurrenceDate` in renderTasks /
   `_occDate` in plannedItems; never pass the effective date). A missed
   backlog resolves via `catchUpRecurrence` (⏩ — records skips, advances the
   anchor skip-aware), and the edit modal's due prefill (next upcoming
   occurrence) is display-only: `saveEditTask` writes it back only when the
   user changed the field (`_editDuePrefill`). `capMoveItem`,
   `_projCapDropAssign`, and every row date pick refuse or reroute dated
   recurring items (task rows → `openRescheduleModal`; recurring work items
   → toast, no per-occurrence tools yet). Exception: **recurring month
   holds** (recurrence + `allocMonth`, no date) have no occurrence dates —
   they never go overdue, skips/overrides don't apply, and moving one
   re-parks the month the hold series starts (allowed). Scenario 18 enforces
   all of this.

10. **The timesheet audit import compares bucket totals, never rows** (Aug
   2026). `_tsaComputeGroups` reconciles the spreadsheet against
   `wt_completed` by **project + sub-code + date**, summing each side —
   the tracker legitimately holds several entries against one code on one
   day where the sheet holds a single line, so only the totals compare.
   Four rules the feature depends on: the comparison is **windowed to the
   sheet's own `dateFrom`..`dateTo`** (outside it the sheet asserts
   nothing, so neither may the audit); **under-logged days default to
   apply, over-logged and sheet-absent days default to skip** — topping up
   is routine, removing billed time is always an explicit choice; an entry
   that is **locked** (`_tsaEntryLocked` — `_blockRef` / `_srcRef` /
   `_relayRef` / `_deliverableId`) is never edited or deleted, because its
   hours ARE the completion record of a block/session (invariant #8) and
   the un-tick-at-source path is the only honest way to change them; and
   because it compares totals, **re-importing the same sheet is a no-op**
   rather than a double-count. Hours snap with
   `Math.max(0, snapQuarter(h))` and not `enforceQuarter` — the latter
   toasts per call and a 400-row sheet would bury the user in toasts; the
   preview surfaces the snap instead. The matching layer is deliberately
   **shared with the allocations import** (`_parseBillingCode`,
   `_matchProject`, `_matchSubCode`, `_aipResolveProject`,
   `_aipResolveRow`, and the `wt_alloc_aliases` memory), so a remap taught
   in one import holds in the other — audit rows are built with the same
   field names those resolvers read. Scenario 19 enforces all of this.

   **Granularity follows what the sheet asserts** (Aug 2026, calibrated
   against a real BigTime *Timesheet Detail* export: `Project · Staff
   Member · Category · Date · Input · N/C · Notes`). That export leaves
   **`Category` empty**, so it says nothing about sub-codes — comparing at
   sub-code level would flag every row as mismatched purely because the
   tracker knows more than the sheet does. `_tsaComputeGroups` therefore
   sets `plan.scLevel` from whether ANY active row carries a task name and,
   when false, buckets **both sides by project only** (`projKey + '|*'`,
   labelled "(all sub-codes)"); entries it creates land on the project with
   an empty `subCode`. Three more rules from that same export: a
   **totals footer** (`_tsaIsTotalsRow` — "OVERALL TOTALS") is skipped
   silently, never reported as an unreadable row; when the sheet names
   **more than one staff member** the plan defaults `staffFilter` to the
   busiest so a colleague's hours can never import silently into a personal
   ledger; and **non-chargeable** (`N/C`) lines are included by default but
   toggleable, since leave and overhead are real logged time yet not
   everyone wants them in the ledger. Both filters run through
   `_tsaActiveRows`, and the comparison **window is recomputed from the
   filtered rows** so narrowing to one person never leaves the audit judging
   days they didn't work. Scenario 20 enforces all of this against the real
   export shape.

11. **The forward fill is a read-only lens with its own room formula** (Sep
   2026 — Phase 3 of `docs/vision-2026-09-boards.md`). `forwardFill()`
   classifies every open planned item in the next ~26 weeks as **pinned**
   (`_workDated`, `_spread`, `_block`, `_recur` rows — load on their day) or
   **flexible** (a plain deadline placement, a month hold bounded to its
   month, a `_relayFuture` leg), plus items dated before today from the raw
   arrays (`_ffOverdueFlex` — a passed deadline enters as due today; a
   passed work date with a live deadline is flexible up to it; missed
   recurring occurrences and past holds are never re-placed — those belong
   to ⏩ catch-up and the holds board). Flexible hours pack
   **earliest-deadline-first** into `room = tsCapacity − overheadWeekly/5`,
   0 on weekends and `wt_time_off` days, minus pinned load (and today's
   logged hours). "Placed through" is the last day the packing needs; an
   item whose packing passes its deadline is **at risk** with its late
   working days. `ffWhatIf(hours, by)` runs the same packing with a
   synthetic item twice (in deadline order, and last) to answer fits /
   lands / newly-late / no-displacement. **Time off and overhead affect
   only the fill** — the Capacity month bars and Timesheet targets keep
   `workingDays × tsCapacity` because leave is billed to its own code here
   (Employee Leave / Holidays) and subtracting days would double-count once
   the hours are logged. Nothing in the fill writes; **📅 Plan**
   (`ffCommit`) commits one task/session/subtask through `_capAssignOne` +
   `workSpread` (Math invariant #3) and refuses recurring items, holds and
   relay legs. Scenario 25 enforces this.

12. **Sessions and subtasks are retired; the conversion moves hours once
   and never re-values the ledger** (Dec 2026 —
   `docs/session-retirement-plan-2026-12.md`). `_migrateBigProjsToTasks()`
   runs at every init after the cloud merge and is a no-op once
   `wt_bigprojs` is empty. Rules later work must not break: **ids are
   reused** (session → task, subtask → step), so a session whose task
   already exists is a stale copy and is dropped, never duplicated — that
   is the whole idempotency mechanism (a synced tombstone list was
   rejected: restoring an old backup would then silently drop its
   sessions); an open plain subtask becomes a step, and a subtask a step
   cannot hold (own people / sub-code / recurrence / spread / hold month /
   separate work date / notes / timer, or any subtask of a recurring
   session) becomes **its own task with the parent's est reduced by its
   hours** — except under a recurring parent, which never subtracted its
   subtasks — and, having no people of its own, **inherits the parent's
   `delegatedTo`** (a delegated-away session's subtasks were never my
   load); a done subtask with other people, or under a recurring or
   retired parent, stands alone (retired if mine and billed, else a
   `completed: true` task); a dated open subtask under 0.25h becomes a 0h
   dated step and keeps its hours in the task's remainder; planned hours are otherwise conserved day by day, the ONE
   deliberate change being that an **undated subtask's hours, which
   planned nowhere before, now ride the task's due date** like any undated
   step (Math invariant #8); a done subtask's ledger entry gains
   `_blockRef` and **keeps `_srcRef`** (so `_tsaEntryLocked` still holds
   and un-ticking the step still retracts it); **no ledger entry is
   created, deleted or re-valued**; a done session that is mine and billed
   is retired (its entry is the record, exactly like a completed task), a
   done session that is delegated or never billed becomes a task with
   `completed: true` (the person meters read `completedAt` from it); a
   done session with **open** subtasks is never converted automatically;
   `createdAt` is never invented (the timeline must not guess a start);
   and a device-local safety copy (`wt_bigprojs_premigration` — never in
   `SYNC_KEYS`) is written before anything changes, with no copy meaning
   no conversion — and **no conversion while signed in with a failed cloud
   pull** (`_cloudLoadFailed`), because stamping stale local data newest
   would push it over the cloud copy. Known limit: a stale device that pushes back a session
   whose converted task was since completed re-creates that task as open.
   Scenario 30 enforces all of this.

13. **Step people: a step handed entirely to others is not my hours, and
   is never billed to me** (Dec 2026). A step's `delegatedTo[]` follows
   invariant #11: with `'Me'` on it (or nobody) it is mine; **entirely
   someone else's (`_stepTheirs`) it leaves my Capacity** —
   `_childPlannedHours` takes its hours out of the task's remainder
   whether or not it is dated, `plannedItems` emits no row for it, and My
   Tasks draws no day row for it (it stays in the task's ☑ checklist with
   the name). The task's `est` is **not** reduced — it stays the total for
   the whole task, and the completion modal's remainder prefill (already
   `_ownPlannedHours`) is what excludes their hours. **Ticking their step
   never opens the completion modal and never writes to `wt_completed`**
   (their time is not mine to bill) — it stamps `completedAt`; a
   co-assigned step still logs through the modal (Math invariant #8
   lock-in unchanged) and also stamps `completedAt`. `completedAt` (or
   `ownerStatusAt[person]`) is what `_personCompletedHoursByCode` reads for
   a done step. **A step with people is its own Team-tab row, and its
   hours sit on one row only**: `_stepsOwnPeopleHours` comes out of the
   parent task's Team composite est, its completed-meter figure and its
   `_teamRoomWeek` load. From the Team tab a step can be completed or
   re-opened without touching the ledger, but a **logged** step
   (`entryId`) cannot be re-opened there — billed = frozen, un-tick at
   source. Done steps' people are locked. **"Waiting on" is display
   only** (`_stepWaitingOn` / `_taskWaitingOn`): steps run in the order
   written, and a step of mine waits on the people of the nearest earlier
   open step when that step is entirely theirs — it never moves a date or
   an hour. Cross-assignment rules (from the review of the first cut):
   **a step that names `'Me'` inside a task delegated away entirely is
   still my work** — `plannedItems` emits it (on its own date, else the
   task's) and My Tasks draws its row, even though the task itself lives
   on the Team tab; **completing a task keeps it in `wt_tasks` as
   `completed: true` when it carries a step someone else finished**
   (removing it erased their meter history) — its open people-steps close
   with it and leave the Team board, and the completion hint says whose;
   **a step that names `'Me'` can never be completed from the Team tab
   without logging my time** (`_stepSetDoneFromTeam` opens the completion
   modal instead); Team ⇄ reassign refuses a done step; and
   `handoffTaskAsDeliverable` **refuses while someone else has an open
   step** on the task (steps do not survive the conversion, so their
   hours would vanish or be handed to the new person). Scenario 31
   enforces all of this.

14. **The Timesheet respects locks, and no hours vanish** (Dec 2026 audit —
   `docs/full-audit-2026-12.md`). `_tsEntryLockKind(e)`: **`'source'`**
   (`_blockRef` / `_srcRef`) — the Timesheet can neither edit nor delete
   it; the row shows 🔒 and says to un-tick the step on its task (Math
   invariant #8 is the only honest way to change those hours).
   **`'relay'`** (`_relayRef` / `_deliverableId`) — hours, date and
   description may be corrected there (a relay leg has no un-tick path),
   project and sub-code never (one billing code per deliverable), delete
   asks first. Editing any entry keeps an archived, deleted or empty
   project unless the user picks another (`_tsKeepOption`). A new entry
   needs a date, a project and more than 0h. Hours whose project is empty
   or unknown show under **"No project"** on the Timesheet
   (`_ledgerProjCode`) and as a "No project" row counted in the
   Allocations TOTAL — never silently dropped. **↩ Undo Audit reverses
   only what that import did** (`_tsAuditUndo.added / cut / removed`),
   refuses when any of those entries changed since, and never restores a
   whole snapshot (the old snapshot wiped everything logged afterwards).
   **An Undo that would put a step's entry back is void** when the step
   was logged again or removed since. **Ticking a step, or passing a
   relay leg, uses and then clears the running timer** on that task /
   mirror, so timer time bills once; deleting a task with a minute or
   more of unlogged timer time asks first (`_timerDeleteOk`).
   **Relay legs bill by the completion form's rules**: `enforceQuarter`
   rounding (not `roundToQuarter`), a date worked, refused when the
   deliverable has no project (0h passes), `relayLog` hours for Me legs
   equal what was billed, and **after ↩ Back a leg's logged entries stay**
   while the mirror, the pass pre-fill and the `_relayFuture` plan carry
   only `_relayStageLeft` (estimate minus `_relayStageBilled`) — pass,
   Back, pass can no longer bill the same time twice. **Complete from the
   Team tab on a task whose people include `'Me'` opens the completion
   form** (same rule as `_stepSetDoneFromTeam`); someone else's work never
   bills to me. **Rolling a month forward never creates budget**
   (`_rollBucket`): an overspend borrows only what next month already
   holds and is refused when it holds nothing. The audit-import parsers
   reject impossible values (`1:75`, `1e9`, 30 February —
   `_tsaParseHours` uses the shared parser, `_tsaRealDate` checks the
   calendar). Scenarios 42 and 43 enforce all of this.

15. **Open work placed before today is never lost, and "late" has one
   definition** (Dec 2026 audit). `plannedItems(from, to)` keeps its
   window (Math invariant #2). `_openWorkBefore(cutoff)` is its mirror on
   the other side: my open work placed before `cutoff` — plain,
   work-dated and spread shares, past-dated open steps, my step inside a
   task handed to others (Math invariant #13), Me relay legs whose stage
   date has passed. Missed recurring occurrences, past month holds,
   delegated-away work and archived programs stay out; nothing is in both
   lists. **The forward fill** reads it through `_ffOverdueFlex` (a
   passed deadline enters as overdue, due today; a past share in front of
   a live deadline is flexible up to that deadline) — before this, such
   work simply vanished and the fill said "✓ fits". **The CURRENT month
   alone carries work placed before its first day as "overdue carried
   in"** (`_carryInItems` / `_carryInRows` / `_carryInHours`,
   `allocGetCarryIn`, `allocGetAllProjectCarryIn`): always labelled,
   never folded into "planned"; shown on the Capacity row, drill-down and
   summary, the header's booked %, the Timesheet month row, the
   Allocations cells and Reconcile, and the Dash tiles
   (`_projSignals().carry`); **never** on pay-period, week or day bars or
   any other month, and never in the ledger. **`_lateWork(t0)`** is the
   one "late": an open item of mine whose DEADLINE has passed (due, else
   work date) — a passed work date with a live deadline is not late; also
   my past-dated open steps, my step in a handed-off task, a passed Me
   relay leg, and a recurring task with a missed occurrence; each item
   once. `_projSignals().overdue`, the strip's Late (Σ tiles +
   `lateNoProgram`) and the fill's overdue rows all follow it.
   **Recurrence (extends #9):** rescheduling an occurrence never moves
   the anchor — `confirmReschedule` used to advance it, which made the
   moved occurrence disappear everywhere; `_recurMissedDates` walks every
   natural date before today; catch-up re-anchors to the earliest
   unresolved occurrence; when the task form changes a series' date or
   pattern it starts on its first natural date (`_recurFirstOnOrAfter`,
   with a toast). **Placement (extends #3):** a drop after the deadline
   sets `workDate` only and names the deadline (`_afterDueToast`; steps:
   `_stepAfterDueToast`); `capMoveItem` refuses past months and never
   lands on a passed day. **My Tasks:** a spread task keeps one row, and
   its share on every other day of the spread counts in the day and week
   totals, the Free line and parked stubs (`_spreadExtra`; the muted
   `.spread-cont-row` line is display only). **Auto-plan** counts the
   task's own dated steps as load (`packIntoFreeDays` `opts.extraLoad`)
   and skips `wt_time_off` days. **Forward-fill room rounds DOWN** to the
   quarter hour (extends #11); overhead above capacity shows 0 room,
   never a negative. Allocations reads "today" and "this month" from
   `today()` like every other screen (`today()` itself stays pinned to
   America/New_York on purpose). Scenarios 44 and 45 enforce all of this.

16. **"Log time" keeps a task open by writing a logged step** (Dec 2026 —
   `_logKeepOpen`). Logging against a plain task without finishing it
   pushes a done, dated step `{ desc: note || 'Logged time', date, hours,
   done: true, entryId }` and a ledger entry with `_blockRef` — the same
   record a ticked step writes, so Math invariant #8 holds unchanged: the
   task's remainder drops (`_childPlannedHours`), so **logged + planned
   never counts the same hours twice** (checked on plain, spread and
   month-hold tasks); un-ticking that step retracts the entry; the
   Timesheet shows it locked; `est` is raised to the step total when
   smaller (and the toast says so). It clears the task timer. What cannot
   hold a logged step is handled explicitly, never by a side path: a
   repeating task, a milestone and a non-relay baton mirror offer only
   **Log & finish** (`confirmComplete`); a relay leg mirror opens the pass
   form instead (nothing bills until the pass — invariant #3); a picked
   step of mine runs through `confirmComplete`'s step branch (#8, #13).
   The text in the box must still name the picked task, or the save is a
   plain entry — never silently logged against a task the user typed
   over. Undo (`_registerUndo`) takes back the entry, the step, a raised
   estimate, a project it set and the timer, and is void if the step
   changed since. Scenario 52 enforces this.

Known-open minor item (deliberate — see the audit's Minor section): `fmtQ`
snaps legacy non-quarter values for display only (sums use raw values). The
audit's other minor items (rounded color thresholds, negative import
allocations, weekend 15th in `capMoveItem`) were subsequently fixed.

## Sync architecture

Rewritten Dec 2026 after the full audit and an independent review
(`docs/full-audit-2026-12.md`). The old engine compared client clocks and
re-uploaded on every load: a fresh device could push empty defaults over
the cloud account, and offline edits could be dropped silently.

- **`save(key, data)`** writes localStorage, stamps `_ts_<key>`, marks the
  key pending and uploads it; it also invalidates the actuals/planned
  caches. **Saving unchanged data is a no-op** (no stamp, no upload). Raw
  `localStorage` writes bypass sync, stamps AND cache invalidation — never
  use them for synced keys.
- **Reading never writes.** Page-load code (`_bootPhase`, before `boot()`)
  and signed-out start-up migrations (`_quietSaves`) write locally without
  a stamp or a pending mark. Start-up project migrations run in `initApp`
  after the cloud merge (`_runStartupMigrations`). `migrateProjects` never
  adds or removes a project: deleted built-ins stay deleted, and a user
  project keyed like a retired built-in (admin, src, p2, doee, ipp,
  charlotte) is never deleted. The built-in allocation seed never runs
  over an account's own projects or allocations.
- **Device-local bookkeeping — never in `SYNC_KEYS`:** `wt_sync_pending`
  `{key: localChangeMs}`; `wt_sync_seen` `{key: {t: <server updated_at
  text>, h: <content hash>}}`; `wt_sync_sent` `{key: {h, m}}` (written
  before every upload, so this device recognises its own write after a
  lost response or a closed tab); `wt_sync_conflicts` and
  `wt_local_snapshots` (set-aside copies); `wt_sync_held` (the recorded
  decision for a store whose losing copy could not be set aside, plus the
  hashes of the exact copies the user downloaded); `wt_sync_first_choice`
  (the first-sign-in answer, shared by this device's tabs); plus `wt_last_user`,
  `wt_quarantine`, `wt_bigprojs_premigration` and `_ts_*`. Every
  bookkeeping map is **read from localStorage on every access and written
  one key at a time** (`_bkRead` / `_bkSet`) — a per-tab cached copy let
  two tabs erase each other's pending marks. A `storage` listener uploads
  another tab's pending keys and reloads its saved data once the UI is
  idle.
- **Comparison is by content, canonically** (`_valHash` / `_canon`: object
  key order ignored) — never raw text: the server column is `jsonb`, which
  re-orders keys, so a text comparison never matched. Stamps compare with
  `_stampEq` (microseconds, any ISO form).
- **Writes are compare-and-swap** (`_pushKeyNow`): `update … where
  updated_at = seen.t`, or `insert` when no row exists, each returning the
  row's `updated_at`, which becomes `seen.t` — the stamp the SERVER stored,
  not the one sent. Zero rows or a duplicate key means the cloud moved on:
  a pull settles it, nothing is overwritten. A client without
  update/insert, or a key after two misses in a row, falls back to
  check-then-upsert by content (`_sbCanCas`).
- **Pull, per key** (`_pullFromCloud`): same content → record seen; cloud
  content already known (seen or sent) → upload if local differs; unknown
  and nothing changed here → take it; unknown and changed here → a true
  conflict: the newer side wins on clocks and **the other copy is set
  aside first** (`_asideAdd`). A key whose bookkeeping moved while the
  request was out is skipped. A device with no seen record (upgrading from
  the old engine) compares stamps once, cloud winning ties, and always
  sets the other copy aside.
- **A losing copy is never the only casualty.** Set-aside copies share one
  budget (`_ASIDE_BUDGET`, kept in localStorage on purpose — the recovery
  screen must be able to read them synchronously); only copies already
  downloaded, or identical to what is here, are dropped, oldest first. If
  a copy cannot be kept, **nothing is replaced**: the decision is recorded
  in `wt_sync_held`, the key is held (⚠) and the user is told once which
  side will win. Settings → Data Backup → **Download set-aside copies**
  (`downloadSetAside`) records the hashes of the exact copies in the file,
  and **the recorded decision is applied only while both copies still
  match them** — a held key is never re-judged from scratch (that let an
  edit made while held flip the winner and overwrite the cloud). A copy
  that changed while held is decided again in the same direction and its
  losing copy must really be stored; a download never counts for a copy it
  did not contain. Messages stay truthful — never "set aside" when it was
  not, never "your other device" when it was this one — and held /
  storage-full notices show once per state.
- **A tab never saves over another tab's change.** `save()` remembers, per
  store, the text this tab's memory was loaded from or last wrote
  (`_lastSeenRaw`). If storage holds something else at save time, another
  tab changed it and the stores are merged three ways (`_mergeStale`):
  lists of records by id (`_mergeById`), maps by key (`_mergeMap`), name
  lists as sets (`_mergeNames` — this tab's order, plus what the other tab
  added, minus what it removed). A record changed on both sides keeps this
  tab's version and the other tab's whole copy is set aside first, with
  one notice; nothing this tab deleted comes back. A list that cannot be
  merged record by record (a missing or duplicate id) is written exactly
  as this tab holds it, with the other copy set aside. The merged result
  is put back into the caller's object in place (`_intoPlace` — which must
  leave `x` alone when asked to copy `x` into itself: that once emptied a
  whole store), and `_syncNameSet` puts merged names back into the Sets
  behind stores whose call sites save a copy (`[...set]`). **Always pass
  the live global to `save()`**, or add the store to `_NAME_SETS`. Known
  rough edge: a project reorder in one tab can be undone by a stale tab
  adding a project at the same moment (no project is lost).
- **NUL characters** are stripped in `save()` and before upload
  (`_stripNul`) — the jsonb column refuses them, and one stray character
  used to stop a store syncing forever.
- **Accounts.** `_syncGuardUser` only decides (`same` / `first` /
  `switch`) and writes nothing. The destructive switch steps
  (`_syncSwitchApply`: snapshot, drop stamps and bookkeeping) and
  `wt_last_user` are written only after the new account's pull succeeded;
  a failed pull on a switch signs back out with storage unchanged; the
  switch is refused when the previous account's unsynced changes cannot be
  set aside, and rolled back entirely (sign-in refused) when any of the
  new account's data cannot be stored. Sign-up runs the same guard and
  merge as sign-in. **A first
  sign-in on a device that holds its own real data, into an account that
  also has data, asks once** (`_askFirstSignIn`: use the cloud copy
  [recommended] / keep this device's data); a fresh device takes the cloud
  silently, and local data going up to an empty account is not asked
  about. The auth listener (`_onAuthEvent`) is registered in every boot
  path and reacts to an ended session with a visible signed-out state.
- **Pushes are refused** until this page has reconciled with the cloud
  (`_pulledFor`). Pending keys flush on `online`, on focus / visibility
  (throttled; never under an open modal or a focused field — `_uiBusy`),
  from the ☁ button, on a backoff retry timer and before sign-out. "All
  changes synced" is shown only when nothing is pending; the ☁ button
  shows ⚠ and names the stores still waiting.
- **Restore** resets plain-value stores the file lacks to their defaults
  (`_RESTORE_DEFAULTS`) rather than removing them, so the result uploads
  and survives a pull.
- Offline / signed-out mode works fully on localStorage; header shows
  "Offline" AND a persistent red `#offlineBanner` under the header warns
  that nothing is backed up (click → `backToSignIn()` → auth screen).
  Deliberate friction after a real data-loss incident (Aug 2026) — never
  remove or soften it.
- Supabase URL/key default to the baked-in project but can be overridden
  via the settings modal (`wt_supabase_config`; Security invariant #8).
  Semantics remain **per-key, whole-store last-writer-wins** — the ledger
  is not merged record by record; what changed is that the losing copy is
  always kept. Verified on the live project (Dec 2026): no triggers on
  `user_data`, `data` is `jsonb`, RLS on with `auth.uid() = user_id`.
- Scenarios 09, 38, 39, 50, 51, 55 and 56 enforce this against the simulated
  backend `suite/_fakesb.js` (switches for jsonb key order, a timestamp
  trigger, server clock offset, Postgres stamp format, delays, lost
  responses and failures). The real service cannot be reached from the
  build sandbox — treat a change here as unverified until checked live.

## Task → grep anchor quick reference

| If the task touches… | Start by grepping… |
|---|---|
| Personal tasks, recurrence, timers | `function renderTasks`, `renderWeekPlanner`, `confirmComplete`, `nextRecurrenceAfter` |
| Task modal sections / inline notes / retired waiting | `_editSecToggle`, `_syncEditSecButtons`, `_migrateTaskWaitingNotes`, `task-note-inline` |
| Per-occurrence recurrence actions (skip/move/catch-up) | `skipRecurOccurrence`, `openRescheduleModal`, `confirmReschedule`, `catchUpRecurrence`, `_recurMissedDates`, `_recurFirstOnOrAfter`, `_occDate` |
| Steps (task `blocks[]`): editor, logging, lock-in, rows, checklist | `openBlockCompletionModal`, `_renderBlockEditor`, `_syncStepsSummary`, `stepAddFromInput`, `stepsSpaceEvenly`, `blkAutoFill`, `_blkUpd`, `_childPlannedHours`, `blocksBadgeHtml`, `_stepsChecklistHtml`, `_blockRef` |
| Step people (assign a step, capacity, Team rows, waiting-on) | `_stepWho`, `_stepTheirs`, `_stepsOwnPeopleHours`, `_stepsTheirsOpenHours`, `_stepWaitingOn`, `_taskWaitingOn`, `stepWhoMenu`, `showStepAssignDropdown`, `stepWhoToggle`, `_stepAssignToast`, `_stepAssignBtn`, `_stepSetDoneFromTeam`, `showDelegatedStepStatusDropdown`, `_stepId` |
| ☰ List order / drag-reorder (tasks and steps) | `_projRowKeys`, `_projRowCmp`, `reorderItemInSection`, `reorderStepInTask`, `_projDropOnStep`, `dropItemToSubCode`, `_projCapDropAssign`, `_dragItemData` |
| Milestones / task-form preview | `editMilestone`, `_syncMilestoneUi`, `_syncEditPreview`, `milestone` |
| Pinch points / team room | `_tlPinch`, `_tlPinchHtml`, `_teamRoomWeek`, `personWeeklyCap` |
| Completion modal defaults / guards | `_compDefaultDate`, `_compNeedsProject`, `_dateChipsHtml`, `_setDateChips`, `openCompletionModal`, `openBlockCompletionModal`, `confirmComplete` |
| Log form / log from anywhere | `openAddTsEntryModal`, `logFormSubmit`, `_logKeepOpen`, `_logFinish`, `_logPlainEntry`, `_logCandidates`, `_logPickMode`, `logFromTimer`, `logTimeFor`, `headerLogBtn`, `tsEntryModal`, `saveTsEntry` |
| Typed hours / timer pre-fill | `_parseHours`, `_readHoursInput`, `HOURS_MAX_ENTRY`, `_timerPrefill`, `_timerSecs`, `_setTimerWarn`, `_timerDeleteOk` |
| Timesheet entry locks / "No project" | `_tsEntryLockKind`, `_tsEntryActionHtml`, `_tsKeepOption`, `_ledgerProjCode`, `_ledgerProjKnown`, `alloc-noproj-row`, `_tsaEntryLocked` |
| Overdue carry-in / one "late" / past open work | `_openWorkBefore`, `_lateWork`, `_carryInItems`, `_carryInRows`, `_carryInHours`, `allocGetCarryIn`, `allocGetAllProjectCarryIn`, `lateNoProgram`, `_ffOverdueFlex` |
| Spread shares in My Tasks / after-deadline drops | `_spreadExtra`, `_spreadRowShare`, `_spreadContEls`, `_afterDueToast`, `_stepAfterDueToast`, `extraLoad` |
| People rename / delete, sub-code and project delete, Undo | `_renamePersonEverywhere`, `_personNameProblem`, `_personBlockingItems`, `setPersonWeeklyCapByIdx`, `_subCodeUsage`, `_removedSc`, `_registerUndo`, `_undoLast`, `_undoSlot`, `_boardTaskName` |
| Hours words / setup names / icon labels | `_labelIconControls`, `_queueIconLabels`, `_iconLabelShort`, `openAddTaskForProject`, `openManageProjectsModal` |
| Keyboard (Escape / Ctrl+Z / Enter) | `_escCloseTopmost`, `_escLayers`, `_escCloseModal`, `_isTextEditable`, `_ENTER_SUBMIT` |
| Storage shape guard / recovery / backup validation | `_STORE_SHAPES`, `_STORE_LABELS`, `_shapeGuard`, `_quarantineStore`, `_showStoreNotice`, `_wtShowRecovery`, `_validateBackup`, `_BK_CLEAR_EXEMPT`, `importBackup`, `wt_quarantine` |
| Supabase address override / reserved keys / handler args | `_renderSbWarning`, `sbResetToDefault`, `_validSbUrl`, `_hasProj`, `_safeNewProjKey`, `_isReservedProjKey`, `jsArg` |
| ADHD ergonomics (capture/inbox, wins, focus, day-fit) | `quickCaptureAdd`, `_celebrateWin`, `_focusMode`, `_fitStatus`, `_startNextQueue` |
| My Tasks list shape (parked far weeks, single heading row, free-days line, row ⋯ menu) | `renderParkedStub`, `_focusPeek`, `_focusPeekToggle`, `renderFutureWeek`, `listHeadEl`, `week-free-days`, `taskRowMenu`, `_taskRowMenuPick`, `stepRowMenu` |
| Team board, statuses, relay/hand-offs | `renderTeamBoard`, `relayStatusInfo`, `_relaySync`, `relayAdvance` |
| Person-board allocation meters / meetings column | `personAllocKey`, `_personCompletedHoursByCode`, `openPersonAllocModal`, `BOARD_COLS` |
| KME mirror tasks / My-Tasks ↔ Team link | `_syncBatonMirror`, `_closeBatonMirror`, `_auditBatonMirrors`, `_taskRelayPassBtn`, `_deliverableId` |
| Session/subtask retirement (one-time conversion at init) | `_migrateBigProjsToTasks`, `_BP_BACKUP_KEY`, `wt_bigprojs_premigration`, `_cloudLoadFailed`, `docs/session-retirement-plan-2026-12.md` |
| Task/session → deliverable hand-off (delegation) | `_handoffCreateDeliverable`, `handoffTaskAsDeliverable`, `handoffSessionAsDeliverable`, `delegatedTo`, `capDelegateItem` |
| Billing / logged hours | `_logRelayLeg`, `_relayLegRef`, `_relayStageBilled`, `_relayStageLeft`, `wt_completed`, `roundToQuarter`, `enforceQuarter`, `_rollBucket` |
| Timesheet bars & colors | `renderTimesheet`, `renderTsCapacityBar`, `mCls`, `wCls`, `payPeriodOf` |
| Capacity planner / drill-down / scheduler | `renderCapacity`, `_capWinOffset`, `_capWindowMonths`, `_capOffsetFor`, `capOpenMonth`, `plannedItems`, `capMoveItem`, `capDelegateItem`, `_allocHold`, `_capAssignOne` |
| Forward fill / what-if / time off & overhead | `forwardFill`, `_ffOverdueFlex`, `ffWhatIf`, `_renderForwardFill`, `_ffDetailsHtml`, `ffCommit`, `_ffDayCap`, `openTimeOffModal`, `timeOffAdd`, `setOverheadWeekly`, `wt_time_off`, `wt_overhead_weekly` |
| Allocations / Excel import / rollovers | `renderAllocations`, `handleAllocImport`, `allocKey`, `_rollRemainingForward` |
| Timesheet audit import (spreadsheet ↔ ledger) | `handleTsAuditImport`, `_buildTsAuditPlan`, `_tsaComputeGroups`, `_tsaActiveRows`, `_commitTsAuditPlan`, `_tsaEntryLocked`, `_tsaParseHours`, `_tsaParseDate`, `_tsaRealDate`, `_tsaDetectColumns`, `_tsaIsTotalsRow`, `_tsAuditUndo` |
| Import row ↔ project matching / merge suggestions | `_matchProject`, `_suggestProject`, `_parseBillingCode`, `_aipSetRowProj` |
| Reconcile view (plan vs budget, one month) | `_renderAllocReconcile`, `_allocProjMonthTotals`, `_allocReconShift` |
| Projects & metadata | `renderProjects`, `renderProjCodeContent`, `wt_projects_meta` |
| Boards / stickies / 2×2 sort (Projects tab default view) | `renderProjBoards`, `_boardsForProject`, `_ensureBoards`, `boardAddCard`, `boardCaptureSubmit`, `_boardCardHtml`, `_bcPointerDown`, `boardCardEdit`, `boardCardMenu`, `_boardSetQuadrant`, `boardSlide`, `_boardSave`, `_setProjView`, `BOARD_QUADS` |
| Meeting boards / 📅 Meetings list | `_projMeetings`, `_meetingInfo`, `boardOpenMeeting`, `boardGoMeeting`, `_boardMeetingsHtml`, `_boardTogglePast`, `meetingTaskId` |
| Docket (virtual live cards) / priority by quadrant / Ideas tray | `_boardDocket`, `_boardDocketHtml`, `_boardVirtual`, `_boardCardById`, `_boardMaterialize`, `_boardIsDocketItem`, `_boardSetItemPriority`, `BOARD_PRI_QUAD`, `BOARD_QUAD_PRI` |
| Assign / baton from anywhere | `showBatonMenu`, `_batonBtn`, `_assignBtnFor`, `showHandoffDropdown`, `showTaskAssignDropdown`, `showAssignDropdown`, `relayAdvance`, `relayBack` |
| Linked cards / promote / pin / meeting cards / heading rollups | `boardPromoteCard`, `_boardTaskFromSelection`, `boardPinItem`, `_boardPinBtn`, `_boardRefResolve`, `_boardRefOpen`, `_boardHeadingRollup`, `boardAddMeeting`, `_boardSafeUrl`, `boardRevealCard`, `_boardOriginChip`, `_boardCard`, `createdAt` |
| ⌂ Dash / "This week" strip / command-panel tiles / program signals | `renderProjDash`, `_weekStrip`, `_weekStripHtml`, `_weekStripGo`, `_projSignals`, `_SIG_RANK`, `_sigBurnHtml`, `_sigNextHtml`, `_sigBatonHtml`, `_scTileHtml`, `boardTogglePanel`, `wt_board_panel` |
| ▬ Timeline / bars / relay segments / meeting bubbles / Start & After fields | `renderProjTimeline`, `_tlItems`, `_tlRowHtml`, `tl-mtg`, `_tlCollapsedSummary`, `_stepWhoCompact`, `_tlDerivedStart`, `_tlToggleProj`, `_tlToggleDone`, `_populateDependsOn`, `editStart`, `editDependsOn`, `dependsOn`, `createdAt` |
| Cloud sync / auth | `SYNC_KEYS`, `cloudSave`, `loadFromSupabase`, `_pullFromCloud`, `_pushKey`, `_pushKeyNow`, `_sbCanCas`, `_flushPending`, `_refreshFromCloud`, `_uiBusy`, `_syncPendingKeys`, `_bkRead`, `_bkSet`, `_valHash`, `_canon`, `_stampEq`, `_asideAdd`, `_ASIDE_BUDGET`, `_heldRecs`, `_isHeld`, `_dropHold`, `downloadSetAside`, `_lastSeenRaw`, `_mergeStale`, `_mergeById`, `_mergeMap`, `_mergeNames`, `_intoPlace`, `_syncNameSet`, `_NAME_SETS`, `_stripNul`, `_scheduleLocalReload`, `_firstChoiceFor`, `_syncGuardUser`, `_syncSwitchApply`, `_syncRecordUser`, `_askFirstSignIn`, `_runStartupMigrations`, `_onAuthEvent`, `_authErrMsg`, `_RESTORE_DEFAULTS`, `_syncUi` |
| In-app orientation / ⓘ help | `INFO_COPY`, `infoIcon`, `showWelcome`, `_TAB_TIPS` |
| Tabs / navigation | `_switchTab`, `data-tab` |
| Theming (light-only) | `applyTheme`, `data-theme`, `:root` |
| Person pill colors | `personColor`, `_personHueSat`, `wt_person_colors`, `renderPersonMetaList` |

## Working on this codebase

- **SOP — updating CLAUDE.md is part of the change.** This file is the
  contract for every future session; one that describes the previous version
  of the app is a bug. When a change adds or alters an invariant, a
  deliberate "looks wrong, isn't" behavior, an SOP, a data-model field, a
  preference key, or a subsystem entry point, update the matching section
  here **in the same commit** — new grep-worthy functions go in the anchor
  table, new quirks go in the invariants lists — and mirror the substance in
  `README.md`.
- **Single-file discipline:** all HTML/CSS/JS changes go in `index.html`. Docs go in `docs/`.
- **`README.md` is the human-facing mirror of this file** (for GitHub
  visitors). When structure changes here, keep it in sync.
- **New persistent state?** Add the key to `SYNC_KEYS` if it should follow the
  user across devices; use the `load`/`save` wrappers, never raw `localStorage`.
  **`load()` is shape-guarded** (Dec 2026 audit): add every new store to
  `_STORE_SHAPES` and `_STORE_LABELS`. A wrong-shaped stored value reads as
  the fallback (an empty container when the fallback is `null`), its raw
  text goes to the device-local `wt_quarantine` (never in `SYNC_KEYS`), and
  the user is told once (`_showStoreNotice`) — one bad value used to blank
  the whole app. If `initApp` still throws, `_wtShowRecovery` shows a
  recovery screen (download stored data / restore a backup); it is a
  separate small `<script>` on purpose so it works when the main one
  fails. Never "simplify" `load()` back to a bare `JSON.parse`. Scenario 40.
- **Touching relay, the My-Tasks mirror, or team-board status?** Read
  `docs/team-relay-and-kme-flow.md` first and append to its intent log.
- **Touching any calculation?** Read `docs/math-audit-2026-07.md` first and
  preserve the invariants above.
- **SOP — delegation surfaces stay mirrored across tabs.** Every entry modal
  for personal work (the task modal on My Tasks/Projects — the work-item /
  subtask modal only still opens for un-converted legacy rows) offers BOTH
  delegation weights side by side: **Assign-to pills**
  (lightweight tag — item stays put, right for recurring involvement) and
  **⇄ Hand off as deliverable** (item converts to a `wt_team` relay via the
  shared `_handoffCreateDeliverable`/`_handoffOpenPicker` helpers — never
  reimplement the conversion inline). Anywhere items render with people
  attached, use the same pill language: `delegateTagsHtml` for tagged items
  AND deliverable owners (👤 rows). Adding a new entry surface or item list =
  add both affordances and the pills in the same change.
- **SOP — keep the in-app orientation current.** Whenever a feature is added
  or a meter/board changes what it counts, update all three help surfaces as
  part of the same change: (1) the ⓘ popover copy (`INFO_COPY` — one entry
  per component, plain-English "what does this count"), (2) the welcome tour
  (`welcomeOverlay` steps in the HTML + `_WELCOME_STEPS`), and (3) the
  per-tab help panel (`_TAB_TIPS`). Stale orientation is a bug: tips must
  never reference features that don't exist or describe old math.

## Security invariants — DO NOT regress these

These were hardened in a security audit (see `docs/security-audit-2026-07.md`).
A change that "cleans up" or "simplifies" any of them reintroduces a real bug.

1. **Escape user/import data before it hits `innerHTML`.** Any field a user or a
   spreadsheet import can set — project `label`/`billingCode`, project/session
   `name`, sub-code `code`/`label`, person/owner names, `_currentUser` display
   name — MUST be wrapped in `escHtml(...)` when interpolated into a template
   literal that becomes `innerHTML`/`outerHTML`. Task `name`/`notes` (notes
   now render inline on rows — a new sink), board sticky `text`, linked-card
   names (resolved item names + `ref.label`), meeting `url` (also gated by
   `_boardSafeUrl` — only `http(s)://` ever becomes an `href`), board
   titles (sub-code code/label), and session/team `waiting` are already
   escaped; match that pattern. `escHtml` escapes `& < > " ' \``;
   do not "trim" it back down. Values are stored raw and escaped only at render,
   so a missed sink = stored XSS (reachable via a crafted `.xlsx` import).
   When in doubt, escape. Rendering via `.textContent` / `.value =` is already
   safe and needs no escaping.
2. **Free text inside an inline handler goes through `jsArg(value)`, never a
   hand-rolled escape** (Dec 2026 audit). `jsArg` returns
   `escHtml(JSON.stringify(String(value)))` — a complete JavaScript string
   literal that is also safe inside the double-quoted attribute. Write it
   WITHOUT surrounding quotes: `onclick="fn(${jsArg(name)})"`. The HTML
   parser decodes entities before the JS runs, so the old recipe
   (`.replace(/'/g,"\\'").replace(/"/g,'&quot;')`) was bypassable
   (`Kim&#39;);alert(1);//`, `Robin\');alert(1);//` both executed), and
   `'${escHtml(x)}'` inside a handler is equally wrong. Prefer passing an
   index or id (invariant #5); use `jsArg` for person names, tags and any
   other free text where no id exists. Never interpolate a free-text value
   into a handler that then assigns it to `innerHTML`. Scenario 48 clicks
   every people control with hostile names.
3. **`wt_api_key` stays out of `SYNC_KEYS`.** The Anthropic key is device-local
   (localStorage only). Adding it back syncs the secret to Supabase and writes
   it into exported backup JSON. There is a comment on the array — leave it.
   The Brain Dump feature that used the key was removed (Dec 2026); any
   leftover `wt_api_key` is deleted at start-up.
4. **CDN scripts are version-pinned with `integrity="sha384-…"`.** If you bump
   `@supabase/supabase-js` or `xlsx`, you MUST regenerate the SRI hash for the
   new file in the same change or the script silently fails to load and the app
   breaks. Compute from the exact published file, e.g.
   `openssl dgst -sha384 -binary <file> | openssl base64 -A`. The supabase tag
   points at `dist/umd/supabase.js` (not `.min.js`) on purpose — jsDelivr can't
   give a stable hash for its on-the-fly-minified `.min.js`. The page sets
   `<meta name="referrer" content="no-referrer">`. A Content-Security-Policy
   is deliberately NOT set until it can be tested against the live CDNs and
   Supabase — a wrong one blanks the app. Known open item: `xlsx@0.18.5`
   has published vulnerabilities fixed in later releases that are not on
   the pinned CDN path; upgrading needs the new file and its hash.
5. **Dropdown values never ride in handlers.** The generic dropdown
   (`showDropdown`/`_ddSelect`) references items **by index** — values can be
   free text (person names). Don't reintroduce `_ddSelect('${it.value}')`.
   Same family: person names in any inline handler go through `jsArg`
   (invariant #2), and restored-backup project KEYS are sanitized to
   `[a-z0-9_-]` (and never a reserved name — invariant #9) in
   `importBackup` because keys are interpolated into handlers app-wide. The timesheet audit preview follows the same rule for the same
   reason: its group keys embed the spreadsheet's own job label, so
   `_tsaToggleDay` / `_tsaToggleGroup` / `_tsaToggleCollapse` address groups
   and days **by index into `groupsCache`**, never by key. Don't "simplify"
   those back to key arguments — a crafted `.xlsx` label would break straight
   out of the `onchange`.
6. **RLS is the security boundary.** Data is per-user (`auth.uid() = user_id`);
   the baked-in anon key is public and safe *only* because RLS is enforced.
   Don't add tables/queries that bypass it.
7. **Restore validates before it writes** (Dec 2026 audit). `importBackup`
   runs `_validateBackup` first: store shapes must match `_STORE_SHAPES`;
   every id and id reference must match `[A-Za-z0-9_-]{1,100}` or the file
   is **refused** (ids are interpolated into handlers everywhere and
   cross-reference each other, so they are never rewritten); statuses,
   priorities, stage kinds, card kinds, card colours and `ref.type` fall
   back to safe defaults; numbers become finite (else 0); colours must be
   hex; date fields must look like dates. Restore writes **all keys or
   none** — a quota failure rolls everything back and says the device's
   storage is full — and it **replaces**: synced stores the file lacks are
   emptied (except the one-time markers in `_BK_CLEAR_EXEMPT`). **Export
   runs the same validation on the file it just wrote** and says whether
   it can be restored — a backup that would be refused must be discovered
   while the data is still here. Scenario 41.
8. **The Supabase address override is visible and https-only.** A
   non-default address always shows `#authSbWarning` on the sign-in screen
   naming the host, with a one-click reset (`sbResetToDefault`); only
   `https://` passes `_validSbUrl`; changing it asks for a confirmation
   that names the host. Otherwise someone at a shared machine could point
   the sign-in form at their own server and collect the password.
9. **Reserved project keys.** Project keys made from user or import text go
   through `_safeNewProjKey` (`constructor`, `__proto__`, … get a `p_`
   prefix); lookups by user or import text use `_hasProj`; the project map
   `load()` returns has no prototype.
