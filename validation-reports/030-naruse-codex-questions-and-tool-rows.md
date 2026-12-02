# Validation report: spec 030, naruse with Codex (questions, tool rows, messages)

- **Spec**: specs/030-naruse-codex-questions-and-tool-rows.md (issue #63)
- **Date**: 2026-12-02
- **Commits**: f13644d (implementation), d170757 (fixes found in the real
  window), the commit that closes #63.

## Phase 3: Tests

| Platform | Command | Result |
|---|---|---|
| macOS (njv-mbp-m1) | `npm test` at d170757 | 448 tests, 434 pass, 14 skipped, 0 fail |
| Linux (njv-cachyos) | `./run-tests.sh` at d170757 | 448 tests, 434 pass, 14 skipped, 0 fail |
| Windows (win11-kvm) | `tools/test-windows.sh` at d170757 | 448 tests, 421 pass, 27 skipped, 0 fail |

The skipped counts are the same as before this change.

The new tests are in `tests/chat-codex.test.js` (18). Their fixtures, in
`tests/fixtures/codex/`, come from a real Codex 0.172.0 session on
njv-cachyos: five screens and its rollout log. In the log, the session
metadata, the developer instructions, the global AGENTS.md text and the
contents of a file Codex read are replaced with placeholders. The tests cover:
- the question parse for a command approval, an edit approval, and the update
  and trust menus;
- a wrapped option, and a reply of several paragraphs above an approval;
- the running card ending where the approval starts;
- a reply that starts with a tool verb;
- the log parse (the `hc` message, one row per command in order, a waiting
  cell's name and its match with the screen's card);
- made-up failed, edit and MCP items, and a pre-0.154 session (no item rows);
- `exec_command` preambles and exit codes, and Codex's `wait` on a running cell.

The existing tests pass unchanged. That includes the 15 question-parse tests
and the stream tests, which exercise the Claude Code paths (R9).

**Real window:**
- **Fork (Mac window), chat on a Codex terminal on njv-cachyos:**
  - A command approval and an edit approval each showed only Codex's block.
  - The finished turns matched the terminal's rows, in order.
- **Released 0.1.18 (the fork's sandbox):** a command approval showed the same
  way, was answered by clicking its first option in the chat, and the turn
  showed Ran and the reply.
- `herdr-app check` passed and `herdr-app status` showed no errors on both
  machines.

The spec's Progress lists what was not tested.

## Phase 4: Code quality

- The Codex code is in named pure functions that the tests call or reach:
  - `parse.js`: `execCommands`, `execPatchFiles`, `codexOutput`, `codexRow`,
    and `Transcript.codexItem`.
  - `stream.js`: `codexTool` and `codexBody`.
- The Claude paths are unchanged; `parsePrompt`'s new argument defaults to
  today's behaviour.
- `main.js` gets an `agentKind()` method for the seven `parsePrompt` callers,
  so they don't call `current()`, which also loads the model catalog.

## Phase 5: Security

- **Dependency scan:** there are no npm dependencies, so there was nothing to
  scan.
- **Inputs:**
  - The new code reads Codex's own rollout log and terminal screen, as the
    existing code does. Nothing it reads is executed. Command strings become
    row text only.
  - `jsString` decodes a JavaScript string literal with `JSON.parse`, inside a
    `try`.
- **Regular expressions on log text:**
  - `execCommands`'s list pattern was rewritten without nested repetition.
    An unclosed list of 20,000 strings parses in 1 ms.
  - The other new patterns are anchored or linear.
- **Secrets:** the fixtures were checked for credentials and instruction text
  before they were committed (a pattern scan, then the long values replaced).
  They hold paths under `/tmp` and `/home/nverenin`, and an `hc` sender id.

## Phase 5.5: Release safety

Rollback: revert f13644d and d170757 (and this commit), then run `install.sh`
on each machine. The change is confined to ushi-naruse. It changes no
settings, layouts or stored state.

Windows: Codex chats are not supported there (`sdk.js`), so beyond the unit
tests the change is untested on Windows.
