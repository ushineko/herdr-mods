# 027 — New chat opens paired with its terminal, titled after the conversation

**Issue**: #60

## Status: COMPLETE

## Context

New chat (nested-tabs: the pane's + menu, the tab bar's +, `nested-tabs.chat`;
all through `Chat.openIn`) starts the agent with `hc run --bg --no-parent --rm`
(no pane) and opens a tab whose only pane is the chat (spec 008). The chat and
its terminal show as one in the strip only after Open as chat on a running
agent: a member of the pane's stack on a fork window (spec 023 D3, the split
chip chat | >_), else the chat's partner tab (spec 021). A new chat had neither,
so its terminal was out of reach but for the chat's Show terminal.

The chat's tab keeps the agent's name ("Claude Code"). naruse already reads
Claude Code's `ai-title` log entry (`Transcript.title`) and names a space its
New chat form started after it (`nameSpace`).

## Decisions (operator, 2026-11-29)

- New chat opens paired by default ("yes, make it the default for new chat").
- The chat's tab takes the conversation's subject ("is it possible to lift that
  out of cc?").

## Requirements

- R1 **Paired.** After New chat opens the chat's tab, its agent becomes the
  chat's partner:
  - a fork window, the chat in this window's own space (`nativeHere`): the agent
    joins the chat's stack after it (`terminal.keep {place: "stack"}`), the chat
    still shown; the strip shows the split chip (spec 023 D3);
  - elsewhere (the released app, another machine's space): the agent is
    labelled into a new tab of the chat's space with `chat.tab` naming the
    chat's, and that tab is settled: the partner tab the chat's Hide terminal
    leaves (spec 021).
  Closing the chat still ends the agent (`hm.chat`, spec 008).
- R2 **Titled.** The chat opened by New chat gets `tabName` (the tab's name) in
  its props. When the log gives a title (`ai-title`), the chat renames its tab
  to it (at most 40 characters), only while the tab is named `tabName` or the
  title the chat gave it last; a tab someone renamed keeps its name. The partner
  tab follows the chat's name (`toRename`, spec 021). The title given last is kept
  on the agent (`ushi.tab-title`), so it holds across a restart and in every
  window; `tabName` comes back with the chat's props.

- R3 **Switchers.** The Ctrl+Tab and quick switchers (`lib/tab-order.js`
  `tabEntry`, `lib/quick-find.js`) title a chat's tab after its agent's
  conversation when the agent shares the chat's tab or stack (found by
  `ushi.chat` naming a chat pane in the tab), as they already did for a partner
  tab (`chat.tab`); a chat whose agent isn't found goes by the tab's name, else
  "Chat" (it showed the mod's folder name, "ushi-naruse"). The quick switcher
  also matches a tab's own name (not a bare number), below its title.

Not in scope: the dock's new chat (dock-tabs) and naruse's own New chat form
(Cmd+N), which have their own layouts.

## Acceptance criteria

- [x] AC1 Fork window (sandbox): New chat gives a chat tab whose strip shows the
      split chip; picking the terminal half shows the agent; the chat is shown
      first. (njv-cachyos sandbox, fork build: the chip "Claude Code chat | >_",
      the chat shown; `nested-tabs.next`/`prev` switch members in the one tab.)
- [x] AC2 Released app (sandbox, `HERDR_APP_BIN`): New chat gives the chat tab
      and a settled partner tab; the strip lists both. (0.1.18: the tab bar shows
      only the chat's tab; the agent's tab has `chat.tab`; next/prev cross to it
      and back.)
- [x] AC3 The tab is renamed to the conversation's title once Claude Code logs
      one; a tab renamed by hand first keeps its name. (Fork: "Sky color
      question"; released: renamed "mine" first, kept it after "Fruit naming
      request" was logged.)
- [x] AC4 Closing the chat ends the agent and leaves no tab behind (both modes).
      (Both sandboxes: the agent gone from `hc ls`; the partner tab "no such tab".)
- [x] AC5 `npm test`, `./run-tests.sh`, `tools/test-windows.sh`; `herdr-app check`
      for nested-tabs and ushi-naruse on every machine.
- [x] AC7 After a restart the chat still renames a tab bearing the title it gave
      last. (Fork sandbox: tab and `ushi.tab-title` set to "Old title", window
      restarted, the tab became "Planet naming request" again.)
- [x] AC6 Unit tests (`tabEntry`, `findItems`/`quickFind`): a chat whose agent is
      in its stack is titled after the agent; a chat with no agent found goes by
      its tab's name, else "Chat"; a tab is found by its own name. On the Mac the
      window's published items showed a paired chat as "2026 review infographic
      PDF" (it was "ushi-naruse").

## Progress

- 2026-11-29: `Chat.openIn` pairs the agent (`partner`); `openChat` returns the
  chat's panes() entry; naruse's `nameTab`. Tests: macOS 398, Linux 399, Windows
  392 pass; `herdr-app check` passes for nested-tabs and ushi-naruse on the Mac,
  njv-cachyos and win11-kvm. Not tried: a fork window's New chat in another
  machine's space (it takes the partner-tab path, as the released app does);
  the real windows (installed on the Mac, njv-cachyos and win11-kvm, not
  clicked); gamerson-w11 (its checkout installs from origin).
- 2026-11-29: R3 (the operator asked whether the switchers follow). Tests: macOS
  401, Linux 402, Windows 395 pass; spaces-bar installed and `herdr-app check`
  passes on the Mac, njv-cachyos, win11-kvm and gamerson-w11. A chat opened
  before this spec's naruse change has no `tabName` and keeps its tab's name.
- 2026-11-29: the last title is kept as the agent's `ushi.tab-title` label (the
  operator: "store the chat's title so it survives restarts"). Tests: macOS 401,
  Linux 402, Windows 395; ushi-naruse installed and checked on all four machines.

## E2E

- In the fork's sandbox on njv-cachyos: `nested-tabs.chat`, then `sandbox shot`;
  pick the terminal half; send a first message and wait for the title; close the
  chat. The same with the released binary.
