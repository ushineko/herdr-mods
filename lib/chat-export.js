// A naruse chat as Markdown or as one HTML page (herdr-mods spec 026). Takes the
// transcript's entries (ushi-naruse parse.js) and returns text; where pictures go
// (files beside the Markdown, data in the page) is the caller's, through `picture`
// and `diagram`. Pure.

import { escapeHtml, markdownToHtml, inlineHtml } from "./md-html.js";

const pad = (n) => String(n).padStart(2, "0");

/** A file-name-safe slug of the chat's title, else "chat". */
export function exportSlug(title) {
  const s = String(title ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
  return s || "chat";
}

/** The export's folder name: `<slug>-YYYY-MM-DD-HHMM` (local time). */
export function exportFolderName(title, date) {
  return `${exportSlug(title)}-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
}

/** A fence for `text`: longer than any run of backticks in it. */
export function fenceFor(text) {
  const longest = Math.max(2, ...[...String(text ?? "").matchAll(/`+/g)].map((m) => m[0].length));
  return "`".repeat(longest + 1);
}
const block = (text, lang = "") => { const f = fenceFor(text); return `${f}${lang}\n${String(text ?? "").replace(/\n+$/, "")}\n${f}`; };

const MERMAID = /^( {0,3})(`{3,}|~{3,})[ \t]*mermaid[^\n]*\n([\s\S]*?)\n {0,3}\2[ \t]*$/gim;

/** The Mermaid sources in `md`, in order. */
export function mermaidSources(md) {
  return [...String(md ?? "").matchAll(MERMAID)].map((m) => m[3]);
}

// `md` with each drawn Mermaid block as its picture (`href(source)`, null: left as
// code); `keep`: the source folded beneath it.
function withDiagrams(md, href, keep) {
  return String(md ?? "").replace(MERMAID, (all, _i, _f, source) => {
    const url = href(source);
    if (!url) return all;
    return keep ? `![diagram](${url})\n\n<details><summary>Diagram source</summary>\n\n${all.trim()}\n\n</details>` : `![diagram](${url})`;
  });
}

/** A tool call's input as Markdown: a command as a shell block, a file as its path,
 *  else the input as JSON (an edit's change goes in separately). */
export function toolInput(item) {
  const input = item.input ?? {};
  const command = typeof input.command === "string" ? input.command : Array.isArray(input.command) ? input.command.join(" ") : typeof input.cmd === "string" ? input.cmd : null;
  if (command != null) return block(command, "sh");
  const file = input.file_path ?? input.notebook_path ?? input.path ?? null;
  if (!file) return Object.keys(input).length ? block(JSON.stringify(input, null, 2), "json") : "";
  // A file: its path; an edit's change is shown from its patch, else a new file's text.
  const parts = [`\`${file}\``];
  if (item.patch) return parts[0];
  if (typeof input.content === "string") parts.push(block(input.content));
  const rest = Object.fromEntries(Object.entries(input).filter(([k]) => !["file_path", "notebook_path", "path", "content"].includes(k)));
  if (Object.keys(rest).length) parts.push(block(JSON.stringify(rest, null, 2), "json"));
  return parts.join("\n\n");
}

// What's marked on a call: "error", "declined", "interrupted", a background task's state.
function marks(item) {
  const m = [];
  if (item.stopped) m.push(item.stopped);
  else if (item.error && !item.bg) m.push("error");
  if (item.bg) m.push(item.bg.status === "running" ? "running in the background" : `background task ${item.bg.status}`);
  return m;
}

const agentName = (kind) => (kind === "codex" ? "Codex" : "Claude");

function contextRows(e) {
  return {
    title: "Context", subtitle: e.model ?? null,
    lead: `${e.pct ?? 0}% · ${e.used ?? "?"} of ${e.max ?? "?"} tokens used`,
    head: ["Category", "Tokens", "Share"],
    rows: (e.cats ?? []).map((c) => [c.name, c.tokens, `${c.pct}%`]),
  };
}

// A card as { title, subtitle, lead, head, rows }: the context and status cards from
// the entry; others from `card(e)` (the caller's figures), else only their title.
function cardFigures(e, card) {
  if (e.error) return { title: e.title ?? "Usage", lead: e.error, rows: [] };
  if (e.card === "context") return contextRows(e);
  if (e.card === "status") return { title: "Status", rows: e.rows ?? [] };
  const own = card?.(e);
  return own ?? { title: e.title ?? (e.card === "usage" ? "Usage" : String(e.card ?? "Card")), rows: [] };
}

const cardMarkdown = (f) => [
  `**${f.title}**${f.subtitle ? ` · ${f.subtitle}` : ""}`,
  f.lead ?? null,
  f.rows?.length ? [`| ${(f.head ?? ["", ""]).join(" | ")} |`, `|${(f.head ?? ["", ""]).map(() => "---").join("|")}|`,
    ...f.rows.map((r) => `| ${r.map((c) => String(c ?? "").replace(/\|/g, "\\|")).join(" | ")} |`)].join("\n") : null,
].filter(Boolean).join("\n\n");

// The entries as sections: { role, md } where `md` is the Markdown each export draws
// in its own way. Pictures: `picture(img)` → address or null; diagrams likewise.
function sections(entries, o) {
  const pics = (images) => (images ?? []).map((img) => o.picture(img)).filter(Boolean).map((u) => `![picture](${u})`).join("\n\n");
  const out = [];
  for (const e of entries ?? []) {
    if (e.kind === "user") {
      const text = e.command ? `\`${e.text}\`` : e.text ?? "";
      out.push({ role: "user", from: e.from ?? null, md: [text, pics(e.images)].filter(Boolean).join("\n\n") });
    } else if (e.kind === "assistant" || e.kind === "thinking") {
      out.push({ role: e.kind, md: withDiagrams(e.text, o.diagram, o.keepSource) });
    } else if (e.kind === "note") {
      out.push({ role: "note", md: e.text ?? "", summary: e.summary ?? null });
    } else if (e.kind === "output") {
      out.push({ role: "output", md: block(e.text, "text") });
    } else if (e.kind === "card") {
      if (e.loading) continue;
      out.push({ role: "card", md: cardMarkdown(cardFigures(e, o.card)) });
    } else if (e.kind === "tools") {
      for (const item of e.items ?? []) {
        const parts = [toolInput(item)];
        if (item.patch?.text) parts.push(`${item.patch.created ? "New file" : "Change to"} \`${item.patch.file}\``, block(item.patch.text, "diff"));
        if (item.bg?.summary) parts.push(item.bg.summary);
        if (item.result) parts.push(block(item.result, "text"));
        const p = pics(item.images);
        if (p) parts.push(p);
        out.push({ role: "tool", name: item.name ?? "Tool", summary: item.summary ?? "", marks: marks(item), error: Boolean(item.error && !item.bg && !item.stopped), md: parts.filter(Boolean).join("\n\n") });
      }
    }
  }
  return out;
}

const stamp = (at) => `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}`;

/** The Markdown export's top: title and when. */
export function markdownHead(o) {
  return `# ${o.title || "Chat"}\n\n*Exported ${stamp(o.at)} from a ${agentName(o.kind)} chat.*`;
}

/** `entries` as Markdown sections (joined with blank lines after markdownHead). A long
 *  chat is done in parts: the app stops a script that runs too long without a break. */
export function markdownBody(entries, o) {
  const agent = agentName(o.kind);
  return sections(entries, { ...o, keepSource: true }).map((s) => {
    if (s.role === "user") return `## You${s.from ? ` (from ${s.from})` : ""}\n\n${s.md}`;
    if (s.role === "assistant") return `## ${agent}\n\n${s.md}`;
    if (s.role === "thinking") return `> **Thinking**\n>\n${s.md.split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n")}`;
    if (s.role === "note") return `*${s.md}*${s.summary ? `\n\n<details><summary>Summary</summary>\n\n${s.summary}\n\n</details>` : ""}`;
    if (s.role === "tool") return `**${s.name}**${s.summary ? ` · ${s.summary.replace(/\n/g, " ")}` : ""}${s.marks.length ? ` · *${s.marks.join(", ")}*` : ""}\n\n${s.md}`.trimEnd();
    return s.md;
  });
}

/**
 * The chat as Markdown.
 * @param o { title, kind ("claude"|"codex"), at: Date, picture(img) → relative path or null,
 *            diagram(source) → relative path or null, card(e) → figures or null }
 */
export function chatMarkdown(entries, o) {
  return [markdownHead(o), ...markdownBody(entries, o)].join("\n\n") + "\n";
}

const CSS = `
@page { margin: 16mm 14mm; }
* { box-sizing: border-box; }
body { font: 10.5pt/1.5 -apple-system, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif; color: #1f2328; margin: 0; }
h1.title { font-size: 17pt; margin: 0 0 2pt; }
.meta { color: #6e7781; font-size: 9pt; margin-bottom: 14pt; }
.row { margin: 0 0 10pt; break-inside: auto; }
.label { font-size: 8.5pt; font-weight: 600; color: #6e7781; margin-bottom: 2pt; text-transform: none; }
.user .bubble { background: #eef1f4; border-radius: 10pt; padding: 7pt 11pt; display: inline-block; max-width: 92%; }
.thinking { color: #57606a; border-left: 2pt solid #d0d7de; padding-left: 9pt; }
.note { text-align: center; color: #6e7781; font-size: 9pt; }
.note .summary { text-align: left; border: 1px solid #d0d7de; border-radius: 8pt; padding: 8pt 11pt; margin-top: 5pt; color: #1f2328; font-size: 10pt; }
.tool { border: 1px solid #d0d7de; border-radius: 7pt; padding: 6pt 9pt; font-size: 9pt; }
.tool.error { border-color: #cf222e; }
.tool .head { font-family: ui-monospace, "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace; }
.tool .name { font-weight: 700; }
.tool .mark { color: #6e7781; font-style: italic; }
.tool.error .mark { color: #cf222e; }
.card { border: 1px solid #d0d7de; border-radius: 9pt; padding: 8pt 11pt; max-width: 520pt; }
p { margin: 0 0 6pt; } p:last-child { margin-bottom: 0; }
pre { background: #f6f8fa; border-radius: 6pt; padding: 6pt 8pt; overflow: hidden; white-space: pre-wrap; word-break: break-word; font-size: 8.5pt; margin: 4pt 0; }
code { font-family: ui-monospace, "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace; font-size: 0.92em; }
:not(pre) > code { background: #f0f2f4; border-radius: 3pt; padding: 0 3pt; }
pre .add { background: #dafbe1; display: block; } pre .del { background: #ffebe9; display: block; } pre .hunk { color: #6e7781; display: block; }
img { max-width: 100%; max-height: 220mm; border-radius: 5pt; border: 1px solid #d0d7de; }
table { border-collapse: collapse; margin: 4pt 0; font-size: 9.5pt; } th, td { border: 1px solid #d0d7de; padding: 2pt 6pt; text-align: left; }
blockquote { margin: 4pt 0; padding-left: 9pt; border-left: 2pt solid #d0d7de; color: #57606a; }
li.task { list-style: none; } ul, ol { margin: 2pt 0 6pt; padding-left: 18pt; }
a { color: #0969da; }
hr { border: 0; border-top: 1px solid #d0d7de; }
`;

// A diff block's lines coloured: added, removed, hunk headers.
function colourDiffs(html) {
  return html.replace(/<pre><code class="language-diff">([\s\S]*?)<\/code><\/pre>/g, (_m, code) => `<pre><code class="language-diff">${code.split("\n").map((l) => {
    if (/^\+(?!\+\+)/.test(l)) return `<span class="add">${l}</span>`;
    if (/^-(?!--)/.test(l)) return `<span class="del">${l}</span>`;
    if (/^@@/.test(l)) return `<span class="hunk">${l}</span>`;
    return l;
  }).join("\n")}</code></pre>`).replace(/<\/span>\n/g, "</span>");
}

/** `entries` as the page's rows (see markdownBody on parts). */
export function htmlRows(entries, o) {
  const agent = agentName(o.kind);
  const md = (s) => colourDiffs(markdownToHtml(s));
  return sections(entries, { ...o, keepSource: false }).map((s) => {
    if (s.role === "user") return `<div class="row user"><div class="label">You${s.from ? ` · from ${escapeHtml(s.from)}` : ""}</div><div class="bubble">${md(s.md)}</div></div>`;
    if (s.role === "assistant") return `<div class="row assistant"><div class="label">${agent}</div>${md(s.md)}</div>`;
    if (s.role === "thinking") return `<div class="row thinking"><div class="label">Thinking</div>${md(s.md)}</div>`;
    if (s.role === "note") return `<div class="row note">${inlineHtml(s.md)}${s.summary ? `<div class="summary">${md(s.summary)}</div>` : ""}</div>`;
    if (s.role === "tool") {
      const head = `<div class="head"><span class="name">${escapeHtml(s.name)}</span>${s.summary ? ` ${escapeHtml(s.summary.replace(/\n/g, " "))}` : ""}${s.marks.length ? ` <span class="mark">${escapeHtml(s.marks.join(", "))}</span>` : ""}</div>`;
      return `<div class="row tool${s.error ? " error" : ""}">${head}${s.md ? md(s.md) : ""}</div>`;
    }
    if (s.role === "card") return `<div class="row card">${md(s.md)}</div>`;
    return `<div class="row output">${md(s.md)}</div>`;
  });
}

/** The page around `rows`: styles inline, for printing. */
export function htmlPage(o, rows) {
  const agent = agentName(o.kind);
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>${escapeHtml(o.title || "Chat")}</title><style>${CSS}</style></head>
<body>
<h1 class="title">${escapeHtml(o.title || "Chat")}</h1>
<div class="meta">Exported ${stamp(o.at)} from a ${agent} chat</div>
${rows.join("\n")}
</body></html>
`;
}

/**
 * The chat as one HTML page, for printing: styles inline, pictures as given (data URLs
 * keep it self-contained).
 * @param o as chatMarkdown's, with `picture` and `diagram` giving data: URLs
 */
export function chatHtml(entries, o) {
  return htmlPage(o, htmlRows(entries, o));
}

// Keeping an export (built in the app home's cache, where a mod may write): copied
// into the folder people chose, made if missing, as `<name><ext>`, else `<name>-2<ext>`,
// `-3`…; prints where it went. `ext`: ".pdf" for a file, "" for a Markdown folder.
/** sh -c PLACE_SH place <src> <folder> <name> <ext> */
export const PLACE_SH = String.raw`
src=$1 dir=$2 name=$3 ext=$4
mkdir -p "$dir" || exit 1
dst="$dir/$name$ext"; k=2
while [ -e "$dst" ]; do dst="$dir/$name-$k$ext"; k=$((k + 1)); done
cp -R "$src" "$dst" && printf '%s\n' "$dst"`;

/** powershell PLACE_WINDOWS <src> <folder> <name> <ext> (Windows paths) */
export const PLACE_WINDOWS = String.raw`
$src, $dir, $name, $ext = $args
if ($null -eq $ext) { $ext = '' }
[void][IO.Directory]::CreateDirectory($dir)
$dst = Join-Path $dir ($name + $ext); $k = 2
while (Test-Path -LiteralPath $dst) { $dst = Join-Path $dir ($name + '-' + $k + $ext); $k++ }
Copy-Item -LiteralPath $src -Destination $dst -Recurse
$dst`;

/** A folder as typed: `~` and `~/…` from `home`, other paths as they are. */
export function expandHome(path, home) {
  const p = String(path ?? "").trim();
  if (p === "~") return home;
  if (/^~[\\/]/.test(p)) return home.replace(/[\\/]+$/, "") + p.slice(1);
  return p;
}

/** A file name as typed, safe to use: no separators or characters Windows refuses,
 *  no trailing dots or spaces, without the extension it will get; else `fallback`. */
export function cleanName(name, fallback, ext = "") {
  let n = String(name ?? "").trim();
  if (ext && n.toLowerCase().endsWith(ext.toLowerCase())) n = n.slice(0, -ext.length);
  n = n.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-").replace(/[. ]+$/, "").trim();
  return n || fallback;
}
