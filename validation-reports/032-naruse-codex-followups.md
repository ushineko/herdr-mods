# Validation report: spec 032, naruse with Codex: the right log, more history, async questions

- **Spec**: specs/032-naruse-codex-followups.md (issue #65)
- **Date**: 2026-12-02
- **Commits**: ebb3ece (implementation), 9cbe7d4 (the app-server daemon; status
  headers), b648f36 (test fix for dash), and the commit that closes #65.

## Phase 3: Tests

| Platform | Command | Result |
|---|---|---|
| macOS (njv-mbp-m1) | `npm test` at b648f36 | 471 tests, 456 pass, 15 skipped, 0 fail |
| Linux (njv-cachyos) | `./run-tests.sh` at b648f36 | 471 tests, 456 pass, 15 skipped, 0 fail |
| Windows (win11-kvm) | `tools/test-windows.sh` at b648f36 | 471 tests, 440 pass, 31 skipped, 0 fail |

The Windows skips are the 27 from before, plus the 4 POSIX locate tests. The
Windows locate test (AC2) ran and passed there.

New tests:
- `tests/codex-locate.test.js` runs the real locate scripts against a real
  process that holds fake rollouts open. It checks:
  - the user's own rollout is chosen over a reviewer's and a subagent's;
  - the rollout followed now is kept;
  - with none open, nothing is returned, though the folder has an older
    session;
  - a rollout held by a stand-in `codex app-server` is used, for its folder
    only;
  - on Windows, the newest rollout written since the process started.
- In `tests/chat-codex.test.js`:
  - a captured working screen (redacted) gives no status text;
  - an async question becomes an assistant entry, and its call gets no row;
  - `web_search_call` and `tool_search_output` are handled, and `apply_patch`
    appears as Edit;
  - string `content` doesn't throw.

**Real window:**
- **njv-cachyos's Codex 0.172, from the Mac window**, in a scratch folder that
  already held another session's log:
  - The new Codex's chat showed "Codex needs an answer before it starts:" and
    its update menu as a question.
  - After the first message, it followed the new log, not the older session's
    "hi".
  - The first try stayed on "ready": the log was held by Codex's shared
    app-server daemon, outside the terminal's process tree. That is now
    handled (9cbe7d4).
- **Working screen:** `• Working (Ns • esc to interrupt) · 1 background
  terminal running…` was never drawn as reply text.
- **Load earlier history**, on a 25.6 MB Claude Code log: after paging back
  through "Show earlier", the button appeared and loaded older entries
  (checked by the user).
- **Load and status:** `herdr-app check` passed for ushi-naruse, and
  `herdr-app status` showed no errors on both machines. The installed copies
  match the repository.

## Phase 4: Code quality

- The locate scripts moved out of `source.js` into `lib/codex-locate.js`, as
  pure strings, so they can be tested.
- The POSIX script puts the shared steps in small functions (`counts`, `here`,
  `opened`, `pick`) instead of repeating them for the process tree and the
  daemon.
- No dead code was left behind: the old inline scripts were removed from
  `source.js`.

## Phase 5: Security

- **Dependency scan:** there are no npm dependencies. `npm audit` (npm 11.20.0)
  needs a lockfile and has nothing to scan.
- **Inputs:**
  - The locate scripts get the pid, folder and current file as positional
    arguments (`$1`–`$3` and `$args`), never spliced into the script text.
  - The folder is matched with `grep -F` and `.Contains`, never as a pattern.
  - Rollout contents are read as JSON lines inside `try`.
  - `pgrep -f 'codex app-server'` only lists open files of the user's own
    processes; it reads nothing else.
- No secrets in the code or test fixtures. Fixtures from real sessions are
  redacted.

## Phase 5.5: Release safety

Rollback: revert this commit, b648f36, 9cbe7d4 and ebb3ece, then run
`install.sh` on each machine. Nothing is stored: mod props and logs are
unchanged.

Windows: the locate script is tested on win11-kvm. Codex chats aren't offered
in a Windows window (`sdk.js`), so it hasn't been tried in one.
