# 054 — naruse with OpenCode

**Issue**: #95

## Status: COMPLETE

## Context

The ushi-naruse chat draws Claude Code, Codex and Antigravity. herdr reports OpenCode's
terminals (`status.app: "opencode"`, with its state and the session's title), but they
can't be opened as a chat; the web host showed one as a chat stuck on "Loading…".

A probe on 2027-01-01 (linux-desktop, OpenCode 2.6.4, a throwaway session in a scratch
folder on the local model) found:

- **A server.** OpenCode runs a background service (`opencode serve --service`, on a
  local port); its terminals are clients of it. `opencode api <operation> [--param k=v]
  [-d json]` makes a request to it from its machine, run in the session's folder.
- **Sessions.** `session.list` (the folder's project, newest first: `id`, `title`,
  `agent`, `model {id, providerID, variant}`, `tokens`, `time {created, updated, busy,
  idle}`, `location.directory`); `session.active` (the running ones).
- **Messages.** `session.message.list` (`limit`, `order`, `cursor`): `user` (`text`,
  `files`), `assistant` (`content`: `reasoning` and `text` parts, `tool` parts with
  `name`, `state {status, input, content, metadata {exit}}`; `finish`, `tokens`, `model`)
  and `idle` (`outcome`, the turn's end). A reply grows in the list while it streams (read
  once a second: 45, 175, 354… characters).
- **Sending.** `session.prompt {text, files, delivery: steer | queue}`; `session.interrupt`.
- **Permissions.** `session.permission.list`: `{id, action ("shell"), resources
  (["date"]), save (["date *"]), source {messageID, id (the tool call)}}`; `session.
  permission.reply {decision: once | always | reject, message}`. The session waits until
  it's answered; the configured rules ask for shell commands but `ls`, `pwd`, `git
  status` and a few more.
- **Questions.** `session.form.list`: a form with `fields` (`key`, `title`,
  `description`, `options [{value, label, description}]`, `custom`: a free answer
  allowed); `session.form.reply {answer: {<key>: value}}` continues the turn.
- **Models.** `model.list` (543 across providers), `session.switchModel {model}`.
- **Context.** `experimental.session.contextUsage`: `window {measured, limit}`.
- **The terminal's link.** herdr-core has only the terminal's title (`OC | <session
  title>`, or `OpenCode` before a session has one) and its folder.

## Decisions (operator, 2027-01-01)

- D1 **Through OpenCode's API**, not the terminal's screen: the conversation from
  `session.message.list`, input through `session.prompt`, Stop through
  `session.interrupt`, prompts through the permission and form calls. The terminal stays
  in step, as a client of the same server. Each call is `opencode api` run through
  `exec` on the terminal's machine, in its folder.
- D2 **A terminal's session**: the one in its folder whose title is in the terminal's
  title; for an untitled one (a new session), the newest in that folder. When more than
  one matches, the chat asks which, and keeps the answer for that terminal. Looked at
  again when the terminal's title changes (OpenCode switched session).
- D3 **The full chat**: read, send, Stop, Allow once / Allow always / Deny, questions, the
  model menu and the context gauge.
- D4 (from the probe) **Read once a second while it works, every 5 s while idle**; the
  transcript is built again from the newest messages each time (each entry keyed by its
  message and part, so rows keep their place), at most the last 200 messages.
- D5 **OpenCode's tools as the chat's rows**: `shell` as Bash (command, output, exit),
  `read`, `write`, `edit` (its old and new text as the chat's diff), `glob`, `grep`,
  `webfetch`, `task` (an agent), `todowrite`, `question` (answered in the chat); another
  tool by its own name with its input.

## Requirements

- R1 `lib/opencode.js` (pure): a terminal's session from the session list and its title
  and folder (D2); messages to the transcript's calls (D5): `user`, `assistant`,
  `thought`, `toolUse`, `toolResult`; a permission and a form as the chat's prompt card;
  the context gauge from the usage.
- R2 The chat opens an OpenCode terminal (`CHAT_AGENTS`, `AGENTS`), reads its session
  through the API (D4) and draws it as it draws the others, live while it works.
- R3 Sending and Stop through the API; a message sent while it works is queued
  (`delivery: queue`), as Codex's are.
- R4 A pending permission as the chat's card: Allow once, Allow always (naming the rule
  it saves), Deny; a form as the chat's question card, with its free answer when
  `custom`.
- R5 The model menu from `model.list` (the providers that are set up) and the session's
  model; the context gauge from the usage.
- R6 The web host opens an OpenCode agent as a chat (052 R7 falls away).

## Acceptance criteria

- [x] An OpenCode terminal opens as a chat showing its session's conversation: user
      messages, thinking, replies, tool rows with their output.
      (2027-01-01, the web host's chat on linux-desktop, a throwaway OpenCode terminal in a scratch folder on the local model: the message, thinking, `Bash · date` with its output, the reply.)
- [x] A reply shows while it streams and settles when done.
      (An essay grew in the chat as it was written.)
- [x] A message typed in the chat reaches the session; the terminal shows it too.
      (`hc read` of the terminal showed the chat's messages and their replies.)
- [x] Stop interrupts a turn.
      (■ stopped the essay; the terminal marked it "interrupted".)
- [x] A shell command's permission shows as a card; Allow once runs it; Allow always
      saves its rule; Deny refuses it.
      (`date` once; `whoami` always, its rule `whoami *` saved for the folder's project
      and removed again after; `uname -r` denied, its row "declined".)
- [x] A question form shows as a question card and its answer continues the turn.
      (Tea or coffee: Tea tapped, "You picked tea.")
- [x] Two OpenCode terminals in one folder open their own sessions; a new, untitled
      session opens too.
      (The operator's two in sysadmin, read only: one showed its session, the untitled
      one "OpenCode is ready"; the throwaway terminal's first message, typed into it,
      started its session and the chat followed.)
- [x] The model menu lists the set-up providers' models; picking one switches the session.
      (The session's provider's six models with their levels; low picked, the server's
      session at low.)
- [x] The context gauge shows the window used.
      ("12% · 15k / 131k context".)
- [x] Unit tests (R1) pass on macOS, Linux and Windows; `herdr-app check` passes.
      (At 564e604: mac-laptop and linux-desktop 663 tests, 648 pass, 0 fail; win-vm 663,
      627 pass, 0 fail.)

## Found while building (2027-01-01)

- **An untitled terminal showed another terminal's session**: with the folder's newest
  session as the fallback, the operator's idle OpenCode terminal showed the working
  one's conversation. An untitled terminal now matches only an untitled session; with
  none, the chat's first message is typed into the terminal, which starts the session.
- **A declined call showed as an error**: OpenCode records it as an aborted error ("The
  user declined this tool call"); it shows as declined, as Claude Code's.
- **The chat's "The agent is asking" card** (read off the screen) showed beside
  OpenCode's own cards while herdr reported it blocked: not for OpenCode.
- **The web host's model menu threw** (every agent): a Popover's trigger called
  `on_open_change` without `cx`.
- **Allow always is saved per project** (`permission.saved.list` needs `projectID`).
- The chat in a desktop window: confirmed by the operator (2027-01-01, a screenshot of an
  OpenCode session's chat working on the desktop).

## Test strategy

- Unit (`node --test`): `lib/opencode.js`: session matching (title, untitled, two
  matches), messages to transcript calls (each part and tool kind), permission and form
  cards, the gauge; from messages as the probe recorded them.
- No mock of OpenCode: throwaway sessions in a scratch folder on the local model, on
  linux-desktop, in the desktop's chat and the web host.
