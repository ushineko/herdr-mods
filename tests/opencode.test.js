// OpenCode in the chat (spec 054 R1), from data shaped as the probe recorded it
// (linux-desktop, OpenCode 2.6.4, 2027-01-01).
import { test } from "node:test";
import assert from "node:assert/strict";
import { apiCommand, apiData, titleOf, matchSession, transcriptCalls, toolInput, toolOutput, working, permissionCard, formCard, formAnswer, contextGauge } from "../lib/opencode.js";

const DIR = "/home/u/git/sysadmin";
const SESSIONS = [
  { id: "ses_b", title: "MiniMax H3 setup runbook", location: { directory: DIR }, time: { updated: 30 } },
  { id: "ses_a", title: "Physiology of sleep", location: { directory: DIR }, time: { updated: 20 } },
  { id: "ses_x", title: "MiniMax H3 setup runbook", location: { directory: "/elsewhere" }, time: { updated: 40 } },
];

test("the api command line, and its answer", () => {
  assert.deepEqual(apiCommand("session.prompt", { sessionID: "ses_b" }, { text: "hi" }), ["opencode", ["api", "session.prompt", "--param", "sessionID=ses_b", "-d", "{\"text\":\"hi\"}"]]);
  assert.deepEqual(apiCommand("session.active"), ["opencode", ["api", "session.active"]]);
  assert.deepEqual(apiData('{"data":{"ses_b":{"type":"running"}}}'), { ses_b: { type: "running" } });
  assert.equal(apiData(""), null);
  assert.throws(() => apiData("HTTP 404 Not Found"), /404/);
});

test("a terminal's session: by title in its folder, else ask; a new one, the newest", () => {
  assert.equal(titleOf("OC | MiniMax H3 setup runbook"), "MiniMax H3 setup runbook");
  assert.equal(titleOf("OpenCode"), null);
  assert.deepEqual(matchSession(SESSIONS, { title: "OC | MiniMax H3 setup runbook", directory: DIR }), { id: "ses_b" });
  const twins = [...SESSIONS, { id: "ses_c", title: "Physiology of sleep", location: { directory: DIR }, time: { updated: 10 } }];
  assert.deepEqual(matchSession(twins, { title: "OC | Physiology of sleep", directory: DIR }).ask.map((s) => s.id), ["ses_a", "ses_c"]);
  assert.equal(matchSession(SESSIONS, { title: "OpenCode", directory: DIR }), null, "untitled: not another terminal's session");
  const fresh = [{ id: "ses_new", title: "", location: { directory: DIR }, time: { updated: 50 } }, ...SESSIONS];
  assert.deepEqual(matchSession(fresh, { title: "OpenCode", directory: DIR }), { id: "ses_new" }, "untitled: an untitled session");
  assert.equal(matchSession(SESSIONS, { title: "OC | Nope", directory: DIR }), null);
});

// The probe's turn: a question, a shell command behind a permission, the reply.
const TURN = [
  { id: "m4", type: "idle", outcome: "succeeded", time: { created: 40 } },
  { id: "m3", type: "assistant", time: { created: 30 }, content: [
    { type: "reasoning", text: "The date command printed it." },
    { type: "text", text: "```\nFri Jan  1 08:43:38 PM PST 2027\n```" },
  ] },
  { id: "m2", type: "assistant", time: { created: 20 }, content: [
    { type: "reasoning", text: "I'm just running a simple date command." },
    { type: "tool", id: "call1", name: "shell", state: { status: "completed", input: { command: "date" }, content: [{ type: "text", text: "Fri Jan  1 08:43:38 PM PST 2027\n" }], metadata: { exit: 0 } } },
  ] },
  { id: "m1", type: "user", text: "Run the shell command date.", time: { created: 10 } },
];

test("messages as the transcript's calls, oldest first", () => {
  assert.deepEqual(transcriptCalls(TURN), [
    ["key", "m1"], ["user", "Run the shell command date."],
    ["key", "m2"], ["thought", "I'm just running a simple date command."],
    ["toolUse", "call1", "Bash", { command: "date" }], ["toolResult", "call1", "Fri Jan  1 08:43:38 PM PST 2027\n", false, null],
    ["key", "m3"], ["thought", "The date command printed it."], ["assistant", "```\nFri Jan  1 08:43:38 PM PST 2027\n```"],
    ["key", "m4"],
  ]);
});

test("a running tool has no result yet; a failed command is an error; edits carry their change", () => {
  const running = transcriptCalls([{ id: "m", type: "assistant", time: { created: 1 }, content: [{ type: "tool", id: "c", name: "shell", state: { status: "running", input: { command: "sleep 9" } } }] }]);
  assert.deepEqual(running.filter((c) => c[0] === "toolResult"), []);
  assert.equal(toolOutput("shell", { status: "completed", content: [{ type: "text", text: "no" }], metadata: { exit: 2 } })[1], true);
  const [, , patch] = toolOutput("edit", { status: "completed", input: { path: "/r/README.md", oldString: "a\nb", newString: "a\nc" } });
  assert.equal(patch.filePath, "/r/README.md");
  assert.deepEqual(patch.structuredPatch[0].lines, ["-a", "-b", "+a", "+c"]);
  assert.deepEqual(toolOutput("write", { status: "completed", input: { path: "/r/n.md", content: "hi" } })[2], { filePath: "/r/n.md", type: "create", content: "hi" });
  assert.deepEqual(toolInput({ path: "/r/x", oldString: "a", newString: "b" }), { file_path: "/r/x", old_string: "a", new_string: "b" });
  // Denied at its permission (the probe, 2027-01-01): declined, not failed.
  assert.deepEqual(toolOutput("shell", { status: "error", input: { command: "uname -r" }, error: { type: "aborted", message: "The user declined this tool call" } }), ["", false, "User rejected tool use"]);
  assert.deepEqual(toolOutput("shell", { status: "error", error: { type: "failed", message: "boom" } }).slice(0, 2), ["boom", true]);
});

test("working: until the turn's end (idle) is the newest message", () => {
  assert.equal(working(TURN, false), false);
  assert.equal(working(TURN.slice(1), false), true, "a reply without the end");
  assert.equal(working(TURN, true), true, "the server says it runs");
});

test("a permission request and a question form as the chat's cards", () => {
  const card = permissionCard({ id: "per_1", action: "shell", resources: ["date"], save: ["date *"], source: { type: "tool", id: "call1" } });
  assert.equal(card.title, "Run this command?");
  assert.equal(card.detail, "date");
  assert.deepEqual(card.choices.map((c) => [c.label, c.decision]), [["Allow once", "once"], ["Allow always (date *)", "always"], ["Deny", "reject"]]);
  const form = formCard({ id: "frm_1", title: "Questions", metadata: { kind: "question", tool: { id: "call2" } }, fields: [
    { key: "q0", title: "Tea or coffee", description: "Which would you prefer?", type: "string", custom: true,
      options: [{ value: "Tea", label: "Tea", description: "A warm cup" }, { value: "Coffee", label: "Coffee", description: "A rich cup" }] },
  ] });
  assert.equal(form.fields[0].question, "Which would you prefer?");
  assert.deepEqual(form.fields[0].options.map((o) => o.label), ["Tea", "Coffee"]);
  assert.equal(form.fields[0].custom, true);
  assert.deepEqual(formAnswer(form, { q0: "Tea" }), { q0: "Tea" });
});

test("the context gauge from the usage", () => {
  assert.deepEqual(contextGauge({ window: { measured: 15827, limit: 131072 } }), { used: 15827, limit: 131072, share: 15827 / 131072 });
  assert.equal(contextGauge({}), null);
});
