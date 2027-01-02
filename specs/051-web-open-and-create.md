# 051 — Web host: opening and creating (git's file actions, the viewer, "+")

**Issue**: #92

## Status: COMPLETE

## Context

From the operator's devices (2027-01-01):

1. **git's actions on files do nothing** in the web host. They ask the desktop for a
   new tab. `openInViewer` (lib/open.js) runs `tab.new` with the viewer mod
   (cria-file-preview) and `{ file, on, core, line, diff }` in its props.
   `editFile` (lib/edit-open.js) runs `tab.new` with the editor's argv, in the
   file's folder, in the active space. The shim ignores `run`. The viewer doesn't
   load in the page either: it needs gpui-base's `Editor`/`EditorState`,
   `v_virtual_list` with `VirtualListScrollHandle`, and `Scrollbar`.
2. **No "+" to create things.** The desktop has "+" for a new space (spaces bar), a
   new tab (tab strip) and a new chat (the chat's New chat form, Cmd+N).

Tabs and spaces are the desktop app's. herdr-core has terminals and labels. A
terminal labelled `herdr.space=<space id>` and `herdr.tab=<tab id>` is adopted by
the desktop into that tab, which the chat's "Hide terminal" relies on
(mods/ushi-naruse/backstage.js). Whether the desktop makes a space for a space id
it doesn't know is not established (R6 finds out).

## Decisions (2027-01-01)

- D1 **The page answers `tab.new`** the way the desktop would, in its own main area:
  with `mod`, that mod is opened there with the given props (as a chat is), with a
  header to close it; with `argv`, the program is started as a terminal through the
  session's core (on the active space's machine, in `folder`) and shown as a
  terminal. `agent.focus { terminal }` opens that agent. Other layout commands stay
  ignored.
- D2 **The viewer runs unchanged** (047 D4's rule): the shim grows `Editor` /
  `EditorState` (a code view over a `<textarea>`, read-only or editable, line
  numbers, no syntax colours at first), `v_virtual_list` (only the visible rows, from
  the scroll position), `VirtualListScrollHandle` and `Scrollbar` (the page's own
  scrollbars).
- D3 (revised 2027-01-01: not needed) ~~**Files by path through the bridge**:
  `/api/file?path=<abs>[&on=<machine>]`~~. The viewer already draws pictures and PDF
  pages from the app home's `data/cria-file-preview/` (it copies a picture there and
  renders PDF pages there, with a remote file copied to the bridge's machine first,
  `fetchHere`), and the page already serves the session's `data/` tree. Run
  unchanged, it shows both with no new route.
- D4 (revised 2027-01-01, operator: "mirror the existing + controls") **"+" is the
  desktop's**: the page asks the desktop app to run what its own + runs (`space.new`,
  `tab.new`, `pane.stack`) through `herdr-app do` in the session's app home, with
  `focus: false` so the desktop window stays where it was (operator). The new tab or
  space is the desktop's, shown in its window too; the page opens its terminal. The
  long-press menu mirrors the desktop's + menu: New tab, an agent, a chat with an
  agent. New space asks its machine, folder and name in the page (the desktop would
  ask in dialogs on its own screen). Needs the desktop app running for that session.
  The first version of D4, kept for the record: a + after the tabs (a new tab: a shell terminal
  labelled into that space, with a new tab id, in the space's folder and on its
  machine); a + after the spaces (a new space, if R6 finds the desktop makes one
  from labels; otherwise a new tab in a space the person picks); and New chat (the
  chat's own New chat form, the mod opened in its dialog mode).

- D5 (operator, 2027-01-01: option 1) **Tabs and nested tabs from the window**: the
  page takes its spaces, tabs, panes and nested-tab stacks from the desktop window
  (`herdr-app ls`, which the app fork extends: ushineko spec 012, each pane's
  `stack` and name, and a tab's mod panes with their props), falling back to the
  core's `where` labels without it. A tab's nested tabs show as a strip in the header
  (a dropdown on a phone) with a + (`pane.stack`). git's view and edit go through
  the desktop too (`tab.new`: a real viewer or editor tab in the window, which stays
  where it was), so they show in the page's tab strip as on the desktop.

- D6 (operator, 2027-01-01: "do the open on device too") **Open with the desktop's
  app opens on the device.** What a mod runs to open a file with the desktop's apps
  (`open`, `xdg-open`, `cmd /c start`, `Invoke-Item`, a program started with `setsid`
  or `nohup`, as the Zettlr rule does) names a file; the page fetches it from the
  bridge (`POST /api/file` with the calls' checks: the allowed login, the host, same
  origin, `X-Herdr-Web`; a file, 50 MB at most; a remote file through the core with
  sh, as the viewer's copies) and offers Open, Share and Download on the device. Only
  pictures, PDFs and text open as a blob in the page's origin; anything else (HTML,
  SVG) is only shared or downloaded, since opened there it could run with the page's
  access to the bridge. A command that names no file, or a folder, is refused as
  before. The mod is told it opened (code 0), or why not.
- D7 **The viewer's narrow header** (herdr-mods' own change to cria-file-preview):
  under 600 px the header is the name, size and ⋯, the viewer's controls take a
  second row, and Edit and the external app lead the ⋯ menu.

## Requirements

- R1 **`tab.new` and `agent.focus`** (D1), in Terminals and Chats.
- R2 **Shim components** (D2): `Editor`, `EditorState`, `v_virtual_list`,
  `h_virtual_list`, `VirtualListScrollHandle`, `Scrollbar`.
- R3 ~~**`/api/file`** for the viewer~~ (dropped with D3; the route came back for D6,
  as a POST with the calls' checks, for a file opened on the device).
- R4 **git's view, diff and edit** work from the dock: view and diff open the viewer
  in the main area; edit opens the editor in a terminal.
- R5 **"+" for a new tab and New chat** (D4).
- R6 **A new space**: find out whether labels make the desktop create a space;
  implement D4's choice accordingly and record what was found.
- R7 **Docs**: `web/README.md`. (Done: "Opening and creating", and "What works" brought up to date.)
- R8 **Open on the device** (D6) and **the narrow header** (D7).

## Acceptance criteria

- [x] git: view opens a file in the viewer in the page; diff shows its diff; edit
      opens the editor (the person's `$EDITOR`/nvim) in a terminal in the page.
      Checked on a scratch repository, not a working one. (2027-01-01, Chromium at
      iPad landscape: view showed app.py in the viewer; diff showed +4 −1 with
      Unified and Side by side; edit started nvim on the file in a terminal.)
- [x] The viewer shows code, Markdown, an image and a PDF from a local and a remote
      repository. (2027-01-01, Chromium at iPad landscape through `tailscale serve`,
      the default session: a PNG, a 12-page PDF and Markdown in a scratch folder on
      linux-desktop; a PNG, a PDF, README.md and server.js on mac-laptop (`on`). PDF
      pages render on linux-desktop with pdftoppm, remote files copied there first.
      At phone width the pages fit the screen.)
- ~~`/api/file` refuses other types and relative paths~~ (dropped with D3).
- [x] + after the tabs makes a new tab with a shell in that space, in the page and
      in the desktop window's tab strip. (2027-01-01, mac-laptop's window: the tab
      appeared there, the window stayed on its tab, the page opened the shell; the
      tab closed again after.)
- [x] New chat starts an agent and opens its chat in the page. (2027-01-01, Chromium
      at iPad landscape, the default session: + → Chat with claude in linux-desktop's
      sysadmin space made tab 6 in the window, which stayed on the tab it showed, and
      the page opened t5s as its chat, "Claude Code is ready", the dock on its
      folder. The tab was closed again after, its terminal ended.)
- [x] R6 recorded: the desktop app has `space.new` (name, folder, tab, argv, task,
      machine, focus), so the page runs it rather than labelling terminals. New space
      from the page's form made a space in mac-laptop's window without moving it; the
      space closed again after.
- [x] Nothing opens on the desktop's screen (no `open`/`xdg-open` from the page).
      (The page's `exec` refuses the desktop's openers and says so;
      `tests/web-openers.test.js`. The chat's picture tap is taken by the page, 050.)
- [x] Open with the desktop's app opens the file on the device (D6). (2027-01-01,
      Chromium at iPhone size through `tailscale serve`: the viewer's Open in default
      app on a PDF gave the sheet (name, size, Open, Share, Download, Close) and Open
      showed the PDF in a new tab; a picture showed full screen; Markdown through the
      Zettlr rule (`setsid -f zettlr`) and a PDF on mac-laptop got Open; an HTML file
      got only Share and Download; a folder and a missing file were refused with "Not
      a file". No app started on linux-desktop.)
- [x] The viewer's header fits a phone (D7): name, size and ⋯ on one row, the PDF's
      pager, Go to and zoom on the second; ⋯ leads with Edit in a new tab and Open
      in default app. (2027-01-01, Chromium at 390 px.)
- [x] The viewer at desktop width unchanged, in the running app (`herdr-app shot`).
      (2027-01-01, the fork's sandbox on linux-desktop with the installed build, 1400 px:
      one header row, name, folder, size, the PDF's pager, Go to, zoom, Edit ↗, Open in
      default app ↗ and ⋯, as before.)
- [x] Unit tests pass on macOS, Linux and Windows. (2027-01-01, at 0be51f9: mac-laptop
      and linux-desktop 629 tests, 614 pass, 15 skipped, 0 fail; win-vm 629, 593 pass,
      0 fail.)

## On linux-desktop with the fork build (2027-01-01)

The operator had both linux-desktop windows restarted on the CI build with ushineko
spec 012 (the previous binary kept as `~/.local/share/herdr-app/herdr-app.before-spec012`
for rollback). Both came back without errors. Through `tailscale serve`:

- The work window's chat pairs (a chat pane and its agent in one stack) open as the
  agent's chat with Chat | Terminal: the page folds a chat pane into its agent.
- The page's + made a tab in the default window, and the strip's + added a nested tab
  to it (`pane.stack`); the header showed both members, the new one open. The window
  stayed on the tab it showed. The tab was closed again after.

## Found while building (2027-01-01)

- **New chat opened nothing the first time**: the new terminal was linux-desktop's
  `t5r`, and the page already listed a `t5r`, in the mac-laptop space: that tab's
  chat pane names its agent by the Mac's own name (`t5r`), which the page had taken
  as a local terminal. A chat pane in a space on another machine now names that
  machine's terminal (`machine/t5r`), as the window's own addresses do
  (`tests/web-tabs.test.js`). New chat also waits until the core knows the new
  terminal is an agent before opening it as a chat, and opens its terminal if it
  never does.

- **The viewer's toolbar at phone width** ran past the screen: the file name was cut
  to its first letter and Edit and "Open in default app" wrapped off the right edge
  (the desktop never draws the viewer that narrow). D7.
- **A check for an opener looked like one**: the ⋯ menu's `sh -c "command -v
  xdg-open"` was refused as an opener; `command -v`, `which` and `type` checks now
  pass.
- **Taking the display away doesn't work**: running mods' programs without
  `DISPLAY`/`WAYLAND_DISPLAY` would stop any desktop app from showing, but it also
  stops the chat's copy (`wl-copy`). So the openers are caught by their command.
- **The chat's Copy copied on the bridge's machine**: the chat copies with `wl-copy`
  (or `pbcopy`) through `exec`, so from the page it landed on linux-desktop's
  clipboard. The page now recognises a shell script that pipes its argument into a
  clipboard tool (`copiedText`, tested against the chat's own script) and copies that
  text with the browser's clipboard. The chat's copies run in the tap's task
  (`cx.spawn` is a microtask), which the browser's clipboard needs. On the operator's
  iPad (2027-01-01): a response copied in a web chat pasted on the iPad (operator:
  "copy works on the ipad too").
- **A pasted screenshot came from the bridge's machine** too: the chat's paste runs a
  script that saves the clipboard's picture (`wl-paste … > "$1"`). The page's message
  box now keeps the picture the browser's paste event carries, and the shim answers
  that script (`pastedImageFile`, tested against the chat's own) by writing the pasted
  picture to the path through the bridge, as PNG (a JPEG or HEIC is drawn again as
  one). Checked in Chromium with a JPEG pasted into a chat's message box: it attached
  as a PNG; removed again, nothing sent. On the operator's iPad (2027-01-01): a
  screenshot with markup, copied from the screenshot editor and pasted into a web
  chat, reached the agent (operator: "paste works on the ipad").

- **`props()` after an await returned nothing.** In the desktop app each copy of a
  mod has its own module; in the page modules are shared between copies, so
  `props()` knew its copy only while that copy's code ran synchronously. The viewer
  reads `props().diff` while loading and showed the plain file. When no copy is
  current, `props()` now finds the caller's mod from the call stack
  (`/mods/<name>/`) and uses its most recently opened copy.
- **Resizing** (operator: "panels are not resizeable"): the dock's edge was a 5 px
  line, too thin for a finger, and its panels had no dividers. The edge now has a
  finger-wide grab area, and dividers between the dock's rows and side-by-side
  panels share the space between their neighbours, kept per device class and
  layout. Both follow the pointer on the document, so a lost capture doesn't stop
  a drag.

## Test strategy

- Unit (`node --test`): the `/api/file` path and type check; the windowing of a
  virtual list (which rows a scroll position shows).
- No mock of the host or the core: a scratch repository and throwaway terminals,
  in Chromium at device sizes and on the operator's devices.
