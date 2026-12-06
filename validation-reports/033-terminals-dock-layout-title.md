# Validation report: spec 033, terminals-dock: a layout title for Settings

- **Spec**: specs/033-terminals-dock-layout-title.md (issue #70)
- **Date**: 2026-12-05
- **Change**: a root `"title"` in both `config/herdr-app/*/layouts/terminals-dock.json`,
  and a paragraph in INSTALL.md. No code.

## Phase 3: Tests

| Platform | Command | Result |
|---|---|---|
| macOS (mac-laptop) | `npm test` | 477 tests, 462 pass, 15 skipped, 0 fail |
| Layout files | `jq -e .title` on both copies | "Terminals + dock" in each |
| Real window (mac-laptop, throwaway home, fork 0.1.20-ushineko.2 build) | Settings › Look | "Terminals + dock", In use |
| Operator's windows (mac-laptop, linux-desktop default and work) | `herdr-app status` | `terminals-dock`, no errors |

Linux and Windows unit tests were not rerun: no code changed.

## Phase 4: Code quality

Not applicable (one JSON key per file, documentation).

## Phase 5: Security

No dependencies changed (none to scan). No credentials, host names or personal
paths added (the scrub hook checked the text).

## Phase 5.5: Release safety

Rollback: revert the commit; in an app home, delete the `"title"` line (or restore
the backup). The released app and older fork builds read `title` already, and the
layout reader ignores unknown keys.
