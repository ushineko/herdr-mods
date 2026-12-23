import { test } from "node:test";
import assert from "node:assert/strict";
import { commandKind, agentProgram } from "../lib/chat-commands.js";

test("commandKind: by source, as current Claude Code sends it", () => {
  assert.equal(commandKind({ name: "deploy", description: "Ship it (user)", source: "user", descriptionEnding: " (user)" }), "skill");
  assert.equal(commandKind({ name: "lint", description: "Lint", source: "project" }), "skill");
  assert.equal(commandKind({ name: "pdf", description: "PDFs (claude.ai sync)", source: "synced", aliases: ["anthropic-skills:pdf"] }), "skill");
  assert.equal(commandKind({ name: "research", description: "x (dynamic workflow)", builtin: true, source: "workflow" }), "skill");
});

test("commandKind: a bundled skill is builtin with a menu description; a built-in command is not", () => {
  assert.equal(commandKind({ name: "code-review", description: "Review the diff", builtin: true, menuDescription: "Review for bugs" }), "skill");
  assert.equal(commandKind({ name: "compact", description: "Free up context", builtin: true }), "harness");
  assert.equal(commandKind({ name: "clear", description: "Start over" }), "harness");
});

test("commandKind: plugins and MCP before source", () => {
  assert.equal(commandKind({ name: "tools:fmt", description: "Format", source: "plugin" }), "plugin");
  assert.equal(commandKind({ name: "kit:research", description: "x (claude.ai sync)", source: "synced" }), "plugin");
  assert.equal(commandKind({ name: "mcp__db__query", description: "Query", source: "user" }), "mcp");
  assert.equal(commandKind({ name: "db:prompt (MCP)", description: "A prompt" }), "mcp");
  assert.equal(commandKind({ name: "prompt", description: "A prompt (MCP)" }), "mcp");
});

test("commandKind: older Claude Code, only the description's scope", () => {
  assert.equal(commandKind({ name: "deploy", description: "Ship it (user)" }), "skill");
  assert.equal(commandKind({ name: "review", description: "Review (bundled)" }), "skill");
  assert.equal(commandKind({ name: "odd", description: "Whatever", source: "something-new" }), "harness");
  assert.equal(commandKind({}), "harness");
});

test("agentProgram: the bare name when found as is, else the shells' path, else null", () => {
  assert.equal(agentProgram("claude", "/usr/bin/claude\n", ""), "claude");
  assert.equal(agentProgram("claude", "", "claude\t/opt/agents/bin/claude\ncodex\t\n"), "/opt/agents/bin/claude");
  assert.equal(agentProgram("codex", null, "claude\t/opt/agents/bin/claude\ncodex\t\n"), null);
  assert.equal(agentProgram("claude", "claude: not found", "claude\trelative/claude\n"), null);
  assert.equal(agentProgram("codex", "", undefined), null);
});
