# herdr web

herdr web puts the Herdr desktop app's window on phones and tablets, as close to the
desktop as a browser allows. It draws the same spaces bar, tab bar, nested tabs, dock
and chat, because it runs the same mods: each one unchanged, from the copy installed
in an app home. It's tested on an iPhone and an iPad, in Safari and as a home-screen
app, and on a desktop in Chromium. It should work on most other devices and browsers.

It's a lightweight service (Node 22, no packages to install) that you host on a machine
on your [Tailscale](https://tailscale.com) network. Every other device on the tailnet can
then reach that machine's agents and terminals, and those of every machine its
herdr-core reaches, from anywhere. The desktop app doesn't have to be open. When it is,
the page follows its window: its layout, theme, fonts and keys.

![The same Herdr window from the demo projects three times: the desktop app on top, herdr web on an iPad and on an iPhone below it](../docs/gallery/web-together.png)

*The desktop app (top), herdr web on an iPad (left) and on an iPhone (right): the
same made-up projects, the same Claude Code chat, the dock's nav and git panels.*

**The service runs commands for the page, so it is a shell for whoever reaches it.** It
listens on 127.0.0.1 only, is published on the tailnet by `tailscale serve`, and lets
in only the Tailscale logins you name.

What it does, by spec: 047 (the web host), 048 (terminals), 049 (chats), 050 (layouts
per device), 051 (opening and creating), 052 (the desktop's bars, keys and look).

## How it fits together

```mermaid
flowchart LR
  B["Browser<br/>(phone, iPad)"] -- "HTTPS, tailnet only" --> S["tailscale serve"]
  S -- "127.0.0.1:7788<br/>+ Tailscale-User-Login" --> BR["bridge<br/>web/server.js"]
  BR --> M["installed mods<br/>~/.config/herdr-app/mods"]
  BR --> P["programs, files<br/>on this machine"]
  BR --> C["herdr-core (hc)"]
  C -- "ssh / --via" --> O["other machines"]
```

The browser talks to the bridge and nothing else. Every response carries a
Content-Security-Policy that allows the bridge's own origin only. A mod's
socket is opened by the bridge, and only to this machine's loopback.

## Start it

Node 22 or later, no packages to install.

```sh
node web/server.js --allow you@example.com
```

| Option | Default | |
|---|---|---|
| `--allow <login>[,<login>]` | none (required) | Tailscale logins let in; repeatable |
| `--port <n>` | 7788 | the 127.0.0.1 port |
| `--home <dir>` | `$HERDR_APP_HOME`, else `~/.config/herdr-app` | the app home whose mods are served |
| `--host <name>` | any `*.ts.net` name | the machine's Tailscale name, e.g. `box.tailnet.ts.net` |
| `--theme <file.json>` | a built-in dark palette | colours by theme name (`background`, `accent`, ...) |
| `--session <name>=<appHome>[,<core session>]` | none | another herdr session, as a second desktop window has (repeatable), e.g. `work=~/.config/herdr-app-work,work` |

Your login is the `LoginName` of your user in `tailscale status --json`.

To keep it running on Linux as a user service, use `web/herdr-web.service`. It
runs from the checkout at `~/git/herdr-mods`, and reads your login and host
name from `~/.config/herdr-web/env`, which stays out of the repository:

```sh
mkdir -p ~/.config/herdr-web ~/.config/systemd/user
printf 'HERDR_WEB_ALLOW=you@example.com\nHERDR_WEB_HOST=box.tailnet.ts.net\n' > ~/.config/herdr-web/env
cp web/herdr-web.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now herdr-web
```

With lingering on (`loginctl enable-linger`), it starts at boot and keeps
running after logout. After a `git pull` in the checkout:
`systemctl --user restart herdr-web`. Logs: `journalctl --user -u herdr-web`.

## Publish it on the tailnet

```sh
tailscale serve --bg 7788
```

The first time, Tailscale may say Serve is not enabled on your tailnet and
print a link. An admin opens it once, which also turns on HTTPS certificates.
`tailscale serve status` shows the URL (`https://<machine>.<tailnet>.ts.net/`).
Only devices on your tailnet can reach it. To stop publishing:
`tailscale serve --https=443 off`.

`tailscale serve` adds `Tailscale-User-Login` to each request and drops any
copy of it that a client sent. The bridge also refuses:

- any other `Host` (a site that rebinds its name to 127.0.0.1),
- cross-site requests (a page on another site open in the same browser),
- calls without `X-Herdr-Web: 1` and a JSON body.

## On the phone or tablet

- **iPhone, iPad (Safari):** open the URL, then Share, then Add to Home Screen.
  It opens full screen, with no browser bar.
- **Android (Chrome):** open the URL, then the menu, then Add to Home screen
  (or Install app).

A long press stands in for a right click. On a touch screen a key bar sits above
the keyboard (below). The iOS keyboard has no Ctrl+Tab or Ctrl+Space, so a hardware
keyboard's **Option+Tab** and **Option+Space** open the recent-tab switcher and the
finder, and the ⇆ and ⌕ buttons in the top bar open them too. **⋯** has the key log,
for when a key doesn't arrive.

## Sessions

A second desktop window (linux-desktop's work window) is another herdr session: its
own app home and herdr-core session. Give each to the bridge with `--session`
(with the service: `HERDR_WEB_ARGS=--session work=~/.config/herdr-app-work,work` in
`~/.config/herdr-web/env`). The page then has a session dropdown in its bar; the
page shows one session at a time, with its terminals, chats, mods and settings,
and remembers the choice per device.

## Terminals

The page opens on Terminals (a link naming a mod, `…/#hayami`, opens that mod
alone, for trying one). The list has every live terminal
that herdr-core on the bridge's machine reaches, on every machine. It is
grouped by machine, then by the desktop's space, with a dot for each agent's
status (working, idle, blocked, done). A chat's agent terminal says "chat", and
it's listed even while the chat has hidden it.

- **Opening a terminal doesn't resize it.** It opens at its own size, and the
  font shrinks to fit your screen, so a desktop window showing the same
  terminal keeps its layout.
- **Fit** resizes the terminal to your screen. The desktop's view of it
  changes too.
- On a touch screen, a key bar sits above the keyboard: ⌨ (show or hide the
  keyboard), esc, tab, ⇧tab, ctrl (applies to the next key), arrows, ⌫ and ^C, and
  A−/A+ for the text size. ⌫ and the arrows repeat while held.
- A finger drag scrolls: the scrollback in a shell, the program's own scrolling
  (wheel reports or arrows) in a full-screen one. A tap on the cursor's row brings
  the keyboard up; in a program that takes taps (OpenCode, lazygit), a tap elsewhere
  is a click and leaves the keyboard down.
- On a narrow screen the list and the terminal take turns (‹ List goes back).
- **Cmd +/−** (Ctrl outside a terminal) sizes the text: a chat's own text size (as
  its A−/A+), or the terminal's font, kept per device; **Cmd 0** resets it.
- Shell prompts' icons draw with the vendored Symbols Nerd Font Mono
  (`web/vendor/nerd-font/`), fetched only when a page shows one.

The bridge runs one `hc connect` per open terminal and ends it when you leave
the terminal or close the page.

## Chats

Tapping an agent in Terminals (Claude Code, Codex, Antigravity, OpenCode) opens it
as a chat: the same chat as the desktop's, from the installed `ushi-naruse`. Its chat
and its terminal are two nested tabs in the header on an iPad, as on the desktop
(Chat | Terminal on a phone). `…/#chats` lists only the agents.

The layout follows the screen's width:

| Width | Layout |
|---|---|
| under 760 px (phone) | the list and the chat take turns (‹ back to the list) |
| 760–1099 px (iPad portrait) | the chat takes the width; ☰ opens the list as a drawer |
| 1100 px and up (iPad landscape, desktop) | the list beside the chat |

A finger drag scrolls the transcript, with momentum. The page never writes the
labels the desktop's chats coordinate with (`ushi.chat`, `chat.tab`,
`herdr.*`), so a web chat doesn't take a chat away from the desktop.

## Tabs and the dock

In Terminals and Chats, the page lays out the desktop's structure per device:

| Device | Tabs | Dock |
|---|---|---|
| iPad landscape, desktop (1100 px and up) | spaces in a row, then the chosen space's tabs | a column on the right |
| iPad portrait (760–1099 px) | the same | along the bottom |
| iPhone (under 760 px) | a dropdown of space / tab in the header | the Dock button shows it over the main area |

A tab opens to its agent (as a chat) or its first terminal; a tab with several
terminals has a switcher in the header. The full list is the ☰ drawer on an iPad
and the first screen on an iPhone.

The dock mirrors the desktop's: its panels (nav, git, hayami) and its other mod
tabs, read from the desktop layout's `dock-right` (the column) and `dock-bottom`
(the bottom). Drag its edge to resize it. Its mods follow the open terminal or
chat, as they follow the focused terminal on the desktop.

## Opening and creating

- **Nested tabs.** With the app fork's `herdr-app ls` (ushineko spec 012), a tab's
  nested tabs show as a strip in the header (a dropdown on an iPhone). A chat and
  its agent in one stack are one entry, with Chat | Terminal.
- **+** runs what the desktop's own + runs, through `herdr-app do` in the
  session's app home: + after the tabs makes a new tab, + in the nested-tab strip a
  new nested tab (`pane.stack`), and a long press offers New tab, an agent, a chat
  with an agent, or New space (asked in the page). They are the desktop's tabs and
  spaces, in its window too, which stays on what it showed (`focus: false`). This
  needs the desktop app running for that session.
- **git's view, diff and edit** open as the desktop would: view and diff as a
  viewer tab (cria-file-preview), edit as the editor in a terminal.
- **The viewer** shows code, Markdown, pictures and PDFs, on this machine or
  another: pictures and PDF pages are drawn on the bridge's machine (a remote file
  is copied there first). Narrower than 600 px, its controls take a second row and
  Edit and the external app move into ⋯.
- **Open with the desktop's app** (the viewer's Open in default app or Open in
  Zettlr, the ⋯ menu, the chat's file links) opens the file on this device, not on
  the desktop's screen. The page fetches it from the bridge (`POST /api/file`, the
  same checks as the calls, 50 MB at most) and offers **Open** (pictures, PDFs and
  text, in a new tab), **Share** (the system's share sheet: Files, Photos, Books,
  AirDrop) and **Download**. Other files (HTML, SVG and the rest) are only shared
  or downloaded: opened in the page's origin they could run. A folder, or a
  command that names no file, is refused and says so.

## Updates

The bridge names what it serves (the page, the shim, `lib/`, the installed mods)
with a version and checks it every 10 s. When it changes (a `git pull` and
restart, an `install.sh`), open pages reload by themselves and reopen what was
open. If you're typing, a notice offers the reload instead. A home-screen app on
iOS only shows the notice: after a reload of its own, iOS stopped sending it some
keys until it was closed and opened again.

## What works

- Mods that draw with gpui-kit's builders and use `exec`, `hc`,
  `readTextFile`/`writeTextFile`, `fs/promises`, `websocket`, `watchFolder`,
  `shared`, `settings`, `theme`, overlays, text inputs and the editor.
- `run` does what the page can: `tab.new` opens a mod or starts a program through
  the desktop (above), `agent.focus` opens that agent. Other calls that belong to the
  desktop window (layout, key commands) do nothing, and the console says so once
  per call.
- Shared values start from the desktop app's `shared.json`. Changes made in a
  page stay in the bridge; the desktop's file isn't touched.

## The desktop's window

With the [app fork](../README.md#herdr-app-released-or-the-ushineko-fork)'s `herdr-app
ls --api` (its spec 013), the page reads the desktop window's state once a second and
follows it, as close to the app as a browser allows:

- **Bars.** The desktop's `spaces-bar`, `terminals-bar-proc` and `dock-tabs`, and
  `nested-tabs` in each pane's header, run in the page. The page keeps its own view
  (which space and tab are shown) over the window's, so looking at a tab on the
  iPad doesn't switch the desktop. `nested-tabs` runs with its housekeeping off; the
  desktop does that.
- **Closing.** × on a tab or pane closes it on the desktop, after a confirm.
- **Look.** The window's theme (its translucent colours made solid, as the desktop
  draws them over its backdrop), UI and terminal fonts (served from the desktop's
  machine) and text sizes.
- **Keys.** The window's key bindings; a command that belongs to the window (a
  layout, a split) is run there with `herdr-app do`.
- **Other windows.** A space of another session (`--session`) switches the page to
  that session.

On the released app, or with the window closed, the page draws its own tabs and dock
from herdr-core and the saved layout, as above.

Not yet: nested views (`cx.new`).
