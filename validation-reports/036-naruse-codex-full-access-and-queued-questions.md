# Validation report: spec 036, naruse with Codex: Full Access from the chat, answering queued questions

- **Spec**: specs/036-naruse-codex-full-access-and-queued-questions.md (issue #74)
- **Date**: 2026-12-08
- **Change**: ushi-naruse's `prompt.js` (new, pure: `queuedView`, `queueStep`,
  `queueAnswer`, `numberedRow`, `fullAccessYes`; `parsePrompt` leaves Codex's
  queue to the chat), `parse.js` (async questions keep their questions and
  answers, closed at turn end; answer messages no longer dropped), `stream.js`
  (`live` ends the turn above the queue), `main.js` (Full Access confirmed in the
  permission menu, then Codex's dialog answered; question buttons and an Other
  field that drive Codex's answer view).

## Phase 3: Tests

| Platform | Command | Result |
|---|---|---|
| macOS (mac-laptop) | `npm test` | 505 tests, 490 pass, 15 skipped, 0 fail |
| Linux (linux-desktop) | `./run-tests.sh` (working tree copied over) | 505 tests, 490 pass, 0 fail |
| Windows (win-vm) | `tools/test-windows.sh` (working tree instead of origin/main) | 505 tests, 474 pass, 31 skipped, 0 fail |
| Load | `herdr-app check ~/.config/herdr-app/mods/ushi-naruse` | passed; `herdr-app status` no errors |
| Real window, codex-cli 0.174.0 (on linux-desktop, chat on mac-laptop, fork) | Full Access cancel and enable; queued questions by option and by Other | AC7 pass (spec Progress) |

New tests: five cases in `tests/chat-codex.test.js` on screens and a rollout
captured from Codex 0.174.0. They give the screen or log lines and check what is
read and which keys would be pressed; no host API is mocked. The loops that
press the keys (`setMode`, `answerQueued`) talk to `hc` and were checked in the
real window. Not tested: the released app in the fork's sandbox (E2E 3); the
change touches no path where the two apps differ.

## Phase 4: Code quality

The numbered-row lookup in `setMode` moved to `prompt.js` (`numberedRow`), used
for both the menu and the Full Access dialog. The queue's line pattern is one
export (`QUEUED`) used by `prompt.js` and `stream.js`. No dead code left.

## Phase 5: Security

No dependencies changed (none to scan). Keys sent to Codex are fixed names and
digits from its own screen. An Other answer is pasted as text with `hc send`,
argv only, never through a shell. Fixtures hold no instructions, reasoning,
credentials, host names or home paths (checked by grep and the scrub hook).

## Phase 5.5: Release safety

Rollback: revert the commit and run `install.sh`. Nothing is stored. An older
Codex without the Full Access dialog needs no second key; the chat stops waiting
for it after 3 s.
