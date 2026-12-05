# 031 — A chat finds its terminal from any window

**Issue**: #64

## Status: COMPLETE

## Context

A chat pane (ushi-naruse) names its agent in its props: `terminal`, an address,
and, when herdr-mods opened it, `id`, the value of the agent's `ushi.id` label.
Herdr stores mod props as given ("never machine-qualified"), and an address
means something different in each window:

- The Mac window calls linux-desktop's default core `linux-desktop-default`, so a
  terminal there is `linux-desktop-default/t48`. linux-desktop's own window calls
  it `t48`, and calls the Mac `mac-laptop`.
- A chat whose props have an `id` finds its terminal by that label in every
  window (`resolveTerm`). Nested tabs and dock tabs pass one.
- A chat without an `id` uses the address as written. On 2026-12-02 a chat
  opened in the Mac window on `linux-desktop-default/t48` (spec 030's probe,
  opened with `tab.new` and only `terminal`) said "This chat's agent has
  ended." in linux-desktop's window, which shows the Mac's spaces, while the Mac
  window showed it working.
- Two of naruse's own openers pass no `id`: the New chat space (`newSpace`) and
  Open beside (`openBeside`).

Every core has an id that is the same from every machine: `hc server status
--json` gives this core's (`core.id`), `hc machine ls --json` each machine's
(`id`). The Mac's core is `f579be47…` in both its own status and linux-desktop's
machine list.

## Requirements

- **R1 — naruse's openers give an id.** The New chat space and Open beside
  label the agent with `ushi.id` (keeping a label it already has) and pass it
  as `id`, as nested tabs do.
- **R2 — A chat without an id finds its terminal from any window.** When the
  address is not one of this window's terminals, each machine this window knows
  is tried as the window that wrote it (a chat can't tell its own pane, so not
  its space, while its terminal is unknown), and its address mapped to this
  window's by core ids:
  - a bare id there (`t48`) is that machine's terminal: `<machine>/t48` here, or
    `t48` when that machine is this computer;
  - `X/t48` is the terminal on the machine that machine calls `X`: found by its
    core id among this window's machines, bare when it is this computer.
  The chat moves to the one result that is a live agent here; none or several:
  it stays. The address as written wins when it is one of this window's
  terminals.
- **R3 — The mapping is pure.** `lib/chat-entries.js` `addressHere` (one
  writer) and `findAddress` (each writer, the one live agent) take the machine
  lists and core id as data; unit tested.
- **R4 — Lookups are cheap.** Only while the address is unknown here and the
  chat has no id found by its label: `hc machine ls` here and on each known
  machine and `hc server status` here, at most once a minute.
- **R5 — Unresolved is said as such.** A chat whose terminal can't be found
  from this window, while that machine's layout is ready, says it can't find
  the agent from this window, not that it ended, when the address names a
  machine this window doesn't know.

## Acceptance criteria

- [x] AC1 — New chat and Open beside chats carry `id`, and their agent has the
  `ushi.id` label (R1).
- [x] AC2 — Unit tests: `linux-desktop-default/t48` written in the Mac's terms
  and read in linux-desktop's window gives `t48`; `t5r` (a Mac terminal) in a Mac
  space read there gives `mac-laptop/t5r`; an address already valid here is kept;
  an unknown machine gives null (R2, R3).
- [x] AC3 — All unit tests pass: `npm test` (Mac), `./run-tests.sh`
  (linux-desktop), `tools/test-windows.sh` (win-vm).
- [x] AC4 — `herdr-app check` passes for ushi-naruse; `herdr-app status` shows
  no errors on both machines.
- [x] AC5 — Real window: a chat opened in the Mac window with only `terminal`
  on a linux-desktop terminal shows that agent in linux-desktop's window too (no
  "ended"); a chat opened with New chat or Open beside shows its agent in both
  windows (R1, R2).

## Progress

- 2026-12-02: R1–R5 in 8c2271c (`lib/chat-entries.js` `addressHere`,
  `findAddress`; `main.js` `mapTerm`, `unknownMachine`, `chatIdFor`).
- AC2: `tests/chat-address.test.js` (11), with the real machine lists and core
  ids of mac-laptop and linux-desktop.
- AC3 at 8c2271c: `npm test` 459 pass; `./run-tests.sh` 459 pass; win-vm 459
  run, 432 pass, 27 skipped, 0 fail. AC4: `herdr-app check` passed and
  `errors: []` on both machines.
- AC5, R2: a chat opened in the Mac window with only
  `terminal: "linux-desktop-default/t49"` (an idle Claude Code on linux-desktop),
  shown in linux-desktop's window (the Mac's herdr-mods space): "Claude Code t49
  · Claude Code is ready", the bare local address. Before the change: "This
  chat's agent has ended."
- AC1, AC5, R1: in the fork's sandbox on linux-desktop (simulated clicks), Open
  beside labelled the agent `ushi.id=mx6p6js8z09p9w` and the chat's stored props
  were `{"id":"mx6p6js8z09p9w","terminal":"t1"}`; New chat (no message) gave
  the new agent its own `ushi.id`, its chat the same `id` with model and effort.
  A chat with an id is found by its label in every window (`resolveTerm`, as
  before): the Mac window showed linux-desktop's sysadmin chat (`t42`, id
  labelled) with its conversation.
- Not tried: a Windows window; the released app (the change uses `hc` and
  `exec`, which it has).

## E2E

On a throwaway shell terminal on linux-desktop (no agent quota needed: the chat
shows "ready" for a terminal without a log), from the Mac window:

1. `tab.new` a chat with only `terminal: "linux-desktop-default/<t>"`; screenshot
   it in the Mac window and in linux-desktop's window (it shows the Mac's spaces).
2. The same with Open beside on a Claude Code terminal.
3. Released app: the change is in the mod only and uses `hc` and `exec`, which
   the released app has; the unit tests cover the mapping.

Windows: the mapping is pure; `exec` of `hc` works there (win-vm runs `hc`).
Not tried in a Windows window.
