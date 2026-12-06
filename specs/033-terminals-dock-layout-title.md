# 033 — terminals-dock: a layout title for Settings

**Issue**: #70

## Status: COMPLETE

## Context

Herdr's Settings › Look names a layout by its root `"title"`, else by its file
name (`defaults/frame/settings/main.js` in the app: `layout()?.title` for the
active layout's card, each file's `title` for the other tiles). herdr-mods' layout
has no title, so Settings shows "terminals-dock". The command palette and the
macOS View › Layout menu name layouts by their file name whatever the title says,
so this changes Settings only; `layout.switch --name terminals-dock` and every
key or command that names the layout keep working.

`title` is a root key in both the released app and the fork (`src/layout.rs`),
and the layout reader ignores keys it doesn't know, so an older app is unaffected.

### Considered and left out: the header in the program's colour

Herdr 0.1.19 lets a pane header opt into the full-screen program's background
(`"program_background": true` on the header; `panes()[i].program_background`
gives the colour). The app paints it only on square pane frames
(`src/window.rs`, `sync_terminal_padding` and the header paint: `radius` 0 on the
frame and the pane). terminals-dock rounds its panes (`"radius": 12`). The way to
round square frames, `pane.corners`, is ignored with window blur or a translucent
window background, and the layout uses both (`"window_blur": true`, translucent
backgrounds). The operator chose to keep the current look (2026-12-05). If that
changes, the choices were: square panes with blur, rounded panes through
`pane.corners` without blur, or a layout option that switches between the looks.

## Requirements

- **R1.** Both copies of the layout, `config/herdr-app/macos/layouts/terminals-dock.json`
  and `config/herdr-app/linux-windows/layouts/terminals-dock.json`, carry a root
  `"title": "Terminals + dock"`. Nothing else in them changes.
- **R2.** INSTALL.md's layout step says what the title is (the name Settings
  shows) and that the layout is still switched to by its file name.

## Acceptance criteria

- [x] AC1 Both files parse (`jq`) and differ from before by the title only.
- [x] AC2 Real window (the Mac; a throwaway window with its own app home, or the
  operator's after copying the file in): Settings › Look shows "Terminals + dock"
  for the active layout; `herdr-app status` shows `"layout": "terminals-dock"`
  and no errors; `herdr-app do layout.switch --name terminals-dock` still works.
- [x] AC3 The operator's own copies (`~/.config/herdr-app/layouts/terminals-dock.json`
  on both machines) get the title too, by hand or with their OK; those files are
  theirs (dotfiles snapshot them), not this repository's.

## Progress

- 2026-12-05: R1 and R2 done; both files parse and gain one line each (AC1). In
  a throwaway window on the Mac (own app home, the fork's build), Settings ›
  Look shows "Terminals + dock" as the layout in use; `herdr-app status` shows
  `"layout": "terminals-dock"` (AC2). The operator's copies on the Mac and in
  both linux-desktop homes have the title (backups beside them on
  linux-desktop, `.terminals-dock.json.bak-20261205`), and the three windows
  load `terminals-dock` with no errors (AC3).

## Out of scope

- The header in the program's colour (above).
- Layout options and `pane.corners` for terminals-dock.
