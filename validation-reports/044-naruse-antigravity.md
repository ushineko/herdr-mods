# Validation report: spec 044, naruse with Antigravity (agy)

- **Spec**: specs/044-naruse-antigravity.md (#82)
- **Date**: 2026-12-28
- **Status**: all criteria met. Spec COMPLETE.

## Phase 3: tests

| Machine | Command | Tests | Pass | Fail | Skipped |
|---|---|---|---|---|---|
| linux-desktop | `./run-tests.sh` | 549 | 534 | 0 | 15 |
| mac-laptop | `npm test` | 549 | 534 | 0 | 15 |
| win-vm | `tools/test-windows.sh` | 549 | 513 | 0 | 36 |

- The Mac and Windows runs used a snapshot of the working tree, before the commit.
- 27 new tests in `tests/chat-antigravity.test.js`. No existing test file is changed.
- Fixtures are recorded from agy 1.6.0, with the account and paths replaced. Parallel
  calls, a new file and an interrupted reply use hand-written log lines.
- Integration boundary: the locate script runs against a real process holding a lock
  file open, and the restore script against a real settings file.
- `herdr-app check` passes for `ushi-naruse`, `nested-tabs`, `dock-tabs` and
  `terminals-bar-proc`.
- Live agy: see the spec's E2E results.

## Phase 4: code quality

- What is specific to agy is in `lib/antigravity.js`; the chat's files branch on the
  agent kind, as they do for Codex. No unused exports; no
  refactoring was done.

## Phase 5: security

- `gitleaks dir` on `lib`, `tests`, `mods` and `specs`: no leaks. No new dependencies.
  `npm audit` can't run (no lockfile).
- Programs are started with argument lists. The log path, the process id and the model
  are passed as arguments, not put into script text.
- The chat rewrites one key (`model`) of agy's `settings.json`, by a temporary file and
  a rename, keeping the file's mode.
- Limit: macOS's `lsof` lookup and Windows are untested with agy.

## Phase 5.5: release safety

- Additive. Rollback: revert the commit and run `./install.sh`. No stored format changes.
