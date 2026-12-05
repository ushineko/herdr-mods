# Validation report: spec 031, a chat finds its terminal from any window

- **Spec**: specs/031-chat-terminal-from-any-window.md (issue #64)
- **Date**: 2026-12-02
- **Commits**: 8c2271c (implementation), the commit that closes #64.

## Phase 3: Tests

| Platform | Command | Result |
|---|---|---|
| macOS (mac-laptop) | `npm test` at 8c2271c | 459 tests, 445 pass, 14 skipped, 0 fail |
| Linux (linux-desktop) | `./run-tests.sh` at 8c2271c | 459 tests, 0 fail |
| Windows (win-vm) | `tools/test-windows.sh` at 8c2271c | 459 tests, 432 pass, 27 skipped, 0 fail |

New tests are in `tests/chat-address.test.js` (11). They use the real machine
lists and core ids of mac-laptop and linux-desktop, shortened, and cover:
- a linux-desktop terminal named from the Mac, read in linux-desktop's window;
- a bare Mac terminal read there;
- an address already valid here;
- an unknown machine, including linux-desktop's own work core, which its default
  window doesn't list;
- chats in a space on this computer, and in a remote space;
- `findAddress` choosing the one live agent, and staying put when none or
  several fit.

**Real window:**
- **The #64 case:** a chat opened in the Mac window with only a terminal
  address now shows its agent in linux-desktop's window. Before the change it
  said "ended".
- **Openers (the fork's sandbox, simulated clicks):** Open beside and New chat
  label the agent and pass the same `id` in the chat's props.
- `herdr-app check` passed and `herdr-app status` showed no errors on both
  machines.

## Phase 4: Code quality

- The mapping is two pure functions in `lib/chat-entries.js`, which naruse
  already includes. `main.js` only gathers the data (`mapTerm`).
- `chatIdFor` in naruse repeats nested-tabs' `idFor`: same label, keeping an
  existing one. The two mods don't share code outside `lib/`, and `lib/` may
  not call `hc`.

## Phase 5: Security

- **Dependency scan:** there are no npm dependencies, so there was nothing to
  scan.
- **Inputs:**
  - The machine lists and core id come from the local and remote `hc` as JSON,
    parsed inside `try`.
  - Addresses are only compared and joined. The `hc label` argument is passed
    as an argument list, not through a shell.
  - `exec("hc", …, { on })` runs on the machines this window already connects
    to.

## Phase 5.5: Release safety

Rollback: revert 8c2271c and this commit, then run `install.sh` on each
machine. The `ushi.id` labels that New chat and Open beside add are harmless
to older versions; nested tabs already set them.

Windows: the mapping is pure and tested there. It hasn't been tried in a
Windows window.
