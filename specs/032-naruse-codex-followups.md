# 032 — naruse with Codex: the right log, more history, async questions

**Issue**: #65

## Status: COMPLETE

## Context

Left out of spec 030 on purpose; found by its audit (issue #65):

- **B3: the chat can follow the wrong log.** `source.js` takes the first rollout
  open in the Codex process tree, else the newest rollout whose start names the
  folder. Codex writes separate rollouts for reviewers and subagents in the same
  folder (`session_meta` `source: {"subagent": …}`, `thread_source` `subagent` or
  `guardian_review`); the user's own has a string `source` (`cli`, `vscode`,
  `exec`). Codex creates its rollout at the first message, so a new Codex's chat
  showed the previous session in that folder (seen 2026-12-02 in the sandbox),
  and Codex's own start-up menus were never shown as questions.
- **B4: little Codex history fits.** The chat reads the last 4 MB of a log; a
  Codex log carries encrypted reasoning and each command's output twice, and one
  real session is 18.6 MB. The only sign is a line at the top.
- **B6: other working-status lines are read as reply text.** `stream.js`
  `STATUS` knows `• Working`, `Waiting`, `Interrupted`; a `• <header> (… esc to
  interrupt)` line would be drawn as reply text, changing every second.
- **B8: async questions are a tool row.** `request_user_input_async` (Codex
  0.159–0.170) logs the call as a function call; the questions themselves are
  only in an `item_completed` `AgentMessage` with `delivery: "async"`,
  `content` and `questions: [{ title, options: [string] }]`, with no
  `response_item` twin.
- **B10: shapes of Codex 0.149 and older.** `web_search_call` has no call id
  and never gets a result; `tool_search_output` doesn't end in `_call_output`,
  so its call stays pending; `custom_tool_call apply_patch` summarises as
  `*** Begin Patch`.
- **B11:** an assistant message whose `content` isn't an array throws in
  `feed`, losing the rest of that read.

## Requirements

- **R1 — Only the user's own log, only the one open (B3).** The Codex locate
  scripts move to `lib/codex-locate.js`. A rollout counts when its first line
  has a string `source` (no `"source":{`) and no `thread_source` of `subagent`
  or `guardian_review`. Among the rollouts open in the Codex process tree, the
  one the chat already follows is kept while it is open and counts; else the
  newest that counts. Codex 0.172 hands sessions to a shared `codex app-server`
  daemon outside the terminal's tree, which holds the rollouts: after the tree,
  the rollouts open in any `codex app-server` count too, if their first line
  names the Codex's folder. Where open files can be seen (Linux `/proc`, macOS
  `lsof`) and none is open, there is no log yet: the chat says so and shows
  Codex's own questions. Windows, which can't see open files, keeps the newest
  rollout for the folder, if it counts and was written since that Codex
  started.
- **R2 — Load earlier (B4).** When the log is longer than what was read, the
  line at the top is a button, "Load earlier history", that reads the log again
  with four times the window (16 MB, then 64 MB); the view keeps its place.
  For Claude Code and Codex alike.
- **R3 — Any `(… esc to interrupt)` line is status (B6).** For Codex, a
  `• …` line ending in `(… esc to interrupt)` is a status line, not text, as
  `• Working (…)` is. Checked against a real working screen.
- **R4 — An async question is the agent asking (B8).** An `item_completed`
  `AgentMessage` with `delivery: "async"` and `questions` is an assistant entry:
  its text, then each question's title and its options as a list. Its
  `request_user_input_async` call is not a tool row.
- **R5 — Old shapes (B10).** A `web_search_call` is a finished row (its query as
  summary); a `*_output` entry that names a pending call ends it
  (`tool_search_output`); an `apply_patch` call is named "Edit" with its files.
- **R6 — No throw on odd content (B11).** An assistant or user message whose
  `content` is not an array is read as text (or skipped), never thrown on.
- **R7 — Nothing else changes.** Every existing test passes unchanged.

## Acceptance criteria

- [x] AC1 — A shell test with a real process holding fake rollouts open: the
  user's rollout is chosen over a reviewer's and a subagent's; the one already
  followed is kept while open; with none open, nothing is returned even though
  a matching rollout exists in the folder (R1).
- [x] AC2 — On win11-kvm, the Windows script picks the newest counting rollout
  written since the process started, skipping a reviewer's and an older one
  (R1).
- [x] AC3 — `Tail` reads the window it is given; the button reloads with four
  times it (R2). `Tail` needs the host's `exec`, so this is checked in the
  window (AC8), not by a unit test.
- [x] AC4 — `live` on a captured Codex working screen gives no text from its
  status line (R3).
- [x] AC5 — Parser tests: an async question becomes an assistant entry with
  its questions and options, and its call no row (R4); a `web_search_call` is a
  finished row; `tool_search_output` ends its call; an `apply_patch` call is
  "Edit" and its files (R5); a string `content` neither throws nor drops the
  lines after it (R6).
- [x] AC6 — All unit tests pass: `npm test` (Mac), `./run-tests.sh`
  (njv-cachyos), `tools/test-windows.sh` (win11-kvm) (R7).
- [x] AC7 — `herdr-app check` passes for ushi-naruse; `herdr-app status` shows no
  errors on both machines.
- [x] AC8 — Real window, njv-cachyos's Codex: a new Codex's chat shows "ready"
  and its update menu as a question, not an older session; after the first
  message it follows the new log (R1). A long Claude or Codex chat's "Load
  earlier history" brings older entries (R2).

## E2E

On njv-cachyos (Codex there), from the Mac window, a throwaway Codex in a
scratch folder that already has an older rollout from another session:

1. Start Codex: the chat shows "ready" and the update menu as a question.
2. Send a short message: the chat follows the new rollout.
3. A turn long enough to show the working status line: no status text in the
   reply (and capture the screen for AC4).
4. A long existing chat: click "Load earlier history".

Windows: the Windows locate script is tested on win11-kvm (AC2). Codex chats
are not supported in a Windows window (`sdk.js`).

## Progress

- 2026-12-02: implemented (ebb3ece); the app-server daemon case found in the
  real window and added (9cbe7d4, b648f36). Tests pass on all three platforms;
  real-window checks done on njv-cachyos's Codex (R1, R3) and on a 25.6 MB
  Claude log from the Mac window (R2). Validation report:
  `validation-reports/032-naruse-codex-followups.md`.
