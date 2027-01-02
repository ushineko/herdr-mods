# Validation report: spec 051, web host: opening and creating

- **Spec**: specs/051-web-open-and-create.md (#92)
- **Date**: 2027-01-01
- **Status**: all criteria met. Spec COMPLETE. Specs 047–050, on which this one
  builds, are not COMPLETE yet; this report covers 051's changes only.

## Phase 3: tests

| Machine | Command | Commit | Tests | Pass | Fail | Skipped |
|---|---|---|---|---|---|---|
| mac-laptop | `npm test` | db4096b | 630 | 615 | 0 | 15 |
| mac-laptop | `npm test` | 0be51f9 | 629 | 614 | 0 | 15 |
| linux-desktop | `./run-tests.sh` | 0be51f9 | 629 | 614 | 0 | 15 |
| win-vm | `tools/test-windows.sh` | 0be51f9 | 629 | 593 | 0 | not recorded |

The one test added after 0be51f9 (`tests/web-tabs.test.js`: a chat pane in a space
on another machine) is pure data in and out, with nothing platform-specific.

New and changed tests:

- `tests/web-openers.test.js`: which commands open something on the desktop (the
  openers, a shell running one, `setsid`/`nohup`, cmd's `start`); probes
  (`command -v`) are not openers; the file an opener names (argv, sh `$1`, cmd,
  PowerShell's character-code values); relative paths and folders are refused;
  which types may open in the page's origin (`deviceType`: HTML, SVG and unknown
  types never); the chat's copy and paste scripts are recognised by running the
  chat's own source through `copiedText` and `pastedImageFile`.
- `tests/web-tabs.test.js`: the window's tabs and nested-tab stacks (`tabsFromApp`),
  chat panes folded into their agents, and a chat pane on another machine naming
  that machine's terminal. That last test fails without its fix.
- The test strategy's unit test for a virtual list's windowing was not written: the
  shim's `v_virtual_list` was checked in the page instead (a 12-page PDF scrolled and
  jumped with Go to).

Real window and devices:

- Chromium at iPad and iPhone sizes, through `tailscale serve`, for each criterion
  (dated in the spec): git's view, diff and edit; + for a tab, a nested tab, a space
  and a chat; the viewer with code, Markdown, pictures and PDFs, local and on
  mac-laptop; opening a file on the device; the viewer's narrow header.
- The operator's iPad: nested tabs and chat pairs, the screenshot paste and the
  chat's copy.
- The fork's sandbox on linux-desktop (the installed build, headless display): the
  viewer at desktop width.
- `herdr-app check` passes for cria-file-preview on both machines;
  `herdr-app status` shows no errors.

## Phase 4: code quality

- The rules about what runs on the desktop are in one pure module,
  `web/shim/openers.js` (opener, file, copy, paste, type). It used to be sliced out of
  `herdr.js` as text for its test; now the test imports it.
- The picture view and the file sheet share one sheet builder (`page/device-open.js`).
  It moved out of `terminals.js` so every view of the page can open files.
- The bridge reads a request's JSON body in one helper (`jsonBody`), used by both
  `/api/call` and `/api/file`.
- The viewer's narrow header is one `narrow` flag in `preview.js`; the ⋯ menu takes
  the moved actions as props. The wide layout's code is unchanged.
- No further refactoring needed.

## Phase 5: security

- `gitleaks dir` on the 27 files spec 051 changed (copied out at HEAD): no leaks.
  No new npm dependencies (none at all; `npm audit` needs a lockfile this repository
  doesn't have).
- `POST /api/file` goes through `checkRequest`, the same as the calls: the allowed
  Tailscale login, the pinned host, same origin, `X-Herdr-Web: 1`, a JSON body. It
  also needs the page's live event-stream client id. It returns a regular file only,
  by absolute path, 50 MB at most. A remote file is read with a fixed sh script that
  takes the path as `"$1"` (never spliced into the script). The bridge could already
  read any file through `exec`, so the route grants no new reach.
- Bytes from `/api/file` become a blob in the page's origin. Only pictures, PDFs and
  plain text get that type and an Open link; HTML, SVG and everything else are
  `application/octet-stream`, download or share only, so a file from a repository
  can't run script with the page's access to the bridge.
- The opener guard is widened (detached launches, cmd's `start`), so nothing a mod
  runs from the page opens an app on the desktop's screen. This was checked on
  linux-desktop: no viewer process started during the tests.
- The clipboard changes use the browser's own clipboard API (a write during a tap)
  and the paste event's files. No new permissions are requested.
- `+` runs only `space.new`, `tab.new` and `pane.stack` through `herdr-app do`
  (the existing allowlist), always with `focus: false`.
- Taking `DISPLAY`/`WAYLAND_DISPLAY` away from mods' programs was tried and
  reverted: the chat's copy needs them (recorded in the spec).

## Phase 5.5: release safety

- Additive: a new route, new shim and page modules, a narrow-only layout in the
  viewer. The desktop app is unchanged; the fork's `ls` additions (its spec 012)
  are separate, with the previous binary kept on linux-desktop
  (`herdr-app.before-spec012`) and on mac-laptop (`Herdr.before-spec012`).
- Rollback: revert the spec 051 commits, then on linux-desktop fast-forward the
  checkout, run `./install.sh --home ~/.config/herdr-app --link ~/.config/herdr-app-work`
  (the viewer) and `systemctl --user restart herdr-web`. Open pages reload by
  themselves.
