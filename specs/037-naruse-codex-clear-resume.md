# 037 — naruse with Codex: /clear, /new, /fork and /resume move the chat

**Issue**: #75

## Status: COMPLETE

## Context

The operator reported that `/clear` sent from a Codex chat resets the terminal
but not the chat. Reproduced on linux-desktop on 2026-12-14 with Codex 0.177.3
(`/tmp/naruse-codex-probe`) and the operator's own Codex chat (`aiq_agent_go`).

The chat finds the rollout to follow with `lib/codex-locate.js` (spec 032 R1):
the rollouts open in the Codex process tree or in a `codex app-server` daemon for
the folder. It keeps the one followed now while that one is open. Codex has since
changed in two ways:

- **The shared app-server daemon keeps every rollout it has opened.** After
  `/clear`, the old thread's rollout stays open. No new rollout exists until the
  first message; after it, the old and new rollouts are both open. The chat keeps
  the old one, because it is still open.
- **Some Codex processes hold no rollout open between writes.** The operator's
  Codex, started on 2026-12-08, held none, so the script found nothing, and the
  chat kept the old thread. Its threads table had the new thread
  (`created_at` at the `/clear`), and the new rollout was written at the first
  message, 2 minutes later.

`/resume <id>` from the chat (the `/resume` picker sends it) has the same
problem: the thread followed now stays open.

## Requirements

- **R1 — /clear and /new empty the chat and follow the new thread.** When the chat
  sends `/clear` or `/new` to Codex, it drops the transcript and says
  "Codex is ready. Type your first message below.". It remembers the rollout it
  left. From then on, the finder counts only rollouts written after the left
  one's last write. It still prefers the one followed now while that is open, as
  before. It never returns the left one or an older open thread of the folder.
- **R2 — A Codex holding no rollout open.** Where open files can be seen but none
  fits, and the chat has left a rollout, the finder takes the newest rollout for
  the folder written after the left one. With nothing left, it returns nothing,
  as before.
- **R3 — /resume <id> follows that thread.** When the chat sends `/resume <id>`
  (a thread id), the finder takes the rollout named with that id first, open or
  not, and on Windows whatever its write time.
- **R4 — /fork.** The chat leaves the current rollout, as for `/clear`, but keeps
  showing it until the fork's rollout is written.
- **R5 — Windows.** The PowerShell finder follows R1 to R3 with write times (it
  cannot see open files).
- **R6 — Nothing else changes.** Claude Code chats, Codex chats that send none of
  these commands, and every existing test are unchanged. A stale lookup started
  before the command is dropped.

## Acceptance criteria

- [x] AC1 — Unit (POSIX): a daemon holding an older rollout and the left one
  gives nothing for the left one; once a new rollout is written, the new one,
  whether or not the left one is passed as the one followed now (R1)
  (`tests/codex-locate.test.js`).
- [x] AC2 — Unit (POSIX): a Codex with nothing open and a left rollout gives
  nothing, then the folder's newest counting rollout written after it. Other
  folders and subagents' rollouts are not taken (R2).
- [x] AC3 — Unit (POSIX): `/resume <id>` gives that thread's rollout, though not
  open and older; an unknown id falls back to the usual answer (R3).
- [x] AC4 — Unit (Windows): after the left rollout, nothing until a newer one is
  written, then that one; an asked-for id's rollout written before Codex started
  (R5).
- [x] AC5 — All unit tests pass: `npm test` (Mac), `./run-tests.sh`
  (linux-desktop), `tools/test-windows.sh` (win-vm) (R6). Mac and Linux: 0
  fail. win-vm: one failure, hayami's integration test ("the port does not
  answer"), which needs hayami's service on that machine and which this change
  does not touch. Accepted by the operator, 2026-12-14.
- [x] AC6 — `herdr-app check` passes for ushi-naruse; `herdr-app status` shows
  no errors.
- [x] AC7 — Real window: `/clear` sent from a Codex chat empties the chat; the
  first message after it shows in the chat as the new thread, and the old
  thread's messages don't come back (R1, R2).

## E2E

From the Mac window, on a Codex chat on linux-desktop: send a message, `/clear`,
then another message. The chat empties at `/clear` and then shows only the new
message and its reply.

Windows: Codex chats are not supported in a Windows window (`sdk.js`); the
PowerShell finder is tested by the unit tests only.

## Progress

- 2026-12-14: reproduced. Throwaway Codex 0.177.3: after `/clear`, the daemon
  held the old rollout; after the next message, both. Operator's Codex: no
  rollout open; the 0.177 finder returned nothing, given the old one as current.
- Implemented. `lib/codex-locate.js`: arguments `$4` (the left rollout) and `$5`
  (a thread id); `source.js` `locate(…, { left, thread })`; `main.js`
  `threadMoved`, called after a command is sent, and a `moves` count that drops
  a lookup in flight.
- Checked by hand on linux-desktop with the new script: the operator's Codex,
  given the old rollout as left, gives today's new rollout.
- Real window (the Mac window, chat on `linux-desktop-default`, Codex 0.177.3):
  `hi`, then `/clear` from the chat. The chat showed "Codex is ready. Type your
  first message below."; the next message and its reply ("four") showed alone,
  from the new rollout. An earlier attempt showed no change. The chat's first
  Enter on `/clear` only turns it into a chip, and a second Enter sends it, so
  that attempt likely never sent the command. Not confirmed.
