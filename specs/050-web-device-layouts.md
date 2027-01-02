# 050 — Web host: device layouts with tabs and the dock; images in the chat

**Issue**: #91

## Status: INCOMPLETE

## Context

The web host runs the chat and terminals on the operator's iPad and iPhone
(specs 047–049). On 2027-01-01 the operator asked for the desktop's structure on
the devices, laid out per device. An inventory of the remaining mods the same day
found:

- **git** loads in the page but says "Focus a terminal in a repository". On the
  desktop, git, nav and hayami follow the focused terminal's folder and machine.
  The page has no focused terminal.
- **nav** doesn't load: it needs `ScrollHandle` from gpui-base.
- **nested-tabs, spaces-bar, dock-tabs, terminals-bar-proc, term-menu and
  dock-follow** drive the desktop window (`run(...)` layout commands, `panes()`).
  nested-tabs alone makes 59 `run` calls and 47 `panes()` reads. The page needs
  tabs that show the same structure, not mods that rearrange a window it doesn't
  have.
- **Images and Mermaid diagrams in the chat** don't show. The chat copies each
  picture (from the log or a file) into its cache in the app home,
  `data/ushi-naruse/<hash>.<ext>`, and draws it by that path. It draws diagrams
  with `mmdc` into the same folder. The bridge serves only the app home's `mods/`,
  so those paths return 404.
- **The desktop's dock** (the operator's layout `terminals-dock`): a bottom dock
  with nav and git side by side and hayami below them, and a right dock with
  nav, git and hayami stacked. Each has a tab strip (dock-tabs) for the panels
  and for other mods' tabs (jira-viewer).

## Decisions (operator, 2027-01-01)

- D1 **Layouts per device** (the layout classes of 049 D3):

  | | Tabs | Dock | Main |
  |---|---|---|---|
  | iPad landscape (wide) | the spaces, then the tabs, as on the desktop | a column on the right (corrected from left by the operator, 2027-01-01) | the open terminal or chat |
  | iPad portrait (tablet) | as landscape | along the bottom | as landscape |
  | iPhone (phone) | a compact dropdown | none beside the main area: a separate Dock entry shows it full screen | full screen |

- D2 **The dock mirrors the desktop's**: its panels (nav, git, hayami) and its
  other mod tabs, read from the desktop layout's dock blocks (`dock-right` for the
  column, `dock-bottom` for the bottom: their mods, in order, and whether they sit
  side by side). If the layout has no dock, nav, git and hayami. To be reassessed
  after use.
- D3 **Where you're working** is the open terminal or chat. The page reports it
  as focused: `focused()` names it, `panes()` has one pane for it, and `spaces()`
  describes its space (its `where` label, its machine). The dock mods follow it as
  they follow focus on the desktop. Nothing here writes to the desktop; this only
  describes the page to the mods in it.
- D4 **Tabs are the page's own**, built from the core's terminals: spaces and tabs
  from each terminal's `where` label ("space / tab"), per machine. A tab shows its
  terminals (an agent as its chat, 049 D2). The desktop's layout mods aren't
  ported (Context).
- D5 **Pictures and diagrams through the bridge**: it serves files under the app
  home's `data/` by a path relative to the app home, image and PDF types only,
  read-only, inside the app home only (no `..`, no links out). That covers the
  chat's cache, where it already copies pictures from other machines.

- D6 **Sessions** (operator, 2027-01-01): linux-desktop runs two herdr sessions
  (default and work), each a desktop window with its own app home and herdr-core
  session. The page shows one at a time, chosen in a dropdown, since a phone
  shows one view rather than two windows. The bridge takes each with `--session
  name=appHome[,coreSession]`; a page picks its session when it connects, and
  everything it does (terminals, the chat, mods, pictures, shared values) is that
  session's.

## Requirements

- R1 **Images** (D5): `/home/data/...` serves the app home's `data/` tree for
  image and PDF types (png, jpg, gif, webp, svg, pdf); anything else is 404. The
  shim's `image()` and `svg()` map paths relative to the app home to it.
- R2 **Focus** (D3): `focused()`, `panes()`, `spaces()` follow the open terminal
  or chat, and wake `nextChange` when it changes.
- R3 **`ScrollHandle`** in the shim, enough for nav to load and scroll.
- R4 **Tabs** (D4): on tablet and wide, a spaces row and a tab strip over the main
  area; on phone, a dropdown of space / tab. Choosing a tab shows its terminals:
  one at a time, with a switcher when the tab has several.
- R5 **Dock** (D1, D2): the dock's panels and mod tabs, from the desktop layout, in
  a left column (wide), along the bottom (tablet), or as a Dock entry (phone).
  Sizes a person can drag on tablet and wide.
- R6 **Docs**: `web/README.md` covers tabs, the dock, the layouts and sessions.
- R7 **Sessions** (D6): `--session`, a per-page session, a session dropdown in the
  bar when there's more than one, `/session/<name>/mods|data/...` for a named
  session's files.

## Acceptance criteria

- [x] An image in a chat transcript and a Mermaid diagram draw in the web chat.
      (2027-01-01: a Mermaid diagram from a throwaway agent drew in Chromium; on
      the operator's iPad, a Mermaid diagram and a pasted screenshot both drew.)
- [x] A path outside `data/`, a non-image type, or `..` is refused (404). (curl,
      and `tests/web-access.test.js`.)
- [x] git and nav in the dock follow the open terminal or chat (its folder and
      machine), local and remote. (2027-01-01, Chromium through `tailscale serve`
      on linux-desktop: a local agent's chat in the hayami repository, then a
      mac-laptop terminal in herdr-mods: nav and git followed both, the second as
      mac-laptop.)
- [ ] nav loads and scrolls. (Loads and lists a folder. 2027-01-01, Chromium at iPad
      landscape: in a 34-item folder, 30 presses of ↓ scrolled the list to 612 of 892 px
      with the selection in view. Its list is the browser's own scroll box
      (`overflow_y_scrollbar`), which a synthetic touch can't drive: a finger scroll
      is for the iPad.)
- [x] R7: the work session's terminals and chats show when Work is chosen, and
      the default's when Default is; unit tests for `--session`. (2027-01-01,
      through `tailscale serve` on linux-desktop: Default lists 15 agents, Work 6
      from the work core; a work chat opened with its history.)
- [x] iPad landscape: tabs on top, the dock on the right; portrait: tabs on top,
      the dock along the bottom. iPhone: a tab dropdown and a Dock entry.
      (Chromium at 1180×820, 820×1180 and 390×844, and rotating without a
      reload: the dock rebuilds and what's open stays open.)
- [x] The dock's panels match the desktop layout's dock (order, side by side).
      (The operator's `terminals-dock`: column nav, git, hayami; bottom nav | git,
      then hayami; jira-viewer as a dock tab.)
- [x] Unit tests for the pure parts (tab grouping from `where` labels, the dock
      from a layout, the path check for `data/`) pass on macOS, Linux and
      Windows. (2027-01-01 at 0be51f9: mac-laptop and linux-desktop 629 tests, 614
      pass, 0 fail; win-vm 629, 593 pass, 0 fail.)
- [x] The desktop is unchanged (no labels or layout written; `herdr-app status`
      shows no errors while pages are open). (2027-01-01, linux-desktop: the
      `herdr.*`, `ushi.*` and `chat.*` labels of every live terminal in both cores,
      and the checksums of both app homes' layouts, settings, keys and view, taken
      before and after the page opened 8 default and 6 work terminals and chats with
      the dock following. Existing terminals' labels, layouts, settings and keys were
      unchanged. The one new terminal, with the desktop's labels, was an OpenCode tab
      made without moving the window, and the default window's `view.json` changed
      with it. Both windows reported no errors.)

## Known (2027-01-01)

- git's narrow layout gives its recent commits a fixed-height pane: in a short
  dock cell its sections need more height than they get, and the pane runs under
  git's footer. gpui would lay it out the same way; the desktop's docks are taller.
- ~~The terminal draws Nerd Font icons as boxes~~: fixed 2027-01-01 (operator
  asked), with Symbols Nerd Font Mono v3.5.1 vendored in `web/vendor/nerd-font/`
  (MIT; its icon sets' own licences and attributions in `README-upstream.md`),
  used for the icons' code points only.

## Found on the iPad (operator, 2027-01-01)

- **Resizing was glitchy**: a terminal sometimes didn't refill, or a blank gap
  stayed at the bottom. The page followed only the on-screen keyboard, not window
  resizes (Split View, Stage Manager, a late rotation), and terminals refit on
  window events, before the new layout settled. The page now follows every
  viewport change, and terminals refit from a ResizeObserver on their own box
  (once more after it settles); what whole rows leave is the terminal's colour,
  not xterm's black.
- **Cmd +/− did nothing.** It now sizes a chat's text (its own `setFont`, as its
  A−/A+: the chat applies its font commands only in a pane of its own, which the
  page never gives it) or a terminal's font (kept per device); Cmd 0 resets.
- Found while testing that: over HTTP/1.1 a browser allows six connections per
  host, and the calls that wait (a terminal's output, a folder's change) held
  one each: with the chat's and the dock's watches waiting, the chat's own code
  never loaded. Those calls now answer at once with an id, and their result comes
  on the page's event stream. (`tailscale serve` speaks HTTP/2, which doesn't have
  the limit, but the page no longer depends on that.)
- **Tapping a picture opened it on the desktop** (operator: Gwenview on
  linux-desktop). The chat's "open" runs the system's viewer on the bridge's
  machine. The page now takes the tap first and shows the picture full screen, with
  Share (the system's share sheet, through the Web Share API: save to Photos,
  AirDrop…), Download and Close; nothing runs on the desktop. Checked in Chromium:
  the overlay opened on a pasted screenshot and no `exec` call was made. On the
  operator's iPad, Share saved a picture to Photos.
- Confirmed on the iPad (operator, 2027-01-01): the icons draw, resizing refills,
  and Safari passes Cmd +/− to the page, which sizes the text.

## Found on the iPhone (operator, 2027-01-01)

- **No key repeat**: holding Backspace deleted one character. iOS repeats its own
  Backspace only while the input has text, and the terminal's is always empty. The key
  bar's ⌫ (new) and arrows repeat while held (after 400 ms, every 60 ms). Checked in
  Chromium: held 1.2 s, ⌫ sent 14 deletes.
- **No text size controls, the text too big**: A− and A+ at the end of the key bar
  (per device, as Cmd +/−), and a phone starts at 11 px rather than the desktop's 15.
  On an iPad the desktop's pane header's A− A+ (`pane.font`) size the page's terminal.
- **No way to scroll a terminal**: a finger drag scrolls it: its history in a shell;
  in a full-screen program the wheel (when it takes the mouse) or ↑ ↓. A tap still
  brings the keyboard up. Checked in Chromium: a drag down moved a shell 13 rows back.
- **The keyboard threw the page off the top**: opening it, iOS pans the visible area
  to the input; the page followed the visible area's height but not where it starts.
  It now follows both (`visualViewport` offset and scroll). For the iPhone to confirm.
- **The dock over the terminal was hard to read**: the desktop's background colour is
  translucent; over something else (the phone's dock, the iPad's list drawer) it now
  sits on the theme's chrome at 95% (operator's suggestion).

- **Tapping the chat's Allow (or any answer) brought the keyboard up**: code may
  focus a text field on a touch screen during a tap, and the chat gives the message
  box the keyboard after an answer. Now only a tap on the field itself (or what holds
  it) may; with a hardware keyboard in use, as before (the finder, 052).
- **In OpenCode, tapping a prompt's answer brought the keyboard up, and Allow once /
  Allow always didn't take** (operator, iPhone): a program that takes the mouse gets a
  tap as a click, but xterm also gives its input the keyboard, and the keyboard coming
  up resized the terminal under the finger. While the program takes the mouse, the
  terminal's input is now `inputmode="none"` (no on-screen keyboard); ⌨, first on the
  key bar, brings it up or puts it away. Checked in Chromium: `text` in a shell, `none`
  with mouse reporting on, `text` after ⌨, a press and release sent as a click
  (`ESC[<0;11;3M`, `m`).
  Then (operator: "too tight", OpenCode's own input got no keyboard): a tap on the
  cursor's row, give or take one (where a program's input box puts it), brings the
  keyboard up; a tap elsewhere is a click only and puts it away.
  Confirmed on the iPhone in OpenCode (operator, 2027-01-01): answers by tap without
  the keyboard, its input with it.
- Confirmed on the iPhone (operator, 2027-01-01): the page stays on screen with the
  keyboard up.

## E2E

- iPad landscape and portrait, iPhone (operator): switch tabs, open a chat with
  an image or a diagram, use git and nav in the dock on the open terminal's repo.
- Chromium at phone, iPad portrait and landscape sizes through `tailscale serve`.

## Test strategy

- Unit (`node --test`): the pure parts: spaces and tabs from `where` labels, the
  dock's composition from a layout file, the `data/` path and type check.
- No mock of the host or the core: the page is checked against the real bridge,
  desktop layout and terminals, in Chromium and on the devices.
