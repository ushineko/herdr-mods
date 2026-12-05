# 013 — The Herdr app on Windows (win-vm)

**Issue**: #44

## Status: COMPLETE

## Executive Summary

Windows is a compatibility target for these mods, but until now the Herdr app had
never run there. This spec brings the app on win-vm to parity with linux-desktop and
mac-laptop one step at a time: the app itself, our mods, the configuration, the
other machines, and the tools the mods call. Each step records what Windows needed
that macOS and Linux did not.

## Context

- **win-vm:** a Windows 11 guest on linux-desktop (build 26200; Intel UHD 770
  vGPU by SR-IOV; 32 GB). The operator watches it with Looking Glass or RDP. Commands
  reach it over SSH from linux-desktop (`ssh win-vm`, user `user`, an
  administrator).
- **Herdr app 0.1.18**, Windows build, installed per user with its own
  `install.ps1` (2026-11-26) into `%LOCALAPPDATA%\Programs\herdr-app`. The app home
  is `C:\Users\user\.config\herdr-app`, as on the other systems. herdr-core 0.1.22
  was already there (`hc machine add win-vm --install` from linux-desktop).
- **Found on day one: an elevated core locks the app out.** OpenSSH on Windows
  gives an administrator's session the elevated (high integrity) token. A core
  started by an SSH connection (linux-desktop's `herdr-core connect`) made its pipe
  at high integrity, and the desktop app (medium) got "permission denied (os error
  5)" opening it. A core started in the desktop session is reachable from both
  sides. The fix: the task "herdr-core at logon" runs `herdr-core server start`
  hidden (`conhost --headless`) at sign-in, interactive and not elevated.
- **Found after the spec closed (#49):** that task loses when another machine
  connects before the sign-in (a crash restart, 2026-11-26: linux-desktop 22 s after
  boot, the sign-in 6 s later): `server start` saw the SSH-started core and did
  nothing. Now two tasks, installed by `tools/windows/install-logon-tasks.ps1`:
  "herdr-core take back" (at sign-in, elevated) stops a core in session 0, then
  runs "herdr-core at logon" (on demand, not elevated), which starts the core in
  the desktop session. Log: `%LOCALAPPDATA%\herdr-mods\herdr-core-take-back.log`.
- **Machines:** `C:\Users\user\.ssh\config` has `linux-desktop` and
  `mac-laptop` over Tailscale with the operator's SSH key (backup `config.bak-herdr`).
  The Windows core has `linux-desktop-default`, `linux-desktop-work` (`--session
  work`) and `mac-laptop`, named as on the Mac.
- **Git Bash** (Git for Windows) has bash, coreutils and node, but no `rsync`, and
  `python3` is the Microsoft Store stub. `install.sh` used both.
- **The checkout:** `~\git\herdr-mods` on Windows. Git for Windows defaults to
  `core.autocrlf=true`, which checked files out with CRLF and broke `install.sh`
  under bash; `.gitattributes` now fixes LF for the repository (CSV samples
  excepted). Windows' OpenSSH reaches GitHub with the agent's key, but run from a
  non-interactive SSH session it hangs once git talks over its stdin; the first
  clone came from a bundle made on linux-desktop, with `origin` set to GitHub.
- **Mod checks need the desktop:** `herdr-app check` opens a window, so over SSH it
  runs through a one-off scheduled task in the desktop session (interactive).

## Requirements

- R1 **App.** The app installed with its own installer opens a window on
  win-vm; `herdr-app status` answers with no errors; `herdr-app shot` works.
- R2 **Core in the desktop session.** At sign-in a core starts in the desktop
  session, not elevated, so the app can use it whatever connects first.
- R3 **Machines.** The Windows app reaches linux-desktop (default and work cores) and
  the Mac, named as on the Mac.
- R4 **Installer.** `install.sh` runs under Git Bash on Windows as on macOS and
  Linux: it needs bash, coreutils and node (no rsync, no python3), copies only
  changed files, removes files a mod no longer has, and reports what changed. Its
  agent commands and skills part is skipped on Windows (`--no-agent`) until those
  have a Windows form.
- R5 **Mods load.** Every mod in this repository installed on Windows passes
  `herdr-app check`; `herdr-app status` shows no errors.
- R6 **Config.** keys.json, settings.json and the terminals-dock layout as on the
  other machines (Windows keys where the shortcuts differ), snapshotted in dotfiles
  for win-vm.
- R7 **Mods work.** The window shows the spaces bar, tab bar, nested tabs, the dock
  (nav, git, viewer) and a chat; the Windows rows of the per-platform tables
  (`cria-file-preview/programs.js`, `lib/edit-open.js`, `lib/external*.js`,
  `ushi-naruse/platform.js`) do what they say. Each tool a mod calls that is
  missing on Windows is listed with its install decision.

## Acceptance Criteria

- [x] R1: the app's window opens; `status` answers with no errors; a screenshot read
  back. (2026-11-26, after the core fix below.)
- [x] R2: the task "herdr-core at logon" exists (interactive, limited); a run leaves
  a running core alone. A real sign-in is still to be seen.
- [x] R2 at sign-in: rebooted 2026-11-26 14:37:17; at the sign-in the task ran
  (14:37:31, result 0) and started the core in the desktop session (session 1);
  linux-desktop's SSH connection came 7 s later and attached to it (no second core);
  the app opened in session 1 with no errors, its three machines connected.
  Claude Code sessions on Windows aren't resumed after a reboot (no session-tagging
  hook there): #47.
- [x] R3: `hc machine ls` on Windows: `linux-desktop-default`, `linux-desktop-work`
  (session work), `mac-laptop`, all connected.
- [x] R4: `install.sh` without rsync and python3 (2d59c9b): the real homes
  unchanged and a second run installing nothing on macOS, Linux and Windows; a fresh
  home gets all 13 mods; a changed file reinstalls only that mod (macOS). Windows:
  first install 25 s under Git Bash.
- [x] R5: `herdr-app check` passes for every mod on Windows, run in the desktop
  session (in an SSH session it fails: "cannot open windows while headless");
  `herdr-app status` shows no errors.
- [x] R6: on Windows: linux-desktop's keys.json (Ctrl-based; the Mac's are Cmd-based)
  and terminals-dock layout (own title bar and window buttons); settings.json was
  already the same. Dotfiles: `setup/win-vm/herdr-app/` with backup.sh and
  restore.sh for Git Bash. The layout shows the spaces bar with the three remote
  machines, the tab bar, nested tabs and the bottom dock (nav, git, hayami).
  programs.json is not carried over (it names the Linux `claude-max` wrapper).
- [x] R7: each mod looked at in the Windows window (operator, 2026-11-26, in daily
  use: the spaces bar, tab bar, nested tabs, the dock's nav, git and hayami, the
  viewer, an editor tab, and the chat, spec 014). Tools: mermaid-cli from npm
  (dotfiles `windows/install.ps1 -Components mermaid-cli`); the rest, per system,
  in the README's Requirements (Windows needs nothing more for PDFs, the clipboard
  or the chat's helpers). `herdr-open`/`herdr-nav` (bash) aren't installed on
  Windows (`install.sh --no-agent`): a Windows form only if wanted.

## Test approach

Unit tests stay as they are (`tools/test-windows.sh` already runs them on
win-vm). The installer is checked by running it twice on each system and
comparing what it reports. Everything else is checked in the real window: a
screenshot read back over SSH (`herdr-app shot`, downscaled with
System.Drawing) and the operator's look through Looking Glass or RDP.

## Threat model delta

The logon task runs the user's own herdr-core, not elevated. The SSH config entries
use the existing key from the agent; no key or credential is added to this
repository. The Windows core reaches the other machines only over Tailscale.
