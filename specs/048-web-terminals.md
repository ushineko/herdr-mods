# 048 — Web host: live terminals

**Issue**: #89

## Status: INCOMPLETE

## Context

Spec 047's web host runs mods in a browser (hayami works on the operator's iPad
over `tailscale serve`). It has no terminals, and terminals are what make it
useful away from the desk. A terminal list also covers the gap that started
#88: while ushi-naruse has hidden a chat's agent terminal, that terminal is
still a live terminal in herdr-core, so it shows up in the list.

This is a prototype. It gets built so the operator can make a usability
assessment before the bridge runs persistently.

**The protocol, as checked on 2027-01-01 with herdr-core 0.1.22.** `hc connect`
speaks the core's JSON-RPC over stdin/stdout. After `hello` with
`framed: true`, every message is a frame: a 9-byte header (channel u32 LE,
kind u8, length u32 LE) and a payload. The kinds are 0 DATA, 1 CREDIT,
2 CLOSE, 3 RESIZE, 4 FOCUS, 5 FACTS, 6 AUTOMATIC_INPUT, 7 size control. RPC
calls travel as DATA on channel 0. `terminal.attach` answers with a stream
channel. On that channel the core sends a RESIZE (cols, rows: u16 LE) and then
the screen and live bytes as DATA. The viewer returns a CREDIT (u32 LE) for
the bytes it has taken, and sends keys as DATA. A probe attached to a local
terminal and, through linux-desktop's core, to a remote one. The layout came
from garryliun/herdr-core-web (Apache-2.0), which implements the same
protocol; the probe confirmed it.

## Decisions

Prototype defaults (2027-01-01). The usability assessment revisits D2–D4.

- D1 **Transport.** For each open terminal, the bridge runs one `hc connect` in
  framed mode, which works the same on Linux, macOS and Windows (no socket
  paths). Output goes to the page on its event stream (spec 047 D2). Keys come
  back as calls, batched over a few milliseconds. A terminal on another
  machine is attached by its address (`machine/t7`) and relayed by the core
  (spec 047 D5).
- D2 **Size** (revised 2027-01-01 after the operator's first iPad run: at its
  own size, a terminal didn't fill the pane). Two modes, remembered per device:
  - **Fit** (the default on touch screens): the terminal opens at the pane's
    size at a 14 px font, and refits on rotation and when the keyboard opens.
  - **Desktop size** (the default with a mouse): the terminal keeps its own
    size, and the font shrinks (down to 5 px) until all of it fits the pane,
    both ways.
  When another viewer resizes the terminal (the desktop, sat at again), the
  page follows that size instead of fighting it, until Fit is pressed again.
  When the page leaves, the bridge puts a terminal it resized back to the size
  it had before, unless another viewer has resized it since. So the desktop
  finds it as it left it.
- D3 **List.** The terminals come from the core's `terminal.list`, every
  machine it reaches. They are grouped by machine, then by the desktop's space,
  from each terminal's `where` label ("space / tab"), which the desktop app
  keeps on it. So the grouping needs only herdr-core, not the running app.
  Each shows its status (working, idle, blocked, done), its agent, and "chat"
  for a chat's agent terminal (`chat.tab`).
- D4 **Touch keys.** A bar above the on-screen keyboard: esc, tab, shift-tab,
  ctrl (sticky, for the next key), ↑ ↓ ← →, and ctrl-c.
- D5 **xterm.js** (MIT), the terminal emulator used by VS Code's web terminal,
  is vendored in `web/vendor/xterm/` with its licence and served by the bridge
  (spec 047 D6/R9: nothing from a CDN). It draws its theme with `<style>`
  elements, so the CSP allows inline styles (`style-src 'self'
  'unsafe-inline'`). The one-origin rule holds: CSS could only send data out
  through `url()`, and `img-src`, `font-src` and `connect-src` stay `'self'`.

## Requirements

- R1 **Attach** (`web/bridge/attach.js`). Opens, relays and closes a terminal
  stream over `hc connect`: hello framed, `terminal.attach`, credit for every
  DATA frame, RESIZE both ways, CLOSE. The frame encoder and decoder are pure
  functions with unit tests. A stream ends when its page's event stream ends.
- R2 **Calls.** `term.open { terminal, cols?, rows? }` → { id, cols, rows };
  `term.keys { id, data }`; `term.resize { id, cols, rows }`;
  `term.close { id }`; `term.list` → the terminals and their groups (D3).
  Pushes: `term-data { id, base64 }`, `term-resize { id, cols, rows }`,
  `term-closed { id, reason }`.
- R3 **Page.** A Terminals view beside the mod view, chosen in the bar: the
  list (D3), and the open terminal in xterm.js (D2), with the key bar (D4) on
  touch screens. On a narrow screen the list and the terminal take turns. The
  open terminal and the list refresh without reloading the page.
- R4 **Vendored.** `web/vendor/xterm/` holds xterm.js, its CSS, the fit addon
  and their MIT licence, with a README naming the version and where it came
  from. The page loads them from the bridge only.
- R5 **Docs.** `web/README.md` covers the Terminals view and the key bar.

## Acceptance criteria

- [x] Frame encode/decode unit tests pass (`npm test`). (mac-laptop; not yet
      `./run-tests.sh` on linux-desktop or Windows.)
- [x] The list shows local and remote terminals grouped by machine and the
      desktop's spaces (the `where` label, D3), with status. (Chromium, through
      `tailscale serve`: linux-desktop and the four machines its core reaches.)
- [x] Opening a terminal shows its screen and live output; typing reaches the
      program (checked with a shell: `echo` round trip). (Throwaway shells, local
      and through `tailscale serve`.)
- [x] Opening a terminal doesn't resize it (the desktop window's view of it is
      unchanged); "Fit" does. (`hc get`: 200×120 after opening, the pane's size
      after Fit.)
- [x] A remote terminal (another machine, through the core) opens and takes
      keys. (From mac-laptop's bridge to a shell on linux-desktop.)
- [x] A chat's hidden agent terminal (ushi-naruse "Hide terminal") is in the
      list and opens. (Listed with "chat"; its screen drew. Not typed into.)
- [x] The page makes no request to another origin (xterm.js from the bridge).
      (Resource timing through `tailscale serve`: one origin.)
- [ ] On the iPad: the list, a terminal, the on-screen keyboard and the key bar
      work; Claude Code takes esc and shift-tab from the bar.
- [x] Closing the page ends its `hc connect` processes on the bridge's machine.
      (Within 2 s through `tailscale serve`, by the page's close on unload; the
      bridge's own cleanup on a lost stream, about 45 s behind serve.)

## Found while building (2027-01-01)

- The first paint could be lost twice over. In the bridge, the core's attach
  answer and the stream's first frames come in one chunk, before the awaited
  call resumes, so the stream channel is now taken from the answer as it is
  read. In the page, the paint comes on the event stream before `term.open`
  answers with its id, so it is held until then.
- Through `tailscale serve`, the bridge hears that a page left only when its
  ping fails (about 45 s). The page therefore closes its terminal on `pagehide`.
- D2 as first built (the terminal's own size, the font scaled to the width)
  didn't fill the iPad's pane: a 200×120 shell overflowed it, and a 175×54
  agent left it half empty. Revised to the two modes above. Checked at iPad size
  (1180×820, touch): fit filled the pane at 14 px (102×40 on the core);
  Desktop size put back 200×120; leaving a fitted terminal restored 200×120
  within 2 s.

## Usability assessment (operator, after the build)

2027-01-01, the iPad, through `tailscale serve` from linux-desktop:
- First run: functional, but a terminal didn't fill the pane (D2 revised, see
  above).
- After the revision: works (operator).
- Still to assess: typing latency, the key bar with Claude Code (esc,
  shift-tab), scrolling back by touch, copy and paste.

A short note in this spec: typing latency over the tailnet, whether D2's
scaled font is readable on the iPad, whether the key bar is enough for Claude
Code, and what to change before the bridge runs persistently.

## Test strategy

- Unit (`node --test`): the frame encoder/decoder, with split and merged
  chunks, and the grouping of `hc ls` under `herdr-app ls` spaces. Both are
  pure functions that take plain data.
- No mock of herdr-core: attach, keys and resize are checked against real
  terminals, in Chromium on the Mac and on the iPad.
