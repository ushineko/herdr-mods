// OpenCode in the ushi-naruse chat (spec 054), as plain data: which session a terminal
// shows, its messages as the transcript's calls, its permission requests and question
// forms as the chat's cards, and the `opencode api` command lines. Through OpenCode's own
// server (D1), run as `opencode api` on the terminal's machine. Pure.

/** The `opencode api` command for an operation: [program, args]. */
export function apiCommand(operation, params = {}, body = undefined) {
  const args = ["api", operation];
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) args.push("--param", `${k}=${v}`);
  if (body !== undefined) args.push("-d", JSON.stringify(body));
  return ["opencode", args];
}

/** The answer's data, or throws with OpenCode's message (`{ data }` or an error text). */
export function apiData(stdout) {
  const text = String(stdout ?? "").trim();
  if (!text) return null;
  let j;
  try { j = JSON.parse(text); } catch { throw new Error(text.split("\n")[0].slice(0, 200)); }
  if (j && typeof j === "object" && "data" in j) return j.data;
  if (j?.error) throw new Error(String(j.error.message ?? j.error));
  return j;
}

// ---- which session (D2) -------------------------------------------------------------

/** The session title a terminal's title names: "OC | <title>", or null (a new one, "OpenCode"). */
export function titleOf(terminalTitle) {
  const m = /^OC \| (.+)$/.exec(String(terminalTitle ?? "").trim());
  return m ? m[1].trim() : null;
}

/**
 * The session a terminal shows, from its folder's sessions (newest first, as
 * session.list gives them): `{ id }`, `{ ask: [sessions] }` when more than one matches,
 * or null when none does. A terminal without a session title shows the newest untitled
 * one (OpenCode names a session once it has a message).
 */
export function matchSession(sessions, { title, directory }) {
  const here = (sessions ?? []).filter((s) => !directory || s.location?.directory === directory);
  const want = titleOf(title);
  const found = want ? here.filter((s) => s.title === want) : here.filter((s) => !s.title || /^New session/i.test(s.title));
  if (want && found.length > 1) return { ask: found.map((s) => ({ id: s.id, title: s.title || "New session", updated: s.time?.updated ?? s.time?.created ?? 0 })) };
  // Untitled: the newest untitled session, else none. Not the folder's newest session:
  // that was another terminal's (two OpenCode terminals in one folder, 2027-01-01).
  // With none, the first message goes to the terminal, which starts its session.
  if (found.length) return { id: found[0].id };
  return null;
}

// ---- messages to the transcript (D5) ------------------------------------------------------

// OpenCode's tools by the names the chat draws; their inputs by the keys it reads.
export const TOOL_NAMES = {
  shell: "Bash", bash: "Bash", read: "Read", write: "Write", edit: "Edit", multiedit: "MultiEdit",
  glob: "Glob", grep: "Grep", list: "LS", webfetch: "WebFetch", websearch: "WebSearch",
  task: "Agent", todowrite: "TodoWrite", todoread: "TodoRead", question: "AskUserQuestion", skill: "Skill",
};
export function toolInput(input) {
  const v = { ...(input ?? {}) };
  const rename = { path: "file_path", filePath: "file_path", oldString: "old_string", newString: "new_string", replaceAll: "replace_all" };
  for (const [from, to] of Object.entries(rename)) if (from in v && !(to in v)) { v[to] = v[from]; delete v[from]; }
  return v;
}

const lines = (text) => String(text ?? "").split("\n");

/** A tool part's result: [content text, error, extra] for toolResult. */
export function toolOutput(name, state = {}) {
  const text = (state.content ?? []).map((c) => (c?.type === "text" ? c.text : "")).join("");
  const exit = state.metadata?.exit;
  const error = state.status === "error" || (typeof exit === "number" && exit !== 0);
  const input = state.input ?? {};
  let extra = null;
  const file = input.path ?? input.filePath ?? input.file_path;
  if (name === "edit" && file && typeof input.oldString === "string" && typeof input.newString === "string") {
    const o = lines(input.oldString), n = lines(input.newString);
    extra = { filePath: file, structuredPatch: [{ oldStart: 1, oldLines: o.length, newStart: 1, newLines: n.length, lines: [...o.map((l) => `-${l}`), ...n.map((l) => `+${l}`)] }] };
  } else if (name === "write" && file && typeof input.content === "string") {
    extra = { filePath: file, type: "create", content: input.content };
  }
  // Declined at its permission (OpenCode 2.6: an aborted error, "The user declined this
  // tool call"): stopped by the person, not failed, as the chat shows Claude Code's.
  const declined = state.status === "rejected" || (state.error?.type === "aborted" && /declined/i.test(String(state.error?.message ?? "")));
  if (declined) return ["", false, "User rejected tool use"];
  return [text || (state.status === "error" ? String(state.error?.message ?? state.error ?? "Failed") : ""), error, extra];
}

/**
 * The transcript's calls for the messages, oldest first: ["key", id] (the message each
 * entry comes from), ["user", text], ["thought", text], ["assistant", text],
 * ["toolUse", id, name, input] and, once done, ["toolResult", id, content, error, extra].
 */
export function transcriptCalls(messages) {
  const out = [];
  const asc = [...(messages ?? [])].sort((a, b) => (a.time?.created ?? 0) - (b.time?.created ?? 0));
  for (const m of asc) {
    out.push(["key", m.id]);
    if (m.type === "user") { out.push(["user", m.text ?? ""]); continue; }
    if (m.type !== "assistant") continue;
    for (const c of m.content ?? []) {
      if (c.type === "reasoning") out.push(["thought", c.text ?? ""]);
      else if (c.type === "text") out.push(["assistant", c.text ?? ""]);
      else if (c.type === "tool") {
        const name = TOOL_NAMES[c.name] ?? c.name;
        out.push(["toolUse", c.id, name, toolInput(c.state?.input)]);
        const st = c.state?.status;
        if (st === "completed" || st === "error" || st === "rejected") out.push(["toolResult", c.id, ...toolOutput(c.name, c.state)]);
      }
    }
  }
  return out;
}

/** Whether the session works: its newest message isn't the turn's end (`idle`). */
export const working = (messages, active) => Boolean(active) || (messages?.length ? ![...messages].sort((a, b) => (b.time?.created ?? 0) - (a.time?.created ?? 0))[0].type.match(/^(idle|user)$/) : false);

/** The session's model and tokens, from its newest reply. */
export function sessionModel(session) {
  const m = session?.model;
  return m ? { id: m.id, provider: m.providerID, variant: m.variant ?? null } : null;
}

// ---- prompts (R4) -----------------------------------------------------------------------

/** A permission request as the chat's card: what it asks, and its three answers. */
export function permissionCard(p) {
  const what = (p.resources ?? []).join(" ");
  const rule = (p.save ?? []).join(", ");
  return {
    kind: "permission", id: p.id, tool: p.source?.id ?? null,
    title: p.action === "shell" ? "Run this command?" : `Allow ${p.action}?`,
    detail: what,
    choices: [
      { label: "Allow once", decision: "once" },
      { label: rule ? `Allow always (${rule})` : "Allow always", decision: "always" },
      { label: "Deny", decision: "reject" },
    ],
  };
}

/** A question form as the chat's card: each field's question and choices. */
export function formCard(f) {
  return {
    kind: "form", id: f.id, title: f.title ?? "Questions", tool: f.metadata?.tool?.id ?? null,
    fields: (f.fields ?? []).map((x) => ({
      key: x.key, title: x.title ?? "", question: x.description ?? x.title ?? "",
      options: (x.options ?? []).map((o) => ({ value: o.value, label: o.label ?? String(o.value), description: o.description ?? "" })),
      custom: Boolean(x.custom), multiple: x.type === "array",
    })),
  };
}

/** A form's answer: { [field key]: the picked value, or the written one }. */
export const formAnswer = (card, picks) => Object.fromEntries(card.fields.map((f) => [f.key, picks[f.key] ?? null]).filter(([, v]) => v !== null));

// ---- the context gauge (R5) ---------------------------------------------------------------

/** The share of the context window in use: { used, limit, share } or null. */
export function contextGauge(usage) {
  const w = usage?.window;
  if (!w?.limit) return null;
  const used = w.measured ?? usage.estimatedTotal ?? 0;
  return { used, limit: w.limit, share: Math.min(1, used / w.limit) };
}
