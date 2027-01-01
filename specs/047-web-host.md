# 047 — Web host: mods in a browser over Tailscale

**Issue**: #88

## Status: INCOMPLETE

## Context

The herdr mobile client follows the desktop app's tabs. It doesn't show the mods,
and it doesn't show a chat's agent terminal while ushi-naruse has hidden it
(`mods/ushi-naruse/backstage.js`: the terminal is parked in a settled tab). The
operator wants the mods on a phone and an iPad. All their devices are on one
tailnet.

Native apps were ruled out. iOS with a free Apple ID needs a reinstall every
7 days, and the paid program costs $99 a year. A page added to the home screen
needs no signing and never expires.

Existing herdr web clients (Ovis, sacalito/herdr-web, garryliun/herdr-core-web,
ChristinaHyh/herdr-core-UI) are xterm.js front ends for herdr-core. None of them
runs mods, so this spec adds a host of our own that does.

Mods are JavaScript written against two APIs (`~/.config/herdr-app/gpui-kit.d.ts`,
`herdr.d.ts`):

- **Drawing.** Chained builders (`div()`, `svg()`, `image()`, `View`, and
  `v_flex`/`h_flex` from `gpui-base`). About 150 distinct methods across the
  mods, mostly Tailwind-like style calls. gpui lays out with Taffy, a flexbox
  engine, so a chain maps to a DOM element with flex CSS.
- **Host.** Some calls are async and map to a request to the bridge (`exec`,
  `hc`, `readTextFile`, `writeTextFile`, `watchFolder`). Others are synchronous
  getters (`theme`, `settings`, `shared`, `spaces`, `window`, `home`, `props`).
  A browser can't block on a round trip, so the page keeps a snapshot of their
  values that the bridge pushes to it.

## Decisions (operator, 2027-01-01)

- D1 The host lives in this repository, in `web/`.
- D2 The bridge runs on Node and has no dependencies (`node:http`). The page
  talks to it with HTTP POST for calls and one Server-Sent Events stream for
  what the bridge pushes (snapshots, folder changes, proxied socket messages),
  so no WebSocket framing is needed on either side.
- D3 Access: the bridge listens on `127.0.0.1` only and is published with
  `tailscale serve`, which provides HTTPS. It accepts a request only if its
  `Tailscale-User-Login` header is one of the logins configured for it. The
  bridge runs commands, so whoever can reach it has a shell.
- D4 First step: `mods/hayami`, unchanged. Follow-ups, each in its own spec:
  git, nav, cria-file-preview, then ushi-naruse. The mods that manage the
  desktop layout (nested-tabs, dock-tabs, dock-follow, spaces-bar, term-menu,
  terminals-bar-proc) are out of scope.
- D5 The bridge runs on linux-desktop. It reaches other machines through that
  machine's herdr-core: whatever `hc machine ls` lists there (added with
  `hc machine add`, over ssh or a `--via` command, so anything linux-desktop
  reaches over Tailscale or the LAN). The bridge opens no connections of its own
  to other hosts.
- D6 **The bridge is the browser's only source.** Mods run in the desktop app,
  not in herdr-core, so the bridge serves them itself: code and assets come from
  the installed mods in its app home on linux-desktop. The page never fetches
  or connects anywhere else: not a CDN, not another machine, not a service on
  the bridge's host. Everything goes through the bridge: mod code, host calls,
  files, and the sockets a mod opens. This holds even when a call reads another
  machine (`on`): the mod's code still comes from the bridge.

## Requirements

- R1 **Bridge** (`web/server.js`). Serves the page, the shim and the installed
  mods, taken from an app home's `mods/<name>/` (default
  `~/.config/herdr-app`, set with `--home`). It serves the installed copies
  because those already hold the `lib/` files that `install.sh` copies in.
  Forwards the host calls (D2). Runs on macOS, Linux and Windows.
- R2 **Access.** Listens on `127.0.0.1` only (`--port`, default 7788).
  Requests without an allowed `Tailscale-User-Login` get a 403, the event
  stream included; the allowed logins come from `--allow`. If `--allow` is missing,
  the bridge refuses to start. No secrets are kept in tracked files.
- R3 **Drawing shim** (`web/shim/gpui-kit.js`, `gpui-base.js`). Implements the
  builder methods hayami uses. The style-to-CSS mapping is a pure function in
  `web/shim/style.js`, with unit tests.
- R4 **Host shim** (`web/shim/herdr.js`). Async calls go to the bridge. The
  synchronous getters return the last snapshot the bridge pushed. Calls that
  only make sense in the desktop app (`run`, `openOverlay`, `closeOverlay`,
  `panes`) either do nothing or return the documented empty value, and each one
  logs once which call it ignored. The web page has no focused pane, so
  `spaces()` and `focused()` describe one space on the machine picked in the
  page (R6), which is what a mod that follows the shown space reads.
- R5 **Runtime modules.** The page maps the bare imports hayami uses through an
  import map: `crypto` to Web Crypto, `fs/promises` to the bridge, `websocket`
  to the browser's WebSocket via the bridge (so a service that only listens on
  the host's localhost is still reachable), `herdr`, `gpui-kit` and `gpui-base`
  to the shims.
- R6 **Page.** Lists the mods the host can run and draws the chosen one at
  full size, with a picker for the machine it follows (this machine, or one
  from `machines()`), using the current theme's colours (`theme()`). Installable on the
  home screen (web app manifest). Usable by touch: a tap counts as a left click.
- R7 **Docs.** `web/README.md`: starting the bridge, the `tailscale serve`
  command, `--allow`, and adding the page to the home screen on iOS and
  Android.
- R8 **Other machines.** A host call's `on` (`exec`, `readTextFile`,
  `writeTextFile`, `knownAgents`) goes through the core: `hc exec --on <machine>`,
  `hc file read|write --on <machine>`. `machines()` returns the core's
  `hc machine ls`. An unknown or unreachable machine gives the call's documented
  failure (a rejected promise or `null`); it never hangs the page.
- R9 **One origin (D6).** Every response carries a Content-Security-Policy
  that allows the bridge's own origin only (`default-src 'self'`, no other
  `connect-src`, `img-src` or `font-src`), so a mod can't reach anything else
  even by mistake. Anything the page needs from outside (fonts, later xterm.js)
  is vendored and served by the bridge. A mod's `websocket` connect goes
  through the bridge and is limited to loopback addresses on the bridge's
  host.

## Acceptance criteria

- [x] `node web/server.js --allow <login>` starts on macOS and Linux and listens
      on 127.0.0.1 only (`lsof`/`ss` shows no other address). (2027-01-01:
      `lsof` on mac-laptop, `ss` on linux-desktop: 127.0.0.1 only.)
- [x] Without `--allow`, it exits with an error. (Exit code 2.)
- [x] A request with a missing or other `Tailscale-User-Login` gets a 403,
      the event stream included (D2: no WebSocket). (curl, and
      `tests/web-access.test.js`.)
- [x] `mods/hayami` draws in the browser, unchanged, from the installed copy,
      and its readings update live. (Chromium on mac-laptop; the operator's
      iPad over `tailscale serve`, 2027-01-01.)
- [x] Style mapping unit tests pass (`npm test`, `./run-tests.sh`,
      `tools/test-windows.sh`). (2027-01-01: mac-laptop and linux-desktop 603
      tests, 588 pass, 0 fail; win-vm 566 pass, 1 fail: hayami's integration
      test, which needs the hayami service running there, unrelated.)
- [x] The bridge starts on Windows (win-vm) and serves the page there.
      (2027-01-01: listens on 127.0.0.1 only; the page with its CSP, the mod
      list and xterm.js answer 200; no login gets 403. The terminal list and
      attach through `hc connect` there weren't tried.)
- [x] A call with `on: <machine from hc machine ls>` runs on that machine
      (`exec("uname", ["-n"], { on })` prints its name); an unknown machine
      rejects within the call's timeout. (curl; hayami following each machine
      from the page's picker, in Chromium and on the iPad.)
- [x] The page makes no request to any origin other than the bridge's (the
      browser's network log shows only the bridge), and the CSP header is on
      every response. (Chromium network log, 2027-01-01.)
- [x] `web/README.md` covers R7.
- [x] `shellcheck` is clean on any script added. (No script added.)

## E2E

Done 2027-01-01, over `tailscale serve` from linux-desktop (the operator):
the iPad (hayami draws and updates, and follows each machine picked) and the
iPhone. Still to do: Android, a 403 for another tailnet user, `herdr-app
status`. The bridge runs as a user service on linux-desktop
(`web/herdr-web.service`).

- The iPhone and the iPad open the `tailscale serve` URL, add it to the home
  screen, open hayami: the Usage readings match the desktop dock's, and the
  clock ticks.
- Android phone: the same.
- A device on the tailnet signed in as another user gets a 403.
- Check the desktop app with `herdr-app status` while the bridge runs: no
  errors, and hayami in the dock is unaffected.

## Test strategy

- Unit (`node --test`): the style-to-CSS mapping, the login check and argument
  parsing. These are pure functions that take plain data.
- No mock of the herdr host API (project rule). The shim's host calls are
  checked in the real browser against the real bridge.
