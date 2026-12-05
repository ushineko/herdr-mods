# 026 — naruse: export a chat as Markdown or PDF

**Issue**: #59

## Status: COMPLETE

## Context

A naruse chat is read from the agent's session log into a `Transcript`
(`parse.js`): entries of kind `user`, `assistant`, `thinking`, `tools` (items:
`name`, `input`, `result`, `error`, `stopped`, `patch`, `bg`, `images`), `card`
(context, usage, status), `note` (a compaction keeps its `summary`) and
`output` (what a slash command printed). Pictures (pasted, or returned by a
tool) are copied into the app home's cache before they're drawn (`cache()`);
Mermaid diagrams in replies are drawn to pictures there too (`drawDiagram`).

There's no way to keep or share a chat outside the app. The viewer
(cria-file-preview, spec 017) already prints HTML to PDF with the machine's
headless browser and shows Markdown and PDF in a tab.

## Decisions (operator, 2026-11-28)

- Two exports, **Markdown** and **PDF**, from the chat's right-click menu.
- **What goes in:** everything the chat shows, in its order. Tool calls go in
  ~~in full~~ **as one line each** (2026-11-29: full output read as debug noise):
  name, summary, marks; an edit keeps its diff; a question keeps what was asked
  and the answer. Same in both exports. Thinking and notes go in as shown, set apart as on screen.
- **Where:** ~~a folder picker each time~~ (2026-11-29: the system picker opens on
  the machine running the window, and people may be using it from elsewhere). The
  export is built in a temporary folder and opened in a viewer tab at once; a bar
  in the chat offers **Keep**, which asks for a folder and a name in the chat and
  copies it there.
- **Markdown:** the `.md` and everything it shows (pictures, diagrams) in its own
  folder. **PDF:** one self-contained file.
- The result opens in a viewer tab.

## Requirements

- R1 **Menu.** "Export as Markdown…" and "Export as PDF…" end every right-click
  menu in the chat (after a separator), and make up the menu on a right-click in
  the chat's empty space. Not in the side chat (its menu has no export).
- R2 **Temporary, then kept.** An export is built in the app home's cache
  (`data/ushi-naruse/exports/<time>/`); exports over a day old go when the next is
  made. After it opens, a bar under the conversation offers **Keep…** and
  **Discard**. Discard closes its viewer tab and deletes it; a new export does
  the same to the last one if it wasn't kept. Keep opens a dialog in the chat: a folder (typed; `~` is the home;
  made if missing; the last one used is remembered, else `~/docs`) and a name
  (default `<chat>-<YYYY-MM-DD-HHMM>`; `.pdf` added; characters a file name can't
  hold become `-`). The export is copied there; a name already taken gets `-2`,
  `-3`. Enter saves, Esc cancels. Nothing opens on the machine's own screen.
- R3 **Content.** The whole transcript the chat holds (not only the rows loaded
  on screen; not the search's filter; a long log is read from its last 4 MB, and
  the export then says it starts partway), in order, with the chat's title and the export time at
  the top:
  - your messages (a slash command as its command; "from <sender>" when tagged),
    with their pictures;
  - replies, as Markdown; Mermaid stays code in the Markdown (its viewers
    draw it) and is drawn as a picture in the PDF; text that looks like a tag
    outside code (`<pid>`) is escaped in the Markdown so it isn't dropped;
  - thinking, marked "Thinking" and set apart; notes, as a line (a compaction's
    summary with it);
  - every tool call as one line: name, summary, "error", "declined",
    "interrupted", a background task's state; under it an edit's diff (at most
    40 lines), a new file's size (not its text), a background task's result, a
    question's questions with their answers, and any pictures it returned. Not
    its command or output. One-line calls in a row make one list;
  - one heading (Markdown) or label (PDF) per turn, not per piece of a reply;
  - cards: their title and figures as a table; command output as a text block.
- R4 **Markdown.** A folder holding `<chat>.md`, its pictures and diagrams in
  `files/`, linked relatively; no absolute or cache paths in the file. Kept as
  `<folder>/<name>/`.
- R5 **PDF.** One file, kept as `<folder>/<name>.pdf`, self-contained: HTML styled like the chat
  (your messages as bubbles, thinking dimmed, tool calls in monospace boxes,
  diffs coloured), pictures inlined as data, printed by the headless browser
  (`lib/html-pdf.js`: Chrome, Chromium or Puppeteer's chrome-headless-shell on
  macOS and Linux; Edge or Chrome on Windows). The HTML is printed from a
  temporary folder and removed after. The text is made 20 entries at a time with a
  pause between (the app stops a script that runs too long at once), and Markdown's
  emphasis looks at most 300 characters ahead (unbounded, it was quadratic). No browser: a notice says so, and no PDF.
- R6 **Preview.** The result opens in a viewer tab (`openInViewer`) as soon as
  it's made; keeping it says where it was copied.
- R8 **Proofread.** Before an export opens it's checked (`proofread`): code
  blocks that never close, pictures linked but missing, tags outside code
  (Markdown); scripts or pictures not inlined (PDF's page). Problems show in the
  Keep bar ("N problems", a click lists them) and in the log.
- R7 **Cross-platform.** macOS, Linux and Windows; pictures copied and written
  by each platform's program (`sh`/PowerShell), as `cache()` does.

Not in scope: syntax colours in the PDF's code blocks (monospace, uncoloured);
exporting the side chat; the viewer's own convert script (`cria-file-preview`
keeps its copy of the browser lookup).

## Acceptance criteria

- [x] AC1 Both menu items end the entry menus and make up the empty-space menu
      (R1); the side chat's menu has neither. (Operator, in the linux-desktop
      window used from elsewhere; `menuFor` unit test.)
- [x] AC2 An export opens in a viewer tab with the Keep bar; Discard leaves
      nothing outside the cache; Keep twice with one name gives `name` and
      `name-2`; a missing folder is made (R2). (Operator, linux-desktop window;
      Discard checked on disk; `PLACE_SH` unit test for `-2` and the made folder.)
- [x] AC3 Unit tests (`lib/chat-export.js`): every entry kind and tool shape of
      R3 comes out in Markdown and HTML; pictures and diagrams are linked to
      `files/` in Markdown and inlined in HTML; HTML is escaped (a reply with
      `<script>` prints as text).
- [x] AC4 Unit tests (`lib/md-html.js`): headings, paragraphs, emphasis, inline
      code, fenced code, lists (nested, ordered, tasks), quotes, tables, links,
      images and rules.
- [x] AC5 A real chat exported to Markdown: the folder holds the `.md`
      and `files/`; the viewer tab shows it with its pictures (R4, R6). (Window:
      linux-desktop, by the operator; macOS: a real log exported and read back
      outside the window.)
- [x] AC6 The same chat exported to PDF: one file, pictures in it, opened in a
      viewer tab (R5, R6, R7). (Window: linux-desktop, by the operator. The print
      script run outside the window on macOS (Chrome), Linux (Chromium) and
      Windows (Edge).)
- [x] AC7 `npm test` on the Mac, `./run-tests.sh` on linux-desktop,
      `tools/test-windows.sh` for Windows; `herdr-app check` passes.

## Progress

- 2026-11-28: `lib/md-html.js`, `lib/chat-export.js` (Markdown, HTML, the place
  scripts), `lib/html-pdf.js` (print scripts); naruse's menu items, the export
  (`exportChat`), usage card figures (`cardFigures`); `cache` and `drawDiagram`
  split into awaitable `cachePicture` and `diagramFile`. Unit tests pass on macOS
  (290), Linux (376) and Windows (248). Checked outside the window: a real
  session log exported to Markdown and printed to PDF on macOS (69 pages, the
  picture inlined); the print and place scripts on Linux (Chromium) and Windows
  (Edge). Not yet checked in a window: the menu, the folder picker, the viewer
  tab (AC1, AC2, AC5, AC6).
- 2026-11-29: the first real export (linux-desktop, used from elsewhere) opened
  the system's folder picker on that machine's screen, then was stopped by the
  app's script time limit (`inlineHtml`'s bold pattern, quadratic on unmatched
  `**`/`__`) without a notice. Now: no picker (R2, the Keep dialog), bounded
  emphasis patterns, the text made in parts with pauses.
- 2026-11-29: Markdown reviewed by generating from a real log and proofreading:
  51 `## Claude` headings for 5 messages, tool output (PowerShell sources and the
  like) making most of 4,716 lines, a new file's whole text as a diff, questions
  without their answers. Now 691 lines for the same stretch, a heading per turn,
  proofread clean (R8); the PDF printed and read back.
- 2026-11-29: a new export discards the last one not kept. The operator used
  menu, Keep, Discard and both exports in the linux-desktop window: works. Tests:
  macOS 398 pass, Linux 384, Windows 392 (after `chat-transcript.test.js`
  imported `parse.js` by file URL; a plain Windows path failed since 235543d);
  `herdr-app check` passes on the Mac and linux-desktop. Not looked at in a
  window on macOS or Windows.

## E2E

- Export a chat with a pasted picture, a drawn Mermaid diagram, an edit, a
  failed and a declined tool call, thinking, and a `/context` card, to
  Markdown and to PDF; read both in the viewer tab (`herdr-app shot`).
