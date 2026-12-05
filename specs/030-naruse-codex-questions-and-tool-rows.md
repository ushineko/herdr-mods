# 030 — naruse with Codex: questions, tool rows, messages

**Issue**: #63

## Status: COMPLETE

## Context

The ushi-naruse chat on a Codex terminal (linux-desktop, Codex 0.172.0; the Mac has
no Codex) shows wrong text when Codex asks something, and less than the terminal
shows of what Codex did. A probe session on 2026-12-02 (`/tmp/naruse-codex-probe`,
`codex -a on-request -s read-only`) and an audit of every path from the log and
the screen into the chat found:

- **A question takes in the whole screen.** `parsePrompt` (`prompt.js`) reads the
  question from the options back to the last rule line. Claude Code draws a rule
  above its questions; Codex draws its block (title, `Environment:`, `Reason:`,
  `$ cmd`, options `› 1. …`, hint `Press enter to confirm or esc to cancel`)
  indented two columns directly under the transcript, whose cells start in
  column 0 (`• `, `› `, `✔ `, `╭│╰`). With no rule, the question runs to the top.
  Also: a Codex option that wraps is read as a description (the numbered branch);
  the running command's card (`stream.js` `live`) absorbs the approval under it;
  the update and trust menus' hint (`enter continue · esc skip`) is not a `HINT`.
- **B1: tool activity is opaque.** Since Codex 0.154 every tool use is one
  `custom_tool_call` named `exec` whose input is JavaScript; its output is
  `Script completed / Wall time / Output:` and JSON. The chat shows that. What ran
  is logged only as `event_msg` `item_completed` items: `CommandExecution`
  (`parsed_cmd`, `command`, `aggregated_output`, `exit_code`, `status`),
  `FileChange` (`changes`), `McpToolCall`, `Extension` (`web.search`), `ImageView`,
  `CollabAgentToolCall`. They carry no `call_id` and can arrive after the cell's
  output or before the next call.
- **B2: messages from another agent are dropped.** The Codex user-message branch
  skips any tag-wrapped text, so `<hc from="…">` never reaches `user()`, which shows
  it for Claude. The turn then has no user message, and lookups that scan back to
  the last user message reach into earlier turns.
- **B5: a reply that starts with a tool verb is read as a running tool.**
  `CODEX.tool` (`stream.js`) matches `• Added gamma to notes.txt …`.
- **B7: a running command is drawn twice.** `runMatches` compares the screen's card
  with the row's summary, which is JavaScript, so they never match.
- **B9: results are raw and never failed.** No Codex output entry has a `status`;
  preambles (`Chunk ID…`, `Wall time…`, `Process exited with code N`, `Output:`)
  are shown as output.

Not in this spec (follow-up issues): B3 (the chat may follow a reviewer's or
subagent's rollout in the same folder), B4 (the 4 MB log window holds little
Codex history), B6 (other working-status lines read as reply text), B8 (async
`request_user_input` questions shown as a tool row), B10 (shapes of Codex ≤0.149),
B11 (an assistant message without array content would throw in `feed`).

## Requirements

- **R1 — The question is Codex's block only.** `parsePrompt(screen, kind)`: with
  no `kind` or `"claude"`, exactly today's result. For `"codex"`, the question
  starts below the nearest column-0 line above the options (and below the rest of
  that cell, up to its first blank line), or a rule; within that, at the last
  known title line preceded by a blank line ("Would you like to …", "Do you want to
  approve …", "Approve app tool call?", "… needs your approval."). In a block
  with such a title, each `Key: value` line (Environment, Reason, Description,
  Destination) is its own paragraph. Every caller passes the chat's kind.
- **R2 — A wrapped Codex option stays one option.** A deeper line under a Codex
  option continues its label.
- **R3 — The update and trust menus count as menus.** Their hint (`enter continue
  · esc skip`, `· esc back`) is recognised by `menuAtBottom` and as a hint line.
- **R4 — The running card ends where the question starts.** For Codex, a tool
  cell's body ends at the first blank line after its `└`/`│` lines, or at an
  indent-2 line that is not one of them.
- **R5 — One row per thing Codex did.** In a session that logs `custom_tool_call`
  `exec`, each `item_completed` of type `CommandExecution`, `FileChange`,
  `McpToolCall`, `Extension` `web.search` and `ImageView` becomes its own tool row,
  in log order, in the turn's current tool group:
  - name and summary as Codex's screen words them (`Read notes.txt`, `List ls -1A`,
    `Ran pwd`, `Edited path`, the MCP server and tool);
  - result from `aggregated_output` (or the item's result), error from
    `status === "failed"` or a non-zero `exit_code`;
  - a `FileChange` gives the row its change (`item.patch`) as an edit does for
    Claude.
  - The `exec` cell is not drawn once it has item rows; while it waits it is
    drawn as "Run" and the commands in it (its `cmd` strings) or "Edit" and the
    files its `apply_patch` changes, so a waiting call still answers `pending()`
    and matches the screen's card (B7).
  - Codex's `wait` on a cell still running (an approval that took long) is not a
    row; its output belongs to the cell. "Script running with cell ID N" is a
    preamble like the others.
  - Items are not used in a session that logs `function_call` `exec_command`
    (Codex 0.149–0.160), where they would double the rows; `AgentMessage`,
    `UserMessage` and `Extension` `clock.sleep` are not rows.
- **R6 — Messages from another agent are shown.** A Codex user message
  `<hc from="…">…</hc>` or `<hc>…</hc>` takes the same path as Claude's: shown
  with who sent it, or as a note.
- **R7 — A reply is not a tool.** For Codex, a past-tense tool head counts as a
  tool only with a `└` or `│` line under it, or a `(+N -M)` suffix.
- **R8 — Results are clean and failures marked.** The `exec` and `exec_command`
  preambles are stripped; a result is an error when its item failed, its exit code
  is non-zero, or it says `Process exited with code` 1 or more.
- **R9 — Claude Code is unchanged.** Every existing test passes unchanged.

## Acceptance criteria

- [x] AC1 — `parsePrompt(03-approval, "codex")` gives the question "Would you like
  to run the following command?" with its `Environment`, `Reason` and `$ cmd`
  lines and nothing above, and its 3 options with the first selected (R1).
- [x] AC2 — The update and trust screens parse as today, and `menuAtBottom` reads
  both as menus (R1, R3).
- [x] AC3 — A Codex option wrapped onto a second line is one option label (R2).
- [x] AC4 — `live(03-approval, "codex")` gives a run card with no approval text in
  its output (R4).
- [x] AC5 — The probe's rollout parsed as Codex gives: the `hc` message as a user
  message with its sender (R6); one row per command, in order (Read notes.txt,
  Read CLAUDE.md, the `if test`, pwd, printf, ls, cat), each with its output and
  none with JavaScript or JSON in its summary or result (R5, R8).
- [x] AC6 — Fed only up to the approval, `pending()` holds the `exec` cell, its
  summary names the `printf` command, and `runMatches` matches it with the 03 card
  (R5, B7).
- [x] AC7 — Made-up items: a failed `CommandExecution` row is an error; a
  `FileChange` row has its change; an `McpToolCall` row names server and tool; a
  session with `function_call exec_command` gets no item rows (R5, R8).
- [x] AC8 — `live` on a screen whose reply starts "• Added gamma…" gives text, not
  a run card (R7).
- [x] AC9 — All existing unit tests pass unchanged (R9): `npm test` on the Mac,
  `./run-tests.sh` on linux-desktop, `tools/test-windows.sh` on win-vm.
- [x] AC10 — `herdr-app check` passes for ushi-naruse; `herdr-app status` shows no
  errors.
- [x] AC11 — Real window, linux-desktop, released app and fork: a Codex command
  approval shows only its block as the question and is answered from the chat; a
  finished turn shows the same rows as the terminal's Ran/Explored, in order.

## Progress

- 2026-12-02: R1–R8 implemented (`prompt.js` `parsePrompt(screen, kind)`,
  `stream.js` `codexTool`/`codexBody`, `parse.js` `execCommands`, `codexOutput`,
  `codexRow`, `codexItem`; `main.js` passes the chat's kind). AC1–AC8 by
  `tests/chat-codex.test.js` on the fixtures in `tests/fixtures/codex/` (a real
  Codex 0.172.0 session, instructions and a file's contents redacted). `npm test`
  on the Mac: 445 tests, 0 failing. In the Mac window, the probe's finished turn
  shows the `hc` message with its sender and "3 tool calls · Read, Ran", "4 tool
  calls · Ran, List, Read" in the terminal's order.

- 2026-12-02, real window, linux-desktop's Codex 0.172.0 (`/tmp/naruse-codex-probe`,
  `-a on-request -s read-only`):
  - Fork (0.1.18-ushineko, the Mac window, chat on `linux-desktop-default/t48`): a
    command approval showed only "Would you like to run the following command?",
    Environment, Reason, the command and three options; answered, the turn showed
    "Ran · printf '%s\n' delta >> notes.txt" as the terminal's Ran. An edit approval
    showed "Would you like to make the following edits?" with Description and
    Destination on their own lines; its turn parsed as Ran seq 1 80, Edited
    hello.txt (with its change), Read hello.txt, the terminal's order.
  - Found there and fixed in d170757 (tests added): Codex's `wait` on a cell drawn
    as a row; a waiting `apply_patch` cell drawn as "exec"; Description and
    Destination run together.
  - Released 0.1.18 (the fork's sandbox, `HERDR_APP_BIN`, these mods at f13644d
    installed into it): a command approval showed as above and was answered by a
    click on "Yes, proceed (y)" in the chat; the turn showed Ran and the reply.
    `herdr-app status` `errors: []`.
  - The Mac answer was given twice at once (keys and a click in the chat); one
    approval ran. The click path is the sandbox's.
- AC9 at d170757: `npm test` 448 pass, `./run-tests.sh` 448 pass, win-vm 448
  run, 421 pass, 27 skipped, 0 fail. AC10: `herdr-app check` passed on both
  machines; `errors: []` on both.
- Not tested: E2E 2 (Codex put the 80 lines in a tool row, so the history did not
  fill the screen above the approval; the unit test with a reply right above an
  approval covers the parse); a doubled card while a command runs was not
  watched for (AC6 covers the match).
- Seen, not this spec: in the sandbox a new Codex's chat showed the previous
  session until the new one wrote its log (B3, #65). A chat on a remote terminal
  says its agent ended when the layout is viewed from that machine (#64).
- Follow-ups B3, B4, B6, B8, B10, B11: #65.

## E2E

On linux-desktop (the only machine with Codex), with a throwaway Codex in
`/tmp/naruse-codex-probe` (`codex -a on-request -s read-only`), a chat tab on it
from the Mac window, closed afterwards:

1. Ask for a command that needs approval; check the question box (title, reason,
   command, three options) and answer it from the chat.
2. A long turn first, so the history fills the screen, then an approval; check the
   question again.
3. A file edit approval (`-s read-only` with an edit request); check the question.
4. After the turn: rows match the terminal's, in order, with outputs; no doubled
   card while a command runs.
5. Repeat 1 and 4 on the released app in the fork's sandbox.

Each run spends Codex quota; each is announced before it runs.

Windows: Codex chats are not supported there (`sdk.js`), so the change is
untested on Windows beyond the unit tests.
