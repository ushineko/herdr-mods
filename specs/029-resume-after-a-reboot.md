# 029 — Resume after a reboot: Claude sessions and remote machines

**Issue**: #62

## Status: INCOMPLETE

## Context

njv-cachyos rebooted on 2026-12-01 at 15:41. Afterwards:

- **Claude sessions stayed at a shell.** `dock-follow` (`resumeAgents`) found the
  terminals labelled `claude.session` and typed `claude-max --resume <id>` into
  t2h and t39 at 15:41:53. Their zsh prompts were drawn at 15:41:54, so the text
  was lost. `claude.at` was stamped before the send, so neither was tried again.
  One of them was the partner tab of a chat (spec 027). The work core's t15 was
  not tried because the work window was not open: it is resumed when the window
  opens, which is the intended behaviour.
- **Remote machines needed a login.** Both cores were started at 15:41:20 by
  njv-mbp-m1's SSH connections (`herdr-core connect`, through `systemd-run` into
  `user@1000.service/app.slice`, not the desktop session). That was before the
  desktop session (15:41:23) and before the key agent loaded the key (15:41:29).
  The systemd user manager had no `SSH_AUTH_SOCK` then (it was only set in
  `~/.zshenv`), so the core's SSH had no agent: win11-kvm and gamerson-w11 went
  to `needs_login` and stayed there. `hc machine login` needs a terminal; run
  through `hc run` (a terminal on every platform) it reconnected gamerson-w11
  without a prompt.
- **The labels named the wrong conversation.** Typed again once the prompt was
  up, both resumes said `No conversation found`: t2h's label named `ea7cc842…`,
  a session with no transcript, while its conversation was `a505ba00…` (written
  until 15:39:28). The chat (ushi-naruse) runs `claude -p --resume <id>
  --fork-session --no-session-persistence` helpers from the app, in the chat's
  folder and without `HC_TERMINAL_ID`. Their SessionStart hook took spec 028's
  lookup, which found the chat's Claude terminal by folder, and labelled it with
  the throwaway fork. Hooks of `claude -p` see `CLAUDE_CODE_ENTRYPOINT=sdk-cli`
  (interactive: `cli`).
- **njv-mbp-m1 cannot resume at all**: the `herdr-app-claude-tag` hook is not
  installed there, its `date +%s%3N` does not work with BSD date, and
  `resumeCommand` would type `claude-max`, a wrapper the Mac does not have.

## Requirements

- R1 **Wait for the shell.** Before typing the resume, `dock-follow` reads the
  terminal's labels again (`hc get`; `terminals()` can lag a label just set) and
  waits (up to 30 s) until the restored terminal's screen shows anything (its
  prompt), then 1 s more.
- R2 **Confirm.** After the send, it waits (up to 20 s) for the terminal to run
  Claude Code, which must still run 5 s later (a conversation that is gone
  exits at once). It sends again (at most 3 sends in all) only when the command never
  reached the screen; a command that reached the screen and did not start Claude
  (an error, a conversation that no longer exists) is not typed again.
- R3 **Stamp on success.** `claude.at` is set only once Claude Code runs. Failures
  are named in a warning notice; the palette's "Resume Claude conversations lost
  to a restart" tries them again.
- R4 **Command per platform.** `resumeCommand` types `claude-work` / `claude-max`
  when the terminal's `claude.profile` label names one; with no profile, the app
  home's wrapper on Linux only; plain `claude` on macOS and Windows.
- R5 **Machines.** After a core restart (and from the palette command),
  `dock-follow` logs in again every machine in `needs_login`: `hc machine login
  <name>` run in a hidden terminal (`hc run --bg --no-parent --rm`), killed after
  60 s if it is still waiting (a password). At most two tries per machine per core
  start, over 3 minutes; a machine still in `needs_login` after that is named in a
  warning notice with the command to run.
- R6 **Mac hook** (dotfiles): `herdr-app-claude-tag.sh` installed and registered
  on njv-mbp-m1, with a millisecond timestamp that works with BSD and GNU date.
- R8 **Programs' sessions are not labelled** (dotfiles): both hooks (`.sh`,
  `.ps1`) do nothing when `CLAUDE_CODE_ENTRYPOINT` starts with `sdk` (`claude -p`,
  the Agent SDK).
- R7 **Agent socket** (dotfiles, njv-cachyos): `SSH_AUTH_SOCK` set in
  `~/.config/environment.d/`, so every user service, the core included, has the
  agent from boot.

Windows: R1–R5 are platform-neutral (`hc` only); the Windows hook is unchanged.

## Acceptance criteria

- [x] AC1 Unit tests: `resumeCommand` per platform and profile (R4); the pure
      helpers `shellReady`, `commandShown`, `runsClaude`, `needsLogin`.
      (`tests/resume.test.js`.)
- [x] AC2 `npm test` (Mac), `./run-tests.sh` (njv-cachyos), `tools/test-windows.sh`;
      `herdr-app check` for dock-follow on every machine. (Mac 416 pass, Linux
      416 pass, Windows 402 pass and 1 fail: hayami-ws's integration test, the
      hayami service not answering on win11-kvm. `check` passes on the Mac,
      njv-cachyos and win11-kvm, there in the desktop session through a one-off
      scheduled task.)
- [x] AC3 Resume (njv-cachyos): a labelled terminal at a shell, palette resume →
      Claude Code runs there and `claude.at` is updated; a terminal whose label
      names a conversation that does not exist is not typed into twice and is
      named in the warning. (njv-cachyos, the real t2h and t39: typed once after
      the prompt, not again after `No conversation found`; relabelled with their
      conversations, both run Claude with their context and `claude.at` was
      stamped. Found and fixed on the way: a stale label typed, a resume that
      exited at once counted.)
- [ ] AC4 Machines: a machine in `needs_login` with working keys is connected
      again by the palette command, and no hidden terminal is left behind.
      (The mechanism by hand: `hc machine login` refuses without a terminal;
      through `hc run --bg --no-parent` it reconnected gamerson-w11, exit 0. The
      mod's path not yet run with a machine in `needs_login`: the next reboot.)
- [x] AC5 Mac: a new Claude session in an app terminal gets `claude.session`,
      `claude.profile`, and a numeric `claude.at`. (A probe `claude` in a Mac app
      terminal got `claude.session` and `claude.at=…000`; an empty profile is no
      label. The hook with `CLAUDE_CODE_ENTRYPOINT=sdk-cli` left the labels alone,
      on the Mac and, for the `.ps1`, on win11-kvm.)
- [ ] AC6 njv-cachyos: `systemctl --user show-environment` has `SSH_AUTH_SOCK`
      from `environment.d` (verified on the next reboot: core started with it).
      (The environment.d generator prints it; the boot itself not yet.)

## Progress

- 2026-12-01: dock-follow (R1–R5), hooks and environment.d (dotfiles 270a9a2,
  5aab49b). Installed on the Mac and njv-cachyos; the hook linked and registered
  on the Mac. The `.ps1` copied to `~/.claude/hooks/` on win11-kvm and
  gamerson-w11 (SHA-256 matches dotfiles 5aab49b). win11-kvm's checkout and app home brought to main (its working
  tree was behind: an install from it first put older ushi-naruse and nested-tabs
  there). Left: AC4's mod path and AC6, at the next reboot.

## E2E

- njv-cachyos default window: label a shell terminal with a real conversation id,
  run the palette command, `hc read` the terminal and `hc get` its labels.
- Not reproducible on demand: a real reboot. The next one is the full check.
