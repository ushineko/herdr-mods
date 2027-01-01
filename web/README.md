# herdr web host

Runs Herdr app mods in a browser: a phone, a tablet, any computer on your tailnet
(spec 047, issue #88). Each mod runs unchanged from the installed copy in an app
home. The bridge that serves it also answers its calls: programs, files,
sockets, and other machines through herdr-core.

**The bridge runs commands for the page, so it is a shell for whoever reaches
it.** It listens on 127.0.0.1 only and lets in only the Tailscale logins you
name.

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

Your login is the `LoginName` of your user in `tailscale status --json`.

To keep it running on Linux as a user service:

```sh
systemd-run --user --unit herdr-web node "$PWD/web/server.js" --allow you@example.com --host "$(tailscale status --json | jq -r .Self.DNSName | sed 's/\.$//')"
```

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

The bar at the top picks the mod and the machine it follows: this machine, or
one that herdr-core here reaches (`hc machine ls`). A long press stands in for
a right click.

## What works

- Mods that draw with gpui-kit's builders and use `exec`, `hc`,
  `readTextFile`/`writeTextFile`, `fs/promises`, `websocket`, `shared`,
  `settings`, `theme` and overlays. `mods/hayami` is the first of them.
- Calls that belong to the desktop window (`run`, `panes`, layout, key commands)
  do nothing, and the console says so once per call.
- Shared values start from the desktop app's `shared.json`. Changes made in a
  page stay in the bridge; the desktop's file isn't touched.

Not yet: nested views (`cx.new`), `watchFolder`, terminals, text inputs, and
the desktop app's own theme (see `--theme`).
