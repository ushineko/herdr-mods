# 036 — naruse with Codex: Full Access from the chat, answering queued questions

**Issue**: #74

## Status: COMPLETE

## Context

Two failures the operator reported in a Codex chat. Both were reproduced with a
throwaway Codex 0.174.0 on linux-desktop (`/tmp/naruse-codex-probe`,
`codex -a on-request -s read-only`) on 2026-12-08.

- **Full Access from the permission menu leaves Codex waiting.** `setMode`
  (`main.js`) sends `/permissions` and presses the row's number. For
  "Ask for approval", "Approve for me" and "Read Only" that applies the preset
  ("• Permission selection requested: …"). For "Full Access", Codex opens a
  second dialog, which the chat never answers:

  ```
  Enable full access?
  When Codex runs with full access, it can edit any file on your
  computer and run commands with network, without your approval. …
  › 1. Yes, continue anyway  Apply full access for this session
    2. Cancel                Go back without enabling full access
    enter select · esc back
  ```

  Its "Cancel" goes back to the `/permissions` menu, not to the prompt, so a
  later `/permissions` typed into it is lost.

- **Questions Codex queues during a turn can't be answered from the chat.**
  `request_user_input_async` questions show in the terminal as
  `? <title>` with `• <option>` lines, and in the footer as:

  ```
  • Queued follow-up inputs
    ? 2 questions · 7s
      shift+← to answer
  ```

  `shift+←` opens the answer view, one question at a time:

  ```
  • Queued follow-up inputs
    1 of 2
    What's your favorite color?
    › 1. Red
      2. Blue
      3. Other
    enter submit   ^] skip   shift+→ main prompt   shift+← next question
  ```

  A number answers and submits that question at once; the view moves on to the
  next. The terminal then shows `↪ Re: <title>` and the answer.
  The chat draws the question as text (`asyncQuestion`, spec 032 R4), with no
  way to answer it. Each answer is logged as a user message
  `<send_user_message_question_reply>[{"answer", "question", "questionItemId":
  "[\"request_user_input_async\", <call_id>, <index>]"}]</…>`, which the Codex
  user-message branch skips as tag-wrapped text, so the chat never shows
  answers.

## Requirements

- **R1 — Full Access is confirmed in the chat.** Picking Full Access in a Codex
  chat's permission menu first asks in the chat, with Codex's warning text.
  Cancel sends nothing to Codex. Yes runs `/permissions`, presses Full Access's
  number, and, when Codex shows "Enable full access?", presses the number of
  its "Yes, continue" row. A Codex that applies Full Access without the dialog
  needs no second press.
- **R2 — An unanswered queued question can be answered from the chat.** An async
  question entry keeps its questions (title, options, call id, index). Until
  answered, each question shows its options as buttons and an "Other" field.
  A choice is sent as keys: `shift+left` if the answer view isn't open, then
  `shift+left` (next) until the view shows that question's title, and
  `shift+right` (previous) once there is no next, then the option's number.
  "Other" presses Other's number and pastes the text with Enter (`hc send
  --force`). Afterwards, while the view is still open on another question,
  `shift+right` takes Codex back to its message box. If the screen offers no
  answer view for that question, the chat says so and sends nothing more.
  Questions still unanswered when the turn ends (`task_complete`,
  `turn_aborted`) show "Not answered": Codex drops them then.
- **R3 — Answers are shown, not dropped.** A `<send_user_message_question_reply>`
  user message sets the answer on the matching question (by call id and index)
  and adds no bubble. An answered question shows its answer and no buttons.
- **R4 — The queue lines aren't reply text or a question box.** On a Codex
  screen, the `• Queued follow-up inputs` block, its `? N questions`,
  `shift+← to answer` lines and the open answer view are not drawn as reply
  text. The answer view is not parsed as a terminal-only question box. The
  chat's own buttons (R2) answer it.
- **R5 — Nothing else changes.** Claude Code chats and every existing test are
  unchanged.

## Acceptance criteria

- [x] AC1 — Picking Full Access in a Codex chat shows the chat's confirmation.
  Cancel sends no keys. Yes sends `/permissions`, the row's number and `1` on
  the 0.174 confirmation screen (a unit test drives the key planner on the
  captured screens) (R1).
- [x] AC2 — Parsed from a 0.174 rollout excerpt, the async question entry holds
  its three questions with their options. The two
  `<send_user_message_question_reply>` messages set "mango" and "late autumn"
  (an Other answer each) on the second and third, the first stays unanswered,
  and no user entries are added (R2, R3).
- [x] AC3 — The key planner, given the queued screen, the answer view on
  question 1 and the answer view on question 2, gives the right keys for
  answering either question with any option (R2).
- [x] AC4 — `live()` on the queued screen and the answer-view screen gives no
  text from the queue block. `parsePrompt(…, "codex")` does not read the answer
  view as a question (R4).
- [x] AC5 — All unit tests pass: `npm test` (Mac), `./run-tests.sh`
  (linux-desktop), `tools/test-windows.sh` (win-vm) (R5).
- [x] AC6 — `herdr-app check` passes for ushi-naruse; `herdr-app status` shows
  no errors.
- [x] AC7 — Real window, linux-desktop's Codex: Full Access picked from the chat
  and confirmed reaches `danger-full-access` in the next `turn_context`.
  Cancel leaves the mode unchanged and no menu open. Two queued questions are
  answered from the chat (one option, one "Other"). The terminal shows both
  `↪ Re:` lines, and the chat shows both answers.

## E2E

On linux-desktop, with a throwaway Codex in `/tmp/naruse-codex-probe`
(`codex -a on-request -s read-only`) and a chat tab on it from the Mac window,
closed afterwards. Each turn spends Codex quota and is announced before it runs.

1. Permission menu → Full Access → Cancel, then → Yes; check the next turn's mode.
2. Ask for two async questions with a `sleep 40` running; answer one by option
   and one by Other from the chat.
3. Repeat 1 and 2 on the released app in the fork's sandbox.

Windows: Codex chats are not supported in a Windows window (`sdk.js`); the change
is tested there by the unit tests only.

## Progress

- 2026-12-08: implemented. `prompt.js` `queuedView`, `queueStep`, `queueAnswer`,
  `numberedRow`, `fullAccessYes` (pure, screen in, keys out); `parse.js` `asks`,
  `answered`, questions closed at turn end; `stream.js` `live` ends the turn
  above the queue; `main.js` the Full Access confirmation in the permission
  menu, `queuedQuestions`, `answerQueued`. Fixtures captured from Codex 0.174.0
  on linux-desktop (`tests/fixtures/codex/`: permissions, full-access, queued,
  answer-first/-second/-last screens, `queued-rollout.jsonl` with instructions,
  reasoning and the home path removed).
- Found in the real window and fixed: Codex 0.174 also writes the questions and
  options into the message's text, so they were shown twice. The text above the
  questions now leaves those lines out.
- Real window (fork, the Mac window, chat on `linux-desktop-default`, Codex
  0.174.0): Full Access → Cancel sent nothing; → Enable full access applied it
  through Codex's dialog, and the next `turn_context` was `danger-full-access`.
  A queued question answered with Blue (option) and, in a later turn, one with
  Other ("stwawbewwy"). Both reached the terminal (`↪ Re:`) and the log, and the
  chat showed them. The unanswered ones showed "Not answered" after the turn.
- Not tested: E2E 3 (the released app in the fork's sandbox). The change
  touches no stack or nested-tab path (`lib/native-stack.js`), where the two
  apps differ.
