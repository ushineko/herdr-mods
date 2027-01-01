# Installing herdr-mods (for an AI agent)

This file tells an agent how to set up herdr-mods on a machine, from nothing to a
working window, and how to check each step. Steps are in order; each ends with a
check. [README.md](README.md) describes what the mods do and lists the optional
programs they use. Everything an install needs is in this repository and in the
public Herdr and herdr-app downloads.

## What gets installed where

```mermaid
flowchart LR
  subgraph repo["~/git/herdr-mods (this repo)"]
    mods["mods/*  +  lib/*"]
    bin["bin/*"]
    skills["skills/*"]
    cfg["config/herdr-app/*<br/>layout + keys"]
    hooks["tools/claude-hooks/*"]
  end
  app["Herdr app<br/>(the ushineko fork, or the release)"]
  home["app home<br/>~/.config/herdr-app"]
  localbin["~/.local/bin"]
  cskills["~/.claude/skills<br/>~/.agents/skills"]
  csettings["~/.claude/settings.json<br/>(hooks, by hand)"]
  mods -- "install.sh copies" --> home
  cfg -- "copy once" --> home
  bin -- "install.sh links" --> localbin
  skills -- "install.sh links" --> cskills
  hooks -. "register" .-> csettings
  app -- "loads" --> home
```

- **Mods** run inside the Herdr window, on the machine where that window runs.
  Install them on every machine where you open a window. A Mac window runs the
  Mac's copies, even for another machine's terminals.
- **Agent commands** (`herdr-open`, `herdr-nav`) and their **skills** belong on every
  machine where Claude Code runs in a Herdr terminal.
- Every mod has `"place": "none"`, so a mod appears only where a layout names it.
  Without the `terminals-dock` layout (step 5) the window looks like plain Herdr.

## 0. Before you start

- Both repositories are public on GitHub (`ushineko/herdr-mods`, `ushineko/herdr-app`),
  so cloning needs no login. Never commit credentials, SSH keys or host addresses to
  either one.
- Run `pwd` before each step that writes files. Use absolute paths.
- Ask the person before installing system packages (node, git, jq, LibreOffice, …).
  Each platform's command is in README.md → Requirements.
- Needed for the install itself: `bash`, coreutils, `node`, `git`, `curl`. On
  Windows, use Git Bash. `npm test` needs **Node 22 or later**: some tests copy modules
  into a temporary folder without a `package.json`, which older Node refuses
  ("Cannot use import statement outside a module"). Debian and Ubuntu packages are
  older; use the build from nodejs.org there. On Linux the viewer also needs `file`.

## 1. Install the Herdr app: the fork or the release

Every mod works on the released app. The operator's fork,
[ushineko/herdr-app](https://github.com/ushineko/herdr-app) (branch
`ushineko/nested-tabs`, versions `<upstream>-ushineko.N`), adds native nested tabs
(fork spec `ushineko/specs/001-native-nested-tabs.md`), per-pane font size (spec
002) and simple (non-native) fullscreen on macOS (spec 003). `nested-tabs` uses the native tabs when `panes()` entries carry a `stack` key,
and emulates them otherwise (herdr-mods spec 023). On the released app, switching
nested tabs can flash the first tab. **Install the fork unless the person says
otherwise.**

### First, the release installer (once per machine)

The fork replaces only the app binary; herdr-core (`hc`) comes from the release
installer. Run it once even if you want the fork:

```sh
curl -fsSL https://releases.herdr.dev/app/install.sh | sh
```

Linux: the app at `~/.local/share/herdr-app/herdr-app`, with `~/.local/bin/herdr-app`,
`herdr-core` and `hc` links, and `~/.local/share/applications/herdr-app.desktop`.
macOS: `~/Applications/Herdr.app` and `~/.local/bin/herdr-app`; the installer leaves an
existing `~/.local/bin/herdr-core` alone. Windows: `%LOCALAPPDATA%\Programs\herdr-app`.
Update with the installer, not the in-app update button: the button updates the
folder of the running binary.

### Then the fork: a CI build

Compare versions first: the fork's version names the upstream release it is built
on (`0.1.20-ushineko.2` is 0.1.20 plus the fork's changes). When upstream releases
again, the release installer can be newer than the fork's latest build, and
installing the fork then goes back to the fork's upstream version. Tell the person
when that happens.

CI (`.github/workflows/ushineko-builds.yml` in the fork) builds every push to
`ushineko/*` and every `fork-v*` tag. Downloads are public.

```sh
git clone https://github.com/ushineko/herdr-app.git ~/git/herdr-app
~/git/herdr-app/ushineko/install-build                    # latest build of ushineko/nested-tabs
~/git/herdr-app/ushineko/install-build 0.1.20-ushineko.2  # or a fixed version
```

| Platform | Where it goes |
|---|---|
| Linux x86_64 | Over the release binary at `~/.local/share/herdr-app/herdr-app` (`HERDR_APP_BIN` picks another path) |
| macOS arm64 | `~/Applications/Herdr.app`, signed ad hoc, through the fork's `scripts/install-macos`. Needs the clone, not just the script |
| Windows x86_64 | `ushineko\install-build.ps1` in PowerShell → `%LOCALAPPDATA%\Programs\herdr-app`; a running exe is renamed `.old` and replaced |

Quit and reopen Herdr afterwards: a running app keeps its old binary. Before
replacing a release binary, keep a copy of it for rollback.

Building the fork from source is only for changing it. It needs Rust and exactly
Zig 0.16.0 (for the vendored ghostty), passed as `ZIG=<path>/zig`; read the fork's
own docs first. On Linux, do not use its `just install`, which repoints
`~/.local/bin/herdr-app` and rewrites `herdr-app.desktop`. On macOS the Command Line
Tools are enough (no Xcode); install the result with the fork's
`scripts/install-macos`.

### Check

```sh
herdr-app --version     # <upstream>-ushineko.N for the fork
hc server status --json # herdr-core answers; "core.id" names this machine's core
```

Then open the app once, so that it creates the app home (`~/.config/herdr-app`) and
writes its API reference there: `AGENTS.md`, `herdr.d.ts`, `gpui-kit.d.ts`. Read
those before changing any mod; they are rewritten on every start and override
anything you remember. `herdr-app commands` lists every command.

## 2. Get herdr-mods

```sh
git clone https://github.com/ushineko/herdr-mods.git ~/git/herdr-mods
cd ~/git/herdr-mods && npm test     # node --test; all pass, some skipped by platform
```

**Install from this clone and keep it.** `install.sh` *symlinks* `bin/*` and
`skills/*` from the folder it runs in. If you run it from a temporary copy and then
delete that copy, `herdr-open`, `herdr-nav` and both skills break for every agent on
the machine. To test uncommitted work from a copy, install the mods from it with
`--no-agent`.

## 3. Install the mods

```sh
cd ~/git/herdr-mods
./install.sh                         # every mod into ~/.config/herdr-app, plus bin/ and skills/
```

| Situation | Command |
|---|---|
| Normal machine | `./install.sh` |
| Two app homes on one machine (see "Two windows on one Linux machine") | `./install.sh --home ~/.config/herdr-app --link ~/.config/herdr-app-work`. The first home gets copies; the second gets symlinks to those copies |
| Windows (Git Bash) | `./install.sh --no-agent`; the agent commands are bash. Also run, once, from an elevated PowerShell: `powershell -ExecutionPolicy Bypass -File tools\windows\install-logon-tasks.ps1` (spec 013; see "Windows machines") |
| One mod | `./install.sh nav` |
| Machine with agents but no window | No app home, so `install.sh` stops with "no Herdr app home". Link by hand: `ln -s ~/git/herdr-mods/bin/* ~/.local/bin/` and `ln -s ~/git/herdr-mods/skills/* ~/.claude/skills/` (and `~/.agents/skills/` for Codex, Antigravity and OpenCode) |

How it works:

- Each mod is copied as a real folder. **Never symlink a mod folder into the first
  app home**: Herdr does not reload a mod it reaches through a symlink.
- Files are compared by content, so only changed mods are rewritten, and Herdr
  reloads those within a second.
- A mod's `mod.json` `"lib"` array names files from `lib/`; they are copied into the
  mod as `lib/<file>`.
- Only mods from this repo are touched. Herdr's shipped mods are left alone.

### Check

```sh
for m in ~/git/herdr-mods/mods/*/; do herdr-app check ~/.config/herdr-app/mods/$(basename "$m"); done
herdr-app status          # "errors": [] — run it while the window is open
ls -l ~/.local/bin/herdr-open ~/.claude/skills/herdr-open ~/.agents/skills/herdr-open   # all point into ~/git/herdr-mods
```

`herdr-app check` must print `check passed` for every mod.

## 4. Optional programs

The viewer, chat and hayami block use other programs where they exist: mermaid-cli,
poppler, LibreOffice, a Chromium browser, python3, wl-clipboard or xclip, and the
hayami service. README.md → Requirements has the install command for each platform.
A missing program shows as a note in the panel that needs it, not as an error. Ask
the person which ones they want.

Per-machine "Open in <app>" rules go in `~/.config/herdr-mods/external.json`; start
from `config/external.example.json`.

### The web tab (optional, a separate repository)

A browser in a Herdr tab that the person and agents share: headless Chromium, drawn
by the `webtab` mod, driven by agents through the `webtab` MCP server
(chrome-devtools-mcp) or CDP on `127.0.0.1:9333`. It is **not in this repository**:
it is [ushineko/herdr-webtab](https://github.com/ushineko/herdr-webtab), this
operator's fork of Stormxftw/herdr-webtab (Apache-2.0) with fixes for macOS (issue
#85). It has its own installer, tests and docs; follow them, with these choices:

- Needs Node 22+ and Chrome, Chromium, Brave or Edge. **Not Vivaldi** (headless, it
  draws its own interface in the window and the page gets a crop). No browser on the
  machine: ask the person which to install.
- `--no-guard`: skip its Guard command hook; this setup has its own Claude Code hooks.
- It registers a user-scope `webtab` MCP server with Claude Code (and Codex if
  present) and writes a note to the app home's `AGENTS.local.md`.
- It installs the `webtab` skill in `~/.claude/skills/webtab` and, when Codex,
  Antigravity or OpenCode is present, `~/.agents/skills/webtab`; registers the MCP
  server with each of them; and sets `env.BROWSER` in `~/.claude/settings.json`
  (and `[shell_environment_policy]` in `~/.codex/config.toml`) to its opener,
  `~/.config/herdr-app/data/webtab/bin/webtab-open`: pages an agent shows, and login
  pages its commands open (`gh auth login --web`), ask the person in Herdr first,
  then open in a web tab and switch to it (`switchOnOpen` in
  `data/webtab/config.json`). An agent's own debugging tabs open in the background.
  A `BROWSER` already set there is left alone.

```sh
git clone https://github.com/ushineko/herdr-webtab ~/git/herdr-webtab
cd ~/git/herdr-webtab && git remote add upstream https://github.com/Stormxftw/herdr-webtab
node install.mjs --no-guard            # add --chrome <path> if it finds no browser
# linux-desktop, two windows: one browser for both, each window's pages in that window
node install.mjs --no-guard --app-home ~/.config/herdr-app --link ~/.config/herdr-app-work
```

When Herdr spans machines (a space shown in windows on two machines), a web tab runs
in one browser, its home's: the machine whose agent opened it, or whose window a link
was clicked in. Other windows show a card saying where it runs, with "Open a separate
copy here". A sign-in that returns to `127.0.0.1` has to finish on the CLI's machine
(#87).

Check: `curl -s http://127.0.0.1:9441/status` shows `"ready":true`; `claude mcp get
webtab` shows it connected; `WEBTAB_OPEN_DRY_RUN=1
~/.config/herdr-app/data/webtab/bin/webtab-open https://example.com` prints
`"route":"webtab"`; the palette's "New web tab" opens a page that fills the
tab, sharp on a high-resolution screen. Tried on mac-laptop only so far; not yet on
linux-desktop or Windows.

## 5. Layout and keys

`config/herdr-app/` holds the operator's working layout and keys:

| Folder | For |
|---|---|
| `config/herdr-app/linux-windows/` | Linux and Windows (`ctrl`-based keys) |
| `config/herdr-app/macos/` | macOS (`cmd`-based keys; a few layout sizes differ) |

Each holds `layouts/terminals-dock.json` and `keys.json`. With Herdr quit (the app
writes these files while it runs), copy them into the app home once:

```sh
src=~/git/herdr-mods/config/herdr-app/linux-windows   # or .../macos
cp "$src/layouts/terminals-dock.json" ~/.config/herdr-app/layouts/
cp "$src/keys.json" ~/.config/herdr-app/keys.json     # replaces the person's keys: ask first if they have their own
```

They are starting points, not something `install.sh` manages: once copied, the
person's changes stay in the app home. Herdr reloads a layout file when it is saved.

The layout is a clone of the shipped `terminals` layout (shipped layouts and mods are
read-only and replaced on every start, so edit only clones). Top to bottom:

1. `spaces-bar`: the spaces, the inbox and the switchers.
2. `terminals-bar-proc`: the tab bar and window controls.
3. `dock-follow`: a 0 px block with no UI (window housekeeping and agent requests).
4. The panes with `nested-tabs` as their header, and a window-level dock to the right
   and below: a `dock-tabs` strip over `nav` and `git`, with `hayami` under them.
5. At the root, `"terminal_menu": "term-menu"`. A layout you make yourself needs that
   line too, or right-click in a dock shell has no menu.

The viewer (`cria-file-preview`) and the chat (`ushi-naruse`) open in tabs, so the
layout does not list them.

The layout also sets the window's translucency (root keys `terminal_opacity`,
`colors.background` with an alpha byte, `background`, `colors.canvas`,
`window_blur`). Blur itself comes from the compositor; on KDE Plasma `window_blur`
is ignored and a force-blur effect has to name the window class `herdr-app`.

Its root `title`, "Terminals + dock", is the name Settings › Look shows; the
palette, the macOS Layout menu, `layout.switch --name` and the layout keys still
use the file name, `terminals-dock`.

Pick the layout in the window with the layout key (`ctrl-shift-l`; `cmd-shift-l` on
macOS) if it isn't shown. The keys file binds:

| Linux, Windows | macOS | Action |
|---|---|---|
| `ctrl-shift-a` | `cmd-shift-a` | New nested tab (in a dock: new dock tab) |
| `ctrl-shift-left` / `-right` | `cmd-shift-left` / `-right` | Previous / next nested tab |
| `ctrl-shift-y` | `cmd-shift-y` | Show or hide the right dock |
| `alt-shift-y` | `cmd-alt-y` | Show or hide the bottom dock |
| `ctrl-shift-l` | `cmd-shift-l` | Cycle layouts |
| `ctrl-tab` / `ctrl-shift-tab` | same | Recent-tabs switcher |
| `ctrl-space` | same | Quick switcher (on macOS, the input-source shortcut takes it first when there are several input sources) |
| | `cmd-enter` | Simple fullscreen (fork 0.1.20-ushineko.2 or later; the released app doesn't know the command) |

### Check

```sh
herdr-app status | grep layout       # "layout": "terminals-dock"
herdr-app shot /tmp/herdr.png         # then look at the image
```

The screenshot should show the spaces bar along the top, the tab bar under it, a
pane header with nested tabs, and the dock with nav, git and hayami. On a first
start Herdr shows its "Welcome to Herdr" dialog over the window; the person
dismisses it. With no space open, the tab bar is empty and nav says "Focus a
terminal to show its folder": make one with `herdr-app do space.new --name <name>`. `herdr-app
shot` returns the last frame while the window is hidden, so show it first.

## 6. Shell startup and Claude Code

### Guard any terminal multiplexer that starts from the shell

App terminals set `HC_TERMINAL_ID`. If the person's `.zshrc` / `.bashrc` starts the
herdr TUI (or tmux, zellij, …) in every interactive shell, each app pane opens
inside it, and text the app sends to that pane goes to whatever the multiplexer has
focused. Add `[[ -z "$HC_TERMINAL_ID" ]]` to that start-up condition on **every**
machine the app will reach, before adding it as a machine (step 7).

### Agent commands

After step 3, a Claude session in a Herdr terminal can run `herdr-open FILE` (a
viewer tab), `herdr-open --edit FILE:LINE`, `--diff`, `--staged`, `--external`, and
`herdr-nav DIR` / `--reveal FILE` / `--worktree PATH` / `--follow`. Outside a Herdr
terminal they exit 2 and do nothing. A request goes into
`~/.cache/herdr-mods/inbox/<session>/` on the agent's machine; `dock-follow` in a
window claims it (the focused window first; others wait 2 s) and acts in the asking
terminal's space.

```sh
herdr-open -v ~/git/herdr-mods/README.md    # from a Claude session in a Herdr terminal: a viewer tab opens
```

### Resume Claude conversations after a reboot (optional)

A reboot, or `hc server stop`, brings each pane back as a shell in its last folder;
the programs in them are gone. `dock-follow` resumes the Claude Code conversations
that ended that way, if the hook labelled their terminals (spec 029):

| Platform | Hook | Needs |
|---|---|---|
| Linux, macOS | `tools/claude-hooks/herdr-app-claude-tag.sh` | `jq`, herdr-core at `~/.local/bin/herdr-core` |
| Windows | `tools/claude-hooks/herdr-app-claude-tag.ps1` | herdr-core at `%LOCALAPPDATA%\Programs\herdr-core` |

Copy the hook to `~/.claude/hooks/` and merge this into the top-level `"hooks"` of
`~/.claude/settings.json`, with the absolute path written out (Claude Code rewrites
that file, so edit it in place; don't replace it):

```json
{
  "hooks": {
    "SessionStart": [
      { "matcher": "*", "hooks": [
        { "type": "command", "command": "bash '/ABSOLUTE/HOME/.claude/hooks/herdr-app-claude-tag.sh' start", "timeout": 10 }
      ] }
    ],
    "SessionEnd": [
      { "matcher": "*", "hooks": [
        { "type": "command", "command": "bash '/ABSOLUTE/HOME/.claude/hooks/herdr-app-claude-tag.sh' end", "timeout": 10 }
      ] }
    ]
  }
}
```

On Windows the command is
`powershell -NoProfile -ExecutionPolicy Bypass -File "C:\Users\<you>\.claude\hooks\herdr-app-claude-tag.ps1" start`
(and `end`).

The hook labels the terminal `claude.session`, `claude.profile` (from
`CLAUDE_PROFILE`) and `claude.at`. When a session ends with `/clear`, logout or exit
at the prompt, the hook removes the label, so only conversations that a restart
killed are resumed. `dock-follow` resumes at window start and after each core
restart, and the palette entry "Resume Claude conversations lost to a restart"
resumes on demand. Limits:

- **Which command it types** (`lib/resume.js`): `claude --resume <id>` on macOS and
  Windows. On Linux it types the operator's login wrappers: `claude-work` when the
  label or an app home ending in `-work` says work, else `claude-max`. On a Linux
  machine without those wrappers, add two small scripts with those names that run
  `claude "$@"`, or resume by hand.
- Only this computer's terminals are resumed, not remote machines'. Codex is not
  resumed.

### A separate Claude login per window (optional)

To give one window its own Claude Code login (a work account beside a personal
one), start that window with `CLAUDE_SECURESTORAGE_CONFIG_DIR=<a folder for that
login>` and `CLAUDE_PROFILE=<name>`. Its herdr-core session, and every terminal in
it, inherit both. `tools/linux/herdr-app-session.desktop.example` shows this. Check
which login a window's terminals get with `HC_SESSION=<session> hc exec 'claude auth status'`;
`/status` inside Claude can show the other identity, because `~/.claude.json` is
shared. To make the app's agent menus start a wrapper instead of `claude`, put
`{"programs": {"claude": {"run": ["<wrapper>"], "match": ["<wrapper>"]}}}` in that
app home's `programs.json`.

## 7. Other machines

```sh
hc machine add <ssh-host> --install                            # copies herdr-core there
hc machine add <ssh-host> --name <name> --session work         # a second core on the same host
hc machine ls                                                  # state: connected
```

- Each machine is an SSH host from `~/.ssh/config`. Remote terminals run in that
  machine's own herdr-core; this computer holds only an SSH link (reconnects within
  seconds after a drop, programs keep running there). While a machine is
  unreachable its spaces show as unavailable.
- Machines are registered **per herdr-core session**: a second window on its own
  session doesn't see machines added on the default one until you add them there
  (`HC_SESSION=<session> hc machine add …`).
- A machine's name is local to the window that added it. The same core can be
  `<host>-work` in one window and "this computer" in another; mods that store a
  machine in props also store its core id (`lib/machine-ids.js`, #67).
  `hc machine rename <old> <new>` changes its terminal addresses (`<name>/tN`).
- Install herdr-mods on the remote too (steps 1–3) if a window will run there, or if
  agents run there and should use `herdr-open`. Each machine's spaces, tabs and splits
  live in its own core, so they survive this computer's restarts.
- **macOS: `needs_login`.** If the key the link uses has a passphrase, ssh needs the
  GUI session's ssh-agent. A Mac core first started over SSH (for example by another
  machine's `hc machine add … --install`) has no `SSH_AUTH_SOCK`, so its own links
  stall and show `needs_login`. Restart the core from a GUI terminal (Terminal.app):
  `~/.local/bin/hc server restart`; programs keep running. Check with
  `ps eww -p "$(hc server status --json | jq .pid)" | tr ' ' '\n' | grep SSH_AUTH_SOCK`.
- **macOS: Local Network privacy** can block an agent shell's connections to `.local`
  hosts on the LAN ("No route to host"); use a name that resolves elsewhere (a VPN
  name) or allow the app in System Settings.

### Windows machines

- `hc machine add <host> --install` copies herdr-core into
  `%LOCALAPPDATA%\Programs\herdr-core`. hc refuses to start an elevated Windows core
  over SSH while the user has a desktop session; the sign-in tasks from
  `tools\windows\install-logon-tasks.ps1` (step 3) start the core in the desktop
  session, and then `hc machine add <host>` connects. New terminals start PowerShell 7
  when it is installed.
- Over SSH, `herdr-app check` needs the desktop session: run it from a one-off
  interactive scheduled task. PowerShell 5.1 strips double quotes from native
  arguments; send scripts as `-EncodedCommand`.

## 8. Two windows on one Linux machine (optional)

One window per app home: a second `herdr-app` with the same `HERDR_APP_HOME` only
raises the first. A second window needs its own home and, to keep its spaces
separate, its own herdr-core session (`HC_SESSION=<name>`, socket
`$XDG_RUNTIME_DIR/herdr-core/<name>.sock`).

1. Make the home and install into both: `mkdir -p ~/.config/herdr-app-work`, then
   `./install.sh --home ~/.config/herdr-app --link ~/.config/herdr-app-work`.
   Installs into the first home reach the second without a restart. Copy the layout
   and keys into the second home too (step 5); after that they drift independently.
2. Install `tools/linux/herdr-app-session` as `~/.local/bin/herdr-app-session`, and
   make one launcher per session from `tools/linux/herdr-app-session.desktop.example`.
   The script runs a per-session copy of the app binary
   (`~/.local/libexec/herdr-app-sessions/<s>/herdr-app-<s>`), refreshed when the
   installed app is newer, so that KDE's task manager gives each window its own icon.
   It also hides the installer's own launcher.
3. `dock-follow` titles a window "Herdr (work)" when its app home's name ends in
   `-work`, and "Herdr (default)" otherwise; window rules can match the title. The
   window class is `herdr-app` for every window.

`hc server status` with an unused `HC_SESSION` *starts* a core; stop it after
probing (`HC_SESSION=<name> hc server stop`). A stopped core keeps its records in
`~/.local/state/herdr-core/<session>/`; delete that folder to discard a throwaway
session.

## Proving the install repeats

`tools/test-install-docker.sh` follows this file in a throwaway Ubuntu 24.04
container on an x86_64 Linux host with Docker. It runs steps 1–3, 5 and 6: the
release installer, the fork's CI build, `npm test`, `install.sh`, `herdr-app check`
on every mod, and the layout and keys. It then opens the window under Xvfb with
software Vulkan, checks `herdr-app status` for `"layout": "terminals-dock"` and no
errors, takes a screenshot, and checks herdr-open's exit code and the Claude tag
hook. The container gets the checkout's files in place of `git clone`, so it tests
uncommitted changes too. It passed on 2026-12-04 (477 tests, 13 mods checked).
Not covered: macOS, Windows, remote machines, and a real Claude session.

## What survives what

| Event | Spaces, tabs, splits | Running programs |
|---|---|---|
| Window quit and reopen | kept | keep running |
| App or core update (`hc server restart`) | kept | keep running, screens intact |
| Logout (Linux, with the core lingering) | kept | keep running |
| Reboot, or `hc server stop` + start | restored, same pane ids | gone: each pane comes back as a shell in its last folder; Claude resumes if step 6's hook is set up |

## Updating

```sh
cd ~/git/herdr-mods && git pull --ff-only && ./install.sh   # same flags as the first install
~/git/herdr-app/ushineko/install-build                      # then quit and reopen Herdr
cd ~/git/herdr-webtab && git pull --ff-only && node install.mjs --no-guard   # if the web tab is installed
```

- The web tab's installer keeps a running browser: to pick up engine changes, stop it
  first with `node ~/.config/herdr-app/mods/webtab/node/webtabd.mjs --stop`.

- If other agents commit in the same checkout, check `git status -sb` for "ahead"
  before pulling, and never rebase their work.
- When an install updates `dock-follow` and prints `a reload stranded script tasks`,
  its old inbox loops keep handling agent requests until the app restarts (#68).
  Restart Herdr after such an install.
- Replacing or moving a mod's folder closes its open copies (viewer tabs, dock
  blocks); reopen them.

## Rollback

| What | How |
|---|---|
| A mod change | `git checkout <good commit> && ./install.sh`; the changed mods reload |
| The fork | `install-build <older version>`, or the release installer for upstream Herdr; quit and reopen |
| Layout or keys | Copy them again from `config/herdr-app/` with Herdr quit |
| The web tab | `node ~/git/herdr-webtab/uninstall.mjs` (add `--purge` to drop its browser profile) |

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| A change doesn't show | The mod folder is a symlink in the first home, or you edited the installed copy. Edit the repo and run `./install.sh` |
| `herdr-open: No such file or directory` | The `~/.local/bin` link points at a deleted copy. Run `./install.sh` from `~/git/herdr-mods` |
| A viewer tab says `unknown machine "<name>"` | Opened before #67, or by a window still running old `dock-follow` (#68). Restart that window, close the tab and open it again |
| Window looks like plain Herdr | The `terminals-dock` layout isn't installed or selected (step 5) |
| Nested tabs flash when switching | The released app: the tabs are emulated. Install the fork (step 1) |
| Text sent to a pane lands in another program | A multiplexer started from the shell inside the pane (step 6, guard) |
| A remote machine shows `needs_login` | `hc machine login <name>` in a terminal; on a Mac core, see step 7 |
| A dock shell tab vanished | Ending a terminal shown in a layout block deletes that block from the layout |
| A layout block stays empty | Its terminal didn't exist yet when the block was drawn: hide and show it (`layout.hide` / `layout.show`) |
