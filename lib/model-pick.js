// Which model and effort a chat's agent runs, matched across Claude Code's model
// list, its log and its /model and /effort output, and whether a switch took
// (herdr-mods spec 035). Pure: plain data in, plain data out.

// An id without its context tag: "claude-fable-5-2[1m]" -> "claude-fable-5-2".
const base = (id) => String(id ?? "").replace(/\[[^\]]*\]$/, "");

// Two model ids name the same model: equal but for a context tag ("[1m]") or a
// date ("-20251001"). A longer version is another model: "claude-opus-5" is not
// "claude-opus-5-5".
export function sameModel(a, b) {
  const x = base(a), y = base(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [long, short] = x.length > y.length ? [x, y] : [y, x];
  return long.startsWith(short) && /^-\d{8}$/.test(long.slice(short.length));
}

// The models to offer from the list Claude reports ({ id, resolved, name, efforts }):
// the entries its own picker leads with (aliases such as "opus", or ids with a tag
// such as "claude-fable-5-2[1m]"), one per model, without "default" and the older
// versions listed by their full id, unless one of those is the model running.
export function pickable(models, running) {
  const out = [];
  for (const m of models ?? []) {
    if (!m?.id || m.id === "default") continue;
    const resolved = m.resolved ?? m.id;
    if (m.id === resolved && !(running && sameModel(running, resolved))) continue;
    if (out.some((o) => sameModel(o.resolved ?? o.id, resolved))) continue;
    out.push(m);
  }
  return out;
}

// The list entry for a model the log names by id, or /model's output by its
// display name ("Sonnet 5.5"; some accounts' lists say "Sonnet", with "Sonnet 5.5 ·
// …" as the description). Null when none matches.
export function findModel(models, { id = null, name = null } = {}) {
  const list = models ?? [];
  if (name) {
    const n = name.trim().toLowerCase();
    const first = (m) => String(m.desc ?? "").split(" · ")[0].trim().toLowerCase();
    return list.find((m) => String(m.name ?? "").toLowerCase() === n)
      ?? list.find((m) => m.id !== "default" && first(m) === n)
      ?? null;
  }
  if (id) return list.find((m) => m.id === id) ?? list.find((m) => sameModel(id, m.resolved ?? m.id)) ?? null;
  return null;
}

// What Claude Code prints when /model or /effort takes:
//   "Set model to `Sonnet 5.5` and saved as your default for new sessions"
//   "Set effort level to high (saved as your default for new sessions): …"
// -> { what: "model" | "effort", value }, else null.
export function parseSet(text) {
  const m = /^Set (model|effort level) to (.+?)(?:\s+and saved\b.*|\s*\(.*|:.*)?$/s.exec(String(text ?? "").trim());
  // The log has the name as Markdown: "Set model to `Opus 5.5` and saved …".
  const value = m?.[2].replace(/[`*]/g, "").trim();
  if (!value) return null;
  return m[1] === "model" ? { what: "model", value } : { what: "effort", value: value.toLowerCase() };
}

// Before a command is sent: where the log stands. The transcript counts the lines
// it has read (`seq`) and keeps the last "Set … to" of each kind (`sets`).
export const switchMark = (t) => ({ t: t ?? null, seq: t?.seq ?? 0 });

// The command marked took: the log has a "Set <what> to" since the mark (with this
// value, when one is given). A log read again from the start (another transcript)
// can only be checked by the value.
export function switchDone(t, mark, what, value = null) {
  const set = t?.sets?.[what];
  if (!set) return false;
  if (value != null && set.value !== value) return false;
  return t !== mark.t || set.seq > mark.seq;
}
