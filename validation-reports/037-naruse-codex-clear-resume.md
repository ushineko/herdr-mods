# Validation report: spec 037, naruse with Codex: /clear, /new, /fork and /resume move the chat

- **Spec**: specs/037-naruse-codex-clear-resume.md (issue #75)
- **Date**: 2026-12-14
- **Change**: `lib/codex-locate.js` (POSIX and PowerShell finders take the rollout
  the chat left, `$4`, and a thread id it asked for, `$5`), ushi-naruse's
  `source.js` (`locate(…, { left, thread })`) and `main.js` (`threadMoved` after
  a command is sent; the chat empties on `/clear` and `/new`; a `moves` count
  drops a lookup started before the move).

## Phase 3: Tests

| Platform | Command | Result |
|---|---|---|
| macOS (mac-laptop) | `npm test` | 508 tests, 493 pass, 15 skipped, 0 fail |
| Linux (linux-desktop) | `./run-tests.sh` (origin/main copied to a temp folder) | 508 tests, 493 pass, 15 skipped, 0 fail |
| Windows (win-vm) | `tools/test-windows.sh` | 508 tests, 473 pass, 34 skipped, 1 fail (below) |
| Load | `herdr-app check ~/.config/herdr-app/mods/ushi-naruse` | passed; `herdr-app status` no errors |
| Real window, Codex 0.177.3 (on linux-desktop, chat on mac-laptop) | `hi`, `/clear`, then a message | AC7 pass (spec Progress) |

The Windows failure is `tests/hayami-ws.test.js` "integration: the running
service's port…": "the port does not answer". The test runs only where hayami's
TCP key file exists, and needs hayami's service answering on that machine.
This change touches neither hayami's client nor that test. The Windows locate
test (spec 032 AC2, extended with 037 AC4) passed.

New tests: three POSIX cases and an extended Windows case in
`tests/codex-locate.test.js`. They run the real scripts against fake rollouts
held open by real processes (a stand-in `codex app-server`), as spec 032's tests
do. No host API is mocked. `threadMoved` talks to the chat's state and was
checked in the real window.

## Phase 4: Code quality

The left-rollout filter is one shell function (`after`), used by `pick` and the
no-open-files scan. Debug logging added while testing was removed before commit.
No dead code left.

## Phase 5: Security

No dependencies changed (none to scan). The thread id reaches the scripts only
when it matches `^[0-9a-f]{8}-[0-9a-f-]+$`. Every value is a positional argument
(`$4`, `$5`, `$args[3]`, `$args[4]`), never spliced into script text. The left
rollout is a path the finder itself returned earlier. No credentials, host
names or home paths in tracked files (scrub hook).

## Phase 5.5: Release safety

Rollback: revert the commits and run `install.sh`. Nothing is stored. Without a
move sent from the chat, the finder takes the same paths as before (`$4` and
`$5` empty).
