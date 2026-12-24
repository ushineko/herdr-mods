# Validation report: spec 042, chats sharing a log folder

- **Spec**: specs/042-chats-sharing-a-log-folder.md (no ticket)
- **Date**: 2026-12-24
- **Status**: all criteria met. AC3 in the real window on linux-desktop, the operator
  watching several turns with several chats on one project: "works". Spec COMPLETE.

## Diagnosis (linux-desktop)

- The project's newest session log held the missing reply at 22:59:48Z. The chat
  showed everything before it, so it had stopped reading the log, not misread it.
- Four claude-code terminals had that project as their folder, so four chats watched
  one log folder.
- The app's folder watch (`src/files.rs`, `next_change` / `deliver_pending`) keeps
  one list of changes per folder and drains it to the waiters present. A watcher not
  waiting at that moment does not get that change.

## Phase 3: tests

- `node --test tests/folder-changes.test.js`: 3 pass.
- `npm test`: 522 tests, 505 pass, 1 fail: the hayami-ws integration test, which
  needs the hayami service (failing before this change too).
- `node --check mods/ushi-naruse/main.js`: no syntax errors.
- The tests encode behaviour: one watcher's change reaches another, a change counted
  during a read is seen after it, other folders do not wake a watcher.

## Phase 4: code quality

- One small module, no duplication: the log loop and the task-folder watch both use
  it. No dead code.
- `changes` / `nextChange` share one promise per folder, so waits do not pile up.

## Phase 5: security

- No new dependencies. `npm audit` can't run (no lockfile in the repo); no packages
  are installed by the mods.
- No input from outside reaches the module: it keys on folder paths the chat
  already watches. No secrets, nothing logged.

## Phase 5.5: release safety

- Additive: a mod file plus the lib file. Rollback: revert the commit and run
  `./install.sh ushi-naruse` (hot-reloads; no restart).
