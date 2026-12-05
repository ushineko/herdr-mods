# 004 — the dock shows nav and git

**Issue**: #4

## Status: INCOMPLETE

## Executive Summary

The right and bottom docks show `nav` (002) and `git` (003) as their two tabs,
on both machines and in both linux-desktop windows. yazi and lazygit leave the
dock entirely: their terminals, restart loops, per-machine copies and
`dock-follow`'s driving code are removed. `nested-tabs`' per-tab panel and
`term-menu` follow suit.

## Context

Each dock is a `dock-tabs` strip over a layout `stack` of terminal blocks:
`dock-yazi[-mbp]` and `dock-lazygit[-mbp]` here, plus one pair per remote
machine (`linux-desktop-default/dock-yazi-mbp`, …), because yazi and lazygit must
run where the files are. `dock-follow` moves them (`ya emit-to`, lazygit's
Recent repositories menu, restarts through `data/dock/*.target`). Native panels
read any machine through herdr, so one block each is enough and following is
theirs.

## Requirements

- R1 **Layouts**: in `terminals-dock.json` (Mac; linux-desktop default and work),
  each dock stack holds exactly two blocks, `{ mod: "nav" }` and
  `{ mod: "git" }`, ids `<dock>-nav` / `<dock>-git`. `nav` is active.
- R2 **dock-tabs**: its default subtabs are nav and git (icons: folder,
  git-branch), not renameable or closable. The `+` menu keeps "New shell" (a
  terminal subtab in the dock, as today) and drops yazi/lazygit. The code that
  creates, names and restarts `dock-yazi`/`dock-lazygit` terminals (local and
  per machine) is removed.
- R3 **dock-follow**: keeps starting the `usage` strip and setting the window
  title, and gains the agent inbox reader (005 R2); everything that drives yazi or lazygit (`ya emit-to`, the lazygit key
  sequences, `data/dock/*.target`, the per-machine terminal bookkeeping) is
  removed. It keeps the name `dock-follow`, so the layouts' block id does not
  change, with a header comment saying what it now does.
- R4 **nested-tabs**: the per-tab yazi/lazygit panel (`panel.js`, palette) opens
  `nav`/`git` as a split pane instead.
- R5 **term-menu**: "Restart yazi/lazygit" items go; the dock items it keeps
  apply to a "New shell" dock tab.
- R6 **Terminals retired**: after the layouts no longer reference them, the
  `dock-yazi*`/`dock-lazygit*` terminals are ended on both machines' cores
  (`hc kill`), in that order — ending a terminal still shown in a block deletes
  the block (known gotcha).
- R7 **Docs and snapshots**: `~/git/sysadmin/docs/herdr-desktop-app.md` (dock,
  mods table, keys, gotchas, macOS section) and the `yazi-here` skill
  replaced by spec 005's skills (005 R14 retires it);
  dotfiles layout snapshots refreshed with each host's `backup.sh`.

- R8 **One split, not two tabs** (operator, 2026-11-24, after trying it): the
  dock's fixed subtab is **nav + git** shown together — a `row` (side by side)
  in the bottom dock, a `column` (stacked) in the right dock, with a draggable
  divider. Shells and agents added with "+" remain further subtabs. Docks from
  before (separate nav and git subtabs, or yazi/lazygit) are migrated when shown.

## Acceptance Criteria

- [ ] Both docks on the Mac show nav and git, following the focused terminal
      in a local and a remote space.
- [ ] Both linux-desktop windows (default, work) show the same after install +
      work-window restart. (Their layouts migrated without a restart: both
      stacks are nav, git; not yet seen on that screen.)
- [ ] `+` → New shell still adds a terminal tab to a dock.
- [x] No `dock-yazi*`/`dock-lazygit*` terminals in `hc ls` on either machine.
- [x] `grep -rn "dock-yazi\|dock-lazygit\|ya emit" mods/` is empty.
- [x] `herdr-app check` passes for every changed mod; `herdr-app status` shows
      no errors on either machine.
- [x] Docs, skill and dotfiles snapshots updated and committed.

## Notes (2026-11-24)

- No layout file was edited by hand: `dock-tabs` migrates a stack when its dock
  is shown, and all three windows (Mac; linux-desktop default and work) did so on
  install. The work window, whose mods are symlinks to the default home's,
  picked up the change without a restart.
- Ended: the Mac's `dock-*-mbp` terminals (here and on linux-desktop), linux-desktop's
  `dock-yazi`/`dock-lazygit` (both cores) and its remote pair on the Mac (`t5`,
  `t6`; linux-desktop has the Mac and win-vm added as machines). Target files
  (`data/dock/`, `~/.cache/herdr-dock/`) removed on both machines. The Mac's
  `dock.json` (name suffix) retired with them.
- dotfiles: `c2403e9` (backup/restore scripts missed from `7f5cbed`), `050f583`
  (yazi-here retired), `fef8d2b`/`73b9c6c` (layout snapshots). sysadmin: `2f38a33`.

## Rollback

Revert this spec's herdr-mods commit(s) and run `install.sh`; restore the
layouts from dotfiles (`restore.sh`, Herdr quit). dock-follow's restart loops
recreate the yazi/lazygit terminals on first show.

## Threat model delta

None: removes code that typed into terminals.

## Risks & Assumptions

- `dock-tabs` is the largest custom mod and shared by both machines; the
  change is done on the Mac, then installed on linux-desktop and checked there
  before the terminals are retired.
- Anything else that types into `dock-yazi` (the `yazi-here` skill, the
  herdr-panel-toggle script) breaks; R7 finds and updates them.
