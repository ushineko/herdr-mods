import { test } from "node:test";
import assert from "node:assert/strict";
import { chatMarkdown, chatHtml, expandHome, cleanName, PLACE_SH, exportSlug, exportFolderName, fenceFor, mermaidSources, toolInput } from "../lib/chat-export.js";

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

test("chat-export: a tool's input", () => {
  assert.equal(toolInput(ENTRIES[6].items[0]), "```sh\nls -la\n```");
  assert.equal(toolInput(ENTRIES[6].items[1]), "`/r/x.js`", "an edit shows its path; its change comes from the patch");
  assert.equal(toolInput({ name: "Write", input: { file_path: "/n.txt", content: "hi" } }), "`/n.txt`\n\n```\nhi\n```");
  assert.equal(toolInput({ name: "Grep", input: { pattern: "x" } }), '```json\n{\n  "pattern": "x"\n}\n```');
});

test("chat-export: Markdown holds every entry, pictures and diagrams linked to files/", () => {
  const md = chatMarkdown(ENTRIES, o((img) => `files/${img.ref}.png`, () => "files/diagram-1.png"));
  for (const want of [
    "# Fix the lag", "*Exported 2026-11-28 09:05 from a Claude chat.*",
    "## You\n\nFix the **lag**\n\n![picture](files/p1.png)",
    "## You (from t3 lead)\n\nwith a sed range?",
    "## You\n\n`/context`",
    "**Context** · opus", "12% · 24k of 200k tokens used", "| Messages | 20k | 10% |",
    "> **Thinking**\n>\n> Looking at the stitch.",
    "![diagram](files/diagram-1.png)", "<summary>Diagram source</summary>",
    "**Bash** · ls\n\n```sh\nls -la\n```\n\n```text\na\nb\n```",
    "Change to `/r/x.js`\n\n```diff\n@@ -1 +1 @@\n-a\n+b\n```",
    "**Bash** · rm · *declined*",
    "**Bash** · make · *error*", "```text\nboom\n```",
    "![picture](files/p2.png)",
    "**Agent** · review · *background task completed*", "Two bugs found",
    "*Conversation compacted*", "We fixed the lag.",
    "```text\nCompacted (12k tokens freed)\n```",
  ]) assert.ok(md.includes(want), `missing:\n${want}\n---\n${md}`);
  assert.ok(!/\/r\/shot\.png\)|data:/.test(md), "no absolute or data pictures in the Markdown");
});

test("chat-export: HTML is one page, pictures inlined, everything escaped", () => {
  const html = chatHtml(ENTRIES, o((img) => `data:image/png;base64,${img.data}`, () => "data:image/png;base64,DDDD"));
  assert.match(html, /^<!DOCTYPE html>/);
  assert.ok(html.includes('<img alt="picture" src="data:image/png;base64,AAAA">'));
  assert.ok(html.includes('<img alt="picture" src="data:image/png;base64,BBBB">'));
  assert.ok(html.includes('<img alt="diagram" src="data:image/png;base64,DDDD">'));
  assert.ok(!html.includes("Diagram source"), "the page shows the diagram as drawn");
  assert.ok(html.includes("Done &lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(!/<script/i.test(html));
  assert.ok(html.includes('<span class="add">+b</span>') && html.includes('<span class="del">-a</span>'));
  assert.ok(html.includes('class="row tool error"'), "a failed call is marked");
  assert.ok(html.includes('class="row thinking"'));
  assert.ok(html.includes("You · from t3 lead"));
  assert.ok(!/src="(?!data:)/.test(html), "nothing outside the page");
});

test("chat-export: a drawing not ready leaves the Mermaid source as code", () => {
  const md = chatMarkdown([ENTRIES[5]], o(() => null, () => null));
  assert.ok(md.includes("```mermaid\ngraph TD\nA-->B\n```"));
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
