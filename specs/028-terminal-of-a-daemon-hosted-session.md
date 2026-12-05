# 028 — The terminal of a daemon-hosted Claude session

**Issue**: #61

## Status: COMPLETE

## Context

`herdr-request` (behind `herdr-open` and `herdr-nav`, spec 005) learns which
terminal asked, and so which window's inbox and which space, from
`HC_TERMINAL_ID` and `HC_SESSION`/`HC_TERMINAL_SOCKET`. The
`herdr-app-claude-tag` hook (dotfiles, `hosts/linux-desktop/.claude/hooks/`)
labels that terminal with the conversation (`claude.session`, read by
dock-follow's resume) the same way.

Claude Code 2.1.330 can host a session in its `claude daemon`
(`CLAUDE_CODE_SESSION_KIND=bg`): the `claude` in the terminal is a front end, and
the session's Bash tool and hooks run in a process the daemon started earlier,
with the **daemon's** environment. Seen 2026-11-30 on linux-desktop (work window,
platform-backend, t7): the daemon, started 2026-11-21 in a herdr 0.9.5 TUI pane,
gave the session no `HC_TERMINAL_ID` and stale `HERDR_*` variables.
`herdr-request` exited 2; the agent invented `HC_TERMINAL_ID` and
`HC_SESSION=default`, and the request opened in the default window. The hook
did nothing, so t7 kept an older conversation's `claude.session` label.

Recreating such a session under herdr-app fixes it (operator, 2026-11-30); this
covers sessions still in use, and any later daemon-hosted one. A daemon started
inside an hc terminal would hand every session that terminal's
`HC_TERMINAL_ID`, so in a daemon-hosted session the `HC_*` variables are never
trusted.

## Requirements

- R1 **`bin/herdr-terminal`** prints `<hc session> <terminal>` for this session
  and exits 0, else says why on stderr and exits 1:
  1. `HC_TERMINAL_ID` set and the session not daemon-hosted: that terminal; the
     session from `HC_SESSION`, else the socket path (as `herdr-request` did).
  2. Otherwise (`--no-env` skips 1), across this computer's hc sessions: the
     one live terminal labelled `claude.session=<id>` (`--session-id`, default
     `$CLAUDE_CODE_SESSION_ID`);
  3. else (not with `--label-only`) the live `claude-code` terminal whose
     folder is the deepest one holding `--cwd` (default the current folder,
     symlinks resolved); none, or two at that depth, is a failure.
  Sessions are the folders of `${XDG_STATE_HOME:-~/.local/state}/herdr-core`
  (`default` when there are none). `hc` is `$HERDR_HC`, else `hc` on PATH,
  else `~/.local/bin/herdr-core`, run without the inherited `HC_*` variables.
  Steps 2 and 3 run only for Claude Code (`CLAUDECODE=1`).
- R2 **`herdr-request`** takes the terminal and session from `herdr-terminal`.
  When it finds none it exits 2, sends nothing, and says why, including that a
  terminal id must not be made up.
- R3 **The skills** (`herdr-open`, `herdr-nav`) say that exit 2 means no
  Herdr terminal was found, and not to retry with invented `HC_*` variables.
- R4 **The hook** (dotfiles, linux-desktop): unchanged when `HC_TERMINAL_ID` is
  set and the session is not daemon-hosted. Otherwise, when `herdr-terminal` is
  installed: on start, label the terminal `herdr-terminal --no-env --cwd <the
  payload's cwd>` finds (keeping its `claude.profile` when `CLAUDE_PROFILE` is
  unset, as it is in the daemon); on end, clear the label only on the terminal
  that carries this conversation's (`--label-only`).

## Acceptance criteria

- [x] AC1 `herdr-terminal` follows R1's order: env; label; deepest folder;
  ambiguous and missing cases fail (unit tests with a stand-in `hc`).
- [x] AC2 In a daemon-hosted session, `HC_TERMINAL_ID`/`HC_SESSION` from the
  environment are ignored (unit test).
- [x] AC3 `herdr-request` writes to the found session's inbox with the found
  terminal, and exits 2 with the reason when none is found (unit tests).
- [x] AC4 The skills carry R3's instruction.
- [x] AC5 The hook follows R4 (run by hand on linux-desktop with a daemon-like
  environment against the live work core: labels t7, then clears it on end).
- [x] AC6 E2E on linux-desktop: `herdr-open` run with t7's daemon-hosted
  environment (no `HC_*`, `CLAUDE_CODE_SESSION_KIND=bg`, cwd platform-backend)
  opens the file in the **work** window's platform-backend space.
- [x] AC7 Normal path unchanged: `herdr-open` from this Mac terminal still opens
  a viewer tab in its space; `npm test` on the Mac and `./run-tests.sh` on
  linux-desktop pass; `tools/test-windows.sh` passes.

## Platforms

macOS and Linux tested. Windows: `herdr-terminal` falls back to the `default`
session there (the core's state folder on Windows is not known here), and the
Windows hook (`herdr-app-claude-tag.ps1`) is unchanged: daemon-hosted sessions
have not been seen on Windows.
