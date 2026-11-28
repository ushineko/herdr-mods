import { test } from "node:test";
import assert from "node:assert/strict";
import { live, flat, spinnerVerb, runMatches } from "../mods/ushi-naruse/stream.js";

const RULE = "─".repeat(60);
const box = [RULE, "❯ ", RULE, "  ⏵⏵ bypass permissions on (shift+tab to cycle)"];
const NOTICE = " ".repeat(60) + "Update available! Run: brew upgrade claude-code";

test("live: an update notice over the message box is not part of the reply", () => {
  const screen = ["❯ fix it", "", "⏺ The fix is in. Tests pass.", "  Next I'll install it.", NOTICE, ...box].join("\n");
  assert.deepEqual(live(screen, "claude"), { kind: "text", text: "The fix is in. Tests pass. Next I'll install it.", raw: ["The fix is in. Tests pass.", "Next I'll install it."] });
});

test("live: nor in a running command's output", () => {
  const screen = ["❯ check", "", "⏺ Bash(ls)", "  ⎿  a.js", "     b.js", NOTICE, ...box].join("\n");
  const r = live(screen, "claude");
  assert.equal(r.kind, "run");
  assert.ok(!r.out.some((l) => /Update available/.test(l)), JSON.stringify(r.out));
});

test("live: a reply's own indented lines stay; without a notice nothing changes", () => {
  const screen = ["❯ show", "", "⏺ Here:", "", "  ```", "      deep()", "  ```", ...box].join("\n");
  assert.match(live(screen, "claude").text, /deep\(\)/);
  const plain = ["❯ hi", "", "⏺ Hello.", ...box].join("\n");
  assert.equal(live(plain, "claude").text, "Hello.");
});

test("flat: the screen's rendering of a reply equals the log's Markdown", () => {
  const log = "See [the docs](https://example.com/a) for **details**:\n\n| a | b |\n|---|---|\n| 1 | 2 |";
  const screen = "⏺ See the docs for details:\n\n  ┌───┬───┐\n  │ a │ b │\n  ├───┼───┤\n  │ 1 │ 2 │\n  └───┴───┘";
  assert.equal(flat(screen), flat(log));
  assert.equal(flat("a hard-wrapped long/path/to/some-\nfile.js"), flat("a hard-wrapped long/path/to/some-file.js"));
});

const turn = (...lines) => ["❯ do it", "", ...lines].join("\n");

test("live: a reply that starts with a function call is text; a tool's call line is a call", () => {
  assert.equal(live(turn("⏺ parsePrompt() returns the question it read."), "claude").kind, "text");
  assert.equal(live(turn("⏺ helper(x) does the rest of it"), "claude").kind, "text");
  assert.equal(live(turn("⏺ Bash(npm test)"), "claude").kind, "run");
  assert.equal(live(turn("⏺ Bash(npm test)", "  ⎿  Running…"), "claude").kind, "run");
  assert.equal(live(turn("⏺ claude-artifacts - get_artifact (MCP)(slug: \"x\")"), "claude").kind, "run");
  assert.equal(live(turn("⏺ helper(a, b)"), "claude").kind, "run", "an unknown name, the call alone on its line");
});

test("live: only the summary line's exact form is a running tool", () => {
  assert.equal(live(turn("⏺ I looked at the code.", "  Ran 2 shell commands"), "claude").kind, "run");
  assert.equal(live(turn("⏺ Searched for 1 pattern, read 3 files (ctrl+o to expand)"), "claude").kind, "run");
  assert.equal(live(turn("⏺ Running 1 shell command…"), "claude").kind, "run");
  assert.equal(live(turn("⏺ That's done: the fix is in and", "  updated both files."), "claude").kind, "text");
  assert.equal(live(turn("⏺ Read the spec first: it says", "  Read 2 files before the tools are done."), "claude").kind, "text");
});

test("live: a tool's output runs on across blank lines; text after it is back at the reply's depth", () => {
  const run = live(turn("⏺ Show the log", "  ⎿  first line", "", "     after a blank"), "claude");
  assert.equal(run.kind, "run");
  assert.ok(run.out.includes("after a blank"), JSON.stringify(run.out));
  const text = live(turn("⏺ Show the log", "  ⎿  first line", "", "     after a blank", "", "  Then I fixed it."), "claude");
  assert.deepEqual(text, { kind: "text", text: "Then I fixed it." });
});

test("spinnerVerb: Claude Code's spinner word while it works, not a finished turn's line", () => {
  const box = ["", "─".repeat(20), "❯ ", "─".repeat(20)];
  assert.equal(spinnerVerb(["⏺ A reply", "", "✳ Concocting… (1m 4s · ↓ 4.9k tokens · thought for 1s)", "  ⎿  Tip: x", ...box].join("\n")), "Concocting");
  assert.equal(spinnerVerb(["✻ Worked for 2m 55s · done 12:29 PM", "", "· Herding cats… (3s)", ...box].join("\n")), "Herding cats", "a custom verb, spaces and all");
  assert.equal(spinnerVerb(["⏺ Galloping… (a reply, not the spinner)", "✻ Worked for 2m 55s · done 12:29 PM", ...box].join("\n")), null);
  assert.equal(spinnerVerb(""), null);
});

test("runMatches: the running card is the logged call it shows", () => {
  const bash = { name: "Bash", summary: "Write \"one\" to a.txt", input: { command: "echo one > /tmp/naruse-probe/a.txt", description: "Write \"one\" to a.txt" } };
  // Claude Code's full-screen view: the description as the title, "$ command" under it.
  assert.ok(runMatches(live(turn("⏺ Write \"one\" to a.txt", "  ⎿  $ echo one > /tmp/naruse-probe/a.txt"), "claude"), bash));
  // The classic view: Bash(command).
  assert.ok(runMatches({ title: "Bash(echo one > /tmp/naruse-probe/a.txt)", out: [] }, { ...bash, summary: "", input: { command: bash.input.command } }));
  // A read, its path shown relative.
  assert.ok(runMatches({ title: "Read(mods/ushi-naruse/main.js)", out: [] }, { name: "Read", summary: "/Users/me/git/herdr-mods/mods/ushi-naruse/main.js", input: { file_path: "/Users/me/git/herdr-mods/mods/ushi-naruse/main.js" } }));
  // Another call: no.
  assert.ok(!runMatches({ title: "Write \"two\" to b.txt", out: ["$ echo two > /tmp/naruse-probe/b.txt"] }, bash));
  assert.ok(!runMatches(null, bash));
});
