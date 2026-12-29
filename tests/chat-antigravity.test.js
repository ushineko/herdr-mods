// Antigravity in the chat (spec 044): its log, its questions, its live screen and how
// its log is found, read from a real agy 1.6.0 session (tests/fixtures/antigravity,
// recorded 2026-12-28; account and paths replaced).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, cpSync, mkdirSync, writeFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parsePrompt, menuAtBottom, pickKeys, ownKeys, wantsReply } from "../mods/ushi-naruse/prompt.js";
import { live, runMatches, flat, drawnByAgy, oldReply } from "../mods/ushi-naruse/stream.js";
import * as agy from "../lib/antigravity.js";
import { agentIn, chatEntries, parseAgentLookup } from "../lib/chat-entries.js";

const dir = mkdtempSync(join(tmpdir(), "naruse-agy-"));
cpSync(new URL("../mods/ushi-naruse/parse.js", import.meta.url), join(dir, "parse.js"));
cpSync(new URL("../lib", import.meta.url), join(dir, "lib"), { recursive: true });
const { Transcript } = await import(pathToFileURL(join(dir, "parse.js")).href);

const fixture = (name) => readFileSync(new URL(`fixtures/antigravity/${name}`, import.meta.url), "utf8");
const LOG = fixture("transcript.jsonl").trim().split("\n");
const parse = (lines) => { const t = new Transcript("antigravity"); for (const l of lines) t.feed(typeof l === "string" ? l : JSON.stringify(l)); return t; };
const rows = (t) => t.entries.filter((e) => e.kind === "tools").flatMap((e) => e.items);
const PROBE = "/tmp/agy-probe";

// ---- The log (R3) ---------------------------------------------------------------

test("AC1: messages come without agy's metadata, with who sent them", () => {
  const t = parse(LOG);
  const users = t.entries.filter((e) => e.kind === "user");
  assert.equal(users[1].text, "Run exactly this shell command: touch made.txt && printf 'one\\ntwo\\n' >> notes.txt");
  assert.equal(users[1].from, "t59");
  assert.ok(!t.entries.some((e) => /ADDITIONAL_METADATA|USER_SETTINGS|USER_REQUEST/.test(e.text ?? "")));
});

test("AC1: a turn reads as thinking, one row per call with its result, then the reply", () => {
  const t = parse(LOG.slice(0, 8));
  assert.deepEqual(t.entries.map((e) => e.kind), ["user", "tools", "thinking", "tools", "assistant"]);
  assert.deepEqual(rows(t).map((r) => [r.name, r.summary]), [
    ["Read", `${PROBE}/notes.txt`], ["Edit", `${PROBE}/notes.txt`], ["Run", "sleep 5; seq 1 40"]]);
  assert.equal(rows(t)[0].result, "Showing lines 1-2 of 2\n1: alpha\n2: beta");
  assert.match(rows(t)[2].result, /^1\n2\n3\n[\s\S]*\n40\n$/, "the output only");
  assert.deepEqual([t.model, t.effort], ["gemini-4-neon", "high"]);
});

test("AC1: parallel calls each get their own result", () => {
  const call = (Path) => ({ name: "read_file", args: { Path } });
  const t = parse([
    { step_index: 3, type: "PLANNER_RESPONSE", status: "DONE", tool_calls: [call("/a"), call("/b"), { name: "run_command", args: { CommandLine: "ls" } }] },
    { step_index: 5, type: "GENERIC", status: "DONE", content: "Created At: x\nCompleted At: y\nB" },
    { step_index: 4, type: "GENERIC", status: "DONE", content: "Created At: x\nCompleted At: y\nA" },
  ]);
  assert.deepEqual(rows(t).map((r) => r.result), ["A", "B", null]);
  assert.equal(t.pending().length, 1, "the command still runs");
});

test("AC2: a refused call is declined, a failed command an error, an edit has its change", () => {
  const all = rows(parse(LOG));
  const refused = all.find((r) => r.summary === "echo no");
  assert.deepEqual([refused.stopped, refused.error, refused.result], ["declined", false, ""]);
  const failed = all.find((r) => r.summary === "sleep 8; false");
  assert.deepEqual([failed.error, failed.result], [true, ""]);
  assert.equal(all.find((r) => r.name === "Edit").patch.text, "@@ -1,2 +1,3 @@\n alpha\n beta\n+gamma");
});

test("a new file's row has its text; an interrupted reply says so", () => {
  const t = parse([
    { step_index: 1, type: "PLANNER_RESPONSE", status: "DONE", tool_calls: [{ name: "write_file", args: { Path: "/p/new.txt", Content: "one\ntwo\n", Overwrite: true } }] },
    { step_index: 2, type: "GENERIC", status: "DONE", content: "Created At: x\nCompleted At: y\nok" },
    { step_index: 3, type: "PLANNER_RESPONSE", status: "CANCELED", content: "Rivers" },
  ]);
  assert.deepEqual(rows(t)[0].patch, { file: "/p/new.txt", text: "@@ -0,0 +1,2 @@\n+one\n+two", created: true });
  assert.deepEqual(t.entries.slice(-2).map((e) => e.text), ["Rivers", "Interrupted"]);
});

test("transcript.jsonl's twice-encoded arguments are decoded, others left as they are", () => {
  assert.deepEqual(agy.toolArgs({ CommandLine: '"ls -1"', WaitMsBeforeAsync: "5000" }), { CommandLine: "ls -1", WaitMsBeforeAsync: 5000 });
  const full = { CommandLine: '"quoted" cmd', WaitMsBeforeAsync: 5000 };
  assert.deepEqual(agy.toolArgs(full), full);
});

test("a shortened result says where all of it is", () => {
  const s = "Created At: x\nCompleted At: y\nThe tool's output was truncated due to being too long. You can find the full output in a file at file:///h/steps/2/output.txt.\n\nHere is a preview with the middle of the output truncated:\nCommand exited with code 0.\n\nCommand output:\na\r\nb";
  assert.equal(agy.toolOutput(s), "Shortened; all of it is in /h/steps/2/output.txt\na\nb");
});

// ---- Questions (R4) -------------------------------------------------------------

test("AC3: an approval's question is its own block, the command as written", () => {
  const q = parsePrompt(fixture("approval.txt"), "antigravity");
  assert.match(q.question, /^Requesting permission for:/);
  assert.match(q.question, /~~~~text\ntouch made\.txt && printf 'one\\ntwo\\n' >> notes\.txt\n~~~~/);
  assert.match(q.question, /Run this command\?$/);
  assert.equal(q.options.length, 4);
  assert.deepEqual([q.options[0], q.options[3], q.selected], ["Yes, run command", "No, cancel", 0]);
});

test("AC3: a narrow terminal's wrapped choices are whole, each its own", () => {
  const q = parsePrompt(fixture("approval-narrow.txt"), "antigravity");
  assert.deepEqual(q.options, ["Yes, run command", "Yes, and always allow in this conversation for commands that start with 'sleep'",
    "Yes, and always allow for commands that start with 'sleep' (Persist to settings.json)", "No, cancel"]);
  assert.match(q.question, /~~~~text\nsleep 4\n~~~~/);
  assert.equal(agy.agyFooter(fixture("approval-narrow.txt")), null, "no model named: nothing learned");
});

test("AC3: trusting a folder, and a pick-one question", () => {
  const trust = parsePrompt(fixture("trust.txt"), "antigravity");
  assert.deepEqual(trust.options, ["Yes, I trust this folder", "No, exit"]);
  const q = parsePrompt(fixture("question.txt"), "antigravity");
  assert.equal(q.question, "Question 1/2: What is your favourite colour?");
  assert.deepEqual(q.options, ["red", "green", "blue", "Write-in..."]);
  assert.equal(q.checks, undefined);
});

test("AC3: a pick-any question: space ticks, Enter submits, the write-in opens", () => {
  const q = parsePrompt(fixture("question-many.txt"), "antigravity");
  assert.deepEqual(q.options, ["apple", "pear", "plum", "Write-in..."]);
  assert.deepEqual(q.checks, [false, false, false, null]);
  assert.deepEqual(pickKeys(q, 2), ["down", "down", "space"]);
  assert.deepEqual(pickKeys(q, 3), ["down", "down", "down", "enter"]);
  assert.deepEqual(pickKeys(q, 4), ["enter"]);
  assert.deepEqual(pickKeys({ options: ["a", "b"], selected: 1 }, 0), ["up", "enter"], "other questions as before");
});

test("AC3: your own answer: agy's field is opened first, unless it is already", () => {
  assert.deepEqual(ownKeys(fixture("question.txt"), "antigravity", 0, 3), ["down", "down", "down", "enter"]);
  const open = parsePrompt(fixture("write-in.txt"), "antigravity");
  assert.deepEqual([open.options, open.selected], [["fig", "kiwi", "Write-in..."], 2]);
  assert.deepEqual(ownKeys(fixture("write-in.txt"), "antigravity", 2, 2), []);
  assert.deepEqual(ownKeys("", "claude", 0, 2), ["down", "down"], "Claude Code's as before");
});

test("AC3: only an open menu is one: not the message box, a turn's footer or a refusal", () => {
  for (const f of ["done.txt", "queued.txt", "refused.txt", "model-set.txt"]) {
    assert.equal(menuAtBottom(fixture(f), "antigravity"), null, f);
    assert.equal(parsePrompt(fixture(f), "antigravity"), null, f);
  }
  assert.equal(menuAtBottom(fixture("model.txt"), "antigravity"), "form");
});

test("a plan's approval is asked as a message: the box is open, nothing to pick", () => {
  assert.equal(wantsReply(fixture("plan-review.txt"), "antigravity"), true);
  assert.equal(parsePrompt(fixture("plan-review.txt"), "antigravity"), null);
  for (const f of ["approval.txt", "question.txt", "question-many.txt", "model.txt", "queued.txt"]) assert.equal(wantsReply(fixture(f), "antigravity"), false, f);
  assert.equal(wantsReply(fixture("plan-review.txt"), "claude"), false);
});

// ---- The live screen (R5) -------------------------------------------------------

const RULE = "─".repeat(120);
const screen = (...above) => ["─".repeat(60), ...above, RULE, ">", RULE, "esc to cancel        auto · Gemini Neon · high"].join("\n");

test("AC4: the running command, matching its row, with its time", () => {
  const now = live(fixture("queued.txt"), "antigravity");
  assert.deepEqual(now, { kind: "run", title: "Run sleep 8; false", out: [], time: "2s" });
  assert.ok(runMatches(now, rows(parse(LOG)).find((r) => r.summary === "sleep 8; false")));
});

test("AC4: a reply's text, without thinking, status or tip", () => {
  const now = live(screen("> write", "", "▸ Thought for 11s", "  Counting words...", "", "  A Title", "", "  First line", "  goes on.",
    "⣯  Target word count...", "└ Tip: Use /fork."), "antigravity", "write");
  assert.equal(now.text, "A Title\n\nFirst line goes on.");
});

test("AC4: a finished turn's reply; nothing while it only thinks", () => {
  assert.match(live(fixture("done.txt"), "antigravity").text, /^Read notes\.txt, appended gamma/);
  assert.equal(live(screen("> write", "", "⢿  Generating...", "└ Tip: press f."), "antigravity", "write"), null);
});

test("AC4: the message's own paragraphs are not a reply", () => {
  const sent = "First paragraph\n\nSecond paragraph of it";
  const above = ["> First paragraph", "", "  Second paragraph of it", ""];
  assert.equal(live(screen(...above, "⢿  Working..."), "antigravity", sent), null);
  assert.equal(live(screen(...above, "  The reply", "⢿  Working..."), "antigravity", sent).text, "The reply");
});

test("AC4: a reply whose start scrolled off is a continuation", () => {
  const now = live(["  the rest of it", "", "  and more", "⢿  Working...", RULE, ">", RULE, "esc to cancel"].join("\n"), "antigravity");
  assert.deepEqual([now.text, now.continued], ["the rest of it\n\nand more", true]);
});

test("AC4: a reply with a link to a file is the logged one: agy draws its path", () => {
  const now = live(screen("> go", "", "  Summary in", "  ~/.gemini/brain/5e49-", "  412e/walkthrough.md.", "        1 artifact · /artifact to review"), "antigravity", "go");
  assert.equal(flat(now.text), flat(drawnByAgy("Summary in [walkthrough.md](file:///home/user/.gemini/brain/5e49-412e/walkthrough.md).")));
});

test("AC4: the last turn's reply, still on screen, isn't this turn's", () => {
  const entries = [{ kind: "assistant", text: "Got it:\n\n- **Colour:** blue\n- **Fruits:** fig" }, { kind: "user", text: "next" }];
  assert.equal(oldReply(entries, "Got it:\n\n• Colour: blue\n• Fruits: fig"), true);
  assert.equal(oldReply(entries, "Got it:\n\n• Colour: bl"), true, "cut off");
  assert.equal(oldReply(entries, "Got something else"), false);
});

// ---- Finding the log (R2) -------------------------------------------------------

test("AC5: the log of the conversation a process holds open", { skip: process.platform === "win32" }, async () => {
  const root = join(dir, "antigravity-cli"), ids = ["11111111-aaaa", "22222222-bbbb"];
  mkdirSync(join(root, "presence"), { recursive: true });
  const logs = ids.map((id) => {
    writeFileSync(join(root, "presence", `${id}.lock`), "");
    return join(root, "brain", id, ".system_generated/logs/transcript_full.jsonl");
  });
  const make = (f) => { mkdirSync(join(f, ".."), { recursive: true }); writeFileSync(f, "{}\n"); };
  make(logs[0]);
  // A real process holding the second conversation's lock, as agy does.
  const p = spawn("sh", ["-c", 'exec 9<"$1"; echo up; read x', "sh", join(root, "presence", `${ids[1]}.lock`)], { stdio: ["pipe", "pipe", "inherit"] });
  try {
    await new Promise((r) => p.stdout.once("data", r));
    const find = (cur = "", left = "") => spawnSync("sh", ["-c", agy.AGY_LOCATE_SH, "sh", String(p.pid), "/", cur, left], { encoding: "utf8" }).stdout.trim();
    assert.equal(find(logs[0]), "", "no log yet: not another conversation's");
    make(logs[1]);
    assert.ok(find(logs[0]).endsWith(`brain/${ids[1]}/.system_generated/logs/transcript_full.jsonl`));
    assert.equal(find("", find()), "", "the one the chat left");
  } finally { p.kill(); }
});

// ---- Mode, model, usage (R1, R6, R8) --------------------------------------------

test("AC6: the footer's mode; none from a screen without it", () => {
  assert.equal(agy.agyMode("x\n? for shortcuts            plan · Gemini Neon · high"), "plan");
  assert.equal(agy.agyMode("x\n? for shortcuts            accept-edits · Gemini Neon · high"), "acceptEdits");
  assert.equal(agy.agyMode("x\nesc to cancel    Gemini Neon · high · ⚑ 1 needs you · alt+[ agents"), "default");
  assert.equal(agy.agyMode(fixture("done.txt")), "auto");
  assert.equal(agy.agyMode("x\n? for shortcuts"), null);
  assert.deepEqual(agy.agyFooter(fixture("done.txt")), { mode: "auto", model: "Gemini Neon", effort: "high" });
});

test("AC6: models with their efforts, and the saved one", () => {
  const models = agy.parseModels("Fetching available models...\ngemini-4-neon-high\tGemini Neon (High)\ngemini-4-neon-xhigh\tGemini Neon (XHigh)\ngemini-4-neon-low\tGemini Neon (Low)\ngemini-pro-orchestrator-neon\tOrchestrator (Neon)\n");
  assert.deepEqual(models, [
    { id: "gemini-4-neon", name: "Gemini Neon", efforts: ["low", "high", "xhigh"] },
    { id: "gemini-pro-orchestrator-neon", name: "Orchestrator (Neon)", efforts: [] }]);
  assert.deepEqual(agy.savedModel("Gemini Neon (High)", models), { model: "gemini-4-neon", effort: "high" });
  assert.deepEqual(agy.savedModel("Orchestrator (Neon)", models), { model: "gemini-pro-orchestrator-neon", effort: null });
  assert.equal(agy.savedModel("", models), null);
  assert.equal(agy.joinModel("gemini-4-neon", "low"), "gemini-4-neon-low");
});

test("AC6: usage per group of models", () => {
  const got = agy.parseUsage(fixture("usage.json"));
  assert.deepEqual(got.map((g) => [g.name, g.windows.map((w) => [w.name, Math.round(w.used)])]), [
    ["Gemini Models", [["Weekly", 1], ["5 hours", 2]]], ["Claude and GPT models", [["Weekly", 0], ["5 hours", 0]]]]);
  assert.equal(got[0].windows[0].resets, Date.parse("2027-01-04T19:07:12Z"));
  assert.equal(got[1].windows[0].resets, null);
  assert.equal(agy.parseUsage("not signed in"), null);
});

test("AC6: the saved default model is put back, the rest of the settings kept", { skip: process.platform === "win32" }, () => {
  const f = join(dir, "settings.json");
  const restore = (now, was) => {
    writeFileSync(f, JSON.stringify(now));
    assert.equal(spawnSync("python3", ["-c", agy.AGY_RESTORE_PY, f, was, "0.2"]).status, 0);
    return JSON.parse(readFileSync(f, "utf8"));
  };
  assert.deepEqual(restore({ model: "B", x: [1] }, "A"), { model: "A", x: [1] });
  assert.deepEqual(restore({ model: "B", x: [1] }, ""), { x: [1] });
  assert.deepEqual(restore({ model: "A" }, "A"), { model: "A" });
});

test("agy is a chat agent: recognised, found by its program's name, not offered on Windows", () => {
  assert.equal(agentIn("antigravity agy"), "antigravity");
  assert.equal(agentIn(" zsh legacy-tool"), null);
  assert.deepEqual(parseAgentLookup("agy\t/usr/bin/agy\nantigravity\t/x\n"), { antigravity: "/usr/bin/agy" });
  const agents = [{ key: "antigravity", name: "Antigravity", installed: true, run: ["agy"] }];
  assert.deepEqual(chatEntries({ platform: "linux", python: true, agents }).map((e) => e.label), ["New Antigravity chat"]);
  assert.deepEqual(chatEntries({ platform: "windows", agents }), []);
});
