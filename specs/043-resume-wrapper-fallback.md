# 043 — dock-follow: resume falls back to plain claude where the wrappers are missing

**Issue**: #81
**Depends on**: spec 029 (resume after a reboot)

## Status: INCOMPLETE

## Context

`resumeCommand` (`lib/resume.js`) chooses the command dock-follow types into a
restored shell. On Linux, a terminal without a `claude.profile` label in a
non-work home gets `claude-max`. The `claude-max` / `claude-work` wrappers are
operator setup (each selects a credential store), not part of Claude Code. A
second Linux machine with a single login had neither, so every resume after a
herdr-core restart printed `claude-max: command not found` and the session
stayed at a prompt. macOS has the same exposure for a terminal whose label names
a profile the machine has no wrapper for.

## Requirements

- Before a resume run, dock-follow asks this machine's shell which wrappers it
  has: `sh -c 'command -v claude-max claude-work; true'` through `exec`, once
  per run, not per terminal. Skipped on Windows (no wrappers there; plain
  `claude` already).
- `resumeCommand` takes `installed`: the wrappers found, or `null` when unknown.
  A chosen wrapper not in `installed` becomes plain `claude`.
- When the check fails (exec rejects, non-zero exit), `installed` is `null` and
  the choice is today's (the wrapper), so a machine with the wrappers never
  loses its profile selection to a failed probe.
- Parsing the probe's output is a pure helper (`wrappersFound`) in `lib/`.

## Acceptance criteria

- [x] `resumeCommand(sid, { installed: [] })` on Linux gives `claude --resume`;
      with the wrapper in `installed`, or `installed: null`, it gives the
      wrapper (`tests/resume.test.js`).
- [x] A labelled profile whose wrapper is missing falls back on macOS too
      (`tests/resume.test.js`).
- [x] `wrappersFound` accepts `command -v` paths and bare names, CRLF, empty and
      null output, and ignores names that only start with a wrapper's name.
- [x] dock-follow probes once per resume run, skips the probe on Windows, and
      passes `null` on failure (`mods/dock-follow/main.js` `wrappers()`).
- [x] `./run-tests.sh` passes on linux-desktop (520 tests: 505 pass, 15 skipped,
      0 fail).
- [x] `herdr-app check` passes for dock-follow; `herdr-app status` shows no
      errors after install.
- [ ] `npm test` passes on mac-laptop.
- [ ] `tools/test-windows.sh` passes on win-vm.
- [x] Real window: on a Linux machine without the wrappers, a forced resume
      (palette command `dock-follow.resume`) types plain `claude` and the pane
      runs Claude, not a `command not found` (see E2E).

## E2E

Run 2026-12-26 on a second Linux machine (default home, no `claude.profile`
label), with a throwaway session (`claude -p`) labelled onto a fresh shell
terminal (`claude.session=<id>`, `claude.at=0`), resumed with
`herdr-app do dock-follow.resume`:

| `claude-max` on PATH | Typed | Pane after | `claude.at` |
|---|---|---|---|
| renamed away | ` claude --resume <id>` | runs `claude` | stamped |
| restored | ` claude-max --resume <id>` | runs `claude` (via the wrapper) | stamped |

Observation, not caused by this change: the first `dock-follow.resume` of the
session typed nothing within 25 s; the next one resumed as above. Not
investigated further.

## Cross-platform

- Linux: probe and fallback as above.
- macOS: probe runs; only a profile label with no matching wrapper changes
  (falls back instead of `command not found`).
- Windows: unchanged (no probe; plain `claude`). Not tested on win-vm yet.
