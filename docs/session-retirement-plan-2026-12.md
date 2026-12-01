# Retiring sessions and subtasks — audited plan (Dec 2026)

Status: **Stages A and B shipped (Dec 2026); Stage C not started.** See
"As built" at the end for where the build differs from this plan. The
owner decided on Dec 1, 2026 to retire
"big projects" (`wt_bigprojs`: sessions and their subtasks) in favour of
plain tasks with **steps** (`task.blocks[]`). This is the plan from a
read-only code audit run that day. Function names are the anchors; line
numbers drift.

## Why it is safe to do in stages

- The only reachable way to CREATE a session is the `projAddSessions`
  textarea in **+ Add Project** (`openAddProjectModal` →
  `confirmAddProject`). `openAddSessionModal`, `openEditBigProjModal`,
  `saveEditBigProj`, `deleteBigProj`, `addProjMember` and
  `removeProjMember` are already unreachable.
- Subtasks are created by the "+" on a session row (`openAddSubtaskModal`)
  and by ⚡ `autoPlanSessionRemainder`.
- Nothing after the AI brain-dump path creates sessions; the Excel imports
  never do.

## Stage A — hide creation (small, reversible)

Remove the `projAddSessions` textarea (or the whole + Add Project
modal's session half), the session-row "+" and ⚡ buttons. Editing,
completing and un-ticking existing sessions keep working.

## Stage B — one-time migration at init

Run beside `_migrateTaskWaitingNotes`, after the cloud merge. First stash
raw `wt_bigprojs` + `wt_completed` in a device-local
`wt_bigprojs_premigration` (never in `SYNC_KEYS`). **Reuse ids**: task id =
session id, step id = subtask id — that makes the migration idempotent and
protects against a stale offline device pushing old `wt_bigprojs` back.
Then save `wt_bigprojs = []` and keep the key in `SYNC_KEYS` so the empty
value reaches other devices. Toast a summary.

Session → task: `desc`→`name`, `bp.project`→`project`, `subCode` (falling
back to `bp.defaultSubCode`), `date`→`due`, `hours`→`est` (both are totals
including children), and `workDate`, `workSpread`, `allocMonth`,
`priority`, `delegatedTo`, `recurrence`, `timer`, `timerStart`,
`projSortOrder`, `notes`, `status`, `ownerStatus`, `ownerStatusAt`,
`completedAt` by the same name. `waiting` folds into `notes` as `⏳ …`.
`createdAt` stays unset — the timeline must not guess a start.

Subtask → step: `{ id, desc, hours, done, entryId }` with
`date = workDate || date`. For a done subtask with a ledger entry, set
`entry._blockRef = sessionId + '_' + subtaskId`, **keep `_srcRef`**, and set
`entryId` on the step.

### Cases that do not map cleanly

- A subtask with its own `subCode`, `delegatedTo`, `recurrence`,
  `workSpread`, a different deadline, or only a hold month: promote it to
  its **own task** and subtract its hours from the parent's `est` (the
  hand-off guard, Math invariant #7).
- A recurring session with subtasks: every subtask becomes its own task
  (steps cannot live on recurring tasks).
- A done session: keep as `completed: true` + `completedAt` when delegated
  (the person meters read it); never strip `_srcRef` from its entry
  (`_tsaEntryLocked` keeps checking it).
- A done session with open subtasks, a session or subtask with a running
  or non-zero timer, and `bp.members` not on the roster: **do not migrate
  automatically** — leave those in `wt_bigprojs` behind a banner and let
  the owner decide.
- Board ref cards: `{type:'session'}` → `{type:'task'}` with the same id;
  `{type:'subtask'}` → a task ref to its session (or to the task it was
  promoted to). Keep `label`.

### Never automatic

Deleting or editing any ledger entry; stripping `_srcRef`; migrating an
item with a timer; deciding the fate of open subtasks under a done
session; dropping delegated done sessions.

## Stage C — delete dead code (a later release)

Once the store is empty on every device: about 940 lines of
session/subtask-only functions, 650–800 lines of branches inside ~45
shared functions (`renderTasks`, `plannedItems`, `renderTeam`,
`renderProjItemRow`, Capacity and board functions, `confirmComplete`), and
~200 lines of modal HTML — roughly **1,800 lines, about 8% of the file**.
Keep the `session-*` CSS classes (step rows use them) and
`populateSessionDelegatePills` / `toggleDelegatePill` /
`getSelectedDelegatees` (the task modal uses them).

## Docs and scenarios to rewrite with it

CLAUDE.md: the `wt_bigprojs` and `_srcRef` data-model rows, the `_type`
convention, Math #7/#8/#9/#10/#11, invariant #13 (docket, Delegate bin, ref
types, timeline), the anchor table; `docs/team-relay-and-kme-flow.md` and
`docs/math-audit-2026-07.md`. Verify suite: `05-handoff` (subtask steps),
`08-escaping` (move payloads onto tasks), `12-block-locking` (session
lock-in steps), `13-delegation`, `16-proj-completed-toggle` (reseed with
tasks), `25`/`26` (drop the `wt_bigprojs` snapshot), `28-docket` (reseed);
plus a new migration scenario covering idempotency, hours conservation and
entry linkage.

## Not determinable from code

How much real session data exists; whether `bp.members` holds names
missing from the roster; whether session `notes` should stay apart from
`waiting` text.

## As built — Stages A and B (Dec 2026)

Owner's answers before the build: there is no real session data in use, and
project member names missing from the roster should be merged into it.

**Stage A.** ☰ List's "+ Add Project" became **+ Add Task**
(`openAddTaskForProject`), and the session-row "+" (add subtask) and ⚡
(auto-plan) buttons are gone. The Add Project modal, `confirmAddProject`,
`openAddSubtaskModal` and `autoPlanSessionRemainder` are now unreachable and
left for Stage C. Existing rows still edit, complete and un-tick.

**Stage B.** `_migrateBigProjsToTasks()` runs in `initApp()` right after
`_migrateTaskWaitingNotes()`. Scenario `30-session-retirement` covers it.
Differences from the plan above, each deliberate:

- **Timers migrate.** Sessions and tasks store timers the same way
  (`timer` seconds + `timerStart` ms), so a session timer — running or
  paused — moves to the task as is. Only a *subtask* timer has nowhere to
  go on a step, so such a subtask becomes its own task.
- **Only one case is held back:** a done session that still has open
  subtasks. It stays in `wt_bigprojs` exactly as it was and converts on the
  next load after the owner ticks or deletes the open subtasks. There is no
  banner — the migration toast names the count once and the rows stay
  visible in ☰ List.
- **Roster merge is automatic** (the owner said so): names in `bp.members`
  that are not in `wt_persons` are appended.
- **Done sessions.** Mine + has a ledger entry → retired (the entry is the
  record, like any completed task). Delegated, or never billed → kept as a
  task with `completed: true`, so nothing is lost and the person meters
  keep reading `completedAt`. `completedAt` is copied when present and
  never derived.
- **Subtask notes or waiting text.** On an *open* subtask they make it
  "odd" (own task, text in its notes). On a *done* subtask that becomes a
  step they are folded into the step's name (`Draft · keep me`). A
  subtask's *priority* is dropped when it becomes a step — steps have none.
- **People follow a split-off subtask.** A subtask that becomes its own
  task and has no people of its own inherits the parent session's
  `delegatedTo`. Without this, the subtasks of a session handed entirely
  to someone else — which never counted as my load — would have landed in
  My Tasks and Capacity as mine.
- **Done subtasks that cannot be steps stand alone.** A step has no people
  and cannot sit on a repeating or retired parent. A done subtask with
  other people, or under a repeating or retired session, is retired when
  it is mine and billed (its entry is the record) and otherwise kept as a
  task with `completed: true`, so its people and `completedAt` still feed
  the person meters. Under a non-repeating parent its hours leave the
  parent's est once.
- **A dated open subtask under 0.25h** becomes a dated step with 0h and its
  hours stay in the task's remainder: a dated step below a quarter-hour is
  subtracted from the parent but never planned on its day, so the hours
  would otherwise have vanished.
- **A finished session never arrives with a live timer** (`timerStart` is
  cleared on anything done; the accumulated `timer` is kept).
- **A kept project loses its `members` list** once the names are merged —
  otherwise a person removed from the roster later would be re-added from
  it on every load.
- **No conversion on stale data.** Signed in with a failed cloud pull
  (`_cloudLoadFailed`), the conversion waits for a load that succeeds:
  converting stale local data would stamp it newest and push it over the
  cloud copy when the connection returned.
- **Idempotency is id reuse only.** A synced list of converted ids was
  considered and rejected: restoring a pre-migration backup would restore
  the sessions but not clear the list, and the sessions would be silently
  dropped as "already converted". The cost of the simpler rule is the
  known limit below.
- **Safety copy** holds the raw `wt_bigprojs` plus the ids of the ledger
  entries that gained `_blockRef` — not a full copy of `wt_completed`,
  which could exceed the localStorage quota. Up to five copies are kept
  (always the first, plus the most recent).

Behaviour changes to know about:

- An **undated open subtask** planned nowhere before (its hours left the
  parent and landed on no day). As an undated step its hours stay in the
  task's remainder and ride the due date. Capacity can go up by exactly
  those hours.
- **Planned hours follow the sub-code ☰ List showed.** A session with no
  sub-code of its own was listed under its project's default sub-code but
  planned under no sub-code. The task carries the default, so Allocations'
  planned-by-sub-code figures can move from "no code" to that code.
- **A task with `completed: true` now plans nothing** (`plannedItems`).
  This was a pre-existing gap found during the build: a co-assigned task
  marked complete from the Team tab, a task closed by a project close-out,
  or a baton mirror closed by `_closeBatonMirror` kept counting as planned
  load. The conversion relies on the fix.
- **A done session kept as a `completed: true` task no longer shows in
  ☰ List**, which lists open tasks only (done sessions used to show there
  under ✓ Completed and count in the "open / total" figure). It shows on
  the Team tab when delegated and on ▬ Timeline with ✓ Done.
- Ledger entries of retired sessions keep `_srcRef`, so the timesheet audit
  import still treats them as locked, and there is no longer a session to
  un-tick. They can only be changed by editing the time entry directly.

Known limits:

- A stale device that pushes old `wt_bigprojs` back after its converted
  task was **completed** (and so removed from `wt_tasks`) re-creates that
  task as open. A converted task that still exists is recognised and the
  stale session dropped.
- **Sync is last-writer-wins per key, and the conversion moves data
  between two keys.** If another device still has an old tab open (or
  holds newer offline task edits) and saves `wt_tasks` after this device
  converted, the cloud ends with the sessions gone from `wt_bigprojs` and
  the converted tasks gone from `wt_tasks`. The only copy is then the
  device-local safety copy on the device that converted, and there is no
  UI to restore it. Reasoned, not reproduced (it needs two signed-in
  devices). Mitigation: reload the app on every device once after this
  ships.
- Session edits made offline on another device after the conversion (a new
  subtask, a tick) are dropped with the stale copy, because the task id
  already exists. A tick's ledger entry would stay while the task stays
  open.
- Two linked board cards can end up pointing at the same task (a session
  card and one of its subtask cards). Both stay — a duplicate is better
  than a dead card.

Stage C (deleting the session/subtask code) is safe to start once
`wt_bigprojs` is `[]` on every device that still holds data.
