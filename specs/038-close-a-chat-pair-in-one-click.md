# 038 — close a chat and its terminal tab in one click

**Issue**: #76

## Status: COMPLETE

## Context

The terminals bar draws a chat's tab (C) and its hidden partner tab (P, spec 021:
the agent's pane and its nested terminals) as one tab. Its × closes C only
(spec 021 D7/R5), and P then comes back as a normal tab, so closing the pair takes
a second click. The operator reports this as a bug (2026-12-17).

On the app fork (spec 023, native nested tabs), there is no P: the chat and its
agent are members of one stack in C. There the × took spec 008 R12's path. It moved
the agent to a new tab named like C, then closed C, and that new tab needed the
second click (operator, 2026-12-17, first fix tested on mac-laptop).

Closing the agent's tab ends its session and every nested terminal in it. Spec 008
R12 ("never end a session by accident") is why the × didn't do this before.

## Decisions (operator, 2026-12-17)

- **D1.** The bar's × on a chat closes everything that holds its agent: C and P
  (released app), or C with its stack (fork). This replaces spec 008 R12's
  move-out for the bar's ×.
- **D2.** It asks first, in a dialog: it names the agent, says that its session
  and the nested terminals end, and says when the space closes too (C and P are
  its only tabs). Close both or Enter closes the pair. Cancel or Esc closes
  nothing.
- **D3.** Other ways of closing are unchanged: the × on a tab with no chat agent
  in it, the chat's Back to terminal, the pane-close key, and the shipped tab
  menu's Close tab.

This supersedes spec 021 D7/R5 for the bar's ×.

## Requirements

- **R1.** `lib/chat-stack.js partnerOf(pairs, chat)`: from `chatPairs()`' map, the
  pair whose chat tab is `chat`, as `{ tab, terminal }`, or null. It is pure.
- **R2.** terminals-bar-proc `keep.js closeTab`: when the tab has a partner, or
  holds a chat's agent (`agentsToKeep`), it opens the D2 dialog (a dialog copy of
  terminals-bar-proc, `props.menu: "close-pair"`) and closes nothing yet. The
  move-out (`moveOut`) is removed.
- **R3.** Once confirmed, the dialog first shows a tab outside the pair, as
  `leaveTab` does (no flash of P or C), and waits for it. It then closes P and
  then C (or only C, with no P), both `confirmed`. If the pair is gone by then (for example, closed
  another way), it closes what is still open.

## Acceptance criteria

- [x] AC1 `tests/chat-stack.test.js` covers `partnerOf`: a chat with a partner, a
  chat without one, an address on another machine, and empty input. It passes
  with `npm test` on mac-laptop, `./run-tests.sh` on linux-desktop, and
  `tools/test-windows.sh` on win-vm. The only failure on each is hayami's
  service integration test, with no service running (validation report).
- [x] AC2 `herdr-app check` passes for terminals-bar-proc, and `herdr-app status`
  shows no errors.
- [x] AC3 Real window, mac-laptop (fork): on a chat's tab, × opens the dialog, and
  Cancel leaves the tab open with the agent alive.
- [x] AC4 Real window, mac-laptop (fork): Close tab removes the chat's tab. The
  agent's terminal is gone from `hc ls`, and no tab for it appears in the bar.
- [x] AC4b Released app (the fork's `scripts/sandbox` with the released binary):
  on a chat pair, Close both removes C and P. (0.1.18 on linux-desktop: Cancel
  kept both and the agent; Close both left only the plain tab, agent gone.)
- [x] AC5 Real window: × on a tab with no partner works as before (a plain tab
  closes at once) (mac-laptop, operator, 2026-12-24).

## Platforms

The change is JavaScript in the bar plus a pure helper, with no platform-specific
code. The unit tests run on all three platforms. Real window: the fork on
mac-laptop, and the released app 0.1.18 in the fork's sandbox on linux-desktop.
The Windows real window was not tried (the Windows app hasn't been tested yet).
