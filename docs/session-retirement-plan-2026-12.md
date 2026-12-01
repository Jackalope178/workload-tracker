# Retiring sessions and subtasks — audited plan (Dec 2026)

Status: **planned, not started.** The owner decided on Dec 1, 2026 to retire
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
