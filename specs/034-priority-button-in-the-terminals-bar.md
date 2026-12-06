# 034 — a priority button in the terminals bar

**Issue**: #71

## Status: COMPLETE

## Context

Some machines keep background work in panes (builds, agents) off the CPU cores
that games and the desktop need. On one Linux machine this is done by pinning the
app's pane units to the efficiency cores. A build at full parallelism took a game
from 130 fps to 20–60 fps until it was pinned; pinned, the game held its frame
rate and the build ran about 20% slower. The operator wants a one-click unlock for
the times a build in a pane should have the whole machine, and a way to see
whether it is currently unlocked.

How a machine prioritises work is specific to that machine: its CPU, its
scheduler, its tools. herdr-mods is public, so the mod must not know any of that.
It runs commands the user configures and shows what they report. A machine with no
configuration shows nothing.

The terminals bar (terminals-bar-proc) already carries window-level toggles at its
right end: the dock buttons (spec 020). This button follows their pattern.

## Decisions (operator approved, 2026-12-06)

- **D1. Placement.** The terminals bar's right end, just left of the two dock
  buttons, with the same size, chip and dimming (spec 020 D1/D2). The icon is
  lucide `gauge`, as an svg in the mod's folder.
- **D2. A lit button means unlocked.** Locked is the resting state for a
  configured machine, so it rests dim. `mixed` shows lit, with the tooltip saying
  so. `none` (nothing to act on) shows dim.
- **D3. Click toggles.**
  - Locked → `unlock` with the config's `default_duration` (none means no limit).
  - Unlocked → `lock`.
- **D4. Right-click menu.** "Unlock for <d>" for each configured duration,
  "Unlock (no limit)", and "Lock". The current state is shown as a disabled first
  row, for example "Unlocked · re-locks at 14:30".
- **D5. Tooltip.** The state, the re-lock time when there is one, and the click
  action, for example "Priority: locked. Click to unlock for 2h".
- **D6. Polling.** `status` runs once at start, every 10 s, and right after any
  click (with a 5 s `exec` timeout). A command that fails, or output that doesn't
  parse, makes the button dim with a warning tooltip that carries the first line
  of the error. Nothing is thrown.
- **D7. Name.** "Priority" in the UI. The config file is
  `~/.config/herdr-mods/priority.json`, beside `external.json`.

## Requirements

- **R1.** `lib/priority.js`, pure (no herdr imports):
  - `commandsFor(config, platform)`: the `{status, lock, unlock}` argv arrays for
    the platform, or null when the config is missing, malformed, or has no entry
    for the platform. `unlock` takes `{duration}` placed into its argv (a
    `{duration}` token, dropped when there is no duration).
  - `parseStatus(stdout)`: gives `{state, relockAt}`, or `{error}`. `state` must
    be one of `locked`, `unlocked`, `mixed`, `none`. `relockAt` is epoch seconds,
    or null.
  - `tooltip(status, now, defaultDuration)` and `menuRows(status, durations)`:
    the text for D4 and D5.
- **R2.** terminals-bar-proc reads the config at start and on each poll (so an
  edit applies without reinstalling), draws the button per D1 and D2, polls per D6,
  and runs commands with `exec` (argv form, no shell).
- **R3.** `config/priority.example.json` shows the shape with neutral
  placeholder commands. README names the file and explains that the button
  appears only when it is configured.
- **R4.** `mod.json` lists the lib, and `herdr-app check` passes.

## Acceptance criteria

- [x] AC1 `node --test tests/priority.test.js` covers the following, and passes on
  linux-desktop (`./run-tests.sh`), mac-laptop (`npm test`) and win-vm
  (`tools/test-windows.sh`):
  - `commandsFor`: missing config, malformed config, a missing platform, and
    duration placement.
  - `parseStatus`: every state, `relock_at` present and absent, bad JSON, and an
    unknown state.
  - Tooltip and menu text.
- [x] AC2 No config: in the real window on linux-desktop, the terminals bar looks
  exactly as before (`herdr-app shot` compared with one taken before the change),
  and `herdr-app status` shows no errors.
- [x] AC3 With the operator's config on linux-desktop:
  - The button reflects `locked` and `unlocked` as they change outside the app,
    within one poll.
  - Clicking unlocks for the default duration and the tooltip shows the re-lock
    time. Clicking again locks.
  - Each right-click menu row runs its command. This is checked against the
    command's own `status`, not only the button.
- [x] AC4 A failing `status` command (for example, a missing binary) gives a dim
  button with the warning tooltip. The bar keeps working.
- [x] AC5 mac-laptop with no config: the bar is unchanged. Windows is a
  compatibility target, covered by the unit tests only (as with spec 013).

## Risks & Assumptions

- **The mod runs whatever the user configures.** That is the point, and it is the
  user's own file in their own home. The mod uses argv `exec` and never a shell
  string, so a duration from the menu cannot inject anything.
- **Polling every 10 s costs one process spawn per poll.** The cost is small, and
  `cx.timer.every` is what the hayami mod already uses.
- **Rollback:** revert the commit. Without a config file the mod draws nothing new
  anyway.

## E2E Test Plan

- **linux-desktop, default home:**
  1. Install with `./install.sh --home ~/.config/herdr-app --link ~/.config/herdr-app-work`.
  2. Take a `herdr-app shot` of the bar without a config (AC2).
  3. Add the operator's config and run the AC3 steps, reading the configured
     command's `status` after each action.
  4. Rename the configured binary to check AC4, then restore it.
- **mac-laptop:** install, then compare a shot of the bar with none taken before
  (AC5).
- **win-vm:** `tools/test-windows.sh` (AC1).

## Progress

- 2026-12-06, linux-desktop:
  - R1–R4 done. `tests/priority.test.js` has 12 tests; `./run-tests.sh` gives 489 tests, 0 failures.
  - `herdr-app check` passes, and `herdr-app status` shows no errors.
  - AC2: with no config, a shot of the bar's right end is identical to one taken before the install.
  - AC3: the operator's config (a `status --json` / `lock` / `unlock {duration}` tool):
    - Unlocking and locking from outside the app lit and dimmed the button within one poll.
    - The operator's clicks unlocked for the 2h default (the command's own `status` showed re-lock +2h), then locked.
    - The menu's "Unlock for 30m", "Unlock (no limit)" and "Lock" each ran their command, confirmed against `status`.
    - On the first try, "Unlock for 30m" did nothing. The popup read its config itself and, until that finished, had only some rows and no commands. Fixed: the bar passes its last reading into the popup (`props.prio`), so the full menu is there from the first frame.
  - AC4: `status` pointed at a missing binary gives a dim button while the machine was actually unlocked. The bar keeps working, and `herdr-app status` shows no errors.
- 2026-12-06, win-vm: `REF=HEAD tools/test-windows.sh` gives 489 tests, 0 failures from this change. The priority tests pass. The one failure is the hayami integration test ("the port does not answer", no hayami service on the VM), which fails the same way on origin/main without this change.
- 2026-12-06, mac-laptop: `npm test` gives 489 tests, 0 failures. An earlier run had one flaky failure in an image-cache cleanup test, unrelated to this change, which passed on the rerun. Installed; `herdr-app check` passes. With no config the bar shows the dock buttons and ⌘ with no gauge, and there are no app errors (AC1, AC5).

## Out of scope

- Any built-in knowledge of a priority mechanism (cgroups, nice, cpusets,
  schedulers). Those belong to the user's commands.
- A palette command or key binding. These could follow later.
