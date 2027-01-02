# Validation report: spec 054, naruse with OpenCode

- **Spec**: specs/054-naruse-opencode.md (#95)
- **Date**: 2027-01-01
- **Status**: all criteria met. Spec COMPLETE.

## Phase 3: tests

| Machine | Command | Commit | Tests | Pass | Fail |
|---|---|---|---|---|---|
| mac-laptop | `npm test` | 564e604 | 663 | 648 | 0 |
| linux-desktop | `./run-tests.sh` | 564e604 | 663 | 648 | 0 |
| win-vm | `tools/test-windows.sh` | 564e604 | 663 | 627 | 0 |

- `tests/opencode.test.js` (7 tests): the `opencode api` command line and its answer;
  a terminal's session by title and folder, two matches asked, an untitled terminal
  matching only an untitled session; the probe's turn as the transcript's calls (user,
  thinking, a shell call and its result, the reply); a running tool without a result, a
  failed command as an error, a declined call as declined, an edit's and a write's change;
  whether a session works; the permission and form cards and a form's answer; the gauge.
  Built from data shaped as the probe recorded it.
- Real sessions: a throwaway OpenCode terminal in a scratch folder on the local model, in
  the web host's chat on linux-desktop (each criterion, dated in the spec); the
  operator's two OpenCode terminals read only (never sent to); the operator confirmed the
  chat in a desktop window.
- `herdr-app check` passes for ushi-naruse on both machines; `herdr-app status` shows no
  errors.

## Phase 4: code quality

- OpenCode's data shapes are in one pure module (`lib/opencode.js`); the server calls in
  one (`mods/ushi-naruse/opencode.js`); the chat branches on the agent in a few places
  (finding and reading the session, sending, Stop, the cards, the model and gauge), and its
  drawing, search and export take OpenCode's entries as they take the others'.
- The transcript is built again from the newest messages on each read (D4), keyed by
  message, so it needs no incremental bookkeeping; reads are 1 s apart while a turn works
  and 5 s while idle, and finding a session without one is paced at 5 s.
- No refactoring needed.

## Phase 5: security

- `gitleaks dir` on the changed files: no leaks. No new dependencies.
- Every call is `opencode api` through `exec` on the terminal's machine, with values as
  separate arguments (`--param k=v`, `-d <json>`), never a shell string.
- The chat sends only what the person typed or picked; a permission is answered only by a
  tap on its card. Testing's one saved rule (`whoami *`, the scratch folder's project) was
  removed through OpenCode's API, and its list is empty again.
- OpenCode's server listens on 127.0.0.1 only; nothing here opens it further.

## Phase 5.5: release safety

- Additive: a fourth agent for the chat. Rollback: revert the spec 054 commits and run
  `./install.sh` (on linux-desktop with `--link` for the work home); OpenCode terminals
  then open as terminals only, as before.
