# 026 — naruse: export a chat as Markdown or PDF

**Issue**: #59

## Status: INCOMPLETE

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
  **in full** (input, output, change, marks), whether or not they're expanded on
  screen. Thinking and notes go in as shown, set apart as on screen.
- **Where:** a folder picker each time; the export goes into a new folder in it.
- **Markdown:** the `.md` and everything it shows (pictures, diagrams) in its own
  folder. **PDF:** one self-contained file.
- The result opens in a viewer tab.

## Requirements

- R1 **Menu.** "Export as Markdown…" and "Export as PDF…" end every right-click
  menu in the chat (after a separator), and make up the menu on a right-click in
  the chat's empty space. Not in the side chat (its menu has no export).
- R2 **Folder.** `pickFolder` asks where; cancelled, nothing happens. The export
  goes into a new folder there, `<chat>-<YYYY-MM-DD-HHMM>` (the chat's title as
  a file-name-safe slug, else `chat`); a name already taken gets `-2`, `-3`.
- R3 **Content.** The whole transcript (not only the rows loaded on screen; not
  the search's filter), in order, with the chat's title and the export time at
  the top:
  - your messages (a slash command as its command; "from <sender>" when tagged),
    with their pictures;
  - replies, as Markdown; a Mermaid block that's been drawn goes in as its
    picture (the Markdown keeps the source beneath it, folded);
  - thinking, marked "Thinking" and set apart; notes, as a line (a compaction's
    summary with it);
  - every tool call: name and summary; its input (a command as a shell block, a
    file's path, else the input as JSON); an edit's change as a diff; its output
    as a text block; "error", "declined", "interrupted"; a background task's
    status and summary; its pictures;
  - cards: their title and figures as a table; command output as a text block.
- R4 **Markdown.** `<folder>/<chat>.md`, pictures and diagrams in
  `<folder>/files/`, linked relatively; no absolute or cache paths in the file.
- R5 **PDF.** `<folder>/<chat>.pdf`, self-contained: HTML styled like the chat
  (your messages as bubbles, thinking dimmed, tool calls in monospace boxes,
  diffs coloured), pictures inlined as data, printed by the headless browser
  (`lib/html-pdf.js`: Chrome, Chromium or Puppeteer's chrome-headless-shell on
  macOS and Linux; Edge or Chrome on Windows). The HTML is printed from a
  temporary folder and removed after. No browser: a notice says so, and no PDF.
- R6 **Preview.** The result opens in a viewer tab (`openInViewer`); a notice
  says where it was written.
- R7 **Cross-platform.** macOS, Linux and Windows; pictures copied and written
  by each platform's program (`sh`/PowerShell), as `cache()` does.

Not in scope: syntax colours in the PDF's code blocks (monospace, uncoloured);
exporting the side chat; the viewer's own convert script (`cria-file-preview`
keeps its copy of the browser lookup).

## Acceptance criteria

- [ ] AC1 Both menu items end the entry menus and make up the empty-space menu
      (R1); the side chat's menu has neither.
- [ ] AC2 Cancelling the folder picker writes nothing; two exports in a minute
      get two folders (R2).
- [x] AC3 Unit tests (`lib/chat-export.js`): every entry kind and tool shape of
      R3 comes out in Markdown and HTML; pictures and diagrams are linked to
      `files/` in Markdown and inlined in HTML; HTML is escaped (a reply with
      `<script>` prints as text).
- [x] AC4 Unit tests (`lib/md-html.js`): headings, paragraphs, emphasis, inline
      code, fenced code, lists (nested, ordered, tasks), quotes, tables, links,
      images and rules.
- [ ] AC5 A real chat exported to Markdown on macOS: the folder holds the `.md`
      and `files/`; the viewer tab shows it with its pictures (R4, R6).
- [ ] AC6 The same chat exported to PDF on macOS, Linux and Windows: one file,
      pictures in it, opened in a viewer tab (R5, R6, R7).
- [ ] AC7 `npm test` on the Mac, `./run-tests.sh` on njv-cachyos,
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

## E2E

- Export a chat with a pasted picture, a drawn Mermaid diagram, an edit, a
  failed and a declined tool call, thinking, and a `/context` card, to
  Markdown and to PDF; read both in the viewer tab (`herdr-app shot`).
