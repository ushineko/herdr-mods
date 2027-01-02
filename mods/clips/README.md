# clips

A shared clipboard between devices, as a dock tab (spec 053). Drop text, a picture or
a file in on one device; it shows on every other within a few seconds. For what the
usual ways don't reach: a screenshot from linux-desktop to send from mac-laptop, a
note typed on the iPhone to paste on the desktop.

## Where the clips are

One store, on one machine: `~/.local/share/herdr-clips/` there, a folder per clip
(`clip.json` and its data). On every other machine, name that machine as herdr-core
knows it in `~/.config/herdr-mods/clips.json` (see `config/clips.example.json`):

```json
{ "store": "linux-desktop-default" }
```

Without the file, the store is on the machine itself. The store's machine needs `sh`
and `base64` (macOS or Linux); a Windows machine can use a store elsewhere. The web
host's pages use the store on the bridge's machine.

A clip is kept 7 days unless pinned, 200 MB in all at most (the oldest unpinned go first).

## Use

Add it to a dock with the dock's **+** (Clips).

- **Add**: type or paste into the box and press Enter (a picture pasted into the box
  is added as a picture), **Paste** (the clipboard's text or picture; on the desktop),
  **File…** (the picker; photos on an iPhone or iPad), or drop files on the tab.
- **Copy**: text, or a picture as a picture (macOS: osascript; Linux: wl-copy or xclip;
  Windows: PowerShell). **Open**: its default app; in the web host, the device's
  Open / Share / Download. **Save**: to Downloads (the desktop). **Pin**: keep it past
  7 days. **✕**: delete it.
