// Turns Claude Code and Codex session logs (JSONL) into chat entries:
// { kind: "user" | "assistant" | "thinking" | "tools" | "note", key, text, images, items }.
// Images come out as { data (base64) | path, ext } for the view to cache.
import { unwrapPastes } from "./lib/chat-text.js";
import { launchOf, stoppedBy, parseNotification, ended } from "./lib/chat-tasks.js";
import { patchText, createdText } from "./lib/diff.js";

const MAX_RESULT = 6000;

const stripAnsi = (s) => s.replace(/\u001b\[[0-9;?]*[ -\/]*[@-~]/g, "");

// Anything content-like (string, [{text}], {output}) as plain text.
export function toText(x) {
  if (x == null) return "";
  if (typeof x === "string") return x;
  if (Array.isArray(x)) return x.map(toText).filter(Boolean).join("\n");
  if (typeof x === "object") {
    if (typeof x.text === "string") return x.text;
    if (x.output != null) return toText(x.output);
    if (x.content != null) return toText(x.content);
  }
  return "";
}

const extOf = (media) => ({ "image/jpeg": "jpg", "image/jpg": "jpg", "image/gif": "gif", "image/webp": "webp" })[media] ?? "png";

function fromDataUrl(url) {
  const m = /^data:([^;]+);base64,(.*)$/s.exec(url ?? "");
  return m ? { data: m[2], ext: extOf(m[1]) } : null;
}

// A one-line description of a tool call's input.
export function summarize(input) {
  let v = input;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch { return v.split("\n")[0]; } }
  if (v && typeof v === "object") {
    for (const k of ["description", "command", "cmd", "file_path", "path", "pattern", "url", "query", "prompt", "name"]) {
      const x = v[k];
      if (typeof x === "string" && x) return x.split("\n")[0];
      if (Array.isArray(x) && x.length) return x.join(" ").split("\n")[0];
    }
    if (v.action) return summarize(v.action);
    const first = Object.values(v).find((x) => typeof x === "string");
    if (first) return first.split("\n")[0];
  }
  return "";
}

export class Transcript {
  constructor(kind) {
    this.kind = kind;
    this.entries = [];
    this.tools = new Map();
    this.next = 0;
    this.keys = new Set();
    this.title = null;
    // Messages waiting in Claude Code's own queue (sent while it worked), as its
    // queue operations record them: taken in order, absorbed mid-turn, or popped
    // back into its input.
    this.queue = [];
    // What the log says the session runs on (Claude doesn't log its effort).
    this.model = null;
    this.effort = null;
    // Tokens the session used, per model, from its replies (each counted once).
    this.tokens = {};
    this.counted = new Set();
    // ushi-naruse: when the line being read was written (its "timestamp"), and
    // background rows by task id.
    this.now = null;
    this.tasks = new Map();
  }

  // ushi-naruse: the person's messages in Claude Code's queue; task notifications
  // pass through it too, and stay in `queue` so dequeues keep their order.
  queued() {
    return this.queue.filter((q) => !parseNotification(q));
  }

  // ushi-naruse: background tasks still running, oldest first (spec 009).
  background() {
    return this.entries.filter((e) => e.kind === "tools")
      .flatMap((e) => e.items.filter((i) => i.bg?.status === "running").map((item) => ({ item, key: e.key })));
  }

  // ushi-naruse: a task notification ends (or updates) the background row it names.
  notify(text) {
    const n = parseNotification(text);
    const item = n?.toolUseId ? this.tools.get(n.toolUseId) : null;
    if (!item) return;
    item.bg ??= { kind: item.name === "Agent" || item.name === "Task" ? "agent" : "shell", task: n.task, output: null, started: item.at };
    item.bg.status = ended(n.status) ? n.status : "running";
    item.bg.summary = n.summary;
    item.bg.note = n.note;
    item.bg.output ??= n.outputFile;
    item.bg.ended = this.now;
    if (n.result != null) item.result = n.result.length > MAX_RESULT ? n.result.slice(0, MAX_RESULT) + "\n…" : n.result;
    item.error = n.status === "failed" || n.status === "error";
  }

  // An entry is keyed by the log line it came from (Claude Code's uuid, else the
  // line's time): read again from another offset (a restarted reader, a log past the
  // 4 MB window), the same entry gets the same key, so the rows open, their heights and
  // a seek stay on it. A counter only for a line with neither.
  push(entry) {
    const base = this.lineKey ? `${this.lineKey}-${this.lineN++}` : `e${this.next}`;
    this.next++;
    let key = base;
    for (let n = 1; this.keys.has(key); n++) key = `${base}~${n}`;
    this.keys.add(key);
    entry.key = key;
    this.entries.push(entry);
    return entry;
  }

  last() { return this.entries[this.entries.length - 1]; }

  note(text) { if (text) this.push({ kind: "note", text }); }

  user(text, images = [], from = null) {
    if (parseNotification(text)) return this.notify(text);
    // ushi-naruse: pasted text without the tags Claude Code wraps it in.
    text = unwrapPastes(text ?? "").replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "").trim();
    // Slash commands and their output, as Claude Code records them.
    const cmd = /<command-name>([^<]*)<\/command-name>/.exec(text);
    if (cmd) {
      const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(text)?.[1]?.trim();
      // /compact is logged again after the compaction: shown once, before it.
      const [before, note] = this.entries.slice(-2);
      if (note?.compact && before?.kind === "user" && before.text === `${cmd[1].trim()}${args ? " " + args : ""}`) return;
      return this.push({ kind: "user", command: true, text: `${cmd[1].trim()}${args ? " " + args : ""}`, images: [] });
    }
    const out = /<local-command-(?:stdout|stderr)>([\s\S]*?)<\/local-command-(?:stdout|stderr)>/.exec(text);
    if (out) {
      const o = stripAnsi(out[1]).trim();
      if (/^Compacted\b/.test(o) && this.entries.some((e) => e.compact)) return;
      if (o) this.push({ kind: "output", text: o });
      return;
    }
    if (/^<local-command-caveat>/.test(text)) return;
    const bash = /<bash-input>([\s\S]*?)<\/bash-input>/.exec(text);
    if (bash) text = "! " + bash[1];
    const stdout = /<bash-stdout>([\s\S]*?)<\/bash-stdout>/.exec(text);
    if (stdout) return this.note(stripAnsi(stdout[1]).trim().split("\n").slice(-6).join("\n"));
    if (/^\[Request interrupted/.test(text)) return this.note("Interrupted");
    // herdr-core's tags: a message from another agent (`hc send` from an hc terminal)
    // is shown as what it says, with who sent it; a note about a child, as a note.
    const hcMsg = /^<hc from="([^"]*)"(?:\s+reach="[^"]*")?>([\s\S]*)<\/hc>$/.exec(text);
    if (hcMsg) return this.user(hcMsg[2], images, hcMsg[1]);
    const hcNote = /^<hc>([\s\S]*)<\/hc>$/.exec(text);
    if (hcNote) return this.note(hcNote[1].trim());
    // Other tag-wrapped injections (task notifications, environment context).
    if (/^<([a-z_-]+)[^>]*>[\s\S]*<\/\1>$/.test(text)) return;
    if (!text && !images.length) return;
    this.push({ kind: "user", text, images, ...(from ? { from } : {}) });
  }

  // The context card, in place of the terminal's drawing of the same numbers.
  contextCard(md) {
    const tokens = /\*\*Tokens:\*\*\s*([\d.]+[km]?)\s*\/\s*([\d.]+[km]?)\s*\((\d+)%\)/i.exec(md);
    const table = /### Estimated usage by category\s*\n([\s\S]*?)(?:\n\s*\n|\n###|$)/.exec(md)?.[1] ?? "";
    const cats = table.split("\n").slice(2).map((l) => l.split("|").map((x) => x.trim()).filter(Boolean))
      .filter((c) => c.length >= 3).map(([name, tokens, pct]) => ({ name, tokens, pct: parseFloat(pct) || 0 }));
    const win = { k: 1e3, m: 1e6 };
    const max = /([\d.]+)([km]?)$/.exec(tokens?.[2] ?? "");
    const size = (v) => { const m = /([\d.]+)([km]?)$/.exec(v ?? ""); return m ? parseFloat(m[1]) * (win[m[2]] ?? 1) : null; };
    if (max) this.context = { used: size(tokens[1]) ?? this.context?.used ?? 0, window: size(tokens[2]) };
    const card = { kind: "card", card: "context", model: /\*\*Model:\*\*\s*(\S+)/.exec(md)?.[1] ?? null,
      used: tokens?.[1], max: tokens?.[2], pct: tokens ? Number(tokens[3]) : null, cats };
    const prev = this.last();
    if (prev?.kind === "output") { Object.keys(prev).forEach((k) => k !== "key" && delete prev[k]); Object.assign(prev, card); }
    else this.push(card);
  }

  assistant(text) {
    if (!text?.trim()) return;
    const prev = this.last();
    if (prev?.kind === "assistant") prev.text += "\n\n" + text;
    else this.push({ kind: "assistant", text });
  }

  thought(text) {
    if (!text?.trim()) return;
    const prev = this.last();
    if (prev?.kind === "thinking") prev.text += "\n\n" + text.trim();
    else this.push({ kind: "thinking", text: text.trim() });
  }

  toolUse(id, name, input) {
    let group = this.last();
    if (group?.kind !== "tools") group = this.push({ kind: "tools", items: [] });
    // ushi-naruse: the input too, for the right-click menu's Copy command.
    const item = { id, name, summary: summarize(input), input, result: null, error: false, images: [], at: this.now };
    group.items.push(item);
    if (id) this.tools.set(id, item);
  }

  // The tool calls without a result yet, oldest first (a question or permission
  // prompt asks about one of them, herdr-mods spec 025): [{ name, input }]. Parallel
  // calls are asked about in turn, so the one on screen isn't always the last.
  pending() {
    return [...this.tools.values()].filter((item) => item.result === null && !item.bg);
  }

  toolResult(id, content, error, extra) {
    const item = this.tools.get(id);
    if (!item) return;
    // An edit's change (herdr-mods spec 025 R4): Claude Code's patch, or a new file's text.
    const done = extra && typeof extra === "object" ? extra : null;
    if (done?.filePath && Array.isArray(done.structuredPatch) && done.structuredPatch.length) item.patch = { file: done.filePath, text: patchText(done.structuredPatch) };
    else if (done?.filePath && done.type === "create" && typeof done.content === "string") item.patch = { file: done.filePath, text: createdText(done.content), created: true };
    const parts = Array.isArray(content) ? content : [content];
    for (const p of parts) {
      if (p?.type === "image" && p.source?.data) item.images.push({ data: p.source.data, ext: extOf(p.source.media_type) });
      if (p?.type === "input_image") { const img = fromDataUrl(p.image_url); if (img) item.images.push(img); }
    }
    let text = stripAnsi(toText(content));
    // Stopped by you, not failed: declined at its permission prompt (its result is only
    // Claude Code's instruction to Claude), or interrupted while it ran (Esc: its output
    // so far, then an abort note).
    if (extra === "User rejected tool use") {
      Object.assign(item, { stopped: "declined", result: "", error: false });
      return;
    }
    if (done?.interrupted === true) {
      item.stopped = "interrupted";
      text = text.replace(/\s*<error>Command was aborted before completion<\/error>\s*$/, "");
      error = false;
    }
    // ushi-naruse: a background launch's result is only Claude Code's own note
    // ("Async agent launched…"): the row runs until its task notification.
    const launch = launchOf(item.name, text);
    if (launch) {
      item.bg = { ...launch, status: "running", started: item.at ?? this.now, summary: null, ended: null };
      item.result = "";
      this.tasks.set(launch.task, item);
      return;
    }
    // A stop by Claude itself reports nothing more: its row ends here.
    const stopped = this.tasks.get(stoppedBy(item.name, item.input, text, error));
    if (stopped?.bg?.status === "running") Object.assign(stopped.bg, { status: "stopped", summary: "Stopped by Claude", ended: this.now });
    item.result = text.length > MAX_RESULT ? text.slice(0, MAX_RESULT) + "\n…" : text;
    item.error = Boolean(error);
  }

  feed(line) {
    let d;
    try { d = JSON.parse(line); } catch { return; }
    const id = d.uuid ?? d.timestamp ?? null;
    this.lineKey = id == null ? null : String(id).replace(/[^\w-]/g, "_");
    this.lineN = 0;
    if (this.kind === "codex") this.codex(d);
    else this.claude(d);
  }

  claude(d) {
    if (d.isSidechain) return;
    const at = Date.parse(d.timestamp ?? "");
    if (!Number.isNaN(at)) this.now = at;
    // ushi-naruse: Claude Code's own reports on background work, as a message or,
    // mid-turn, as a queued attachment (logged without an origin, e.g. a kill).
    const report = d.attachment?.type === "queued_command" ? d.attachment.prompt
      : d.origin?.kind === "task-notification" ? d.message?.content : null;
    if (report != null) {
      const text = typeof report === "string" ? report : toText(report);
      if (parseNotification(text)) return this.notify(text);
    }
    if (d.type === "queue-operation") {
      const text = typeof d.content === "string" ? d.content : "";
      if (d.operation === "enqueue") this.queue.push(text);
      else if (d.operation === "dequeue") this.queue.shift();
      else if (d.operation === "remove") { const i = this.queue.indexOf(text); this.queue.splice(i >= 0 ? i : 0, 1); }
      else if (d.operation === "popAll") this.queue = [];
      return;
    }
    if (d.type === "ai-title" && d.aiTitle) this.title = d.aiTitle;
    // Each message logs the permission mode it was sent in.
    if (d.type === "user" && d.permissionMode) this.mode = d.permissionMode;
    if (d.type === "system" && d.subtype === "compact_boundary") {
      // Until the next reply says exactly, the summary plus what every request carries.
      // Never more than before compacting.
      const after = d.compactMetadata?.postTokens, before = d.compactMetadata?.preTokens ?? Infinity;
      if (after != null) this.context = { used: Math.min(after + (this.base ?? 0), before), window: this.context?.window ?? null };
      return this.push({ kind: "note", text: "Conversation compacted", compact: true });
    }
    // Slash commands and what they print, in newer versions of Claude Code.
    if (d.type === "system" && d.subtype === "local_command" && typeof d.content === "string") return this.user(d.content);
    // A message sent while the agent worked and taken into that turn is logged
    // as an attachment, not a user message. Only the person's own.
    const q = d.attachment;
    if (q?.type === "queued_command" && (q.origin?.kind ?? "human") === "human" && (q.commandMode ?? "prompt") === "prompt") {
      if (typeof q.prompt === "string") return this.user(q.prompt);
      const blocks = Array.isArray(q.prompt) ? q.prompt : [];
      const images = blocks.filter((b) => b.type === "image" && b.source?.data).map((b) => ({ data: b.source.data, ext: extOf(b.source.media_type) }));
      return this.user(blocks.filter((b) => b.type === "text").map((b) => b.text).join("\n"), images);
    }
    if (d.type === "user") {
      // /context also logs its numbers as markdown: they become a card.
      const meta = d.message?.content;
      if (d.isMeta && typeof meta === "string" && meta.startsWith("## Context Usage")) return this.contextCard(meta);
      if (d.isCompactSummary && typeof meta === "string") {
        const note = [...this.entries].reverse().find((e) => e.compact);
        // Without the note to Claude at its end ("If you need specific details…").
        if (note) note.summary = meta.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "")
          .replace(/\n+If you need specific details from before compaction[\s\S]*$/, "").trim();
        return;
      }
      if (d.isMeta || d.isCompactSummary || d.isVisibleInTranscriptOnly) return;
      const c = d.message?.content;
      if (typeof c === "string") return this.user(c);
      if (!Array.isArray(c)) return;
      const texts = [], images = [];
      for (const b of c) {
        if (b.type === "text") texts.push(b.text);
        else if (b.type === "image" && b.source?.data) images.push({ data: b.source.data, ext: extOf(b.source.media_type) });
        else if (b.type === "tool_result") this.toolResult(b.tool_use_id, b.content, b.is_error, d.toolUseResult);
      }
      if (texts.length || images.length) this.user(texts.join("\n"), images);
    } else if (d.type === "assistant") {
      if (d.message?.model && !d.message.model.startsWith("<")) this.model = d.message.model;
      const u = d.message?.usage, id = d.message?.id;
      // How full the context is: what the latest reply was sent and wrote.
      if (u && !d.message.model?.startsWith("<")) {
        if (this.base == null) this.base = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
        this.context = { used: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.output_tokens ?? 0), window: this.context?.window ?? null };
      }
      if (u && id && !this.counted.has(id) && !d.message.model?.startsWith("<")) {
        this.counted.add(id);
        const m = (this.tokens[d.message.model] ??= { input: 0, output: 0 });
        m.input += (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
        m.output += u.output_tokens ?? 0;
      }
      for (const b of d.message?.content ?? []) {
        if (b.type === "text") this.assistant(b.text);
        // ushi-naruse: Claude Code draws a thinking block with text as a reply ("⏺ …");
        // left out, the chat's live copy of it had nothing to hand over to and vanished.
        else if (b.type === "thinking") this.thought(b.thinking);
        else if (b.type === "tool_use") this.toolUse(b.id, b.name, b.input);
      }
    }
  }

  codex(d) {
    const p = d.payload ?? {};
    if (d.type === "compacted") return this.note("Conversation compacted");
    if (d.type === "turn_context") {
      this.model = p.model ?? this.model;
      this.effort = p.effort ?? p.collaboration_mode?.settings?.reasoning_effort ?? this.effort;
      // Which of /permissions' presets this turn ran with.
      const box = p.sandbox_policy?.type;
      if (box) this.mode = box === "read-only" ? "read" : box === "danger-full-access" ? "full" : p.approvals_reviewer === "auto_review" ? "auto" : "ask";
      return;
    }
    if (d.type === "event_msg" && p.type === "turn_aborted") return this.note("Interrupted");
    // Codex's running totals: tokens, how full the context is, and its limits.
    if (d.type === "event_msg" && p.type === "token_count") {
      const total = p.info?.total_token_usage;
      if (total) this.tokens = { [this.model ?? "codex"]: { input: total.input_tokens ?? 0, output: (total.output_tokens ?? 0) + (total.reasoning_output_tokens ?? 0) } };
      if (p.info) this.context = { used: p.info.last_token_usage?.total_tokens ?? 0, window: p.info.model_context_window ?? null };
      if (p.rate_limits) this.limits = p.rate_limits;
      return;
    }
    if (d.type !== "response_item") return;
    if (p.type === "message") {
      if (p.role === "assistant") return this.assistant(toText(p.content.filter((c) => c.type === "output_text")));
      if (p.role !== "user") return;
      const texts = [], images = [];
      for (const c of p.content ?? []) {
        if (c.type === "input_image") { const img = fromDataUrl(c.image_url); if (img) images.push(img); continue; }
        let t = (c.text ?? "").trim();
        if (!t || /^<\/?image\b/.test(t) || /^<([a-z_-]+)[^>]*>[\s\S]*<\/\1>$/.test(t) || /^# AGENTS\.md/.test(t)) continue;
        // The desktop app lists attachments, then "## My request:".
        const req = t.indexOf("## My request:");
        if (t.startsWith("# Files mentioned by the user:")) t = req >= 0 ? t.slice(req + 14).trim() : "";
        if (t) texts.push(t);
      }
      if (texts.length || images.length) this.user(texts.join("\n"), images);
    } else if (/_call$/.test(p.type)) {
      this.toolUse(p.call_id ?? p.id, p.name ?? p.type.replace(/_call$/, ""), p.arguments ?? p.input ?? p.action);
    } else if (/_call_output$/.test(p.type)) {
      this.toolResult(p.call_id, p.output, p.status === "failed");
    }
  }
}
