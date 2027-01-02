# 052 — Web host: the desktop's bars, navigators and look

**Issue**: #93

## Status: INCOMPLETE

## Context

The web host (specs 047–051) runs the desktop's mods in a browser, but draws its own
bars. A visual pass on 2027-01-01 compared linux-desktop's default window with the page
at the same size (1080×1422, the same tab):

| | Desktop | Page |
|---|---|---|
| Spaces | `spaces-bar`: numbered chips, status glyphs with counts, the inbox, spaces on other machines grouped in chips in each machine's colour | text buttons, the machine as a grey suffix, no status |
| Tabs | `terminals-bar-proc`: program icons, names, ×, the machine chip, the window's buttons | a status dot and the name |
| Nested tabs | the app's own strip (fork spec 001), with icons | a strip in the page's header; a chat and its agent as Chat \| Terminal (049) |
| Dock strip | `dock-tabs`: the dock's tabs with icons, + and hide | "Panels \| jira-viewer" |
| Colours | the app's theme (Atom One Dark, its panel colours derived by the app) | the bridge's own palette, close but not the same |
| Fonts | UI 13 px, terminal and chat 15 px (`settings()`), the person's fonts | UI 13 px, chat 14 px, the system's fonts |
| Ctrl+Tab, Ctrl+Space | `spaces-bar`'s switcher and finder (specs 015, 016) | none |

The page's own additions (the session and view selects, ≡ for the list, the Dock
button on a phone) have no desktop counterpart and stay.

## Decisions (operator, 2027-01-01)

- D1 **The desktop's bar mods run in the page, unchanged**: `spaces-bar` (with its
  Ctrl+Tab switcher and Ctrl+Space finder), `terminals-bar-proc` and `dock-tabs`, in
  the places the desktop layout has them, with the window's real state (D3). Their
  clicks change what the page shows, not the desktop (D4). On a phone the page keeps
  its dropdowns (050 D1).
- D2 **A tab's × closes the desktop's tab** (`tab.close` through `herdr-app do`), after
  the page asks, as the desktop does.
- D3 **The state is the window's own**: `herdr-app ls --api` (app fork, ushineko spec
  013) prints what mods read: `spaces()`, `panes()`, `agents()`, `terminals()`,
  `focused()`, `machines()`, `window()`, `layout()`, and `theme()`, `settings()`,
  `keys()`. The bridge reads it for the session's window; the shim serves it to every
  mod in the page, with the page's view in place of the window's (D4). Without it (the
  desktop app not running for that session, or a build without 013) the page keeps its
  own bars and the state it has now.
- D4 **What a command means in the page**:

  | Command | In the page |
  |---|---|
  | `space.select`, `tab.select`, `pane.focus`, `pane.show` | shows that space, tab or pane in the page; the desktop stays where it is |
  | `layout.toggle`, `layout.select`, `layout.hide` on the dock | shows, switches or hides the page's dock |
  | `tab.new`, `pane.stack`, `space.new` | the desktop's, through `herdr-app do` with `focus: false` (051 D4); `space.new` without a folder asks in the page's form |
  | `tab.close` | asks in the page, then the desktop's `tab.close` with `confirmed` |
  | `tab.move`, `tab.rename`, `space.rename` | the desktop's (they change its tabs; the page asks for a name where the desktop would) |
  | other windows' tabs (spaces-bar's `showInWindow`) | the page switches to that window's session and opens the tab |
  | anything else (`layout.set`, `app.palette`, ...) | nothing, and the console says so once (047) |

  In the state the shim serves, the page's shown space, tab and pane are the active
  and focused ones; the rest is the window's.
- D5 **The look is the desktop's**: the page's colours are `theme()`'s, its sizes
  `settings()`'s (`ui_font_size`, `font_size`), so the page's own parts (its header,
  lists, menus) match the mods beside them. Fonts: the person's font names are used
  when the device has them; otherwise the system's.

## Requirements

- R1 The bridge reads `herdr-app ls --api` for a session (an `app.api` call, cached
  briefly), and serves the app home's `icons/` as it serves `mods/` and `data/`.
- R2 The shim serves `spaces()`, `panes()`, `agents()`, `terminals()`, `focused()`,
  `machines()`, `window()`, `layout()`, `theme()`, `settings()` and `keys()` from it,
  with the page's view as active and focused (D4), and redraws mods when it changes.
- R3 The page mounts `spaces-bar`, `terminals-bar-proc` and `dock-tabs` where the
  desktop layout has them (iPad and desktop widths), in place of its own rows.
- R4 `run()` as D4's table; `tab.close` with the page's confirmation.
- R5 Keys: the desktop's bindings (`keys()`) that name a mod's command
  (`ctrl-tab: spaces-bar.switch`) reach that mod's `nextCommand()`; the shim supports
  what the switcher needs (a dialog overlay with the keyboard, `on_modifiers_changed`,
  `on_key_up`).
- R6 Colours and sizes from `theme()` and `settings()` (D5).
- R7 An agent opens as a chat only when the chat can show it (as the desktop's chat
  offers); found: an OpenCode agent opened as a chat that never loaded.
- R8 Docs: `web/README.md`.

## Acceptance criteria

- [x] With the fork build, the page's top rows are spaces-bar and terminals-bar-proc,
      and the dock's strip is dock-tabs, at iPad widths; a screenshot beside the
      desktop's at the same size shows the same chips, icons, glyphs and colours.
      (2027-01-01, Chromium at 1080×1422 beside linux-desktop's default window on the
      fork build 8f53f2c: numbered space chips with status glyphs, machine groups in
      their colours, program icons and × on the tabs, the window's buttons, the dock's
      tabs with icons, + and hide.)
- [x] Clicking a space or a tab in them switches the page; the desktop window stays on
      its tab (`herdr-app status` before and after). (The switcher, the finder and the
      tab strip's + and × all go through `space.select`/`tab.select`; the default
      window showed the same space and tab before and after each.)
- [x] A tab's × asks, then closes the desktop's tab (checked on a throwaway tab).
      (The strip's + made tab 8 with a shell; its × asked, closed it in the window, the
      shell ended, and the page moved to the space's first tab.)
- [ ] Ctrl+Tab opens the switcher; releasing Ctrl switches the page. Ctrl+Space opens
      the finder; Enter switches. In Chromium, and on the iPad with a keyboard (or
      recorded as what iPadOS keeps for itself). (Chromium, 2027-01-01: Ctrl+Tab, Tab
      again, Ctrl released switched to the selected row; Ctrl+Space, "hotaru corsair",
      Enter switched to that chat. On the iPad they don't reach the page (operator):
      Option+Tab and Option+Space stand in (D8), and the iPad is still to try with those.)
- [x] A row from the other window switches the page to that session and opens the tab.
      (The finder's "Merging master into nightly · Work window" switched the page to
      Work with that chat open; the work window kept showing its own tab.)
- [x] The page's colours and chat and terminal sizes are the desktop's. (theme() and
      settings() from the window: the chat at 15 as the desktop's, the terminal's
      default 15, Cmd 0 back to it.)
- [ ] Without the app running for a session, the page shows its own bars as before.
- [x] A phone keeps its dropdowns. (390×844: the page's dropdown, no top bars.)
- [ ] Unit tests for the pure parts (the view overlaid on the state, the command
      table, the key routing) pass on macOS, Linux and Windows.

## Found while building (2027-01-01)

- **The desktop's main area gives each pane a header drawn by `nested-tabs`** (the
  layout's `pane.header`, 30 px): the nested tabs and, folded into it, the chat's own
  controls. It also runs the window's housekeeping every 2 s (`Chat.sweep`: it ends
  agents whose chat pane closed, rewrites labels, settles and renames tabs) and turns
  label-based stacks into native ones, which a copy in a page must not do.
  D6 (operator, 2027-01-01: "run nested-tabs in the page with housekeeping off"): the
  page's `window()` says `web: true`, and nested-tabs skips its sweep and conversion
  then (the desktop's `window()` has no such key, so the desktop's copies are
  unchanged). The page mounts it as the shown pane's header (props `{ pane }`, the
  layout's height), after the page's ☰; Chat | Terminal gives way to the strip's own
  members. Its commands go by D4's table, with nested-tabs' own added: `terminal.show`
  shows; `pane.split`, `pane.move_in_stack`, `pane.unstack`, `terminal.keep` are the
  desktop's; `pane.close` asks first; `pane.rename` asks a name; zoom, a pane's text
  size and settling are one screen's, so nothing. On a phone (no header there) the
  page answers `nested-tabs.folded` with none, so the chat keeps its own toolbar.
  Checked in Chromium (2027-01-01): the row matched the desktop's (the chat's pair as
  nested tabs, its A− 15 A+ folded in, the pane buttons); the terminal member showed
  the agent's terminal and the chat member the chat; in 15 s with the header up, the
  page made only reads (`hc read`, `hc get`): no kill, label or desktop command.
- **The desktop's colours can be translucent** (`background` `#131619bf`, `canvas`
  clear: its window shows the wallpaper through them). Over the page's white they
  came out grey; the page's root now has the theme's `chrome` under them.
- **Key commands got lost**: after an `await`, the shim finds a copy from the call
  stack, and picked the switcher's dialog (another copy of spaces-bar, since closed)
  for the bar's next `nextCommand()`. Commands now wait per mod, and every copy that
  waits gets each one, as on the desktop.
- **spaces-bar's `showInWindow` would drive the other desktop window** (`herdr-app
  do` in its home, and a KDE raise on linux-desktop's screen). The shim catches it
  (`desktopDrive`, tested against spaces-bar's own script) and switches the page; a
  mod's bare `herdr-app do` is refused (dock-tabs' `layout.set` fallback).

- **The terminal's icons overlapped their neighbours on the iPad** (operator,
  screenshot): the device hasn't the desktop's terminal font, so text came from the
  system's monospace and the Nerd Font icons from the vendored symbols font, with
  other proportions. D7 (operator, 2027-01-01: serve the desktop's font): the bridge
  finds the faces of `settings().font_family` on its machine (fontconfig on Linux, the
  font folders by file name on macOS and Windows; `web/bridge/fonts.js`), serves
  `@font-face` rules for regular, bold, italic and bold italic
  (`/desktop-fonts.css`) and the files by number (`/desktop-font/<session>/<n>`, never
  a path), and the page waits for the font before a terminal measures its cells.
  Checked in Chromium: the prompt's icons sat in their cells and its powerline
  separators joined. (`settings()` names the font `font_family`, settings.json
  `font`: both are read.)
- **Ctrl+Tab and Ctrl+Space don't reach the page on the iPad** (operator): iPadOS
  keeps Ctrl+Space for switching input sources. D8 (operator, 2027-01-01): in the page
  Option+Tab, Option+Shift+Tab and Option+Space stand in for them (`ctrlStandIn`);
  while the switcher was opened with Option, Option counts as its Ctrl, so releasing it
  switches. Two buttons in the page's bar, Recent tabs and Find, open the same dialogs
  by touch; on a phone a spaces-bar copy kept out of sight answers them. Checked in
  Chromium: Option+Tab, Tab, Option released switched to the selected row; Option+Space
  opened the finder; on a phone the Find button opened it, fitted to the screen.

- **A pane header flashed between its forms on the iPad** (operator) while a second
  page (Chromium, testing) had the same session open: shared values a mod sets were
  passed by the bridge to every page of the session, and both pages' nested-tabs and
  spaces-bar publish values about what their own page shows (the folded chat headers,
  the recent tabs), overwriting each other. Each page now keeps its own, starting from
  the desktop's shared.json, as each desktop window has its own.
- **After reloading itself, the home-screen app on the iPad got letters but not Return
  or the Option keys** (operator, with the key log: no key-down came for them at all;
  quitting and reopening the app brought them back). The page no longer reloads itself
  in an iPad's or iPhone's home-screen app: the "Updated · tap to reload" notice asks.
  Whether a reload from that tap keeps the keys is for the iPad to show.

## Test strategy

- Unit (`node --test`): the state with the page's view in place (active and focused
  moved, nothing else changed), which command does what (D4), keys to commands.
- No mock of the host: the real bridge, the real windows' `ls --api`, in Chromium at
  device sizes beside `herdr-app shot`, and on the operator's iPad and iPhone.
