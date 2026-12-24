# Validation report — spec 041: a pane's + opens its chat underneath; fast + menus

Date: 2026-12-24

## Changes

- `mods/nested-tabs/chat.js`: `open` (a pane's +, the header's chat button) on a fork
  window (`nativeHere`) starts the agent with no pane (`startAgent`, shared with
  `openIn`), adds the chat to the pane's stack (`pane.stack`, after the shown member,
  no `tabName`), then makes the agent its partner as before (`terminal.keep` into the
  chat's stack). Elsewhere it opens a new tab of the space (`openIn`), as before.
  `machineOf` exported for the menu cache key.
- `mods/nested-tabs/main.js`: the + menus' agent and chat entries per machine are kept
  in `shared("nested-tabs.menu-entries")` (the app's `shared.json`, kept across
  restarts) and shown at once; each is looked up once per run (`lookedUp`), written
  only when changed. Empty answers are not kept and don't replace a kept list. The
  header's chat button reads the same entries.

- Follow-up (linux-desktop, 2026-12-24 11:43): from a chat subtab the + menu had no
  chat entry (entries were asked by the pane's own terminal, which a chat pane
  hasn't): `machineOf(pane, base)` uses the pane id's machine; `open` takes the
  folder of a terminal in the tab. A second chat in the stack took the first one's
  agent label: ushi-naruse's `myPane` took the tab's first chat and `fixOwner`
  rewrote the label to it; now the labelled chat comes first and only a label naming
  no chat pane is rewritten. `Chat.options` (unused now) removed.

- Follow-up (12:0x): a second chat in a stack showed as two chips (chat, terminal):
  `stripGroups` paired only the first chat. It now returns every pair (`groups`;
  `chat`/`agent` stay the first), and the strip draws each pair's chip at its chat's
  place. New test in tests/native-stack.test.js.

- Follow-up (operator, three chats in a stack): the chip got an × (`chatChip`'s
  `close`: both panes for a chat's own agent, the chat alone otherwise); the "no
  pane" message waits until the terminal's tab is another than the chat's.

- Follow-up: Close both left the chat open: the dialog closed itself first, and a
  closed popup's calls not yet made are dropped. It now closes the panes, then itself.

## Measured

The agent lookup behind every menu open: an interactive shell (`zsh -ic`, the app's
`programs::installed`), 375–408 ms on linux-desktop, 0.75–1.37 s on mac-laptop; the
app keeps it 60 s. With the cache, a menu opened after the first in a run asks nothing.

## Tests

- `npm test`: 518 tests, 501 pass, 1 fails: the hayami-ws integration test (needs the
  hayami service; failed before this change too).
- No unit test: both changes are calls into the host (`pane.stack`, `shared`), checked
  in the real window (AC1, AC2).
- Real window, linux-desktop (before the menu cache): a pane's + put the chat in the
  pane's stack (operator: "opens in the right place"); the agent split beside it is
  the app fork's spec 008.

## Security

No new command or input. The cache holds agent names and argv already shown in the
menu; no secrets. `npm audit`: not run (no dependency change).

## Rollback

Revert the commit; `./install.sh nested-tabs`.
