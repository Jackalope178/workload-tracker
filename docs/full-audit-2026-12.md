# Full audit — December 2026

Seven independent read-only reviews of the whole app (security, billing
math, planning math, logging time, usability, end-to-end flows,
accounts/sync), run on 8 Dec 2026 against commit `6bfe47d`. Each finding
below was reproduced by its reviewer with a probe unless marked
*(reasoned)*. Sync findings were reproduced against a **simulated**
Supabase backend — the real one is unreachable from the build sandbox.

Owner's decisions for this pass: the app stays a personal tool brought to
product quality (the built-in project list and the "KME" label stay), and
sign-up / sync are tested by simulation plus a short live checklist.

Status column: **open** until a fix lands; fixes record the scenario that
now enforces them. Fixes were made on 8 Dec 2026 by six parallel lanes
(sync engine, storage and backup, ledger, planning, functional,
security and keyboard), each reproducing its findings before fixing them.

## A. Sync and data safety

| ID | Sev | Finding | Status |
|---|---|---|---|
| S1 | Critical | Signing in on a new or cleared device wipes the cloud account. Load-time `save()` calls seed empty defaults and stamp them "now"; `loadFromSupabase` then keeps local (newer) and `migrateLocalToSupabase` pushes the empties up. `_syncGuardUser` only trips when a *different* previous user is recorded, not on a fresh device. | fixed — scenarios 38, 50 |
| S2 | Critical | Offline edits are lost after another device is merely opened. `migrateLocalToSupabase` re-uploads on a timestamp tie with `updated_at = now`, so every boot of any device bumps the cloud time past the offline device's edit; its flush then pushes nothing and toasts "All changes synced". | fixed — scenarios 38, 50 |
| S3 | Critical | A stale tab or device overwrites whole stores (each key is one blob; nothing re-pulls during a session). | fixed (re-pull on focus; compare-and-swap writes; losing copy kept) — scenarios 38, 50 |
| S4 | High | Any reload pushes that device's project list over the cloud (unconditional `saveProjects()` / `reconcileProjOrder(true)` at load — same root cause as S1). | fixed — scenario 38 |
| S5 | High | Client clocks decide the winner; 10 minutes of skew lets an older edit win. | fixed for ordinary saves (no clock comparison); clocks still decide a true two-device conflict, and the losing copy is kept — scenarios 38, 50 |
| S6 | High | Sign-out leaves all data on the device; a new sign-up (or sign-in to an empty account) uploads the previous user's data into the new account. | fixed — scenarios 39, 51 |
| S7 | High | A failed save is never retried (only a browser `online` event, a ☁ click or a reload flushes). | fixed — scenarios 38, 39 |
| S8 | High | `boot()` returns before registering `onAuthStateChange` when a session exists, so session expiry is never noticed. | fixed — scenario 39 |
| S9 | Medium | Sign-up messages: the "check your email" text is hidden immediately; an existing email shows a raw RLS error; network errors show "Failed to fetch". | fixed — scenario 39 |
| S10 | Medium | A large restore that hits the storage quota is left half-written and reports "Invalid backup file". | fixed — scenario 41 |
| S11 | Medium | Full local storage silently hides newer cloud data on reload; the next edit pushes the old data up. | fixed — scenarios 38, 51 |
| S13 | Low | `wt_person_capacity` is neither synced nor in backups; restore says "replace all" but keeps keys missing from the file. | fixed — scenario 41 |
| F1 | Critical | A wrong-shaped value in any of ~17 storage keys blanks the app at boot with no way back (`load()` returns whatever parses; `initApp` swallows the crash). | fixed — scenario 40 |
| F2 | Critical | Restore accepts any shape and writes it straight to storage (then F1). | fixed — scenario 41 |

**Independent review of the sync rewrite.** The first rewrite was
rejected by a second reviewer, who made the simulated server behave like
Postgres (jsonb key order, server-side timestamps, delayed and lost
responses) and reproduced four ways it could lose an edit while showing
"synced": two tabs erasing each other's pending marks; an upload in
flight mistaken for another device; the upgrade path discarding a
device's offline edit without a copy; and false conflicts if the server
rewrote timestamps. The repair (scenarios 50 and 51) addressed each, made
writes compare-and-swap, made every losing copy recoverable from
Settings, and was sent back to the same reviewer. The second review
confirmed those fixed and found that a paused ("held") conflict was
re-judged from scratch after the user downloaded the copies, and that a
tab with a form open could save over another tab's change; the third
found that the new two-tab merge could empty a whole store when both tabs
changed a name list or a list with a duplicate id. Each was fixed
(scenarios 55 and 56) and the fourth pass ended with "ship". Three rounds
of independent review each found a real defect that the author's own
tests passed — the simulated backend was only as good as the behaviours
someone thought to switch on.

## B. Billing ledger

| ID | Sev | Finding | Status |
|---|---|---|---|
| L1 | Critical | "↩ Undo Audit" restores a full snapshot of the ledger with no expiry — every entry logged since the audit is wiped. | fixed — scenario 42 |
| L2 | Critical | Log a step → un-tick → log again → click the still-visible Undo: two entries with the same `_blockRef` (double-billed). | fixed — scenario 42 |
| L3 / F6 | High | The manual Timesheet edit/delete ignores locked entries (`_tsaEntryLocked`): a step's entry can be changed or deleted, leaving the step done with no hours anywhere. | fixed — scenario 42 |
| L4 | High | Editing an entry on an archived/deleted project silently saves it with project `''`. | fixed — scenario 42 |
| L5 | High | A task co-assigned with Me set to Complete from the Team tab bills nothing (my hours vanish). | fixed — scenario 42 |
| L6 | High | Relay ↩ Back after a pass keeps the logged entry and re-plans the leg; passing again double-bills. | fixed — scenario 43 |
| L8 | Medium | The manual log form accepts an empty date; the hours then show nowhere. | fixed — scenario 42 |
| L9 | Medium | Allocations totals omit entries whose project is empty or unknown (no "unassigned" row). | fixed — scenario 42 |
| L10 | Medium | Relay legs bill by different rules: `roundToQuarter` (0.35 → 0.5, 0.05 → 0.25), falls back to the `overhead` project, never stamps `_relayRef` (so the lock never applies), date fixed to today, `relayLog` hours differ from billed hours. | fixed — scenario 43 |
| L11 / F17 | Medium | Rolling an overspend forward into a smaller/empty next month creates budget. | fixed — scenario 42 |
| L12 | Low | No upper bound on hours; negative estimates in the manual form; a 20-second timer prefills 0.25h. | fixed — scenario 43 |
| G1 | High | `1,5` is stored as 15h and `1:30` as 130h in both log forms (number input strips punctuation; no ceiling). | fixed — scenario 43 |
| G2 | High | Timer time is lost or double-counted: steps and relay passes ignore the timer; logging a step leaves the task timer to be billed again; a forgotten 20h timer prefills 20h. | fixed — scenario 43 |
| G3 | Medium | Zero-estimate tasks prefill 0.25h; logging 0h through the Log form stores an empty row. | fixed — scenario 43 |
| G4 | Medium | Finishing an overdue task defaults the date worked to its old due date. | fixed (date worked defaults to today, with chips) — scenarios 37, 43 |
| F16 | Medium | Import parsers: `1:75` → 175h, `1e9` → 19, `02/30/2026` accepted as a date. | fixed — scenario 42 |
| F18 | Low | Missing range checks (negative deliverable / stage estimates, 1e9 allocations, negative daily capacity). | fixed — scenario 43 |

## C. Planning and capacity

| ID | Sev | Finding | Status |
|---|---|---|---|
| P1 | Critical | Rescheduling the *current* occurrence of a recurring task deletes it everywhere (the anchor advances past the override). | fixed — scenario 45 |
| P2 | Critical | The forward fill (and so "fits", pinch points and what-if) loses open work dated in the past: past spread shares, past-dated open steps, my step inside a delegated task, relay legs with a past due date. | fixed — scenario 44 |
| P3 | High | Capacity, the header "booked %" and Allocations planned show 0 for work whose placement date has passed (nothing carries overdue work into the current month). | fixed (labelled "overdue carried in" on the current month) — scenario 44 |
| P5 | High | My Tasks shows a spread task's hours on its first day only (day bars, "Free:" lines and parked-week stubs under-report). | fixed — scenario 45 |
| P6 | Medium | Auto-plan double-books a day the task's own step already uses, and plans onto time-off days. | fixed — scenario 45 |
| P7 | Medium | Dragging a task onto a day after its deadline silently rewrites the deadline; a step can be dragged past its task's due date; `capMoveItem` accepts a past month. | fixed — scenario 45 |
| P8 | Medium | "Late" and "fits" disagree (a passed work date with a live deadline is late on the strip, fine in the fill); dated tasks with no project and past-dated steps are never counted late. *(partly reasoned)* | fixed (one `_lateWork`) — scenario 44 |
| P9 | Low | What-if under 0.25h answers nothing; overhead above capacity shows negative room; a recurring task whose first date is off-pattern skips its first natural date. | fixed — scenarios 44, 45 |
| TZ | Decision | `today()` is pinned to America/New_York by design ("to match Newark, DE"). It disagrees with the device's local date when the device is in another time zone, and Allocations uses the device date. Left as is pending the owner's decision. | owner — `today()` stays pinned; Allocations now reads it too (scenario 44) |

## D. Functional bugs

| ID | Sev | Finding | Status |
|---|---|---|---|
| F4 | Critical | A project named Admin, SRC, P2, DOEE, IPP or Charlotte is deleted on the next reload (its key matches a "retired" key that `migrateProjects` removes). | fixed — scenario 39 |
| F5 | High | A deleted built-in project comes back on every reload; `migrateProjects` writes with raw `localStorage`. | fixed (built-ins are no longer re-added) — scenario 39 |
| F7 | High | Renaming a person updates only the roster — every task, step, deliverable, relay stage and allocation keeps the old name. Duplicate names and `Me` are accepted. | fixed — scenario 46 |
| F8 | High | The Undo toast can undo the wrong thing (delete a task, then skip an occurrence: Undo restores the task and leaves the skip). | fixed (one undo slot) — scenario 47 |
| F9 | Medium | Deleting a sub-code has no confirm or undo, and its items vanish from ☰ List. | fixed — scenario 47 |
| F10 | Medium | Deleting a project or a person leaves orphans everywhere, with no warning. | fixed — scenarios 46, 47 |
| F11 | Medium | Archive → "Complete" leaves overdue and undated work open under an archived project. | fixed — scenario 47 |
| F12 | Medium | Five modals ignore Escape (opened with `display:flex`, not `.open`); the help panel and row ⋯ menu also ignore it. | fixed — scenario 49 |
| F13 | Medium | Ctrl+Z inside a text box undoes the last deletion instead of the typing. | fixed — scenario 49 |
| F14 | Medium | Deleting a task with a running timer discards the time silently and leaves the timer strip showing it. | fixed — scenario 43 |
| F15 | Medium | Promoting a long sticky silently truncates it (160 / 1,000 characters). | fixed — scenario 47 |
| F19 | Low | The My Tasks "Waiting on…" filter still filters the retired task field and hides everything. | fixed — scenario 47 |
| F20 | Low | `setPersonWeeklyCap` and `reactivateSubCode` are unreachable; ~20 dead functions. | fixed (weekly capacity reachable; 7 dead functions removed; session code left for Stage C) — scenario 46 |
| F21 | Low | ~15 places fall back to the `overhead` project when none is set. | partly: no `overhead` fallback when logging relay time; other fallbacks left |
| U1 | Medium | Team → By Person shows no person names (group headers hidden). | fixed — scenario 46 |
| U2 | Low | Settings says "Connected" while the header says "Offline"; Enter does not add a person; the "Baton sync" toast is ungrammatical and fires on every load. | fixed ("Enter adds a person" did not reproduce) — scenario 46 |

## E. Security

| ID | Sev | Finding | Status |
|---|---|---|---|
| X1 | Medium | The "dual escape" for person names inside inline handlers is bypassable: `Kim&#39;);alert(1);//` and `Robin\');alert(1);//` both execute on click (11 call sites + `_renderAssignOptions`). The recipe in CLAUDE.md Security invariant #2 is itself wrong. | fixed (`jsArg`, 15 call sites) — scenario 48 |
| X2 | Medium | A crafted backup runs script on restore: ids, `status`, `priority`, `ref.type`, colours and string-typed numbers are not validated and reach attributes/handlers raw. | fixed — scenario 41 |
| X3 | Medium | `xlsx@0.18.5` has known CVEs (prototype pollution on read, ReDoS); fixed in 0.20.x from cdn.sheetjs.com. *(reasoned; needs network to fetch and hash the new file)* | open — needs the new library file and its hash |
| X4 | Medium | The Supabase address can be changed from the sign-in screen without signing in (credential phishing on a shared machine). | fixed — scenario 41 |
| X5 | Low | Project keys `constructor` / `__proto__` break lookups (import and backup). | fixed — scenario 41 |
| X6 | Low | No Content-Security-Policy or referrer policy; Google Fonts via `@import`. | partly: referrer policy added; no CSP (cannot be tested against the live site from the build sandbox) |
| X7 | Low | Dead Brain Dump code still ships; `e.message` reaches `innerHTML` in the settings connection test. | fixed — scenario 48 |
| PRIV | Info | The owner's real project names, billing codes and a year of allocations ship in the public file and are merged into every profile. Kept by the owner's decision (personal tool); would have to go before anyone else signs up. | owner |

## F. Logging from anywhere, and usability

- **No partial logging.** There is no way to log time against a task and
  keep it open; the workarounds double-count (free entry + full plan) or
  take ~9 actions (add a step, date it, tick it).
- **Most screens cannot log at all**: ⌂ Dash, ▦ Boards, Team List / By
  Person, Capacity overview, Allocations, the timer strip. No keyboard
  shortcut; Enter does not submit either log form.
- **Five entry points, three sets of rules** (rounding, date default,
  timer use, locking, button wording differ between the Log form, the
  completion form and relay passes).
- **Eight ways to add a task, eight words for "hours left"**, three doors
  to project/people setup with different names; jargon (baton, relay, leg,
  mirror, hold, pinned, spread, docket, forward fill, pinch point).
- Native `confirm` / `prompt` dialogs in seven places; priority badges
  fail contrast (1.6–2.5 : 1); labels not linked to inputs; phone width
  unusable on Projects.
- **Fixed in this pass:** contrast, label links, Escape / Ctrl+Z / Enter,
  the phone-width Projects layout, the hours parser. **Still open:** a
  single Log form on every screen with partial logging, the vocabulary
  and duplicate-entry-point cleanup, native `confirm` / `prompt` dialogs.
- Recommended design for logging: **one Log form everywhere** (header
  button, `L` key, timer strip, every row's ⋯ menu), prefilled from the
  item / running timer / today, with a **Keep open** option that records
  the time as a done step on the task (reusing the step lock-in, so logged
  + planned never double-counts), one hours parser (`1,5`, `1:30`, `90m`),
  and Stop-timer → log.

## Verified sound

Recurrence sequences (leap years, 29th–31st, 5th weekday, biweekly across
years, DST); forward-fill packing order and what-if on worked examples;
rolling 12-month Capacity totals; pay-period and month totals against a
seeded ledger; relay mirror billing once; text escaping on every screen
for names, notes, labels and import previews; SRI on scripts; RLS policies
in the setup SQL; backup round-trip (except `wt_person_capacity`);
performance at 2,000 tasks (boot 1.7 s, renders < 70 ms).

## Not verifiable from the build sandbox

The live Supabase project (RLS actually enabled, email confirmation,
rate limits, server `updated_at`), real `.xlsx` parsing, GitHub Pages
response headers, and real touch devices.
