# herdr-mods Project Guidelines

Follows the Ralph Wiggum methodology (see `~/.claude/CLAUDE.md`) with the extensions
below.

---

## Project Overview

- **Type**: JavaScript mods for the Herdr desktop app (`herdr-app`), plus a bash installer
- **Purpose**: The personal panels of the Herdr app on linux-desktop and mac-laptop:
  the nested tabs, the dock, the spaces bar, the terminal menu, and native
  replacements for the dock's yazi and lazygit (`viewer`, `nav`, `git`), and the
  agent CLIs and skills that drive them (`herdr-open`, `herdr-nav`).
- **Repository**: `github.com/ushineko/herdr-mods`, **public**. Tracked files use
  placeholder machine names (`linux-desktop`, `linux-desktop-default` /
  `-work`, `mac-laptop`, `win-vm`, `win-pc`) and never the operator's real host
  names, user names, home paths, SSH key names or addresses; it must not hold
  credentials of any kind. The real names and this operator's environment are in
  `.claude/CLAUDE.local.md` (gitignored; copy it into each checkout by hand):
  @CLAUDE.local.md
  A PreToolUse hook (`tools/claude-hooks/scrub-check.sh`, registered in
  `.claude/settings.json`) enforces this: it denies writing a real name into a
  tracked file, a commit or GitHub text (`gh issue`/`pr`/`release`/`api`). Its
  patterns are in `.claude/scrub-patterns`, gitignored, copied by hand like
  `CLAUDE.local.md`; without that file the hook does nothing. When it denies,
  write the placeholder; don't work around it.
- **Runtime**: Herdr's gpui-kit shell (QuickJS). No DOM, HTML, CSS, Node APIs or
  `setTimeout`. The API is the app's own files, rewritten on every app start:
  `~/.config/herdr-app/AGENTS.md`, `herdr.d.ts`, `gpui-kit.d.ts`. Read them
  before writing a mod; they win over memory.
- **Sibling projects**: the operator's private setup notes and dotfiles (paths in
  `.claude/CLAUDE.local.md`); `config/herdr-app/` here holds scrubbed copies of
  their layout and keys. hayami (`github.com/ushineko/hayami`) is the reference
  for conventions.
- **hayami-js is ours.** The client of hayami's service (hayami spec 113,
  `hayami-tui serve`) is `lib/hayami.js` here, drawn by `mods/hayami-usage`
  (spec 010); herdr-mods owns it, not hayami. hayami owns the service and its
  contract (`api/openapi.yaml`, prose `docs/api.md`, in that repository), which
  the client follows: read them before changing what the client asks or parses.
  How a reading is drawn follows hayami's own panel (`internal/view` there).

- **The app fork.** Both machines run the operator's fork of the desktop app,
  `ushineko/herdr-app` (cloned at `~/git/herdr-app`,
  branch `ushineko/nested-tabs`, versions `<upstream>-ushineko.N`), for native
  nested tabs (its spec `ushineko/specs/001-native-nested-tabs.md`; here, spec
  023). Its own `ushineko/` folder holds its specs and `install-build`; CI
  (`.github/workflows/ushineko-builds.yml`) builds every push and every
  `fork-v*` tag. Fork commits follow upstream's conventions, not these.
  **Mods must keep working on the released app too**: nested-tabs and
  ushi-naruse check `panes()` for the `stack` key (`lib/native-stack.js`);
  test both paths (the released app in the fork's `scripts/sandbox` with
  `HERDR_APP_BIN=<released binary>`, the fork in the sandbox as built).

---

## Cross-platform (non-negotiable)

Every mod, script and vendored piece must work on macOS and Linux (mac-laptop
and linux-desktop), and on **Windows**, which is a compatibility target (the
Herdr app has not been tried there yet; it will be). Per-platform programs
go in a table chosen by `window().platform` (or the file's machine's platform
for remote files), as `cria-file-preview/programs.js` does. A
platform-specific tool (`sips`, `open`, `pbcopy`, `xdg-open`, `osascript`) is
only ever one entry in such a table, never the only path. A change that cannot
be tested on a platform says so in its commit and spec.

---

## Selected Policies

Load the following policy modules from `~/.claude/policies/`:

- `languages/bash.md`
- `git/simple.md`
- `release-safety/minimal.md`
- `testing/philosophy.md`
- `communication/standards.md`

There is no JavaScript policy module; follow the style of the shipped mods
(`~/.config/herdr-app/mods/files`, `changes`): chained builders, `theme()`
colours, no module-level side effects.

---

## Ralph Settings

```yaml
validation: milestones-only
```

A milestone is a spec reaching COMPLETE.

---

## Issue Tracking

GitHub Issues on this repository is the tracker, as in hayami.

- Anything that gets a spec gets an issue; the issue comes first.
- Specs are `specs/NNN-short-description.md` with an `**Issue**: #NN` line under
  the title. Spec numbers are this repository's; issue numbers are GitHub's.
- The issue body links the spec path once it exists.
- Commits go to `main` (git/simple); the commit that completes a spec says
  `Closes #NN`.
- Labels: `bug`, `enhancement`, `chore`, `documentation`.

---

## Layout and install

```
mods/<name>/     one folder per mod (main.js, mod.json, assets)
lib/             pure helpers shared by mods (no "herdr"/"gpui-kit" imports)
tests/           node --test unit tests for lib/
bin/             herdr-open, herdr-nav (agent CLIs; spec 005)
skills/          Claude Code skills for those CLIs
config/          example per-machine config (external.json)
tools/           gallery.sh (screenshots), test-windows.sh, windows/ (sign-in tasks)
specs/           specs
install.sh       copies mods (and lib/) into an app home
```

- **Never symlink a mod into an app home**: Herdr does not hot-reload a mod
  reached through a symlink. `install.sh` copies, comparing by content, so only
  changed mods reload. The work home on linux-desktop gets symlinks to the
  default home's mod folders (`--link`); a change installed into the default
  home reaches the work window too, without a restart (seen 2026-11-25).
- **Replacing a mod's folder closes its open copies** (tabs, dock blocks).
- A mod imports only its own files (`./x.js`). Shared code lives in `lib/` and
  `install.sh` copies it into each mod that lists it in `mod.json`'s `"lib"`
  array (see spec 001).
- After every install: `herdr-app check ~/.config/herdr-app/mods/<name>` must
  pass, and `herdr-app status` must show no errors.

---

## Testing

- **Unit**: pure helpers in `lib/` (parsing `git status`/`git worktree list`,
  path and breadcrumb logic, language detection, key maps) are tested with
  `node --test tests/*.test.js`. They take plain data and return plain data.
- **Platforms**: `npm test` on the Mac, `./run-tests.sh` on linux-desktop, and
  `tools/test-windows.sh` for Windows, before a spec is marked COMPLETE.
- **Load**: `herdr-app check` on every mod.
- **Real window**: anything visual is checked in the running app with
  `herdr-app shot` and read back; a spec's E2E section lists what to look at.
  Both machines when the change touches remote machines.
- No mocking of the herdr host API; code that needs it is checked in the real
  window instead.

---

## Environment

- **Windows test host** (`win-vm`): a Windows 11 VM on linux-desktop, reached
  over SSH from there (host and access in `.claude/CLAUDE.local.md`). It has
  node, git, PowerShell 5.1 and pwsh, the herdr TUI and `hc`, and the Herdr app
  (spec 013), with herdr-mods installed from Git Bash (`./install.sh --no-agent`)
  and the sign-in tasks from `tools/windows/install-logon-tasks.ps1`.
  `tools/test-windows.sh` runs the unit tests there (`HERDR_WIN_HOST` names the
  ssh host; default `win-vm`). Over SSH: `herdr-app check` needs the desktop session (run it through a one-off
  scheduled task, interactive); `git` over Windows' OpenSSH hangs from a
  non-interactive session (copy files over instead); PowerShell 5.1 strips double
  quotes from native arguments (send scripts as `-EncodedCommand`).

- mac-laptop (macOS): app home `~/.config/herdr-app`, one window.
- linux-desktop (Linux): app homes `~/.config/herdr-app` (default) and
  `~/.config/herdr-app-work` (work, mods symlinked to default's).
- Install on linux-desktop: `./install.sh --home ~/.config/herdr-app --link ~/.config/herdr-app-work`.
- Lint: `shellcheck install.sh`.

---

## Git

- No `Co-Authored-By` trailers and no AI attribution in commits, issues or PRs.
- Never commit settings, layouts or state from an app home; those are
  dotfiles' job.
