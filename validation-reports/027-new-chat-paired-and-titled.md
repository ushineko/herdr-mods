# Validation report: spec 027, New chat opens paired and titled

- **Spec**: specs/027-new-chat-paired-and-titled.md (issue #60)
- **Date**: 2026-11-29
- **Commit**: the commit that closes #60.

## Phase 3: Tests

| Platform | Command | Result |
|---|---|---|
| macOS (njv-mbp-m1) | `npm test` | 398 pass, 0 fail |
| Linux (njv-cachyos) | `./run-tests.sh` on a copy of this tree | 399 pass, 0 fail |
| Windows (win11-kvm) | the `test-windows.sh` file list on the installed copy | 392 pass, 0 fail |

`tools/test-windows.sh` sends only pushed work, and this change isn't pushed yet,
so on Windows the same test files ran from the copy installed there.

There are no new unit tests. The change is a sequence of host commands
(`terminal.keep`, labels, `tab.settle`, `tab.rename`), which this project checks
in a real window rather than by mocking the host.

`herdr-app check` passes for nested-tabs and ushi-naruse on the Mac, njv-cachyos
and win11-kvm (win11-kvm through a desktop-session task). The Mac's
`herdr-app status` shows no errors.

**Real windows:** two of the fork's sandboxes on njv-cachyos, using the
operator's terminals-dock layout.
- **Fork build (native stacks):**
  - New chat puts the agent in the chat's stack, and the strip shows the split
    chip "Claude Code chat | >_" with the chat shown.
  - `nested-tabs.next` and `prev` switch members within the one tab.
  - The tab was renamed to "Sky color question" once Claude Code logged that
    title.
  - Closing the chat ended the agent and removed its tab.
- **Released 0.1.18:**
  - New chat gives the agent a settled tab of its own, with `chat.tab` set to the
    chat's tab. The tab bar shows only the chat's tab.
  - `nested-tabs.next` and `prev` cross to that tab and back.
  - A tab renamed by hand to "mine" kept that name after the title "Fruit naming
    request" was logged.
  - Closing the chat ended the agent and removed the partner tab.

Not tried:
- New chat in another machine's space on a fork window (it takes the
  partner-tab path, which the released app exercised);
- clicking through the real windows;
- gamerson-w11.

## Phase 4: Code quality

- `openChat` now returns the chat's `panes()` entry rather than the label
  call's result. No caller used that result, so nothing else changes.
- The partner-tab path repeats what naruse's `backstage.hide` does without its
  park step, because the agent never had a pane. A mod can't import another
  mod's files, so it isn't shared.

## Phase 5: Security

- **Dependency scan:** there are no npm dependencies, so there was nothing to
  scan.
- **Inputs:**
  - Labels and ids come from the app's own `panes()`, `spaces()` and `hc`
    replies.
  - The tab name comes from the session log's `ai-title`, capped at 40
    characters and passed as JSON data to `tab.rename`.
  - `hc` gets argument arrays. Nothing goes through a shell.
- **Secrets:** none.

## Phase 5.5: Release safety (minimal)

To roll back, revert the commit and run `./install.sh nested-tabs ushi-naruse`
on each machine. Chats already open keep their agent where it is; closing them
ends the agent as before.

## Addendum: R3, the switchers (2026-11-29)

- **Tests:**
  - macOS `npm test`: 401 pass.
  - Linux `./run-tests.sh` (on a copy): 402 pass.
  - Windows (the installed copy, `test-windows.sh`'s file list): 395 pass.
  - New unit tests cover `tabEntry` (a stack-paired chat, the name fallback) and
    `quickFind` (a tab's own name).
- **Checks:** spaces-bar is installed, and `herdr-app check` passes, on the Mac,
  njv-cachyos, win11-kvm and gamerson-w11.
- **Real window (Mac):** `spaces-bar.find-items` now titles a paired chat in the
  work core "2026 review infographic PDF", where it said "ushi-naruse" before.
- **Security:** no new inputs. Tab names come from the app's own `spaces()` and
  are only compared and listed.
- **Rollback:** revert the commit and run `./install.sh spaces-bar`.

## Addendum: the title kept across restarts (2026-11-29)

- **Change:** the chat records the title it last gave its tab as the agent's
  `ushi.tab-title` label (in herdr-core, so it holds across a restart and is the
  same in every window). `nameTab` takes it as the chat's own.
- **Fork sandbox:**
  - A new chat's tab became "Planet naming request", and the label was set.
  - I then set the tab name and the label to "Old title" and restarted the
    window.
  - The fresh chat renamed the tab back to "Planet naming request", where before
    this change it would have left "Old title".
- **Tests:** macOS 401, Linux 402 (on a copy) and Windows 395 (the installed
  copy) pass. ushi-naruse is installed, and `herdr-app check` passes, on the
  Mac, njv-cachyos, win11-kvm and gamerson-w11.
- **Security:** the label value is the log's title, capped at 40 characters and
  passed to `hc` as one argument. Nothing goes through a shell.
- **Rollback:** revert the commit and run `./install.sh ushi-naruse`. A leftover
  `ushi.tab-title` label isn't read by anything else.
