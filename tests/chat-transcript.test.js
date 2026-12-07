import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// parse.js imports its shared helpers from ./lib/, as install.sh lays the mod out:
// the same layout in a scratch folder.
const dir = mkdtempSync(join(tmpdir(), "naruse-parse-"));
cpSync(new URL("../mods/ushi-naruse/parse.js", import.meta.url), join(dir, "parse.js"));
cpSync(new URL("../lib", import.meta.url), join(dir, "lib"), { recursive: true });
const { Transcript } = await import(pathToFileURL(join(dir, "parse.js")).href);

const line = (uuid, type, content) => JSON.stringify({ uuid, type, timestamp: "2026-11-28T12:00:00.000Z", message: { role: type, content } });
const LOG = [
  line("u-1", "user", "first question"),
  line("a-1", "assistant", [{ type: "text", text: "first answer" }]),
  line("u-2", "user", "second question"),
  line("a-2", "assistant", [{ type: "text", text: "second answer" }]),
];
const read = (lines) => { const t = new Transcript("claude"); for (const l of lines) t.feed(l); return t.entries; };

test("Transcript: an entry's key comes from its log line, whatever the read starts at", () => {
  const whole = read(LOG), later = read(LOG.slice(2));
  assert.ok(whole.length >= 4, JSON.stringify(whole.map((e) => e.kind)));
  const key = (ents, text) => ents.find((e) => e.text === text)?.key;
  assert.equal(key(later, "second answer"), key(whole, "second answer"));
  assert.equal(key(later, "second question"), key(whole, "second question"));
  assert.equal(new Set(whole.map((e) => e.key)).size, whole.length, "keys are unique");
});

const call = (id, command) => JSON.stringify({ uuid: `a-${id}`, type: "assistant", timestamp: "2026-11-28T12:00:01.000Z", message: { role: "assistant", content: [{ type: "tool_use", id, name: "Bash", input: { command } }] } });
const result = (id, content, toolUseResult) => JSON.stringify({ uuid: `r-${id}`, type: "user", timestamp: "2026-11-28T12:00:02.000Z", toolUseResult, message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content, is_error: true }] } });
const item = (lines, id) => read(lines).flatMap((e) => e.items ?? []).find((i) => i.id === id);

test("Transcript: a call declined at its prompt is marked declined, not an error", () => {
  const i = item([call("t1", "rm -rf x"), result("t1", "The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file). STOP what you are doing and wait for the user to tell you how to proceed.", "User rejected tool use")], "t1");
  assert.equal(i.stopped, "declined");
  assert.equal(i.error, false);
  assert.equal(i.result, "", "Claude Code's instruction to Claude isn't output");
});

test("Transcript: a call interrupted while it ran keeps its output, marked interrupted", () => {
  const i = item([call("t2", "sleep 60; echo late"), result("t2", "first line\nsecond line\n<error>Command was aborted before completion</error>", { stdout: "first line\nsecond line", stderr: "", interrupted: true, isImage: false })], "t2");
  assert.equal(i.stopped, "interrupted");
  assert.equal(i.error, false);
  assert.equal(i.result, "first line\nsecond line");
});

test("Transcript: a failed call is still an error", () => {
  const i = item([call("t3", "false"), result("t3", "Exit code 1", { stdout: "", stderr: "", interrupted: false })], "t3");
  assert.equal(i.stopped, undefined);
  assert.equal(i.error, true);
});

test("Transcript: a message herdr-core tagged as from another agent is shown, with who sent it", () => {
  const ents = read([line("u-9", "user", '<hc from="mac-laptop/t5r">with a sed range? that seems unreliable.</hc>')]);
  const u = ents.find((e) => e.kind === "user");
  assert.equal(u?.text, "with a sed range? that seems unreliable.");
  assert.equal(u.from, "mac-laptop/t5r");
  const r = read([line("u-8", "user", '<hc from="t3 lead" reach="hc send t3 when done or stuck">Review x.rs</hc>')]).find((e) => e.kind === "user");
  assert.equal(r?.text, "Review x.rs");
  assert.equal(r.from, "t3 lead");
});

test("Transcript: a plain message has no sender; other tag-wrapped injections stay hidden", () => {
  assert.equal(read([line("u-7", "user", "hello")]).find((e) => e.kind === "user").from, undefined);
  assert.equal(read([line("u-6", "user", "<task-notification>x</task-notification>")]).filter((e) => e.kind === "user").length, 0);
});

// Spec 035: the model and effort the session runs, as Claude Code logs them.
const reply = (uuid, model, effort) => JSON.stringify({ uuid, type: "assistant", timestamp: "2026-12-06T12:00:00.000Z",
  ...(effort ? { effort, perTurnEffort: effort } : {}), message: { id: `m-${uuid}`, role: "assistant", model, content: [{ type: "text", text: "ok" }] } });
const localOut = (uuid, out) => line(uuid, "user", `<local-command-stdout>${out}</local-command-stdout>`);
const transcript = (lines) => { const t = new Transcript("claude"); for (const l of lines) t.feed(l); return t; };

test("Transcript: each reply's model and effort", () => {
  const t = transcript([reply("a-1", "claude-opus-5-5", "medium"), reply("a-2", "claude-sonnet-5-5", "high")]);
  assert.equal(t.model, "claude-sonnet-5-5");
  assert.equal(t.effort, "high");
  assert.equal(t.modelName, null);
});

test("Transcript: /effort's and /model's output count before the next reply", () => {
  const t = transcript([
    reply("a-1", "claude-opus-5-5", "medium"),
    localOut("u-1", "Set effort level to low (saved as your default for new sessions): Quick"),
    localOut("u-2", "Set model to `Sonnet 5.5` and saved as your default for new sessions"),
  ]);
  assert.equal(t.effort, "low");
  assert.equal(t.modelName, "Sonnet 5.5");
  assert.deepEqual(t.sets.effort, { value: "low", seq: 2 });
  assert.deepEqual(t.sets.model, { value: "Sonnet 5.5", seq: 3 });
  assert.ok(t.effortSeq === 2 && t.modelSeq === 3);
  // The output is still shown in the chat.
  assert.ok(t.entries.some((e) => e.kind === "output" && /^Set effort level to low/.test(e.text)));
  // The next reply names the model by its id again.
  t.feed(reply("a-2", "claude-sonnet-5-5", "low"));
  assert.equal(t.model, "claude-sonnet-5-5");
  assert.equal(t.modelName, null);
});

test("Transcript: a log without efforts (older Claude) leaves the effort unknown", () => {
  const t = transcript([reply("a-1", "claude-opus-5-5")]);
  assert.equal(t.model, "claude-opus-5-5");
  assert.equal(t.effort, null);
  assert.equal(t.effortSeq, 0);
});

test("Transcript: a model's answer that only says it set the effort changes nothing", () => {
  const t = transcript([reply("a-1", "claude-opus-5-5", "medium"),
    JSON.stringify({ uuid: "a-2", type: "assistant", effort: "medium", message: { id: "m-2", role: "assistant", model: "claude-opus-5-5", content: [{ type: "text", text: "Set effort level to high" }] } })]);
  assert.equal(t.effort, "medium");
  assert.equal(t.sets.effort, undefined);
});
