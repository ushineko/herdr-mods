import { test } from "node:test";
import assert from "node:assert/strict";
import { chatMarkdown, chatHtml, markdownBody, questionsAndAnswers, expandHome, cleanName, escapeRawHtml, proofread, PLACE_SH, exportSlug, exportFolderName, fenceFor, mermaidSources } from "../lib/chat-export.js";

const at = new Date(2026, 10, 28, 9, 5);
const pic = { data: "AAAA", ext: "png", ref: "p1" };
const ENTRIES = [
  { kind: "user", text: "Fix the **lag**", images: [pic] },
  { kind: "user", text: "with a sed range?", images: [], from: "t3 lead" },
  { kind: "user", command: true, text: "/context", images: [] },
  { kind: "card", card: "context", model: "opus", pct: 12, used: "24k", max: "200k", cats: [{ name: "Messages", tokens: "20k", pct: 10 }] },
  { kind: "thinking", text: "Looking at the stitch." },
  { kind: "assistant", text: "Here it is:\n\n```mermaid\ngraph TD\nA-->B\n```\n\nand `code`." },
  { kind: "tools", items: [
    { name: "Bash", summary: "ls", input: { command: "ls -la" }, result: "a\nb", error: false, images: [] },
    { name: "Edit", summary: "x.js", input: { file_path: "/r/x.js", old_string: "a", new_string: "b" }, result: "ok", error: false, images: [],
      patch: { file: "/r/x.js", text: "@@ -1 +1 @@\n-a\n+b" } },
    { name: "Bash", summary: "rm", input: { command: "rm x" }, result: "", error: false, stopped: "declined", images: [] },
    { name: "Bash", summary: "make", input: { command: "make" }, result: "boom", error: true, images: [] },
    { name: "Read", summary: "shot.png", input: { file_path: "/r/shot.png" }, result: "", error: false, images: [{ data: "BBBB", ext: "png", ref: "p2" }] },
    { name: "Agent", summary: "review", input: { description: "review", prompt: "look" }, result: "", error: false, images: [],
      bg: { status: "completed", summary: "Two bugs found" } },
  ] },
  { kind: "note", text: "Conversation compacted", compact: true, summary: "We fixed the lag." },
  { kind: "output", text: "Compacted (12k tokens freed)" },
  { kind: "assistant", text: "Done <script>alert(1)</script>" },
];
const o = (picture, diagram) => ({ title: "Fix the lag", kind: "claude", at, picture, diagram });

test("chat-export: names", () => {
  assert.equal(exportSlug("Fix the lag: Café / naruse!"), "fix-the-lag-cafe-naruse");
  assert.equal(exportSlug(""), "chat");
  assert.equal(exportFolderName("Fix the lag", at), "fix-the-lag-2026-11-28-0905");
  assert.equal(fenceFor("x ``` y"), "````");
  assert.deepEqual(mermaidSources(ENTRIES[5].text), ["graph TD\nA-->B"]);
});

test("chat-export: Markdown holds every entry; tool calls are one line each", () => {
  const md = chatMarkdown(ENTRIES, o((img) => `files/${img.ref}.png`, () => "files/diagram-1.png"));
  for (const want of [
    "# Fix the lag", "*Exported 2026-11-28 09:05 from a Claude chat.*",
    "## You\n\nFix the **lag**\n\n![picture](files/p1.png)",
    "## You (from t3 lead)\n\nwith a sed range?",
    "## You\n\n`/context`",
    "**Context** · opus", "12% · 24k of 200k tokens used", "| Messages | 20k | 10% |",
    "## Claude\n\n> **Thinking**\n>\n> Looking at the stitch.",
    "```mermaid\ngraph TD\nA-->B\n```",
    "- **Bash** · ls",
    "- **Edit** · x.js\n\n  Change to `/r/x.js`\n\n  ```diff\n  @@ -1 +1 @@\n  -a\n  +b\n  ```",
    "- **Bash** · rm · *declined*",
    "- **Bash** · make · *error*",
    "- **Read** · shot.png\n\n  ![picture](files/p2.png)",
    "- **Agent** · review · *background task completed*\n\n  Two bugs found",
    "*Conversation compacted*", "> **Summary**\n>\n> We fixed the lag.",
    "```text\nCompacted (12k tokens freed)\n```",
    "Done &lt;script>alert(1)&lt;/script>",
  ]) assert.ok(md.includes(want), `missing:\n${want}\n---\n${md}`);
  for (const gone of ["ls -la", "```sh", "boom", "```json", "Diagram source", "files/diagram-1.png", "<details>"]) assert.ok(!md.includes(gone), `should be gone: ${gone}`);
  assert.equal(md.match(/^## Claude$/gm).length, 1, "one heading per turn: thinking, replies and tool calls after /context are one turn");
  assert.deepEqual(proofread(md, { files: new Set(["p1.png", "p2.png"]) }), []);
});

test("chat-export: a turn's heading isn't repeated across the parts a long chat is made in", () => {
  const state = {};
  const parts = [...markdownBody([ENTRIES[0], ENTRIES[4]], o(() => null, () => null), state), ...markdownBody([ENTRIES[5], ENTRIES[6]], o(() => null, () => null), state)];
  assert.equal(parts.filter((p) => p.startsWith("## Claude")).length, 1);
});

test("chat-export: a long session's export says it starts partway", () => {
  assert.ok(chatMarkdown([], { ...o(() => null, () => null), partial: true }).includes("starts partway"));
  assert.ok(!chatMarkdown([], o(() => null, () => null)).includes("starts partway"));
});

test("chat-export: tags outside code become text; code is left alone", () => {
  assert.equal(escapeRawHtml("read ~/.claude/sessions/<pid>.json, not `<pid>`\n```\n<raw>\n```\n</b>"),
    "read ~/.claude/sessions/&lt;pid>.json, not `<pid>`\n```\n<raw>\n```\n&lt;/b>");
  assert.equal(escapeRawHtml("a < b and 1<2"), "a < b and 1<2");
});

test("chat-export: proofread finds open fences, missing pictures, tags, and pages that fetch", () => {
  assert.deepEqual(proofread("a <pid> b\n![p](files/a.png)\n```\nx <y>\n", { files: new Set() }).map((p) => p.problem),
    ["a tag outside code: <pid>", "a missing picture: files/a.png", "a code block that never closes"]);
  assert.deepEqual(proofread("- item\n\n  ```diff\n  +a\n  ```\n> ```\n> <ok>\n> ```"), []);
  assert.deepEqual(proofread('<img src="https://x/y.png"><script>x</script>', { html: true }).map((p) => p.problem),
    ["a script in the page", "a picture not inlined: https://x/y.png"]);
});

test("chat-export: HTML is one page, pictures inlined, everything escaped", () => {
  const html = chatHtml(ENTRIES, o((img) => `data:image/png;base64,${img.data}`, () => "data:image/png;base64,DDDD"));
  assert.match(html, /^<!DOCTYPE html>/);
  assert.ok(html.includes('<img alt="picture" src="data:image/png;base64,AAAA">'));
  assert.ok(html.includes('<img alt="picture" src="data:image/png;base64,BBBB">'));
  assert.ok(html.includes('<img alt="diagram" src="data:image/png;base64,DDDD">'));
  assert.ok(!html.includes("ls -la") && !html.includes("boom"), "tool calls are one line");
  assert.deepEqual(proofread(html, { html: true }), []);
  assert.ok(html.includes("Done &lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(!/<script/i.test(html));
  assert.ok(html.includes('<span class="add">+b</span>') && html.includes('<span class="del">-a</span>'));
  assert.ok(html.includes('class="row tool error"'), "a failed call is marked");
  assert.ok(html.includes('class="row thinking"'));
  assert.ok(html.includes("You · from t3 lead"));
  assert.ok(!/src="(?!data:)/.test(html), "nothing outside the page");
});

test("chat-export: a drawing not ready leaves the Mermaid source as code", () => {
  const md = chatMarkdown([ENTRIES[5]], o(() => null, () => "files/d.png"));
  assert.ok(md.includes("```mermaid\ngraph TD\nA-->B\n```"), "Markdown keeps Mermaid as code: its viewers draw it");
  const html = chatHtml([ENTRIES[5]], o(() => null, () => null));
  assert.ok(html.includes('<code class="language-mermaid">'));
});

test("chat-export: a usage card's figures come from the caller", () => {
  const e = { kind: "card", card: "usage", usage: {} };
  const md = chatMarkdown([e], { ...o(() => null, () => null), card: () => ({ title: "Usage", subtitle: "max plan", head: ["", ""], rows: [["This week", "40%"]] }) });
  assert.ok(md.includes("**Usage** · max plan") && md.includes("| This week | 40% |"));
  assert.ok(chatMarkdown([{ ...e, loading: true }], o(() => null, () => null)).trim().endsWith("Claude chat.*"), "a card still loading is left out");
});

test("chat-export: a folder and name as typed", () => {
  assert.equal(expandHome("~/docs", "/home/u"), "/home/u/docs");
  assert.equal(expandHome("~", "/home/u"), "/home/u");
  assert.equal(expandHome(" /srv/x ", "/home/u"), "/srv/x");
  assert.equal(expandHome("~\\docs", "C:\\Users\\u"), "C:\\Users\\u\\docs");
  assert.equal(cleanName("lag fix.pdf", "x", ".pdf"), "lag fix");
  assert.equal(cleanName("a/b:c*?", "x"), "a-b-c--");
  assert.equal(cleanName(" . ", "fallback"), "fallback");
});

test("chat-export: keeping copies a PDF or a Markdown folder, made if missing, never over another", { skip: process.platform === "win32" }, async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, readdirSync, existsSync } = await import("node:fs");
  const { execFileSync } = await import("node:child_process");
  const { tmpdir } = await import("node:os");
  const d = mkdtempSync(`${tmpdir()}/naruse-keep-`);
  writeFileSync(`${d}/chat.pdf`, "%PDF");
  mkdirSync(`${d}/md/files`, { recursive: true }); writeFileSync(`${d}/md/chat.md`, "# x"); writeFileSync(`${d}/md/files/p.png`, "png");
  const place = (src, name, ext) => execFileSync("sh", ["-c", PLACE_SH, "place", src, `${d}/kept/sub`, name, ext]).toString().trim();
  assert.equal(place(`${d}/chat.pdf`, "lag", ".pdf"), `${d}/kept/sub/lag.pdf`);
  assert.equal(place(`${d}/chat.pdf`, "lag", ".pdf"), `${d}/kept/sub/lag-2.pdf`);
  assert.equal(place(`${d}/md`, "lag", ""), `${d}/kept/sub/lag`);
  assert.deepEqual(readdirSync(`${d}/kept/sub/lag`).sort(), ["chat.md", "files"]);
  assert.ok(existsSync(`${d}/chat.pdf`), "the temporary export stays for the open tab");
});

test("chat-export: a question to the person keeps what was asked and the answer", () => {
  const item = { name: "AskUserQuestion", summary: "", input: { questions: [{ question: "Which way?" }, { question: "PDF too?" }] }, images: [],
    result: 'Your questions have been answered: "Which way?"="One line each (Recommended)", "PDF too?"="Same as Markdown". You can now continue with these answers in mind.' };
  assert.deepEqual(questionsAndAnswers(item), [["Which way?", "One line each (Recommended)"], ["PDF too?", "Same as Markdown"]]);
  assert.deepEqual(questionsAndAnswers({ ...item, result: null }), [["Which way?", null], ["PDF too?", null]]);
  const md = chatMarkdown([{ kind: "tools", items: [item] }], o(() => null, () => null));
  assert.ok(md.includes("- **AskUserQuestion**\n\n  - Which way? → **One line each (Recommended)**\n  - PDF too? → **Same as Markdown**"), md);
});

test("chat-export: one-line tool calls in a row are one tight list", () => {
  const call = (summary) => ({ name: "Bash", summary, input: { command: "x" }, result: "out", images: [] });
  const md = chatMarkdown([{ kind: "tools", items: [call("a"), call("b")] }, { kind: "assistant", text: "then" }, { kind: "tools", items: [call("c")] }], o(() => null, () => null));
  assert.ok(md.includes("## Claude\n\n- **Bash** · a\n- **Bash** · b\n\nthen\n\n- **Bash** · c"), md);
});

test("chat-export: a new file by its size, a long diff cut short", () => {
  const created = { name: "Write", summary: "n.js", input: {}, images: [], patch: { file: "/n.js", created: true, text: "+a\n+b\n+c" } };
  const long = { name: "Edit", summary: "x.js", input: {}, images: [], patch: { file: "/x.js", text: Array.from({ length: 50 }, (_, i) => `+l${i}`).join("\n") } };
  const md = chatMarkdown([{ kind: "tools", items: [created, long] }], o(() => null, () => null));
  assert.ok(md.includes("New file, 3 lines") && !md.includes("+a"));
  assert.ok(md.includes("  +l39\n  … 10 more lines\n  ```") && !md.includes("+l40"), md);
});
