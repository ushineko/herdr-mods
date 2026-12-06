# Validation report: spec 034, a priority button in the terminals bar

- **Spec**: specs/034-priority-button-in-the-terminals-bar.md (issue #71)
- **Date**: 2026-12-06
- **Change**:
  - `lib/priority.js`, a pure helper, and `tests/priority.test.js` (12 tests).
  - In terminals-bar-proc: the gauge button, its popup menu, and four lucide icons
    (`gauge`, `lock`, `lock-open`, `timer`).
  - `config/priority.example.json` and two README entries.

## Phase 3: Tests

| Platform | Command | Result |
|---|---|---|
| Linux (linux-desktop) | `./run-tests.sh` | 489 tests, 474 pass, 15 skipped, 0 fail |
| macOS (mac-laptop) | `npm test` | 489 tests, 474 pass, 15 skipped, 0 fail. An earlier run had one failure in an image-cache cleanup test (`k-*.png`), unrelated to this change; it passed on the rerun (flaky) |
| Windows (win-vm) | `REF=HEAD tools/test-windows.sh` | 489 tests, 457 pass, 31 skipped, 1 fail: the hayami integration test, with no hayami service on the VM. It fails the same way on origin/main without this change |
| Load | `herdr-app check` terminals-bar-proc | passed on linux-desktop and mac-laptop |
| Real window, linux-desktop, no config | `herdr-app shot` before and after | bar identical (AC2) |
| Real window, linux-desktop, operator's config | external lock/unlock; operator clicks and menu rows | each action confirmed against the command's own `status` (AC3) |
| Real window, linux-desktop, `status` pointing at a missing binary | shot | dim button, bar unaffected, no app errors (AC4) |
| Real window, mac-laptop, no config | `herdr-app shot` | no gauge; dock buttons and ⌘ as before; no app errors (AC5) |

The tests encode behaviour: config resolution per platform, `{duration}`
placement, status parsing, and the button's text and actions per state. They don't
depend on how the mod draws.

## Phase 4: Code quality

- The menu's look copies nested-tabs' popup menu. Mods import only their own
  files, and this is how the repository shares a look between mods.
- The button follows `dockButton`'s pattern.
- One defect was found in the real window and fixed: a menu that was still reading
  its own config showed only some rows and ignored clicks. The bar now passes its
  last reading in `props.prio`.

## Phase 5: Security

- No dependencies changed.
- Commands run with `exec` in argv form, never through a shell. The duration
  from the menu is a single argv element.
- The only input is the user's own config file. `status` output goes through
  `JSON.parse` and the state is checked against a fixed list.
- `gitleaks protect --staged` found no leaks. No host names, user names or paths
  were added; the scrub hook checked the commit.

## Phase 5.5: Release safety

Rollback: revert the commits. Without `~/.config/herdr-mods/priority.json` the
mod draws nothing new, so a machine that never configures it is unaffected.
