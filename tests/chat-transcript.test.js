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
  const ents = read([line("u-9", "user", '<hc from="njv-mbp-m1/t5r">with a sed range? that seems unreliable.</hc>')]);
  const u = ents.find((e) => e.kind === "user");
  assert.equal(u?.text, "with a sed range? that seems unreliable.");
  assert.equal(u.from, "njv-mbp-m1/t5r");
  const r = read([line("u-8", "user", '<hc from="t3 lead" reach="hc send t3 when done or stuck">Review x.rs</hc>')]).find((e) => e.kind === "user");
  assert.equal(r?.text, "Review x.rs");
  assert.equal(r.from, "t3 lead");
});

test("Transcript: a plain message has no sender; other tag-wrapped injections stay hidden", () => {
  assert.equal(read([line("u-7", "user", "hello")]).find((e) => e.kind === "user").from, undefined);
  assert.equal(read([line("u-6", "user", "<task-notification>x</task-notification>")]).filter((e) => e.kind === "user").length, 0);
});
