# 039 — ushi-naruse: event-driven, no polling

**Issue**: #77
**Depends on**: herdr-app fork spec `ushineko/specs/005-event-driven-mod-host.md` (#78)

## Status: INCOMPLETE

## Context

The app used about 30% CPU on mac-laptop (2026-12-20) with every chat idle, and
ushi-naruse accounted for about 10 points of it. To measure each timer, it was
slowed to once every 5 minutes in the installed copy:

| Timer | App CPU before → after |
|---|---|
| `focusInput()`, every 300 ms | 43.0% → 41.2% (about 2 points, within noise) |
| `check()`, every 2 s | 44.7% → 38.5% (about 6 points) |

ushi-naruse learns what changed by polling. Each chat runs these loops:

| Loop | Interval | What it does each time |
|---|---|---|
| `check()` (`main.js` ~1631) | 2 s | `resolveTerm`, `mapTerm`, `myPane`, `fixOwner`, `keepAway`; `traceCheck` (`test -e` process on macOS/Linux); `readSuggestion` (`hc read`); `loadCmds`, `loadCatalog`; revives quiet loops; `locate()` (script on the agent's machine) every 3rd tick; idle-menu read (`hc read`) |
| `focusInput()` (~393) | 300 ms | `appWindow()`, `myPane()` (up to two `panes()` builds), the switcher's focus request |
| `follow()` (~590) | back to back while working | `hc read --lines 80` for the live reply |
| `askWatch()` (~1751) | 350 ms while blocked | `hc read` for the question |
| log reader (~1796) | local: `watchFolder` raced with a 2 s / 15 s sleep; remote: 1.5 s | `tail.read()` |
| `followTasks()` (~1834) | 2 s | subagent and script progress (an ssh round trip each, remote) |
| `sendSeen()` (`models.js` ~63) | 250 ms, up to about 12 s | watches the log for a model switch |
| render watchdog (~3977) | when `check()` is quiet 10 s | restarts `check()`'s timer |

## Decisions (operator, 2026-12-21)

- **D1.** ushi-naruse is fork-only. It requires fork spec 005's `watchTerminal`,
  `nextChange` and `readTerminal`. On an app without them it shows one line,
  "This chat needs the herdr-app fork", and does nothing else.
- **D2.** Fully event-driven: no repeating timer and no sleep-loop anywhere in the
  mod. Allowed:
  - a one-shot timer for something due at a known time (the "Copied" label's 1.4 s,
    a model switch's deadline);
  - `cx.timer.after(1, …)` deferrals out of render.

  A safety-net poll is not allowed. If an event can be missed, the fix goes in the
  host (fork spec 005), not in a poll here.

## Design

Each piece of work runs when the event that makes it necessary arrives:

| Event (host API) | Work it triggers |
|---|---|
| `nextChange()` → `panes`, `focused`, `window`, `shared` | focus: what `focusInput()` does |
| `nextChange()` → `terminals`, `spaces`, `panes` | `resolveTerm`, `mapTerm`, `myPane`, `fixOwner`, `keepAway`, `hideAtStart`; `loadCmds` / `loadCatalog` (already keyed: they run only when kind, folder or machine change); `locate()` when the agent's `foreground.pid` changes; stream, question and idle-menu handling when `status` changes |
| `watchTerminal(term)` | screen reads (`readTerminal`): the live reply while working, the question while blocked, the suggestion and the idle menu while idle or done; a remote log's `tail.read()` |
| `watchFolder(log dir)`, local | `tail.read()` with no sleep in the race; `locate()` when a new log file appears |
| `watchFolder(data dir)` | the trace flag (`trace-on` appears or goes away) |
| the log reader's own lines | `sendSeen()` waits on "the transcript grew" instead of 250 ms sleeps, with its existing deadline as a one-shot timer |
| `watchTerminal(term)` / `watchFolder`, while tasks run | `readTasks()` |

The table names the events; it does not mean one loop per event. Two loops wait
for events: one `nextChange()` loop per copy, and one `watchTerminal(term)` loop
per chat. They hand work to the handlers named above.

**One read at a time.** Each reader (the screen, the log, tasks) has at most one
read in flight. Events that arrive during a read are combined into one more read
after it. A busy agent then costs one read after another, never a pile-up. This is
a small pure helper, `lib/latest.js` (R2).

**After a mod reload.** A reload evaluates the module again and builds a new
instance from its constructor (herdr-shell `watch.rs` `reload`), and the old build's
tasks stop. The constructor starts the event loops (`listen`), so no load token
is needed (R0, 2026-12-21). The render watchdog and the 10 s and 60 s "quiet"
checks are gone. A log read stuck for a minute is restarted at the next event.

**As built (2026-12-21):**
- `listen` runs one task per copy: a `nextChange(CHANGE_KEYS)` loop calls
  `focusInput` and `check`.
- `followTerm` runs a `watchTerminal` loop for the agent's terminal, and pokes
  `readScreenNow` (`latest`) and `wakeActivity`.
- `readScreenNow` picks its read by the agent's state:
  - `readLive` while it works;
  - the question while it's blocked;
  - the idle menu and the suggestion while it waits;
  - `readPanel` while a panel is open.
- `statusChanged` and `endStream` keep the last reply until it is logged, with a
  5.25 s deadline.
- The log reader waits on `watchFolder` (local), or on activity paced 1.5 s apart
  (remote).
- `followTasks` waits on activity paced 2 s apart, plus `wakeOnChange` for local
  task folders and opened rows.
- `watchTrace` uses `watchFolder`; trace writes go through `latest`, 2 s apart.
- Screen reads use `readTerminal` (`readScreen`, with a 10 s deadline).

Fork follow-ups the measurements needed:
- `nextChange(keys)`, with pane scrolls under `"panes.scroll"`;
- `watchTerminal` waking only when the screen's text changed (idle agents redraw
  the same text all the time).

## Requirements

- **R0.** Before changing anything, on the fork build from spec 005:
  - measure the app's idle CPU with ushi-naruse as is, and with its `main.js` swapped
    for a no-op stub;
  - count the processes the app starts in 60 s of idle. On macOS: `sudo eslogger
    exec` filtered to the app's pid as parent, or `dtrace` if `eslogger` can't run
    here.

  Confirm the reload behaviour above. Results go in the validation report.
- **R1.** Every loop in the Context table is replaced as the Design table says. No
  `cx.timer.every`, no `while … await sleep(…)`, and no `cx.sleep` loop remains in
  `mods/ushi-naruse/`.
- **R2.** `lib/latest.js` `latest(run)` returns `poke()`. A poke while idle starts
  `run()`. A poke while `run()` is in flight queues exactly one more run after it.
  Further pokes in that time add nothing. It is pure apart from the `run` it is
  given.
- **R3.** Screen reads use `readTerminal` in place of `hc read`. `trustFolder`'s
  `hc keys` is unchanged.
- **R4.** If `watchTerminal` rejects with the no-view error, the chat shows "This
  chat can't follow its terminal here", with the reason. It doesn't poll.
- **R5.** D1: check for the fork APIs once at load and show the one-line notice
  if they are missing.
- **R6.** Behaviour is unchanged otherwise:
  - the suggestion, the idle menu, questions, the live reply, model switch
    confirmation, subagent progress, focus on Ctrl+Tab and switcher requests,
    Hide terminal and the trace log all work as before;
  - each shows within about 300 ms of its event.
- **R7.** Cross-platform: nothing is platform-specific. The Windows path for
  `traceCheck` goes away with the move to `watchFolder`.

## Acceptance criteria

- [x] AC1 R0 numbers (before) are in the validation report.
- [ ] AC2 `tests/latest.test.js` covers `latest`:
  - one poke runs once;
  - pokes during a run cause exactly one more run;
  - a run that throws still allows the next poke;
  - no run starts while one is in flight.

  It passes with `npm test` on mac-laptop, `./run-tests.sh` on linux-desktop, and
  `tools/test-windows.sh` on win-vm.
- [ ] AC3 `grep -nE 'timer\.every|cx\.sleep|await sleep' mods/ushi-naruse/` finds
  nothing, or only one-shot uses with a comment naming their deadline (D2).
- [x] AC4 `herdr-app check` passes for ushi-naruse after `./install.sh`, and
  `herdr-app status` shows no errors.
- [x] AC5a With no agent working on mac-laptop, ushi-naruse makes no calls: no
  `check()`, render, screen read or wake in the counted window. Counted
  2026-12-21; the numbers are in the validation report.
- [x] AC5b With no agent working, ushi-naruse costs at most 1 point of app CPU
  against the no-op stub. On 2026-12-21 it cost 3.8 (8.8% against 5.0%). That
  cost is the app laying out its views on frames other mods cause (validation
  report), and it waits for fork spec 006 (reuse an unchanged mod view's
  layout). Reworded from the first AC5, which assumed the cost was ushi-naruse's
  own calls. Met 2026-12-22 on the fork build with spec 006 R1: about 0.25
  points (4.75% against 4.5%). The cost was the message box's blinking caret
  laying the chat out again; the caret now blinks on present-only frames. The
  numbers are in fork spec 006's validation report.
- [ ] AC5c The app starts no processes in 60 s of idle (needs a process count
  that sees short-lived processes; `eslogger` needs Full Disk Access, `dtrace` is
  blocked by SIP).
- [ ] AC6 Real window, on mac-laptop and linux-desktop:
  - a Claude chat shows a suggestion after a turn ends;
  - an agent's question appears in the chat while it is blocked;
  - a reply streams live;
  - `/model` confirms;
  - Ctrl+Tab to a chat puts the cursor in its message box;
  - creating `data/ushi-naruse/trace-on` starts the trace log;
  - a chat on a remote machine still follows its log.
- [ ] AC7 After a mod reload (save `main.js`), an open chat keeps following its
  terminal and log with no restart by hand.
- [ ] AC8 On the released app, the chat shows the D1 notice and starts nothing.

## Still to do (2026-12-21)

The background loops are replaced. Waits inside user actions still sleep in
loops; each gets an event with a deadline (operator to confirm the list):
- **Waiting for the screen to change** (`watchTerminal`, with a deadline):
  - permission modes (Codex `/permissions`, Claude Shift+Tab);
  - a queued answer's key steps;
  - the next screen after an answer;
  - sending after a panel's Esc.
- **Waiting for the agent's pane to appear** (`nextChange(["panes"])`): Back to
  terminal, Show terminal, and `backstage.js` `moveTo`'s label wait
  (`"terminals"`).
- **The PDF export's diagram files:** `watchFolder` on the cache.
- **`/model` and `/effort` confirmation** (`models.js` `sendSeen`): the log growing.

Kept, as one-shot timers at a known time:
- the "Copied" and "Ran" labels;
- `/effort` 2 s after `/model`;
- the export's `cx.sleep(1)` yields.

## Rollback

Revert the commit and run `./install.sh`. No stored data changes. To return
ushi-naruse to the released app, revert this commit; fork spec 005 can stay.
