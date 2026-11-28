import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// parse.js imports its shared helpers from ./lib/, as install.sh lays the mod out:
// the same layout in a scratch folder.
const dir = mkdtempSync(join(tmpdir(), "naruse-parse-"));
cpSync(new URL("../mods/ushi-naruse/parse.js", import.meta.url), join(dir, "parse.js"));
cpSync(new URL("../lib", import.meta.url), join(dir, "lib"), { recursive: true });
const { Transcript } = await import(join(dir, "parse.js"));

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
