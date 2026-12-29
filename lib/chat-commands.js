// Claude Code's commands as the chat's / menu sorts them, and how the chat finds
// the agent program to ask. Pure (spec 040).
import { parseAgentLookup, AGENT_PROGRAMS } from "./chat-entries.js";

/** A scope Claude Code adds to a description: " (user)", " (bundled)", … */
export const SCOPE = /\s*\((user|project|managed|local|claude\.ai sync|dynamic workflow|bundled)\)\s*$/i;

// Claude Code's `source` for a command that is a skill (or a plugin's).
const SOURCES = { user: "skill", project: "skill", managed: "skill", local: "skill", synced: "skill", workflow: "skill", plugin: "plugin" };

/**
 * The kind of one of `initialize`'s commands: "mcp", "plugin", "skill" or "harness"
 * (Claude Code's own). Current Claude Code says so in `source`, and marks a bundled
 * skill `builtin` with a `menuDescription`; older ones only in the description's scope.
 */
export function commandKind(c) {
  const name = String(c?.name ?? ""), desc = String(c?.description ?? "");
  if (/^mcp__|\(MCP\)$/.test(name) || / \(mcp\)$/i.test(desc)) return "mcp";
  if (name.includes(":")) return "plugin";
  if (SOURCES[c?.source]) return SOURCES[c.source];
  if (c?.builtin && c?.menuDescription) return "skill";
  if (SCOPE.test(desc)) return "skill";
  return "harness";
}

/**
 * The program to run for agent `kind` ("claude", "codex") on a POSIX machine: its bare
 * name when `byName` (what `command -v` printed in the mods' own environment) is a
 * path, else the path the login or interactive shell found (`lookup`: AGENT_LOOKUP's
 * output), else null (not found).
 */
export function agentProgram(kind, byName, lookup) {
  if (/^\/\S/.test(String(byName ?? "").trim())) return AGENT_PROGRAMS[kind] ?? kind;
  return parseAgentLookup(lookup)[kind] ?? null;
}
