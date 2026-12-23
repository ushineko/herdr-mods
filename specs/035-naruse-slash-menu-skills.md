# 035 — ushi-naruse: skills in the / menu

**Issue**: #80

## Status: INCOMPLETE

## Context

The chat's `/` menu lists Claude Code's commands from a short-lived
`claude -p --input-format stream-json` asked to `initialize`
(`mods/ushi-naruse/sdk.js` `claudeInfo`, `commands.js` `claudeCommands`). Three
faults keep skills out of it.

1. **`claude` not found.** `sdk.js` runs `claude` (and `codex app-server`) by
   bare name, with the PATH of the process that runs mods. On linux-desktop that
   process is a systemd user unit (`herdr-core serve`) whose PATH comes from the
   session's login profile; with `~/.local/bin` set only in `~/.zshrc`, `claude`
   was not found. `claudeInfo()` returns null, `claudeCommands()` falls back to
   its built-in `CLAUDE` table (no skills), and `loadCmds` caches that list
   (`cmds2:<key>` in localStorage) because it is not empty. Typing the start of a
   user skill's name shows nothing. `/btw` side questions (`askSide`) fail the same
   way. The other mods already handle this for the agent menus:
   `lib/chat-entries.js` `AGENT_LOOKUP` asks the login shell, then the
   interactive one.
2. **Bundled skills classed as commands.** `kindOf()` counts an entry as a skill
   only when its description ends in a scope suffix, `(bundled)` among them.
   Claude Code 2.1.357 sends no suffix for bundled skills; they carry
   `builtin: true` and `menuDescription`. Every non-built-in entry carries
   `source` (`user`, `project`, `synced`, …) and `descriptionEnding`. So
   `code-review`, `simplify`, `dataviz`, `run`, `loop`, … are missing from the
   menu's Skills header and its All skills list (they still match a typed word).
3. **claude.ai-synced skills missing.** `initialize` under `-p` lists 1 of the 15
   synced skills (`anthropic-skills:deep-research`); the interactive terminal has
   all 15. No `commands_changed` arrives within 15 s. They are on disk:
   `~/.claude/skills/synced/<id>/manifest.json` (`skills[]`: `name`,
   `description`), one folder per skill. Typed into the terminal, every one runs.

## Decisions (operator approved, 2026-12-23)

- **D1. Find the agent as the other mods do.** When `claude` / `codex` is not
  found by name, resolve it with `agentLookup(platform)` (`lib/chat-entries.js`)
  on the agent's machine and run the path it gives. The lookup runs once per
  machine per app run, and again after a failure. The path is passed into the
  Python bridge as an argument; nothing is interpolated into the script. Windows
  keeps `Get-Command` (`AGENT_LOOKUP_PS` uses the same PATH, so it adds nothing
  there).
  *Changed from the issue's "usual install folders":* the repo's existing lookup
  covers PATH set in `.zshrc` and Homebrew's folder, and no folder list is
  duplicated.
- **D2. Don't cache the fallback.** When `claudeInfo()` returns null, the list is
  shown but not written to `cmds2:<key>`, and the next `loadCmds` for that key
  asks again (it is not marked as loaded).
- **D3. Classify by the fields Claude sends.** Order: MCP (as now); `source`
  (`synced` or `plugin`, or a name with `:` → plugin; `user`, `project`,
  `managed`, `local` → skill); `builtin: true` with `menuDescription` → skill
  (bundled); the scope-suffix regex as a fallback for older Claude Code; else
  harness. The menu shows `menuDescription` when present.
- **D4. Fill in synced skills from disk.** After `initialize`, read
  `~/.claude/skills/synced/*/manifest.json` on the agent's machine (sh on
  macOS/Linux, PowerShell on Windows; a missing folder is no error) and add each
  skill not already listed as `anthropic-skills:<name>`, kind plugin. Picking one
  types `/anthropic-skills:<name>` into the terminal, as for any other skill.
  The upstream `-p` gap is noted here, not worked around further.
- **D5. Pure parts in `lib/`.** `kindOf` (D3) and the manifest parse (D4) move to
  `lib/chat-commands.js` with unit tests; ushi-naruse lists it in `mod.json`'s
  `"lib"`.

## Out of scope

- Which Claude profile the probe uses. linux-desktop starts Claude through
  wrapper commands; the probe runs plain `claude`, so its account and settings
  may differ from the terminal's. Not changed here.
- Codex's command list (it does not use `initialize`).

## Acceptance criteria

- [ ] With the mods process's PATH lacking the folder `claude` is in, the `/`
      menu lists user skills (typing the start of a user skill's name
      shows it) — `sdk.js` resolves the agent per D1.
- [ ] `/btw` answers under the same PATH.
- [ ] Codex's `app-server` calls resolve `codex` the same way.
- [ ] A failed `initialize` is not cached (D2); the next open of the menu for that
      agent and folder asks again.
- [ ] Bundled skills (`code-review`, `simplify`, …) appear under Skills / All
      skills, with `menuDescription` as their text (D3).
- [ ] Synced skills from the manifest appear as `anthropic-skills:<name>` (D4);
      picking one types it into the terminal.
- [ ] Entries from an older Claude Code (scope suffix, no `source`) still classify
      as before.
- [ ] `lib/chat-commands.js` unit tests: classification for each `source`,
      `builtin` + `menuDescription`, suffix fallback, MCP; manifest parse
      (valid, missing fields, bad JSON, duplicates of listed names).
- [ ] `./run-tests.sh` (Linux), `npm test` (macOS), `tools/test-windows.sh`
      (Windows) pass.
- [ ] `herdr-app check ~/.config/herdr-app/mods/ushi-naruse` passes;
      `herdr-app status` shows no errors.

## E2E

- linux-desktop: in a chat over a Claude terminal, `/` shows Skills with user
  and bundled skills; `/anthropic-skills:p` shows the synced `pdf`; `/btw`
  answers. Repeat with `herdr-core serve` started with a PATH lacking the
  agent's folder.
- mac-laptop: the same over a local terminal and over a remote linux-desktop
  terminal.
- win-vm: the menu lists skills; synced skills appear if the manifest exists
  there (else noted as untested).
