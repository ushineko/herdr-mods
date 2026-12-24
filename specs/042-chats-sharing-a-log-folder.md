# 042 — Chats on one project's logs each see every change to the folder

> **Note**: This work has no associated issue tracker ticket. Consider creating one for traceability.

## Status: COMPLETE

## Context

Operator, 2026-12-24: a chat lagged behind its Claude terminal again. The agent was
idle, and the chat was missing its last reply (that the merge wasn't done). The reply
was in the session log (written 14:59:48), so the chat had not read the log again.

On linux-desktop, four Claude terminals in one project (its stack's agent and three
chats' agents) log to the same folder, and each chat watches it with the app's
`watchFolder`. The app keeps one list of changes per folder. It hands a change to the
calls waiting at that moment and clears the list. A chat busy reading its log when
the reply was written was not waiting: the change went to another chat, and this one
waited for a change that never came, because its agent was idle.

## Requirements

- **R1.** Every change a chat's watch of a folder is told of is counted for that
  folder, in the mod (`lib/folder-changes.js`), and wakes every chat waiting on it.
- **R2.** A chat reading its log notes the count before the read. After the read it
  reads again at once if the count moved, else it waits for its own watch or the
  next counted change, whichever comes first. Its own watch is kept, not started
  again, when the other wins.
- **R3.** A task's output folder (`wakeOnChange`) is followed the same way.
- **R4.** Unchanged: a log on another machine (read after activity), a watch the app
  refuses (waits for activity), at most one pending watch per folder per chat.

## Acceptance criteria

- [x] AC1 Unit tests: a change counted by one watcher wakes another one waiting, and
  one counted while a watcher was busy is seen when it next asks
  (`tests/folder-changes.test.js`).
- [x] AC2 `npm test` passes, apart from the hayami-ws integration test (needs the
  hayami service).
- [x] AC3 Real window, linux-desktop: with several chats on one project, a chat shows
  its agent's last reply once the agent is idle, over a few turns (operator: "works").

## Rollback

Revert the commit and run `./install.sh ushi-naruse`.
