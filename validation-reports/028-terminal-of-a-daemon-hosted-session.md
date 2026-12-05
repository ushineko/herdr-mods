# Validation report: spec 028, the terminal of a daemon-hosted Claude session

- **Spec**: specs/028-terminal-of-a-daemon-hosted-session.md (issue #61)
- **Date**: 2026-11-30
- **Commits**: 7bf7f75 (implementation), the commit that closes #61; dotfiles
  362b3f7 (the hook).

## Phase 3: Tests

| Platform | Command | Result |
|---|---|---|
| macOS (mac-laptop) | `npm test` | 411 pass, 0 fail |
| Linux (linux-desktop) | `./run-tests.sh` on a clone with this change | 334 pass, 0 fail |
| Windows (win-vm) | `tools/test-windows.sh` (origin/main at 7bf7f75) | 398 pass, 0 fail, 27 skipped |

The linux-desktop clone was made from that machine's checkout, which is 53
commits behind origin, so it runs fewer tests. On Windows the bash-driven tests
skip, as they did before this change.

New tests are in `tests/herdr-terminal.test.js`. They run the real scripts
against a stand-in `hc` (`HERDR_HC`), which serves canned `hc ls --json` output
for each session and records the environment it was called with. They cover:
- a normal session uses its environment;
- a daemon-hosted session ignores its inherited `HC_*`, and `hc` never runs as
  the inherited terminal;
- the conversation label is used, and two terminals with the same label fall
  back to the folder match;
- the folder match picks the deepest folder, and a tie, a finished terminal or
  a non-Claude agent doesn't count;
- `--label-only` never matches by folder;
- outside Claude Code it fails;
- `herdr-request` writes to the found session's inbox, and exits 2 with the
  reason when nothing is found;
- `herdr-request` finds `herdr-terminal` through its link when the link's
  folder doesn't have it.

`tests/requests.test.js` now clears the Claude Code variables, so a test run
from inside Claude Code doesn't go looking for a terminal.

`shellcheck` is clean on `bin/herdr-terminal`, `bin/herdr-request`,
`bin/herdr-open` and the hook.

**E2E (linux-desktop, live cores, the new scripts staged in a scratch folder):**
- Run with t7's daemon-hosted environment (no `HC_*`,
  `CLAUDE_CODE_SESSION_KIND=bg`, its conversation id, working folder
  platform-backend), `herdr-terminal` printed `work t7`.
- `herdr-open specs/firedrill-asset/004-…md` opened that file in a viewer tab
  in the **work** window's platform-backend space. Before the fix, the agent's
  workaround sent it to the default window.
- The hook, run with the daemon's environment:
  - `start` changed t7's labels from the stale `claude.session=c57a4ed0…` to
    its current conversation `125eae12…`, keeping `claude.profile=work`;
  - `end` with reason `other` kept the labels;
  - `end` with reason `clear` removed them;
  - a final `start` labelled t7 again.
- With `HC_TERMINAL_ID` set and no daemon, the hook labels t7 as before.

**Mac:** `herdr-open README.md` opened a viewer tab in this space, both before
`install.sh` linked `herdr-terminal` (through the fallback) and after.
`herdr-app status` shows no errors.

## Phase 4: Code quality

- The socket-to-session parsing moved from `herdr-request` into
  `herdr-terminal`. `lib/requests.js` `sessionFromSocket` is the same logic in
  JavaScript for the mods; a bash script can't share it.
- `herdr-terminal` parses `hc ls --json` with awk. The entries are flat
  objects, and the parser allows whitespace around `:`.

## Phase 5: Security

- **Dependency scan:** there are no npm dependencies, so there was nothing to
  scan.
- **Inputs:**
  - The terminal id and session that `herdr-terminal` prints come from
    `hc ls` and from folder names. They reach the request only through
    `json_str`, which escapes the value and refuses control characters.
  - The session names come from `basename` of folders in this user's own state
    folder, so they can't contain `/` or start with `.`, and the inbox path
    stays inside `~/.cache/herdr-mods/inbox`.
  - The conversation id is passed to `hc` as one argument
    (`--label claude.session=<id>`), never through a shell.
- **Secrets:** none. The environment is read for `HC_*` and `CLAUDE_CODE_*`
  names only.

## Phase 5.5: Release safety (minimal)

To roll back, revert 7bf7f75 (and dotfiles 362b3f7). The old `herdr-request`
needs no `herdr-terminal`, and a leftover `~/.local/bin/herdr-terminal` link
does nothing. Terminal labels the hook set are ordinary labels, which the next
session start overwrites.

## Not done

- linux-desktop runs `bin/` and `skills/` from its shared checkout, which is 53
  behind origin and has another session's uncommitted work. The fix reaches
  that machine once that checkout is synced (operator's call). The hook comes
  in with dotfiles.
- On Windows, `herdr-terminal` assumes the `default` session, and the
  Windows hook is unchanged. Daemon-hosted sessions haven't been seen there.
