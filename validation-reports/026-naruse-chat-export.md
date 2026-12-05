# Validation report: spec 026, naruse: export a chat as Markdown or PDF

- **Spec**: specs/026-naruse-chat-export.md (issue #59)
- **Date**: 2026-11-29
- **Commits**: b9a6ce4, 8a28d41, a3e3d51, 04bae66, cf6ca49, the Windows test
  fix, and the commit that closes #59.

## Phase 3: Tests

| Platform | Command | Result |
|---|---|---|
| macOS (mac-laptop) | `npm test` | 398 pass, 0 fail, 14 skipped |
| Linux (linux-desktop) | `./run-tests.sh` on the installed export | 384 pass, 0 fail |
| Windows (win-vm) | `tools/test-windows.sh` on origin/main | 392 pass, 0 fail |

The linux-desktop checkout had diverged (other sessions commit there), so the
Windows run archived `origin/main` instead of pulling.

New tests:
- `tests/md-html.test.js` covers headings, emphasis (bounded), code, lists,
  tasks, quotes, tables, links, pictures, rules and escaping.
- `tests/chat-export.test.js` covers the following:
  - every entry kind;
  - one line per tool call;
  - a diff capped at 40 lines;
  - questions with their answers;
  - one heading per turn;
  - `files/` links in Markdown and inlined pictures in HTML;
  - escaped `<script>`;
  - `proofread`;
  - `PLACE_SH` copying to `name` and then `name-2`.
- `tests/chat-text.test.js` covers the export menu items.

All of these test plain data in and plain data out. None of them mock the host.

**Windows fix:** `tests/chat-transcript.test.js` imported `parse.js` by a plain
path, which Node rejects on Windows. It has failed there since 235543d and now
imports by file URL.

`herdr-app check` passed for ushi-naruse on the Mac and linux-desktop;
`herdr-app status` shows no errors.

**Real windows:** the operator used the menu, both exports, Keep and Discard in
the linux-desktop window, working from another machine, and reported that they
work. Outside a window, these were checked:
- a real log was exported to Markdown and PDF on macOS and read back;
- the print and place scripts ran on Linux (Chromium) and Windows (Edge).

Nobody has looked at either export in a window on macOS or Windows.

## Phase 4: Code quality

- `cache` and `drawDiagram` were split into awaitable `cachePicture` and
  `diagramFile`, which the drawing and the export both use.
- The export's text is built in 20-entry chunks that share one state object, so
  headings and lists continue across chunk boundaries.
- No dead code was found.

## Phase 5: Security

- **Dependency scan:** there are no npm dependencies (no lockfile), so there
  was nothing to scan.
- **HTML:** the chat's text is escaped before it goes into the page. Markdown
  links and pictures can't be `javascript:` or `vbscript:` URLs (`safeUrl`).
  `proofread` flags any script or non-data picture in the page before it's
  printed.
- **Shell:** paths and names reach `sh` and PowerShell as arguments, never
  interpolated into script text. The typed name goes through `cleanName`, which
  turns characters a file name can't hold into `-`. The browser runs with a
  throwaway profile, which is removed afterwards.
- **Files:** exports go under the app home's cache, and anything over a day old
  is pruned. Discard removes only that export's folder.
- **Secrets:** none.

## Phase 5.5: Release safety (minimal)

To roll back, revert the spec 026 commits and run `./install.sh ushi-naruse` on
each machine. Exports that were already kept stay where they were saved. The
temporary folders under `data/ushi-naruse/exports/` can be deleted.
