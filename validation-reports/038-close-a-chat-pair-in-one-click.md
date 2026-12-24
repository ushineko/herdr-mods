# Validation report: spec 038, close a chat and its terminal tab in one click

- **Spec**: specs/038-close-a-chat-pair-in-one-click.md (issue #76)
- **Date**: 2026-12-17
- **Change**: `lib/chat-stack.js` (`partnerOf`), terminals-bar-proc `keep.js`
  (`closeTab` asks first when the tab holds a chat's agent or has a partner tab;
  `closePair`; `leaveTab` takes tabs to skip; `moveOut` removed) and `main.js`
  (the `close-pair` dialog copy).

## Phase 3: Tests

| Platform | Command | Result |
|---|---|---|
| macOS (mac-laptop) | `npm test` | 509 tests, 492 pass, 16 skipped, 1 fail (below) |
| Linux (linux-desktop) | `./run-tests.sh` (working tree copied to a temp folder) | 509 tests, 494 pass, 15 skipped, 0 fail |
| Windows (win-vm) | `tools/test-windows.sh` (working tree, as a temp repo's HEAD) | 509 tests, 474 pass, 34 skipped, 1 fail (below) |
| Load | `herdr-app check ~/.config/herdr-app/mods/terminals-bar-proc` | passed; `herdr-app status` no errors |
| Real window, fork (mac-laptop) | a chat from the + menu, × on its tab | AC3, AC4 pass (operator) |
| Released app 0.1.18 (fork's `scripts/sandbox` on linux-desktop) | New Claude Code chat, ×, Cancel, ×, Close both | AC4b pass |

The Mac and Windows failure is the same test: `tests/hayami-ws.test.js`
"integration: the running service's port…" ("the port does not answer"). It
needs hayami's service running on the machine, and it wasn't running on either
(the Mac's usage panel said so too), as in spec 037's report. This change doesn't touch that code.

The sandbox needed two local adjustments, made in a temporary copy and not in
the fork. The 0.1.18 window is titled "Herdr (default)", so the input helper
matched titles starting with "Herdr". Screenshots used `herdr-app shot`, not
`import -window Herdr`.

New test: `partnerOf` in `tests/chat-stack.test.js`. The bar's dialog and the
closes use the host API, so they were checked in the real window. No host API is
mocked.

Re-run 2026-12-24 on top of spec 041 (main at 8db0e94): `npm test` on mac-laptop,
519 tests, 502 pass, 1 fail (the same hayami-ws integration test). AC5 checked in the
real window by the operator.

## Phase 4: Code quality

`moveOut` and its helpers (`labels`, `paneOf`, `machinePart`) had no callers
left and were removed, along with the now unused imports (`hc`, `notify`,
`localId`). The dialog follows the shipped `confirm` mod's layout. No dead code
is left.

## Phase 5: Security

No dependencies changed, so there was nothing to scan. Every value the dialog
shows comes from the app's own tab and terminal lists. Tabs are closed by id
through `run("tab.close")`, with no shell involved. There are no credentials,
host names or home paths in tracked files (scrub hook).

## Phase 5.5: Release safety

Rollback: revert the commits and run `install.sh`. Nothing is stored.
