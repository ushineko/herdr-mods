# 049 — Web host: the chat, laid out for phone and iPad

**Issue**: #90

## Status: INCOMPLETE

## Context

The web host (spec 047) runs mods, and shows terminals (spec 048) on the
operator's iPad and iPhone through `tailscale serve` from linux-desktop. The
chat (ushi-naruse, spec 008 onward) is the mod most worth having on a phone.
It is also the largest (about 6.8k lines) and the most tied to the desktop.
From its code, as of 2027-01-01:

- **Its terminal** comes in `props` (`{ terminal }`).
- **Terminal facts.** It reads status, labels, foreground and folder from
  `terminals()`, and its own place from `panes()`.
- **Events.** It waits on the fork's event calls (`nextChange(keys)`,
  `watchTerminal(t)`, `readTerminal(t)`) and says so when they're missing.
- **The transcript.** It reads the agent's session log with `exec` on the
  terminal's machine, and types into the agent with `hc`.
- **Components.** It draws with gpui-base components: `TextView.markdown` (with
  `on_selection_change`, `raw_html`), `Textarea`/`TextareaState` (the
  composer), `Input`/`InputState`, and `Popover` (`anchor`, `open`).
- **Scrolling.** The transcript scrolls itself: `on_scroll_wheel` moves an
  offset, and the content is drawn absolutely at that offset. A touch screen
  has no wheel.
- **Modules.** `buffer` (`Buffer`), and `crypto`'s `createHash("sha1")`.
- **Builder methods** the shim lacks: `border_0`, `border_l_2`,
  `flex_shrink_1`, `items_baseline`, `max_w_full`.
- **Desktop-only calls** (`run`: zoom, show terminal, layout) have no meaning
  in a page.

## Decisions (2027-01-01)

- D1 **The chat runs unchanged**, from the installed copy, like hayami (047 D4).
  Whatever it needs goes into the shim and the bridge. If something can't be
  met without a change to the chat, the change is kept small and made so the
  desktop behaves the same (047's rule: mods keep working on the released app).
- D2 **Opened from the Terminals list.** An agent terminal (Claude Code, Codex,
  Antigravity) opens as a chat; a **Chat | Terminal** switch in its header
  shows the same agent either way. The chat gets `{ terminal: <address> }`.
- D3 **Layout by device class**, from the page's width, not the user agent:
  - **Phone** (under 760 px wide): one column. The list and the chat take
    turns (‹ back to the list). The composer sits just above the on-screen
    keyboard, and the header is one compact row.
  - **iPad portrait / narrow tablet** (760–1099 px): the chat takes the width;
    the list is a drawer from the left (a ☰ button), closed by choosing a
    terminal or tapping outside.
  - **iPad landscape / desktop** (1100 px and up): the list beside the chat, as
    in the Terminals view.
  The chat's own layout follows the width it is given (it already centres a
  column and narrows its margins), so D3 is about the page around it.
- D4 **Touch scrolling.** Dragging with a finger sends the chat the same
  wheel events a trackpad would (`on_scroll_wheel`, pixel deltas), with
  momentum after the finger lifts, so its own scrolling works as written.
- D5 **Terminal facts and events from the bridge.** The bridge follows the
  core (`events.subscribe`, one subscription per page that needs it) and pushes
  a snapshot of the terminals. `terminals()` reads it; `nextChange(keys)`
  resolves when a key it names changes; `watchTerminal(t)` resolves on the
  terminal's next output (an observe-only attach, held while watched);
  `readTerminal(t)` is `hc read`. `panes()` describes the one pane the page
  shows, the chat's.
- D6 **Components as DOM.** `TextView.markdown` renders with `lib/md-html.js`
  (already escapes raw HTML and refuses script URLs); `Textarea`/`Input` are a
  `<textarea>`/`<input>` kept in step with their state objects; `Popover` is a
  positioned box over the page.

## Requirements

- R1 **Shim: components** (D6): `TextView.markdown` (selectable, links open in
  a new tab, `on_selection_change`), `TextareaState`/`Textarea` and
  `InputState`/`Input` (value, selection, `change`/`submit`/`focus`/`blur`,
  auto-grow rows, submit on Enter), `Popover` (`anchor`, `open`, content).
- R2 **Shim: scrolling** (D4): `on_scroll_wheel` from wheel events and from
  touch drags with momentum.
- R3 **Shim: modules and methods**: `buffer` (`Buffer.from`/`toString`, base64,
  utf8, concat), `crypto.createHash("sha1")`, and the builder methods listed in
  Context.
- R4 **Bridge: terminal facts and events** (D5), over the page's event stream,
  ended with the page.
- R5 **Page: open as chat** (D2) and the **layouts** (D3), with the composer
  above the on-screen keyboard on iOS.
- R6 **Docs**: `web/README.md` covers the chat and the layouts.
- R7 **Chats view** (added 2027-01-01, the operator couldn't find the chat behind
  Terminals): a Chats entry in the view menu lists only the agents, each opening
  as a chat.
- R8 **Updates** (added 2027-01-01, the operator's home-screen app kept the old
  page): the bridge reports a version of what it serves, checked every 10 s;
  an open page reloads itself when it changes and reopens what was open, or
  shows "Updated · tap to reload" while the person is typing.

## Acceptance criteria

- [x] Unit tests for the new pure parts pass (`npm test`): the layout class for
      a width, the touch-to-wheel momentum, `Buffer`, sha1. (mac-laptop,
      linux-desktop and win-vm, 2027-01-01; also key strokes and key contexts.)
- [x] An agent terminal opens as a chat from the list; the transcript draws
      with markdown, code and images; Chat | Terminal switches views. (Chromium
      at the three sizes; images not yet seen in a transcript.)
- [x] Sending a message from the web composer reaches the agent, and its reply
      appears without reloading (checked on a throwaway agent, not a working
      session). (A throwaway Claude Code on Haiku: its trust question answered
      from the chat's panel, four messages sent, each reply drawn in about 2 s.)
- [ ] The transcript scrolls with a finger on the iPhone and the iPad, and with
      the wheel/trackpad in Chromium.
- [ ] Phone layout (iPhone): one column, list ↔ chat, composer above the
      keyboard, nothing cut off at the sides.
- [ ] iPad portrait: chat full width, list as a drawer. iPad landscape: list
      beside the chat.
- [x] A chat's hidden agent terminal opens as a chat. (Read only.)
- [x] R7: Chats lists only agents (Chromium: 17 entries, all agents).
- [x] R8: a changed served file reloads an open page within 10 s and reopens its
      chat; with a draft in the composer, the notice shows and the draft stays.
- [ ] The page makes no request to another origin.
- [ ] The desktop chat is unchanged: `herdr-app check` passes on
      `mods/ushi-naruse` (if D1 needed a change), and a desktop chat still works.

## E2E

- iPhone and iPad (operator): open a throwaway Claude Code agent as a chat,
  send a message, read the reply, scroll back, switch to Terminal and back,
  rotate the iPad.
- Chromium at phone (390×844) and iPad portrait (820×1180) and landscape
  (1180×820) sizes, through `tailscale serve`.

## On the devices (operator)

- 2027-01-01, the iPad, through `tailscale serve` from linux-desktop: the
  operator found the chat after reloading the home-screen app (it kept the
  previous page), and sent a message to a working Claude Code session from it,
  which arrived.
- 2027-01-01, the iPhone: working (operator).
- 2027-01-01, phone and iPad: the composer's frame lost its top corners
  (operator). The message box, flush against the frame's top edge when no
  suggestion row is above it, painted its square background over the frame's
  rounded corners and border. A text field touching a rounded ancestor's edge
  now takes that radius, less the border, at the corners it touches (clipping
  the frame would also clip the menus that open from it). Confirmed fixed on
  the devices (operator), which picked the update up by themselves: R8's
  reload works on iOS.

## Found while building (2027-01-01)

- **Redraws patch the DOM.** The shim rebuilt the DOM on every redraw, which
  recreated the composer on each keystroke (and would close the iOS keyboard).
  It now patches in place, keeping elements by id and position.
- **A moved text field lost focus.** When a row above the composer came or went
  (Claude's suggestion, the slash menu), the patch moved the `<textarea>`, and
  the browser dropped its focus: the rest of a message went nowhere. Focus and
  selection are now put back after a patch.
- **Key events lacked `keystroke`**, so none of the chat's menu and recall keys
  matched; added, with `key_context`/`on_action` dispatch for `cx.bind_keys`.
- **Long press and touch scrolling** both listened to `touchstart`; the second
  listener was never added. Listeners are now kept per purpose.
- **`watchFolder` is needed**: a local log is re-read only when its folder
  changes. The bridge watches folders with `fs.watch`; a failed watch falls back
  to the chat's activity-driven reads.
- **The event stream must reconnect by itself.** A browser's EventSource gives up
  on a 502 (`tailscale serve` while the bridge restarts), and a proxy can hold a
  dead stream open. The page now reconnects on a closed stream, on 40 s without
  the bridge's 15 s ping, and on a call the bridge answers "no event stream"
  (409), retrying that call once.
- **`watchTerminal` retries quietly**: the chat gives up on a rejected watch until
  its terminal has a pane, which never happens in a page.
- **The bridge strips its agent identity.** Started from an agent's terminal, it
  inherited `HC_TERMINAL_ID`, and herdr-core tagged what the page sent as that
  agent's ("from t5r"). Programs it runs get the environment without
  `HC_TERMINAL_ID`, `HC_TERMINAL_SOCKET`, `HC_SCOPE`, `HC_CALLER`.
- **A narrow chat's message bar overflowed** (the context gauge wrapped, the send
  button was cut off). The chat now shows the gauge as a share only, and leaves
  the effort to the model menu, under 560 px (D1's small change; the desktop's
  narrow panes get the same).

## Test strategy

- Unit (`node --test`): pure helpers only: the layout class for a width, the
  momentum curve from touch samples, the `Buffer` subset, sha1 against node's.
- No mock of the host API or the core: the chat is checked against real agent
  terminals in Chromium at the three sizes, and on the devices by the operator.
