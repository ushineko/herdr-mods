# Validation report: spec 045, project tabs

- **Spec**: specs/045-project-initializer.md (#83)
- **Date**: 2026-12-31
- **Status**: all criteria met; Windows' real window recorded as untested (AC9).
  Spec COMPLETE.

## Phase 3: tests

| Machine | Command | Tests | Pass | Fail | Skipped |
|---|---|---|---|---|---|
| mac-laptop | `npm test` | 560 | 545 | 0 | 15 |
| linux-desktop | `./run-tests.sh` | 560 | 545 | 0 | 15 |
| win-vm | `tools/test-windows.sh` | 560 | 524 | 0 | 36 |

- 8 new tests in `tests/project.test.js` for `lib/project.js`: folder names, name
  rules, path joining, the existence check's arguments, `within`, the existing-tab
  match (fork and released layouts) and the chat order. No existing test file changed.
- The Mac run is after the last change (the `pause` refactor below); the linux-desktop
  and win-vm runs are of 724118f, which differs from it only in that refactor.
- `herdr-app check` passes for nested-tabs on mac-laptop, linux-desktop and the
  released 0.1.18 (sandbox); `herdr-app status` shows no errors.
- Real window: AC4 to AC8 (see the spec's Progress). The tab-building code is checked
  there, not by unit tests (no mocking of the host API).

## Phase 4: code quality

- Pure logic in `lib/project.js`; the host calls in `mods/nested-tabs/project.js`; the
  dialog in `main.js` beside the other dialogs.
- Refactor: `project.js` had a third copy of the short-wait helper; it now uses
  `native.js`'s (exported). `chat.js` keeps its own: importing `native.js` there would
  tie the two modules together for one line.
- No unused exports (`within` is exported for its tests and used by `projectTab`).

## Phase 5: security

- `gitleaks dir` on the changed files (linux-desktop): no leaks. No new dependencies;
  `npm audit` can't run (no lockfile).
- Programs are started with argument lists: `git init <path>`; the POSIX existence
  check passes the path as `$1` to a fixed `sh -c` script; the Windows one passes it as
  character codes (`lib/powershell.js`). Folder names never reach script text.
- The new folder's name is validated before use (separators, Windows' forbidden
  characters and reserved names, `.`/`..`), so it can't step out of the parent.
- Limit: the Windows real window is untested (AC9).

## Phase 5.5: release safety

- Additive: a palette command, a + menu entry, a dialog, and an optional argument to
  `Chat.openIn` (default unchanged). New shared keys: `nested-tabs.project-chat`,
  `nested-tabs.project-parent`.
- Rollback: revert the commits and run `./install.sh`. The shared keys are then unused
  and harmless.
