# 045 — Project initializer: open or create a project as a chat + shell tab

**Issue**: #83

## Status: COMPLETE

## Context

Starting work on a project takes several steps today: a new tab, `cd` into the
folder, a chat from the pane's +, renaming the tab. The operator (2026-12-30): "opens
a dialog allowing user to select a directory. a new session is opened in that
directory under its name … a new tab is opened for the project with two sub-tabs: one
a chat (user picks), and the other a shell tab. user can also specify to create new
project which creates the directory and inits the tabs in that directory."

What exists:
- `pickFolder()` (herdr.d.ts): the system folder picker, this machine only.
- nested-tabs `chat.js`: `open(pane, …)` starts an agent pane-less and stacks the chat
  into a pane's native stack, the agent beside it as the split chip (spec 041 R1);
  `openIn(space, …)` opens it as a new tab with a partner tab (spec 027), the path for
  the released app.
- `nested-tabs.menu-entries` (shared): the chat entries per machine (spec 041 R3).

Mod commands take no arguments and a mod imports only its own files, so the feature
lives in nested-tabs, next to `chat.js`.

## Decisions (operator, 2026-12-30)

- D1 In nested-tabs, not a new mod.
- D2 A tab in the current space, not a new space.
- D3 New project = create the folder, then `git init` in it.
- D4 A folder that already has a project tab in the space: switch to that tab.

Defaults (confirmed by the operator, 2026-12-30: "defaults are fine"):
- D5 The chat is the first sub-tab and is shown; the shell is second.
- D6 The dialog offers the chat entries of this machine, the last pick first, and "No
  chat" (shell only).
- D7 This machine only: `pickFolder` cannot browse another machine.

## Requirements

- R1 **Entry points.** A palette command "New project tab…" (`nested-tabs.project`)
  and an entry in the tab bar's + menu open the project dialog.
- R2 **Dialog.** Two modes, Open and New:
  - Open: a folder field filled by a Choose… button (`pickFolder`), the chat picker
    (D6), Open (Enter) and Cancel (Esc).
  - New: a parent folder (Choose…), a name field, the chat picker, Create (Enter) and
    Cancel. The name is refused, with the reason shown in the dialog, when it is
    empty, contains a path separator or a character Windows forbids in names
    (`<>:"/\|?*`), is `.` or `..`, or already exists in the parent.
- R3 **New project.** `git init <parent>/<name>` creates the folder and the
  repository (git is on all three platforms; no per-platform mkdir). A failure shows
  git's message and opens nothing.
- R4 **Project tab.** In the current space: `tab.new {name: <folder name>, folder}`
  (the shell), then, unless "No chat", the picked chat stacked into that pane
  (`chat.js` `open`) and moved in front of the shell, the chat shown (D5). The tab
  keeps the folder's name: the chat does not rename it (no `tabName`, as in spec 041).
- R5 **Released app** (no `stack` key in `panes()`; operator, 2026-12-30: option 1):
  the chat by `openIn` as the project tab, named after the folder and kept so
  (`titled: false`, no `tabName`), its agent in the partner tab (spec 027), and the
  shell a label-based nested tab (`nt.stack`) of the agent's pane, in the folder, not
  shown. The chat's strip lists it behind the split chip (spec 021). "No chat": the
  shell tab alone, as in R4.
- R6 **Existing project tab** (D4): before opening, a tab of the current space named
  after the folder with a terminal whose cwd is that folder or below it is selected
  instead, and nothing new starts.
- R7 **Pure helpers** in `lib/project.js` (no herdr imports): the folder's name from
  a path (`/` and `\`, trailing separators, a drive root), name validation (R2), the
  child path joined with the platform's separator, and the existing-tab match (R6,
  from plain `spaces()`/`panes()` data).

Not in scope: remote machines (D7), project templates or files beyond `git init`, a
new space per project.

## Acceptance criteria

- [x] AC1 `node --test tests/project.test.js`: folder names (POSIX, Windows, trailing
  separator, root), each refused-name case and an accepted one, path joining per
  platform, the existing-tab match (match, a different folder, a subfolder cwd).
- [x] AC2 `npm test` (Mac: 545 pass, 15 skipped), `./run-tests.sh` (linux-desktop: 545
  pass, 15 skipped), `tools/test-windows.sh` (win-vm: 524 pass, 36 skipped) pass.
- [x] AC3 `herdr-app check` passes for nested-tabs; `herdr-app status` shows no errors.
- [x] AC4 (mac-laptop; operator, 2026-12-30: "opened hayami, works") Real window, fork: Open on a repository gives one new tab named after the
  folder whose strip shows the chat chip first (shown) and the shell second, both in
  that folder.
- [x] AC5 (mac-laptop; operator, 2026-12-31: "new project … works") Real window, fork: New with a fresh name creates the folder with a `.git`
  and opens it as in AC4; an existing name is refused in the dialog.
- [x] AC6 (mac-laptop, fork; operator, 2026-12-31: "AC6 works"; the released app in the
  sandbox, see Progress) Real window: Open on a folder that already has a project tab selects that
  tab and starts no agent (`hc` lists no new terminal).
- [x] AC7 Released app (fork's `scripts/sandbox` with `HERDR_APP_BIN`): R5's tabs
  open and pair.
- [x] AC8 (mac-laptop; operator, 2026-12-31: "shell only … works") "No chat" opens the shell tab alone.
- [x] AC9 Windows: R3 and R4 in the win-vm app, or the gap recorded here if it can't
  be tried. **Gap recorded** (operator, 2026-12-31: "record windows as untested"): the
  dialog and the project tab are untested in the win-vm app. Tested on Windows: the
  unit tests (AC2), the mod installed there, and the New existence check's PowerShell
  command (exit 0 for `C:/Users/Public`, 1 for a missing folder).

## Notes

- The dialog stays open ("Opening…") until the tab is made: closing an overlay drops
  the calls it hasn't made yet, so the flow can't outlive it.
- The existence check for New is a per-platform table (`test -e`; PowerShell
  `Test-Path` with the path as character codes, `lib/powershell.js`).
- On the fork's `pane.stack` the chat lands after the shell; it and its agent are then
  moved to positions 0 and 1 (`pane.move_in_stack`), one call at a time.

## Progress

- 2026-12-30, the fork's sandbox on linux-desktop with the released 0.1.18
  (`HERDR_APP_BIN`), these mods at 724118f installed into it, the `terminals-dock`
  layout. The system folder picker can't be driven in the headless sandbox, so the
  sandbox's copy of nested-tabs (not the repository) had the project command call
  `Project.open` on a fresh `git init` folder `proj` with the first chat entry.
  - AC7: one visible tab `proj` (the chat), its agent `t2` in the settled partner tab
    (`chat.tab`, `hm.chat`, `ushi.chat`), the shell `t3` a child of `t2` labelled
    `nt.stack=t2`, cwd `proj`. The strip: "Claude Code chat | >_", then "2 zsh proj".
    `herdr-app check` passed on 0.1.18; `errors: []`.
  - AC6, released path: from tab 1, the command again selected `proj` and started no
    terminal (still `t1 t2 t3`).
- 2026-12-31, mac-laptop (fork): the operator ran New project, shell only and Open on
  a folder with a project tab (AC5, AC8, AC6). The New dialog's existence check
  (`existsCommand`) run as is: macOS `test -e` exit 0 for an existing folder, 1 for a
  missing one; win-vm's PowerShell command the same.
