# 035 — ushi-naruse: model and effort picks that stick

**Issue**: #72

## Status: INCOMPLETE

## Context

The chat's model menu (ushi-naruse, the button right of the context gauge, and the
/model and /effort menus) changes the running agent's model and effort. The
operator found that picks don't stick or look reset.

Tested 2026-12-06 on the Mac against a throwaway Claude Code 2.1.326 session (no
chat tab):

- Claude itself keeps `/model` and `/effort` for the whole session. Each reply's
  log record carries both: `message.model` and a top-level `"effort"` (also
  `"perTurnEffort"`). Putting `~/.claude/settings.json` back afterwards, as
  `switchModel` does (`models.js`), doesn't undo either one.
- Both commands also save themselves as the default for new sessions: `model`, and
  `modelSettings.<model>.effortLevel`, in `~/.claude/settings.json`. Each logs its
  result as a local command (`<command-name>/effort</command-name>`, then
  `<local-command-stdout>Set effort level to high (saved as your default for new
  sessions): …`, and `Set model to Sonnet 5.5 and saved as your default …` for
  `/model`).
- **A command right after `/model` is dropped.** `/effort` sent 1.2 s after
  `/model` (as `switchModel` does) was pasted and submitted but never ran; `hc
  send` answered `"started": false`. Seen three times; it ran once it arrived
  about 2 s after `/model`. So picking a model and effort keeps the old effort.
- **The menu forgets the pick.** `current()` (`main.js`) takes the effort from
  `this.chosen`, the pick held in memory, because the parser assumes Claude
  doesn't log it (`parse.js`, the `Transcript` constructor). `chosen` is lost
  when the chat switches terminal (`setTerm`), when the mod reloads (each install
  of ushi-naruse) and when the chat is reopened; the menu then shows the settings
  default (here "medium") while the session runs the pick.
- The menu's model list is `CLAUDE_MODELS` in `models.js`, hardcoded and partly
  out of date (`claude-fable-5-1`). The / menu's Model submenu already uses
  Claude's own list (`this.models`, from `commands.js`, with ids, names and
  supported effort levels).
- Not a fault now, same symptom: an app that carries an agent terminal's
  `HC_TERMINAL_ID` gets its sends wrapped in `<hc from="…">`, and Claude reads
  `/effort high` as a message and answers "Effort is set to high". The fork clears
  these variables at start (memory of 2026-11-28); nothing to do here.

Codex switches with one command (`/model <m> --reasoning=<e>`) and logs its
model and effort in `turn_context` already; it isn't affected.

## Requirements

- **R1. The log is the truth.** The Claude transcript (`parse.js`) reads the
  model and effort of each assistant record (`message.model`, `effort`), and the
  results of `/model` and `/effort` from their local-command output ("Set model
  to <name>", "Set effort level to <level>"), so a switch shows before the next
  reply. A model named by its display name is mapped to its id through the
  model list (R4).
- **R2. What the menu shows.** `current()` shows, in order: the pick while it is
  being switched; else what the log says (R1); else the settings default. The
  in-memory pick no longer outlives the switch, so a reload, a reopened chat or a
  terminal switch shows the same model and effort as before. An older Claude
  whose log has no `effort` keeps today's behaviour (the pick held in memory).
- **R3. Each command is confirmed.** `switchModel` sends `/model` (when the model
  changes), waits until the log shows its "Set model to" line, then sends
  `/effort` and waits for its "Set effort level to" line. An unconfirmed command
  is sent again, up to three tries about 1 s apart; after that the chat shows an
  error naming the command, and the menu shows what the log says. The fixed
  1.2 s waits go. `~/.claude/settings.json` is still put back afterwards, once
  both commands are confirmed or have failed.
- **R4. Claude's own model list.** The model menu and the New chat form list the
  models Claude reports (`this.models`: id, name, supported efforts) when the
  chat has them; `CLAUDE_MODELS` stays only as the fallback before that list
  loads, and is brought up to date.
- **R5.** Codex's switch is unchanged; Windows agents (PowerShell paths in
  `models.js`) keep working.

## Acceptance criteria

- [ ] AC1 Unit (`tests/chat-transcript.test.js`): a Claude log whose assistant
  records carry `effort` gives the transcript that model and effort; a later
  `/effort` local-command result changes the effort before any reply; a "Set
  model to <display name>" result gives the model's id; a log without `effort`
  leaves it null.
- [ ] AC2 Unit: the confirmation check (a pure helper) tells a confirmed command
  from one still pending, for `/model` and `/effort`, from parsed entries.
- [ ] AC3 Real window, a throwaway Claude in a chat tab (as in the probe
  memory): pick Sonnet and low together; the next reply's log record says
  `claude-sonnet-5-5` and `low`, and the menu shows "Sonnet 5.5 · low".
- [ ] AC4 Real window: after AC3, reload the mod (reinstall it) and reopen the
  chat; the menu still shows "Sonnet 5.5 · low".
- [ ] AC5 Real window: an effort-only pick, and a model change typed in the
  terminal itself, both show in the menu.
- [ ] AC6 `~/.claude/settings.json` is the same before and after AC3–AC5 (its
  `model` and `modelSettings` untouched).
- [ ] AC7 A Codex chat still switches model and effort (the menu and the next
  turn's `turn_context`).
- [ ] AC8 `npm test` (Mac), `./run-tests.sh` (linux-desktop),
  `tools/test-windows.sh` (win-vm); `herdr-app check` on ushi-naruse; `herdr-app
  status` clean.

## E2E

- The model button's label after each pick, after a reload, after reopening.
- The chat's error line when a command can't be confirmed (simulate by sending
  while the agent is busy, or leave untested and say so).

## Out of scope

- Not saving picks as Claude's defaults any other way (the settings file is
  still put back).
- The `HC_TERMINAL_ID` wrapping (handled by the fork at start).
