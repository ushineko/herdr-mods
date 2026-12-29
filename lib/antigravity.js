// Antigravity (agy) in the chat (spec 044): its log's lines, its models, modes, usage
// and commands, and the script that finds its log. Pure: plain data in and out.
import { createdText } from "./diff.js";

const EFFORTS = ["none", "low", "medium", "high", "xhigh", "max"];

/** A model id as agy names it ("gemini-4-neon-high") as { model, effort }. */
export function splitModel(id) {
  const m = /^(.+)-(none|low|medium|high|xhigh|max)$/.exec(String(id ?? ""));
  return m ? { model: m[1], effort: m[2] } : { model: id || null, effort: null };
}

/** The id agy takes for a model and effort. */
export const joinModel = (model, effort) => (model && effort ? `${model}-${effort}` : model);

/**
 * `agy models`' lines ("<id>\t<name> (<effort>)") as [{ id, name, efforts }], one per
 * model, in its order, efforts from low to high.
 */
export function parseModels(text) {
  const out = new Map();
  for (const line of String(text ?? "").split("\n")) {
    const [id, label] = line.trim().split("\t");
    if (!label || !/^[\w.-]+$/.test(id)) continue;
    const { model, effort } = splitModel(id);
    const name = effort ? label.replace(/\s*\([^()]*\)\s*$/, "") : label;
    const had = out.get(model) ?? { id: model, name, efforts: [] };
    if (effort && !had.efforts.includes(effort)) had.efforts.push(effort);
    out.set(model, had);
  }
  return [...out.values()].map((m) => ({ ...m, efforts: m.efforts.sort((a, b) => EFFORTS.indexOf(a) - EFFORTS.indexOf(b)) }));
}

/** settings.json's saved model ("Gemini Helium (High)") as { model, effort } of `models`. */
export function savedModel(label, models) {
  const m = /^(.*?)(?:\s*\((\w+)\))?$/.exec(String(label ?? "").trim());
  const found = models.find((x) => x.name === label) ?? models.find((x) => x.name === m?.[1]);
  return found ? { model: found.id, effort: found.efforts.find((e) => e === m[2]?.toLowerCase()) ?? null } : null;
}

/** agy's shift+tab modes, in the order the menu lists them. */
export const AGY_MODES = [
  { id: "default", label: "Ask before edits", desc: "Asks before changing files or running commands" },
  { id: "acceptEdits", label: "Accept edits", desc: "Edits go through; other actions still ask" },
  { id: "plan", label: "Plan mode", desc: "Researches and plans, and changes nothing" },
  { id: "auto", label: "Auto mode", desc: "Edits and safe commands go through without asking" },
];

/**
 * What the footer says at its right end ("plan · Gemini Neon · high"; no mode before the
 * model is the default one): { mode, model (its name), effort }. Null when the last line
 * isn't the footer.
 */
export function agyFooter(screen) {
  const foot = String(screen ?? "").split("\n").filter((l) => l.trim()).at(-1) ?? "";
  const right = foot.trim().split(/\s{3,}/).at(-1);
  if (!/ · /.test(right)) return null;
  // Agents that need the person can take the place of the model's name.
  const parts = right.split(" · ").filter((p) => !/^⚑|^alt\+/.test(p)), mode = { auto: "auto", plan: "plan", "accept-edits": "acceptEdits" }[parts[0]];
  const [model, effort] = mode ? parts.slice(1) : parts;
  if (!model) return null;
  return { mode: mode ?? "default", model, effort: EFFORTS.includes(effort) ? effort : null };
}

/** The footer's mode, or null. */
export const agyMode = (screen) => agyFooter(screen)?.mode ?? null;

/** What the person wrote, without the blocks agy adds for the model; null for none. */
export function userText(content) {
  const m = /<USER_REQUEST>\n?([\s\S]*?)\n?<\/USER_REQUEST>/.exec(String(content ?? ""));
  return m ? m[1] : null;
}

/**
 * A call's arguments. transcript.jsonl encodes each value as JSON again; they are
 * decoded when every one of them is such a string.
 */
export function toolArgs(args) {
  const a = args && typeof args === "object" ? args : {};
  const out = {};
  for (const [k, v] of Object.entries(a)) {
    if (typeof v !== "string") return a;
    try { out[k] = JSON.parse(v); } catch { return a; }
  }
  return out;
}

const NAMES = { run_command: "Run", read_file: "Read", edit_file: "Edit", write_file: "Write", ask_question: "Ask" };
const words = (s) => { const t = String(s ?? "").replace(/_/g, " "); return t.charAt(0).toUpperCase() + t.slice(1); };

/** A call as a chat row: { name, summary, input }, the input with the chat's field names. */
export function toolRow(call) {
  const a = toolArgs(call?.args), name = NAMES[call?.name] ?? words(call?.name);
  const input = { ...a };
  if (typeof a.CommandLine === "string") input.command = a.CommandLine;
  if (typeof a.Path === "string") input.file_path = a.Path;
  const first = Object.values(a).find((v) => typeof v === "string" && v);
  const asked = Array.isArray(a.questions) ? a.questions.map((q) => q?.question).filter(Boolean).join(" · ") : null;
  const summary = a.CommandLine ?? a.Path ?? asked ?? a.toolSummary ?? first ?? "";
  return { name, summary: String(summary).split("\n")[0], input };
}

/** The change an edit or a new file made, for the chat's diff: { file, text, created }. */
export function toolPatch(call, result) {
  const a = toolArgs(call?.args);
  if (typeof a.Path !== "string") return null;
  if (typeof a.Target === "string" && typeof a.Replacement === "string") {
    const was = a.Target.split("\n"), now = a.Replacement.split("\n");
    let head = 0, tail = 0;
    while (head < was.length && head < now.length && was[head] === now[head]) head++;
    while (tail < was.length - head && tail < now.length - head && was.at(-1 - tail) === now.at(-1 - tail)) tail++;
    const at = Number(/starting at line (\d+)/.exec(result ?? "")?.[1] ?? 1);
    const lines = [...was.slice(0, head).map((l) => ` ${l}`), ...was.slice(head, was.length - tail).map((l) => `-${l}`),
      ...now.slice(head, now.length - tail).map((l) => `+${l}`), ...was.slice(was.length - tail).map((l) => ` ${l}`)];
    return { file: a.Path, text: [`@@ -${at},${was.length} +${at},${now.length} @@`, ...lines].join("\n") };
  }
  const text = [a.Content, a.CodeContent, a.Contents].find((x) => typeof x === "string");
  return text === undefined ? null : { file: a.Path, text: createdText(text), created: true };
}

/** A result without what agy puts before the output (its times, the exit line). */
export function toolOutput(content) {
  let s = String(content ?? "").replace(/\r\n/g, "\n").replace(/^Created At:[^\n]*\n(?:Completed At:[^\n]*\n?)?/, "");
  const cut = /^The tool's output was truncated[^\n]*?file:\/\/(\S+?)\.?\n\nHere is a preview[^\n]*\n/.exec(s);
  if (cut) s = s.slice(cut[0].length);
  s = s.replace(/^Command exited with code -?\d+\.\n*/, "").replace(/^No output from the command\.\s*$/, "").replace(/^Command output:\n/, "");
  return cut ? `Shortened; all of it is in ${cut[1]}\n${s}` : s;
}

/** Whether the person turned a call down (its line's `error`). */
export const declined = (d) => d?.status === "ERROR" && /user denied permission/i.test(d.error ?? "");

/**
 * `agy usage --json` as [{ name, windows: [{ name, used (percent), resets (ms or null) }] }],
 * one per group of models that share limits; null when it has none.
 */
export function parseUsage(text) {
  let d;
  try { d = JSON.parse(String(text ?? "").trim()); } catch { return null; }
  const groups = d?.command?.data?.groups;
  if (!Array.isArray(groups) || !groups.length) return null;
  const NAME = { weekly: "Weekly", "5h": "5 hours" };
  return groups.map((g) => ({
    name: String(g?.name ?? ""),
    windows: (g?.buckets ?? []).filter((b) => typeof b?.remaining_fraction === "number").map((b) => {
      const at = Date.parse(b.reset_time ?? "");
      return { name: NAME[b.window] ?? String(b.name ?? b.window ?? ""), used: Math.max(0, Math.min(100, 100 * (1 - b.remaining_fraction))), resets: Number.isNaN(at) ? null : at };
    }),
  }));
}

/**
 * sh: the log of the conversation an agy process has open. $1 its process id, $2 its
 * folder (unused), $3 the log the chat follows now, $4 the one it left (a /clear sent
 * from it). agy holds presence/<id>.lock open for the conversation it shows; its log is
 * in brain/<id>, from the first message on. Prints nothing until then. Several held:
 * the one followed now, else the one written last.
 */
export const AGY_LOCATE_SH = `
held() { for p in "$1" $(pgrep -P "$1"); do
  if [ -d "/proc/$p/fd" ]; then ls -l "/proc/$p/fd" 2>/dev/null | sed 's/.* -> //'
  else lsof -p "$p" -Fn 2>/dev/null | sed -n 's/^n//p'; fi
done | sed -n 's#^\\(.*\\)/presence/\\([0-9a-f-]*\\)[.]lock$#\\1/brain/\\2/.system_generated/logs#p' | sort -u; }
logs=$(held "$1" | while IFS= read -r d; do
  for f in "$d/transcript_full.jsonl" "$d/transcript.jsonl"; do
    [ -f "$f" ] && { [ "$f" = "$4" ] || echo "$f"; break; }
  done
done)
[ -n "$logs" ] || exit 0
if [ -n "$3" ] && printf '%s\\n' "$logs" | grep -qxF "$3"; then echo "$3"; exit 0; fi
printf '%s\\n' "$logs" | while IFS= read -r f; do
  printf '%s\\t%s\\n' "$(stat -c %Y "$f" 2>/dev/null || stat -f %m "$f")" "$f"
done | sort -rn | head -n 1 | cut -f 2-`;

/**
 * Python: puts agy's saved default model back after /model changed it. Arguments: the
 * settings file, the model it had ("" for none), how long to wait for agy's change (s).
 * Only the "model" key changes, on a fresh read, written whole or not at all.
 */
export const AGY_RESTORE_PY = `
import json, os, sys, time
path, was, wait = sys.argv[1], sys.argv[2], float(sys.argv[3])
path = os.path.realpath(os.path.expanduser(path))
def read():
    try:
        with open(path) as f: return json.load(f)
    except (OSError, ValueError): return None
end = time.time() + wait
d = read()
while time.time() < end and (d is None or (d.get("model") or "") == was):
    time.sleep(0.1); d = read()
if d is not None and (d.get("model") or "") != was:
    if was: d["model"] = was
    else: d.pop("model", None)
    tmp = path + ".chat-tmp"
    with open(tmp, "w") as f: json.dump(d, f, indent=2, ensure_ascii=False)
    os.chmod(tmp, os.stat(path).st_mode & 0o777)
    os.replace(tmp, path)
`;

// agy's own commands (its reference, 1.6.0): [name, description, arguments, aliases].
export const AGY_COMMANDS = [
  ["add-dir", "Add a folder to the workspace", "<path>"],
  ["agents", "Switch agents and watch background subagents"],
  ["artifact", "Review artifacts"],
  ["boost", "Deep reasoning by several agents", "<task>"],
  ["browser", "Hand browsing or a UI check to the browser subagent", "<task>"],
  ["btw", "Ask a side question without interrupting the conversation", "<question>"],
  ["changelog", "Show release notes"],
  ["clear", "Start a new conversation", "", ["new"]],
  ["compact", "Summarize the conversation to free context", "[message]"],
  ["config", "Edit settings", "", ["settings"]],
  ["context", "Show what fills the context"],
  ["copy", "Copy the last response", "[n]"],
  ["credits", "Show AI credits"],
  ["diff", "Show changes, turns and commits"],
  ["effort", "Set the reasoning effort", "[level]"],
  ["exit", "Quit agy", "", ["quit"]],
  ["fork", "Branch the conversation into another session", "[project]", ["branch"]],
  ["goal", "Work until a goal is verified complete", "<objective>"],
  ["grill-me", "Be interviewed about a task before it starts", "[task]"],
  ["help", "Show help"],
  ["hooks", "Browse hooks"],
  ["keybindings", "Edit keyboard shortcuts"],
  ["learn", "Save corrections as rules or skills", "[instruction]"],
  ["mcp", "Manage MCP servers"],
  ["model", "Choose the model and effort"],
  ["open", "Open a path in the system editor", "<path>"],
  ["permissions", "Manage tool permissions"],
  ["plan", "Draft a plan to review", "[task]"],
  ["plugin", "Manage plugins", "", ["plugins"]],
  ["projects", "Create and edit projects"],
  ["rename", "Rename the conversation", "<name>"],
  ["resume", "Pick an earlier conversation", "[id]", ["switch", "conversation"]],
  ["rewind", "Go back to an earlier message", "", ["undo"]],
  ["schedule", "Wake the agent at a time or on a schedule", "<when> <task>"],
  ["skills", "Browse skills"],
  ["statusline", "Set up the status bar"],
  ["swarm", "Work with a swarm of named agents", "<task>"],
  ["tasks", "Show background tasks"],
  ["theme", "Choose colors", "[scheme]"],
  ["thinking", "Show or hide thinking", "[on|off]"],
  ["usage", "Show how much of your limits is used", "", ["quota"]],
];
// Ones that open a picker or a panel in the terminal when run bare.
export const AGY_PICKERS = new Set(["agents", "artifact", "changelog", "config", "context", "credits", "help", "hooks", "keybindings", "mcp", "permissions", "plugin", "projects", "resume", "rewind", "skills", "statusline", "tasks", "theme"]);
