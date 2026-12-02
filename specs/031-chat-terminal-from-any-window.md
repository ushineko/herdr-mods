# 031 — A chat finds its terminal from any window

**Issue**: #64

## Status: INCOMPLETE

## Context

A chat pane (ushi-naruse) names its agent in its props: `terminal`, an address,
and, when herdr-mods opened it, `id`, the value of the agent's `ushi.id` label.
Herdr stores mod props as given ("never machine-qualified"), and an address
means something different in each window:

- The Mac window calls njv-cachyos's default core `njv-cachyos-default`, so a
  terminal there is `njv-cachyos-default/t48`. njv-cachyos's own window calls
  it `t48`, and calls the Mac `njv-mbp-m1`.
- A chat whose props have an `id` finds its terminal by that label in every
  window (`resolveTerm`). Nested tabs and dock tabs pass one.
- A chat without an `id` uses the address as written. On 2026-12-02 a chat
  opened in the Mac window on `njv-cachyos-default/t48` (spec 030's probe,
  opened with `tab.new` and only `terminal`) said "This chat's agent has
  ended." in njv-cachyos's window, which shows the Mac's spaces, while the Mac
  window showed it working.
- Two of naruse's own openers pass no `id`: the New chat space (`newSpace`) and
  Open beside (`openBeside`).

Every core has an id that is the same from every machine: `hc server status
--json` gives this core's (`core.id`), `hc machine ls --json` each machine's
(`id`). The Mac's core is `f579be47…` in both its own status and njv-cachyos's
machine list.

## Requirements

- **R1 — naruse's openers give an id.** The New chat space and Open beside
  label the agent with `ushi.id` (keeping a label it already has) and pass it
  as `id`, as nested tabs do.
- **R2 — A chat without an id finds its terminal from any window.** When the
  address is not one of this window's terminals, it is read as the address of
  the window of the machine the chat's space is on (the one that most likely
  wrote it), and turned into this window's address by core ids:
  - a bare id there (`t48`) is that machine's terminal: `t48` when the space is
    on this computer, else `<space machine>/t48`;
  - `X/t48` is the terminal on the machine that machine calls `X`: found by
    its core id among this window's machines, bare when it is this computer.
  The address as written wins when it is one of this window's terminals.
- **R3 — The mapping is a pure helper.** `lib/` takes the address, the space's
  machine, that machine's machine list, this window's machine list and this
  core's id, and returns this window's address or null; unit tested.
- **R4 — Lookups are cheap.** The machine lists and the core id are asked once
  per machine and kept for the chat's life (asked again when a lookup fails
  and a minute has passed); no lookup when the address is found or the chat
  has an id.
- **R5 — Unresolved is said as such.** A chat whose terminal can't be found
  from this window, while that machine's layout is ready, says it can't find
  the agent from this window, not that it ended, when the address names a
  machine this window doesn't know.

## Acceptance criteria

- [ ] AC1 — New chat and Open beside chats carry `id`, and their agent has the
  `ushi.id` label (R1).
- [ ] AC2 — Unit tests: `njv-cachyos-default/t48` written in the Mac's terms
  and read in njv-cachyos's window gives `t48`; `t5r` (a Mac terminal) in a Mac
  space read there gives `njv-mbp-m1/t5r`; an address already valid here is kept;
  an unknown machine gives null (R2, R3).
- [ ] AC3 — All unit tests pass: `npm test` (Mac), `./run-tests.sh`
  (njv-cachyos), `tools/test-windows.sh` (win11-kvm).
- [ ] AC4 — `herdr-app check` passes for ushi-naruse; `herdr-app status` shows
  no errors on both machines.
- [ ] AC5 — Real window: a chat opened in the Mac window with only `terminal`
  on a njv-cachyos terminal shows that agent in njv-cachyos's window too (no
  "ended"); a chat opened with New chat or Open beside shows its agent in both
  windows (R1, R2).

## E2E

On a throwaway shell terminal on njv-cachyos (no agent quota needed: the chat
shows "ready" for a terminal without a log), from the Mac window:

1. `tab.new` a chat with only `terminal: "njv-cachyos-default/<t>"`; screenshot
   it in the Mac window and in njv-cachyos's window (it shows the Mac's spaces).
2. The same with Open beside on a Claude Code terminal.
3. Released app: the change is in the mod only and uses `hc` and `exec`, which
   the released app has; the unit tests cover the mapping.

Windows: the mapping is pure; `exec` of `hc` works there (win11-kvm runs `hc`).
Not tried in a Windows window.
