# Validation report: spec 039, ushi-naruse event-driven (in progress)

- **Spec**: specs/039-naruse-idle-cpu.md (issue #77), on herdr-app fork spec 005 (#78)
- **Date**: 2026-12-21
- **Status**: background loops replaced; user-action waits still to do (spec,
  "Still to do"). Spec INCOMPLETE.

## R0: before (mac-laptop, fork build with spec 005)

- **CPU** (`top`, against a no-op stub swapped in for ushi-naruse's `main.js`):
  31.7% → 22.4% → 30.6%. That is about 8.7 points, taken while an agent was
  working: the session doing this work, whose chat streams its replies.
- **Processes:** Herdr's children, sampled with `ps` about 50 times a second for
  60 s: at least 120. That is 31 `herdr-core` (`hc`), 27 `git`, 8 `bash`, 3
  Python, 2 `sh`, 1 `test`, 31 already defunct, and 15 forks of Herdr caught
  before exec. It's a lower bound, since short-lived processes can be missed.
  `eslogger` needs Full Disk Access and `dtrace` is blocked by SIP.
- **Reload:** a reload builds a new instance from the constructor
  (herdr-shell `watch.rs` `reload`), so no load token is needed.

## After (same machine)

**With an agent working** (this session's own chat, t13), counted in the
installed copy:
- before the fork's same-text check: 377 screen reads in about 25 s, mostly
  re-reads of unchanged screens;
- after it: 146 reads in about 40 s, all for t13's live reply (about 3.6 a
  second). The idle chats did no reads.

**With no agent working** (detached runs, so the session was idle):

| 16:10 | Herdr | WindowServer |
|---|---|---|
| ushi-naruse | 8.8% | 70.9% |
| no-op stub | 5.0% | 70.9% |
| ushi-naruse | 8.9% | 70.8% |

- **Counts at 16:26** (installed copy with counters; app at 9.3%): no `check()`,
  render, screen read, `watchTerminal` wake or `nextChange` wake in the window.
- **Main thread** (`sample`, 10 s, 4,840 samples):
  - 86% waiting;
  - other mods' tasks 241 (`quickjs scheduler`, `js_sleeps`), none of them
    ushi-naruse;
  - mod views' prepaint 146 and paint 56.

**So:** ushi-naruse's remaining 3.8 points are the layout of its large views on
frames other mods cause. Fork spec 006 is for that (AC5b).

## Tests

| Platform | Command | Result |
|---|---|---|
| macOS (mac-laptop) | `npm test` | 513 tests, 496 pass, 1 fail (below) |
| Linux, Windows | | not run yet |
| Load | `herdr-app check ~/.config/herdr-app/mods/ushi-naruse` | passed; `herdr-app status` no errors |

- **New:** `tests/latest.test.js` (4 tests): one poke runs once; pokes during a
  run make exactly one more; a run that throws still lets the next poke run;
  with a gap, one timer starts the run once the gap ends.
- **The failure:** `tests/hayami-ws.test.js` "integration: the running service's
  port…". It needs hayami's service, which wasn't running, as in specs 037 and
  038. This change doesn't touch it.

## Not checked yet

- Real window (AC6): suggestion, question, live reply, `/model`, Ctrl+Tab,
  trace, remote chat.
- After a mod reload (AC7).
- The released-app notice (AC8).

## Security

No new dependencies. No new input parsing from outside the process. No secrets.

## Bug: a chat on another machine stopped following its terminal (2026-12-23)

Seen on linux-desktop: a chat whose agent runs on another machine showed nothing
new while the terminal printed pages, until the next message was sent.

- **Cause:** `watchTerminal` throws at the call, not as a rejected promise, when
  no pane in the window holds the terminal (for example a new chat's agent
  before it is placed). `followTerm` made the call outside its `try`. The throw
  ended the watch loop with no message and no retry: `watchError` was never set,
  so `check()` never asked for a retry. The app logged it as `unhandled rejection
  in gpui.spawn: herdr.watchTerminal: terminal …/t5 has no pane in this window`.
- **Why it stopped the whole chat:** a log on another machine is read again only
  after activity, which the terminal watch reports. With the watch gone, only
  sending a message woke the reader.
- **Fix (`main.js` `followTerm`):** the call is inside the `try`. The error is
  shown in the chat, a change to the panes retries it (as R4 meant), and the
  retry reads the screen and the log once at once, for output that came
  meanwhile.
- **Tests:** `main.js` has no harness (it needs the app's runtime). `npm test`:
  496 passed, 1 failed (the hayami integration test needs the hayami service
  running; unrelated).

## Rollback

Revert the commit and run `./install.sh`. ushi-naruse then needs only the
released app's API again.
