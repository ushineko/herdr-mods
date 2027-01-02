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

- [ ] With the fork build, the page's top rows are spaces-bar and terminals-bar-proc,
      and the dock's strip is dock-tabs, at iPad widths; a screenshot beside the
      desktop's at the same size shows the same chips, icons, glyphs and colours.
- [ ] Clicking a space or a tab in them switches the page; the desktop window stays on
      its tab (`herdr-app status` before and after).
- [ ] A tab's × asks, then closes the desktop's tab (checked on a throwaway tab).
- [ ] Ctrl+Tab opens the switcher; releasing Ctrl switches the page. Ctrl+Space opens
      the finder; Enter switches. In Chromium, and on the iPad with a keyboard (or
      recorded as what iPadOS keeps for itself).
- [ ] A row from the other window switches the page to that session and opens the tab.
- [ ] The page's colours and chat and terminal sizes are the desktop's.
- [ ] Without the app running for a session, the page shows its own bars as before.
- [ ] A phone keeps its dropdowns.
- [ ] Unit tests for the pure parts (the view overlaid on the state, the command
      table, the key routing) pass on macOS, Linux and Windows.

## Test strategy

- Unit (`node --test`): the state with the page's view in place (active and focused
  moved, nothing else changed), which command does what (D4), keys to commands.
- No mock of the host: the real bridge, the real windows' `ls --api`, in Chromium at
  device sizes beside `herdr-app shot`, and on the operator's iPad and iPhone.
