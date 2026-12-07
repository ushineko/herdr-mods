# Validation report: spec 035, ushi-naruse: model and effort picks that stick

- **Spec**: specs/035-naruse-model-effort-stick.md (issue #72)
- **Date**: 2026-12-06
- **Change**: `lib/model-pick.js` (new, pure: model matching, the pickable list,
  "Set … to" parsing, switch confirmation); ushi-naruse's `parse.js` (model and
  effort from the log), `models.js` (each command confirmed and retried, waits
  for Claude's "Switch model?" question; the fallback list updated), `main.js`
  (the menu shows what the log says; Claude's own model list), `mod.json`.

## Phase 3: Tests

| Platform | Command | Result |
|---|---|---|
| macOS (mac-laptop) | `npm test` | 500 tests, 485 pass, 15 skipped, 0 fail |
| Linux (linux-desktop) | `./run-tests.sh` (working tree copied over) | 500 tests, 485 pass, 0 fail |
| Windows (win-vm) | `tools/test-windows.sh` (working tree instead of origin/main) | 500 tests, 469 pass, 31 skipped, 0 fail |
| Load | `herdr-app check ~/.config/herdr-app/mods/ushi-naruse` | passed; `herdr-app status` no errors |
| Real window, Claude Code 2.1.326 (mac-laptop) | menu picks, reload, reopen, terminal-typed `/model` | AC3–AC6 pass (spec Progress) |
| Real window, codex-cli 0.174.0 (on linux-desktop, chat on mac-laptop) | model and effort picks | AC7 pass |

New tests: `tests/model-pick.test.js` (7) and four cases in
`tests/chat-transcript.test.js`. They take plain data (Claude's model list in
two accounts' shapes, log records as Claude writes them) and check results, not
internals; no host API is mocked. The switching loop (`sendSeen`) talks to `hc`
and is checked in the real window only.

## Phase 4: Code quality

The pick's old reset rule (`chosen.logged`) is gone with the fixed 1.2 s waits.
Matching moved into one helper (`sameModel`), which also fixes a prefix match
that took `claude-opus-5` for `claude-opus-5-5`. No duplication added.

## Phase 5: Security

No dependencies changed (none to scan). Commands sent to the agent are fixed
strings with ids from the model list. No credentials, host names or personal
paths added (the scrub hook checked the text).

## Phase 5.5: Release safety

Rollback: revert the commit and run `install.sh`. The settings file is still
backed up and put back around a Claude switch, as before. An older Claude whose
log has no effort keeps the old behaviour (the pick held in memory).
