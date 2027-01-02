# 053 — Clips: a shared clipboard between devices

**Issue**: #94

## Status: INCOMPLETE

## Context

The operator moves snippets between devices that share nothing else: a screenshot
from linux-desktop to send from mac-laptop's Messages, a note typed on the iPhone to
paste on the desktop. deskflow covers the two computers only while both take part, and
never the iPad or iPhone; the fallback today is a "notes to self" chat channel. The web
host (047–052) now moves text and pictures between the devices' clipboards and the
bridge, so a shared place for clips can sit in the dock of every window and page.

## Decisions (operator, 2027-01-01)

- D1 **One store, on linux-desktop**, where the web bridge runs: a folder outside any
  app home (both of its windows share it), `~/.local/share/herdr-clips/`. The web page
  reaches it as the bridge's own files; mac-laptop's desktop app through herdr-core
  (`exec --on` that machine). A machine names the store's machine in
  `~/.config/herdr-mods/clips.json` (`{ "store": "<machine>" }`); without one, the store
  is on that machine itself (linux-desktop needs no file).
- D2 **A dock tab** (`clips`), beside nav, git and jira-viewer: in the desktop's docks,
  the web page's dock, and the phone's Dock view.
- D3 **Kept 7 days unless pinned**, 200 MB in all at most, the oldest unpinned going
  first. A clip can be deleted at any time.
- D4 **What a clip is**: text, a picture, or a file, with where it came from (the
  machine or "iPad", "iPhone" from the page) and when. Each is a folder in the store:
  `clip.json` (`id, kind, name, type, size, from, at, pinned`) and its data, so a
  half-written clip (no `clip.json` yet) is never listed.
- D5 **Across machines in chunks**: herdr-core's `file` commands carry text only and a
  mod's `exec` has no input, so a picture or file goes to another machine's store as
  base64 in arguments of at most 96 KB each (Linux caps one argument at 128 KB), and
  comes back in slices of at most 4 MB (exec's answer is capped at 8 MB).
- D6 **In and out, per device**:

  | | In | Out |
  |---|---|---|
  | Desktop (mac-laptop, linux-desktop) | Paste (the clipboard's text or picture), drop files on the tab, a file picker | Copy (text, and a picture as a picture), Save to Downloads, Open (its default app) |
  | Web page (iPad, iPhone) | paste into the tab's box (text or a picture, 052's paste), a file picker (photos, files) | Copy (text; a picture as a picture where the browser allows), Open: the page's Open / Share / Download sheet (051 D6) |

  The platform's clipboard commands go in one table (`lib/clipboard.js`: pbcopy and
  osascript, wl-copy/wl-paste and xclip, PowerShell), shared with the chat's.

## Requirements

- R1 `lib/clips.js` (pure): a clip's record, the list (newest first, pinned first),
  what retention removes (7 days, 200 MB, pins kept), chunking and names.
- R2 `mods/clips`: the dock tab: the list (a picture as a thumbnail, text's first
  lines, a file's name and size), each with Copy, Open, Save, Pin, Delete; Paste, a
  file picker, and drops to add; new clips from other devices within a few seconds.
- R3 The store: read and written here, or on the store's machine through herdr-core
  (D5); retention applied when a clip is added.
- R4 `lib/clipboard.js`: text and picture in and out of the system clipboard, per
  platform (D6); ushi-naruse's copy and paste use it too.
- R5 The web host: a file picker (`pickFiles`) and a picture copied as a picture
  (`ClipboardItem`) in the shim; the dock lists the tab.
- R6 Docs: the mod's README, the layout's dock entry (`config/herdr-app/`).

## Acceptance criteria

- [ ] A screenshot pasted on linux-desktop shows in mac-laptop's dock within a few
      seconds, and Copy there puts it on the Mac's clipboard as a picture.
- [ ] Text pasted on the iPhone shows on linux-desktop and mac-laptop; Copy puts it on
      their clipboards.
- [ ] A photo picked on the iPad shows everywhere; on the iPhone, Open gives Share and
      Save.
- [ ] A file dropped on the tab on mac-laptop is on linux-desktop's store, and Save
      there puts it in Downloads.
- [ ] A clip older than 7 days goes, a pinned one stays; past 200 MB the oldest
      unpinned goes.
- [ ] A clip being written is never listed half-done.
- [ ] Unit tests (R1, R4's command table) pass on macOS, Linux and Windows.
- [ ] `herdr-app check` passes and `herdr-app status` shows no errors on both machines.

## Progress (2027-01-01)

- Built: `lib/clips.js`, `lib/clipboard.js`, `mods/clips` (store.js, the tab), the web
  host's file picker (`pickFiles`: the browser's picker, uploaded under the app home's
  `data/herdr-web/uploads`) and picture copy (`ClipboardItem`, started inside the tap);
  the web host tells a picture put on the clipboard from one read off it.
- Checked in Chromium through `tailscale serve`: text typed in the tab and a picture
  pasted into its box were in linux-desktop's store and listed with a thumbnail; ✕
  deleted all four test clips; the cache emptied with them.
- mac-laptop's way in and out, driven from a script with the store's own steps: a
  1.6 MB PNG went to linux-desktop in 23 chunks in under a second and came back
  byte for byte.
- Not yet: the tab in the windows and on the devices (the acceptance criteria).

## Test strategy

- Unit (`node --test`): `lib/clips.js` (records, order, retention, chunks) and the
  clipboard command table per platform (which command, which arguments).
- No mock of the host: real clips between mac-laptop, linux-desktop, the iPad and the
  iPhone, checked in the windows (`herdr-app shot`) and the page.
