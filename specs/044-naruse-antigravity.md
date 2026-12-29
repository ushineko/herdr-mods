# 044 — naruse with Antigravity (agy)

**Issue**: #82

## Status: COMPLETE

## Executive Summary

The ushi-naruse chat now draws Antigravity (`agy`) sessions, beside Claude Code's and
Codex's. Start the review at `lib/antigravity.js` (what is specific to agy), then `liveAgy`
in `stream.js` and `agyOpen` in `prompt.js`, which depend on the wording of agy's screen.

## Context

The ushi-naruse chat draws Claude Code and Codex. The Herdr app already knows a third
agent, Antigravity (`programs.json` key `antigravity`, program `agy`), and reports its
status (`report.app` `antigravity`: idle, working, blocked with kind `permission` or
`question`, done). Its terminals can't be opened as a chat.

A probe session on 2026-12-28 (linux-desktop, agy 1.6.0; no other machine has agy)
found:

- **Log.** `~/.gemini/antigravity-cli/brain/<id>/.system_generated/logs/` holds
  `transcript.jsonl` (documented; tool arguments are JSON-encoded twice and shortened)
  and `transcript_full.jsonl` (undocumented; arguments as they are). One line per
  finished step: `USER_INPUT`; `PLANNER_RESPONSE` with `thinking`, `content`,
  `tool_calls`, `model` and token counts; `GENERIC`, one result per call, in the order
  of the calls, with no call id. A call is logged before it asks for approval.
- **Finding it.** The process holds `presence/<id>.lock` open for its current
  conversation only. After `/clear` it holds the new one's. The log is created at the
  first message.
- **User text** is inside `<USER_REQUEST>`, followed by metadata blocks for the model.
- **Failures.** A refused call has `status: "ERROR"` and `error`; a failed command has
  `status: "DONE"` and a non-zero `exit_code`. An interrupted reply is `CANCELED`.
- **Edits** log `Target` and `Replacement`, and no diff.
- **Screen.** The message box is `>` between two rules. Tool rows are `● `/`○ ` lines;
  replies are indented two columns with no mark; a status line starts with a braille
  spinner. A question is under a rule, its choices `> 1. …`.
- **Number keys** did not pick a choice in the one attempt made; arrows and Enter did.
- **Modes**: shift+tab cycles default, accept-edits, auto, plan; the footer's right end
  names the mode (nothing for default).
- **Model**: `/model <id>` with an id from `agy models` (the id includes the effort)
  switches at once and saves itself as the default in `settings.json`.
- **Queue**: a message sent while it works is held until the turn ends; `alt+m` sends
  it now, `up` takes it back. The log doesn't record the queue.
- **Usage**: `agy usage --json` gives each model group's weekly and 5-hour limits.

Found while testing:

- **Choices**: space ticks a pick-any choice and Enter submits. Enter on `Write-in...`
  opens a field; the text and Enter answer.
- **Narrow terminals** wrap a choice to column 0.
- **Plans**: in plan mode agy asks for approval as an ordinary message. Herdr reports
  `blocked`, but the message box is open and there is nothing to pick from.
- **Links to files** are drawn as paths, not as their words.
- **Queued messages** are sent together, as one message.
- **`hc send`** returns seconds late for a command that starts no turn (`/model`,
  `/clear`), so the chat acts while it is being sent.
- A running agy keeps its model when the saved default is put back.

## Requirements

- **R1 — agy is a chat agent.** Its terminals are recognised as `antigravity` wherever
  Claude Code's and Codex's are (open as chat, New chat menus, close and keep rules).
  Not offered on Windows, where it has not been tried.
- **R2 — The chat follows the terminal's conversation**, found from the lock file the
  process holds open (`/proc`, else `lsof`). Before the first message, and after a
  `/clear` or `/new` sent from the chat, the chat is empty.
- **R3 — Transcript.** Messages (without agy's metadata, with `<hc>` senders), thinking,
  replies, and one row per tool call with its result paired in order. A failed call is an
  error; a refused one is declined, as Claude Code's are. An edit row shows its change from `Target` and `Replacement`.
  Result preambles (`Created At`, `Completed At`, exit line) are stripped.
- **R4 — Questions** (folder trust, approvals, `ask_question` forms with several
  questions and pick-any choices) are shown with only their own text and answered from
  the chat with arrow keys.
- **R5 — Live view.** The reply being written and the running command are read off the
  screen until the log has them.
- **R6 — Mode and model.** The chat shows and switches both. A model switched from the
  chat does not change agy's saved default.
- **R7 — Queued messages** say they wait for the turn to end, with Send now (`alt+m`).
- **R8 — Commands and usage.** The `/` menu lists agy's commands; usage is drawn from
  `agy usage --json`. Commands with a picker open in the terminal.
- **R9 — Claude Code and Codex are unchanged.** Existing tests pass unmodified.

Not in this spec: side questions (agy has no read-only fork to ask), the in-chat
resume, MCP, skills, hooks and settings panels (they open in the terminal), subagent
progress, and Windows.

## Acceptance criteria

- [x] AC1 — From the probe's log: the user messages without metadata, replies, thinking
  and tool rows in order, each result on its own call, including parallel calls (R3).
  *Met*: `parse.js` `antigravity()`; four tests on the recorded log.
- [x] AC2 — The `exit_code` 1 command is an error and the refused call is declined; the edit
  row has its change (R3).
  *Met*: `toolPatch`, `declined`; the refused call is `stopped: "declined"`, as Claude Code's are.
- [x] AC3 — `parsePrompt` on the captured trust, command approval and both question
  screens gives the question, choices, selection and ticks, and nothing above (R4).
  *Met*: `parsePrompt(…, "antigravity")`; also a narrow terminal's wrapped choices and an open write-in.
- [x] AC4 — `live` on captured screens gives the running command, the reply's text, and
  nothing for the spinner and tip lines (R5).
  *Met*: `liveAgy` in `stream.js`; also the last turn's reply still on screen.
- [x] AC5 — The locate script, run against a real process holding a lock file open,
  prints that conversation's log, and nothing when the log doesn't exist yet (R2).
  *Met*: a real process holding the lock, in a temp folder.
- [x] AC6 — Mode, model list and usage parse from captured output (R6, R8).
  *Met*: `agyFooter`, `parseModels`, `savedModel`, `parseUsage`; the restore script on a real file.
- [x] AC7 — `./run-tests.sh`, `npm test` on mac-laptop and `tools/test-windows.sh` pass,
  with no existing test changed (R9).
  *Met*: see the validation report; no existing test file is changed.
- [x] AC8 — `herdr-app check` passes for each changed mod; `herdr-app status` shows no
  errors.
  *Met*: in the sandbox home, for the four mods that use the changed files.
- [x] AC9 — Real window, linux-desktop, against a live agy: the E2E plan below passes.
  *Met*: steps 1 to 8, in a sandbox window (see E2E results).

## Risks & Assumptions

- `transcript_full.jsonl` is undocumented. If it is missing, the chat reads
  `transcript.jsonl` and decodes its arguments.
- agy updates often; its screen's wording is what R4 and R5 depend on. The log is not
  affected by it.
- Restoring the saved model rewrites one key of agy's `settings.json`. agy may write the
  file at the same moment; only the `model` key is changed, on a fresh read.
- Once in four tries, agy saved its switched model again at a later message, after the
  chat had put the default back. It was not reproduced, and the cause is unknown.
- Whether macOS's `lsof` shows the lock is untested: no Mac here has agy.
- Fixtures come from a scratch folder; account, home path and machine names are removed.
- Rollback: revert the commit and run `install.sh`; nothing is stored in a new format.

## E2E Test Plan

linux-desktop, default window, agy in a scratch folder:

1. New Antigravity chat from the + menu; trust the folder from the chat (R1, R4).
2. A turn that reads, edits and runs a command, approved from the chat; compare its rows
   with the terminal's (R3, R4, R5).
3. Refuse a command; answer a two-question form with a pick-any (R3, R4).
4. Send while it works, then Send now (R7).
5. Change mode and model; `settings.json` keeps its default model (R6).
6. `/clear`, then a message: the chat follows the new conversation (R2).
7. Open an agy started in a terminal as a chat; usage shows (R1, R8).
8. A Claude Code chat and a Codex chat still work (R9).

### Results (2026-12-28, linux-desktop, agy 1.6.0)

Run in a throwaway window of the installed app (its own core, home and display; steps 1
and 8 with the operator's layout) instead of the default window, to leave open chats
alone. All steps passed. Codex (step 8) was opened but sent no message: its account was at
its limit. Faults found and fixed on the way: a doubled reply (file links), choices lost
in a narrow terminal, a write-in not submitted, a model switch refused after a finished
turn, the old conversation left up after `/clear`, and the last reply shown again under a
new message.

### Prod visibility

Not applicable: a desktop mod with no deployed service.
