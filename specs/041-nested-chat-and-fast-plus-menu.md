# 041 — A pane's + opens its chat underneath; the + menus show their entries at once

> **Note**: This work has no associated issue tracker ticket. Consider creating one for traceability.

## Status: COMPLETE

## Context

Operator, 2026-12-24: "the entire point of nested tabs and the "+" inside the tab is
that it will open a tab UNDERNEATH". A pane's + "New Claude Code chat" opened the chat
as a new tab of the pane's space (`Chat.open` called `openIn`, `tab.new`). On
mac-laptop each project is a space, so that looked nested; on linux-desktop the
projects are tabs of one space, and the chat landed beside the project, one level up.
The tab bar's + (top left) is the way to a new top-level tab.

Opening a + menu was slow: every open asked the app for its agents (an interactive
shell finding `claude` and `codex`, 0.4 s on linux-desktop and up to 1.4 s on
mac-laptop; the app keeps the answer 60 s), then for the chat entries (the agents
again, a `python3` check), one after the other.

A Claude terminal shown split beside its chat, not in the chat's stack, is the app
fork's (fork spec 008): another window adopted it while `terminal.keep` ran.

## Requirements

- **R1.** A pane's + (menu entry and the header's chat button) on a fork window opens
  the chat as a nested tab of that pane's stack, after the shown member, with the
  agent right after the chat and the chat shown. The tab's name is left alone.
- **R2.** Elsewhere (the released app, another machine's pane) it opens a new tab of
  the pane's space, as before. The tab bar's + is unchanged.
- **R3.** The + menus' agent and chat entries, per machine, are kept in shared state
  (`nested-tabs.menu-entries`, kept across restarts) and shown at once. They are
  looked up again once per run of the app, out of sight, and written only when
  changed. An empty answer (a machine not reachable) is not kept and leaves what was
  found last on show.
- **R4.** A pane with no terminal (a chat shown in a stack) offers the chat entries
  too, for the machine its pane id names; the chat starts in the folder of a terminal
  in its tab.
- **R5.** ushi-naruse with several chats in one tab: a chat's pane is the one its
  agent's `ushi.chat` label names, the tab's first chat only when the label names
  none there; the label is rewritten only when it names no chat pane at all.
- **R6.** The strip draws every chat in a stack with its agent's member as one split
  chip, where the chat is (it drew the first pair only).
- **R7.** That chip has an ×, as every tab has. A chat whose agent the + started for
  it (`hm.chat`) asks first, as spec 038's tab bar × does: a dialog says the chat and
  the agent's terminal close and its session ends; Close both (Enter) closes the
  agent's member then the chat, Cancel (Esc) nothing. A chat opened over a running
  agent closes at once, alone, the agent staying as a tab.
- **R8.** ushi-naruse says "can't follow its terminal here" only when the terminal's
  tab is another than the chat's; a new chat's agent, not yet placed or being placed
  in the chat's tab, waits quietly (it flashed up before the agent latched on).

## Acceptance criteria

- [x] AC1 Real window, linux-desktop: a pane's + "New Claude Code chat" in a project
  tab adds the chat under that tab, after the shown member, the agent after it; no
  new tab in the space (operator: "opens in the right place"; with fork spec 008 the
  agent is in the stack, "works").
- [x] AC2 Real window: a + menu opened a second time shows its chat entries at once
  (mac-laptop, operator: "menu is fast now").
- [x] AC4 Real window: a + menu on a chat subtab offers "New Claude Code chat"; a
  second chat in the same stack keeps each agent's `ushi.chat` on its own chat, and
  shows as one chip with its terminal (linux-desktop, operator: "looks right now",
  three chats in one stack).
- [x] AC5 Real window: a chat chip's × asks, then closes the pair (+ chat), or closes
  the chat alone (Open as chat) (linux-desktop, operator: "close both works now"); a new chat shows no "can't follow" message while it starts.
- [x] AC3 `npm test` passes, apart from the hayami-ws integration test (needs the
  hayami service).

## Rollback

Revert the commit and run `./install.sh nested-tabs`. The shared key
`nested-tabs.menu-entries` is then unused.
