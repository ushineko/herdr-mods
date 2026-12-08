// Codex in the chat (spec 030): its questions, its live screen and its log, read
// from a real Codex 0.172.0 session (tests/fixtures/codex, recorded 2026-12-02;
// instructions and a file's contents redacted).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parsePrompt, menuAtBottom, queuedView, queueStep, queueAnswer, numberedRow, fullAccessYes } from "../mods/ushi-naruse/prompt.js";
import { live, runMatches } from "../mods/ushi-naruse/stream.js";

const dir = mkdtempSync(join(tmpdir(), "naruse-codex-"));
cpSync(new URL("../mods/ushi-naruse/parse.js", import.meta.url), join(dir, "parse.js"));
cpSync(new URL("../lib", import.meta.url), join(dir, "lib"), { recursive: true });
const { Transcript } = await import(pathToFileURL(join(dir, "parse.js")).href);

const fixture = (name) => readFileSync(new URL(`fixtures/codex/${name}`, import.meta.url), "utf8");
const LOG = fixture("probe-rollout.jsonl").trim().split("\n");
const parse = (lines) => { const t = new Transcript("codex"); for (const l of lines) t.feed(l); return t; };
const rows = (t) => t.entries.filter((e) => e.kind === "tools").flatMap((e) => e.items);
// The last line fed before the approval: the printf cell's call, before its output.
const UNTIL_APPROVAL = LOG.findIndex((l) => l.includes("custom_tool_call") && l.includes("require_escalated")) + 1;

// ---- Questions (R1-R4) ----------------------------------------------------------

test("AC1: a Codex approval's question is its own block, not the chat above it", () => {
  const q = parsePrompt(fixture("approval.txt"), "codex");
  assert.equal(q.question, [
    "Would you like to run the following command?",
    "Environment: local",
    "Reason: The workspace is read-only. May I append the line `gamma` to `notes.txt`?",
    "$ printf '%s\\n' gamma >> notes.txt",
  ].join("\n\n"));
  assert.deepEqual(q.options, [
    "Yes, proceed (y)",
    "Yes, and don't ask again for commands that start with `printf '%s\\n' gamma >> notes.txt` (p)",
    "No, and tell Codex what to do differently (esc)",
  ]);
  assert.equal(q.selected, 0);
});

test("AC1: without a kind, the same screen parses as it always has (Claude)", () => {
  const q = parsePrompt(fixture("approval.txt"));
  assert.match(q.question, /Update available/);
});

test("AC2: the update and trust menus parse as before, and are menus", () => {
  const update = parsePrompt(fixture("update.txt"), "codex");
  assert.equal(update.question, "Update available · 0.172.0 → 0.173.0 Release notes: https://github.com/openai/codex/releases/latest");
  assert.deepEqual(update.options, ["Update now (runs `npm install -g @openai/codex`)", "Skip", "Skip until next version"]);
  const trust = parsePrompt(fixture("trust.txt"), "codex");
  assert.match(trust.question, /^Folder access \/tmp\/naruse-codex-probe\n\nTrust this folder\?/);
  assert.deepEqual(trust.options, ["Trust and continue", "Back to Agent Command Center"]);
  assert.equal(menuAtBottom(fixture("update.txt")), "menu");
  assert.equal(menuAtBottom(fixture("trust.txt")), "menu");
});

test("AC3: a Codex option wrapped onto a second line is one option", () => {
  const screen = [
    "• Running printf '%s\\n' gamma >> notes.txt",
    "",
    "  Would you like to run the following command?",
    "",
    "  $ printf '%s\\n' gamma >> notes.txt",
    "",
    "› 1. Yes, proceed (y)",
    "  2. Yes, and don't ask again for commands that start with `printf '%s\\n'",
    "     gamma >> notes.txt` (p)",
    "  3. No, and tell Codex what to do differently (esc)",
    "",
    "  Press enter to confirm or esc to cancel",
  ].join("\n");
  const q = parsePrompt(screen, "codex");
  assert.equal(q.options[1], "Yes, and don't ask again for commands that start with `printf '%s\\n' gamma >> notes.txt` (p)");
  assert.equal(q.details, undefined);
  assert.equal(q.question, "Would you like to run the following command?\n\n$ printf '%s\\n' gamma >> notes.txt");
});

test("R1: a reply of several paragraphs right above an edit approval stays out of it", () => {
  const screen = [
    "• I'll add the line now.",
    "",
    "  It goes at the end of the file.",
    "",
    "  Would you like to make the following edits?",
    "",
    "  notes.txt (+1 -0)",
    "",
    "› 1. Yes, proceed (y)",
    "  2. No, and tell Codex what to do differently (esc)",
    "",
    "  Press enter to confirm or esc to cancel",
  ].join("\n");
  const q = parsePrompt(screen, "codex");
  assert.match(q.question, /^Would you like to make the following edits\?/);
  assert.doesNotMatch(q.question, /end of the file/);
});

test("AC4: the running command's card ends where the approval starts", () => {
  const r = live(fixture("approval.txt"), "codex");
  assert.equal(r.kind, "run");
  assert.equal(r.title, "Running printf '%s\\n' gamma >> notes.txt");
  assert.ok(!r.out.some((l) => /Would you like|Environment|Reason|Press enter/.test(l)), JSON.stringify(r.out));
});

// ---- The log (R5, R6, R8) ---------------------------------------------------------

test("AC5: a message from another agent is shown, with who sent it", () => {
  const user = parse(LOG).entries.filter((e) => e.kind === "user");
  assert.equal(user.length, 1);
  assert.equal(user[0].from, "f579be4736d99f81edb62e2dbd1c40d6/t5r");
  assert.match(user[0].text, /^First read notes.txt/);
});

test("AC5: one row per command, in order, with its output, as Codex's screen names them", () => {
  const t = parse(LOG);
  assert.deepEqual(rows(t).map((i) => [i.name, i.summary]), [
    ["Read", "notes.txt"],
    ["Read", "CLAUDE.md"],
    ["Ran", "if test -f AGENTS.md; then cat AGENTS.md; fi"],
    ["Ran", "pwd"],
    ["Ran", "printf '%s\\n' gamma >> notes.txt"],
    ["List", "ls -1A"],
    ["Read", "notes.txt"],
  ]);
  for (const i of rows(t)) {
    assert.doesNotMatch(i.summary, /await|tools\.exec_command/);
    assert.doesNotMatch(i.result ?? "", /Script completed|Wall time|chunk_id/);
    assert.equal(i.error, false);
  }
  assert.equal(rows(t)[3].result, "/tmp/naruse-codex-probe\n");
  assert.deepEqual(t.entries.map((e) => e.kind), ["user", "assistant", "tools", "assistant", "tools", "assistant"]);
});

test("AC6: up to the approval, the waiting cell is pending, names its command, and matches the card", () => {
  const t = parse(LOG.slice(0, UNTIL_APPROVAL));
  const waiting = t.pending().filter((i) => i.name !== "Read" && i.name !== "Ran" && i.name !== "List");
  assert.equal(waiting.length, 1);
  assert.match(waiting[0].summary, /^printf '%s\\n' gamma >> notes\.txt$/);
  assert.ok(rows(t).includes(waiting[0]), "the waiting cell is drawn");
  assert.ok(runMatches(live(fixture("approval.txt"), "codex"), waiting[0]));
});

const item = (n, it) => JSON.stringify({ timestamp: `2026-12-02T20:30:0${n}.000Z`, type: "event_msg", payload: { type: "item_completed", item: it } });
const call = (id, input) => JSON.stringify({ timestamp: "2026-12-02T20:30:00.000Z", type: "response_item", payload: { type: "custom_tool_call", name: "exec", call_id: id, input } });
const output = (id, text) => JSON.stringify({ timestamp: "2026-12-02T20:30:09.000Z", type: "response_item", payload: { type: "custom_tool_call_output", call_id: id, output: [{ type: "input_text", text: "Script completed\nWall time 0.1 seconds\nOutput:\n" }, { type: "input_text", text }] } });

test("AC7: a failed command is an error; an edit carries its change; an MCP call names server and tool", () => {
  const t = parse([
    call("c1", 'text(await tools.exec_command({cmd:"false"}))'),
    item(1, { type: "CommandExecution", command: ["/usr/bin/zsh", "-lc", "false"], parsed_cmd: [{ type: "unknown", cmd: "false" }], aggregated_output: "", exit_code: 1, status: "failed" }),
    item(2, { type: "FileChange", changes: { "/tmp/p/new.txt": { type: "add", content: "one\ntwo\n" } }, status: "completed" }),
    item(3, { type: "McpToolCall", server: "github", tool: "search_issues", arguments: { q: "x" }, result: { content: [{ type: "text", text: "3 issues" }] }, status: "completed" }),
    output("c1", '{"exit_code":1,"output":""}'),
  ]);
  const [fail, edit, mcp] = rows(t);
  assert.deepEqual([fail.name, fail.summary, fail.error], ["Ran", "false", true]);
  assert.equal(edit.name, "Edited");
  assert.equal(edit.summary, "/tmp/p/new.txt");
  assert.equal(edit.patch?.file, "/tmp/p/new.txt");
  assert.equal(edit.patch?.created, true);
  assert.deepEqual([mcp.name, mcp.summary, mcp.result], ["github.search_issues", "q: x", "3 issues"]);
  assert.equal(rows(t).length, 3, "the exec cell is not drawn once it has rows");
});

test("AC7: a session that logs exec_command calls gets no rows from its items", () => {
  const t = parse([
    JSON.stringify({ type: "response_item", payload: { type: "function_call", name: "exec_command", call_id: "f1", arguments: JSON.stringify({ cmd: "pwd" }) } }),
    item(1, { type: "CommandExecution", command: ["bash", "-lc", "pwd"], parsed_cmd: [{ type: "unknown", cmd: "pwd" }], aggregated_output: "/tmp\n", exit_code: 0, status: "completed" }),
    JSON.stringify({ type: "response_item", payload: { type: "function_call_output", call_id: "f1", output: "Chunk ID: 1\nWall time: 0.0 seconds\nProcess exited with code 0\nOutput:\n/tmp\n" } }),
  ]);
  assert.deepEqual(rows(t).map((i) => [i.name, i.result]), [["exec_command", "/tmp\n"]]);
});

test("R8: an exec_command result that exited non-zero is an error, without its preamble", () => {
  const t = parse([
    JSON.stringify({ type: "response_item", payload: { type: "function_call", name: "exec_command", call_id: "f1", arguments: JSON.stringify({ cmd: "false" }) } }),
    JSON.stringify({ type: "response_item", payload: { type: "function_call_output", call_id: "f1", output: "Chunk ID: 1\nWall time: 0.0 seconds\nProcess exited with code 1\nOriginal token count: 0\nOutput:\n" } }),
  ]);
  assert.deepEqual(rows(t).map((i) => [i.result, i.error]), [["", true]]);
});

test("R5: an exec cell with no items keeps its row, its result cleaned", () => {
  const t = parse([call("c9", 'text(await tools.exec_command({cmd:"pwd"}))'), output("c9", '{"exit_code":0,"output":"/tmp\\n"}')]);
  assert.deepEqual(rows(t).map((i) => [i.summary, i.result]), [["pwd", '{"exit_code":0,"output":"/tmp\\n"}']]);
});

// ---- The live screen (R7) -----------------------------------------------------------

test("AC8: a reply that starts with a tool verb is text, not a running command", () => {
  const screen = ["› add gamma", "", "• Added gamma to notes.txt and verified it is the third line.", "", "  Nothing else changed.", "", "› Ask Codex to do anything"].join("\n");
  const r = live(screen, "codex");
  assert.equal(r.kind, "text");
  assert.match(r.text, /^Added gamma to notes.txt/);
});

test("R7: a tool head with its output under it is still a tool", () => {
  const screen = ["› go", "", "• Ran pwd", "  └ /tmp/naruse-codex-probe", "", "› Ask Codex to do anything"].join("\n");
  assert.equal(live(screen, "codex").kind, "run");
});

test("R5: a cell still running when its call returns, then waited on, is one row (Codex's wait is not a row)", () => {
  const fn = (type, extra) => JSON.stringify({ type: "response_item", payload: { type, ...extra } });
  const t = parse([
    call("c1", 'text(await tools.exec_command({cmd:"printf delta >> notes.txt"}))'),
    fn("custom_tool_call_output", { call_id: "c1", output: "Script running with cell ID 1\nWall time 31.0 seconds\nOutput:\n" }),
    fn("function_call", { name: "wait", call_id: "w1", arguments: JSON.stringify({ cell_id: "1", yield_time_ms: 60000 }) }),
    item(1, { type: "CommandExecution", command: ["zsh", "-lc", "printf delta >> notes.txt"], parsed_cmd: [{ type: "unknown", cmd: "printf delta >> notes.txt" }], aggregated_output: "", exit_code: 0, status: "completed" }),
    fn("function_call_output", { call_id: "w1", output: [{ type: "input_text", text: "Script completed\nWall time 0.0 seconds\nOutput:\n" }, { type: "input_text", text: '{"exit_code":0,"output":""}' }] }),
  ]);
  assert.deepEqual(rows(t).map((i) => [i.name, i.summary]), [["Ran", "printf delta >> notes.txt"]]);
  assert.equal(t.pending().filter((i) => i.name === "wait").length, 0);
});

test("R1: an edit approval keeps its Description and Destination lines apart", () => {
  const q = parsePrompt(fixture("edit-approval.txt"), "codex");
  assert.equal(q.question, "Would you like to make the following edits?\n\nDescription: Apply proposed file edits\n\nDestination: /tmp/naruse-codex-probe/hello.txt");
  assert.deepEqual(q.options, ["Yes, proceed (y)", "Yes, and don't ask again for these files (a)", "No, and tell Codex what to do differently (esc)"]);
});

test("R5: a waiting cell is named for what it does: an edit by its files, commands by Run", () => {
  const t = parse([
    call("p1", 'text(await tools.apply_patch("*** Begin Patch\\n*** Add File: /tmp/p/hello.txt\\n+hi\\n*** End Patch"))'),
    call("r1", 'text(await tools.exec_command({cmd:"seq 1 80"}))'),
  ]);
  assert.deepEqual(rows(t).map((i) => [i.name, i.summary]), [["Edit", "/tmp/p/hello.txt"], ["Run", "seq 1 80"]]);
});

// ---- Spec 032: async questions, old shapes, odd content ----------------------------

const rItem = (payload) => JSON.stringify({ timestamp: "2026-12-02T21:00:00.000Z", type: "response_item", payload });

test("032 AC5 R4: an async question is the agent asking, and its call is no row", () => {
  const t = parse([
    rItem({ type: "function_call", name: "request_user_input_async", call_id: "q1", arguments: JSON.stringify({ questions: [{ title: "Which?" }] }) }),
    item(1, { type: "AgentMessage", id: "m1", phase: "commentary", delivery: "async", content: [{ type: "text", text: "Two choices to make." }],
      questions: [{ title: "Which database?", options: ["Postgres", "SQLite"] }, { title: "Keep the cache?", options: ["Yes", "No"] }] }),
    rItem({ type: "function_call_output", call_id: "q1", output: '{"accepted":true}' }),
  ]);
  assert.deepEqual(rows(t), []);
  const said = t.entries.filter((e) => e.kind === "assistant");
  assert.equal(said.length, 1);
  assert.equal(said[0].text, "Two choices to make.\n\n**Which database?**\n\n- Postgres\n- SQLite\n\n**Keep the cache?**\n\n- Yes\n- No");
  assert.equal(t.pending().length, 0);
});

test("032 AC5 R5: a web search without a call id is a finished row named by its query", () => {
  const t = parse([rItem({ type: "web_search_call", status: "completed", action: { type: "search", query: "codex rollout format" } })]);
  assert.deepEqual(rows(t).map((i) => [i.name, i.summary, i.result]), [["web_search", "codex rollout format", ""]]);
  assert.equal(t.pending().length, 0);
});

test("032 AC5 R5: tool_search_output ends its call", () => {
  const t = parse([
    rItem({ type: "tool_search_call", call_id: "s1", arguments: JSON.stringify({ query: "github" }) }),
    rItem({ type: "tool_search_output", call_id: "s1", output: "3 tools" }),
  ]);
  assert.deepEqual(rows(t).map((i) => [i.summary, i.result]), [["github", "3 tools"]]);
  assert.equal(t.pending().length, 0);
});

test("032 AC5 R5: an apply_patch call is Edit and its files", () => {
  const t = parse([rItem({ type: "custom_tool_call", name: "apply_patch", call_id: "p1", input: "*** Begin Patch\n*** Update File: src/a.js\n@@\n-x\n+y\n*** Add File: src/b.js\n+z\n*** End Patch" })]);
  assert.deepEqual(rows(t).map((i) => [i.name, i.summary]), [["Edit", "src/a.js, src/b.js"]]);
});

test("032 AC5 R6: a message whose content is a string neither throws nor drops what follows", () => {
  const t = parse([
    rItem({ type: "message", role: "assistant", content: "plain text reply" }),
    rItem({ type: "message", role: "user", content: "plain text ask" }),
    rItem({ type: "message", role: "assistant", content: [{ type: "output_text", text: "after" }] }),
  ]);
  assert.deepEqual(t.entries.map((e) => [e.kind, e.text]), [["assistant", "plain text reply"], ["user", "plain text ask"], ["assistant", "after"]]);
});

test("032 AC4 R3: a captured working screen gives no text from its status line", () => {
  const r = live(fixture("working.txt"), "codex");
  assert.notEqual(r?.kind, "text");
  assert.doesNotMatch(JSON.stringify(r), /Working|esc to interrupt|background terminal/);
});

test("032 R3: another status header ending in (… esc to interrupt) is status, not text", () => {
  const screen = ["› go", "", "• Ran pwd", "  └ /tmp", "", "• Inspecting the repository (12s • esc to interrupt)", "", "› Ask Codex to do anything"].join("\n");
  const r = live(screen, "codex");
  assert.equal(r.kind, "run");
  assert.equal(r.title, "Ran pwd");
});

// ---- Spec 036: Full Access from the chat, answering queued questions ---------------

test("036 AC1 R1: Full Access is row 3 of /permissions, and its dialog's Yes is 1", () => {
  assert.equal(numberedRow(fixture("permissions.txt"), /^Full Access\b/), "3");
  assert.equal(numberedRow(fixture("permissions.txt"), /^Read Only\b/), "4");
  assert.equal(fullAccessYes(fixture("full-access.txt")), "1");
  // No dialog on screen: nothing to press.
  assert.equal(fullAccessYes(fixture("permissions.txt")), null);
});

const QUEUED = fixture("queued-rollout.jsonl").trim().split("\n");
const COLOR = "What’s your favorite color?", FRUIT = "What’s your favorite fruit?", SEASON = "What’s your favorite season?";

test("036 AC2 R2 R3: queued questions keep their options, answers come from the log", () => {
  const t = parse(QUEUED);
  const asks = t.entries.filter((e) => e.asks);
  assert.equal(asks.length, 1);
  const a = asks[0].asks;
  assert.deepEqual(a.questions.map((q) => [q.title, q.options, q.answer]), [
    [COLOR, ["Red", "Blue"], null],
    [FRUIT, ["Apple", "Pear"], "mango"],
    [SEASON, ["Summer", "Winter"], "late autumn"],
  ]);
  // Codex writes the questions into its text too: not repeated above them.
  assert.equal(a.intro, "");
  // The turn ended: what's unanswered can't be answered any more.
  assert.equal(a.open, false);
  // The replies are no messages of their own.
  const users = t.entries.filter((e) => e.kind === "user");
  assert.equal(users.length, 1);
  assert.ok(!users.some((e) => /send_user_message_question_reply/.test(e.text)));
});

test("036 AC2: the questions stay open until the turn ends", () => {
  const t = parse(QUEUED.slice(0, QUEUED.findIndex((l) => l.includes('"task_complete"'))));
  assert.equal(t.entries.find((e) => e.asks).asks.open, true);
});

test("036 AC3 R2: the keys to reach and answer each queued question", () => {
  const queued = fixture("queued.txt"), first = fixture("answer-first.txt"), second = fixture("answer-second.txt"), last = fixture("answer-last.txt");
  // Closed: open it.
  assert.equal(queuedView(queued).open, false);
  for (const title of [COLOR, FRUIT, SEASON]) assert.deepEqual(queueStep(queued, title), { keys: ["shift+left"], back: false });
  // Open on the first: answer it there, or go on to the next.
  const v = queueStep(first, COLOR).view;
  assert.deepEqual(v.options, ["Red", "Blue", "Other"]);
  assert.deepEqual(queueAnswer(v, "Blue"), { keys: ["2"], text: null });
  assert.deepEqual(queueAnswer(v, null, "green"), { keys: ["3"], text: "green" });
  assert.equal(queueAnswer(v, "Purple"), null);
  assert.deepEqual(queueStep(first, FRUIT), { keys: ["shift+left"], back: false });
  // On the second: forward to the third, back to the first once going back.
  assert.ok(queueStep(second, FRUIT).view);
  assert.deepEqual(queueStep(second, SEASON), { keys: ["shift+left"], back: false });
  assert.deepEqual(queueStep(second, COLOR, true), { keys: ["shift+right"], back: true });
  // The only one left: nothing else to reach.
  assert.ok(queueStep(last, COLOR).view);
  assert.equal(queueStep(last, FRUIT), null);
  // No queue on screen.
  assert.equal(queueStep(fixture("done.txt"), COLOR), null);
});

test("036 AC4 R4: the queue is neither reply text nor a terminal question", () => {
  for (const f of ["queued.txt", "answer-first.txt", "answer-second.txt", "answer-last.txt"]) {
    const s = fixture(f);
    const l = live(s, "codex");
    assert.ok(!/Queued|\d+ questions?\b|shift\+|favorite|enter submit/.test(l?.text ?? ""), `${f}: ${l?.text}`);
    assert.equal(parsePrompt(s, "codex"), null, f);
  }
  assert.ok(parsePrompt(fixture("approval.txt"), "codex"));
});
