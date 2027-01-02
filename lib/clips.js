// Clips (spec 053): the shared clipboard's store, as plain data. Each clip is a folder
// in the store, `<id>/clip.json` and `<id>/data.<ext>`; the record is written last, so a
// clip without one is still being written and isn't listed (D4). Pure: no herdr imports.

export const KEEP_DAYS = 7;
export const MAX_BYTES = 200 * 1024 * 1024;
export const CHUNK_IN = 96 * 1024; // base64 characters per exec argument (D5: Linux caps one at 128 KB; a multiple of 4)
export const CHUNK_OUT = 3 * 1024 * 1024; // bytes per read slice: a multiple of 3 (base64 joins unpadded), its base64 4 MB (exec's answer: 8 MB)

const IMAGE = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", heic: "image/heic" };

/** A new clip's id: sortable by time, then random (two devices adding at once). */
export function clipId(now = Date.now(), rand = Math.random) {
  return `${now.toString(36).padStart(9, "0")}-${Math.floor(rand() * 36 ** 6).toString(36).padStart(6, "0")}`;
}

/** The extension a clip's data file gets: text is .txt, else the name's, else "bin". */
export function dataExt(kind, name) {
  if (kind === "text") return "txt";
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(String(name ?? ""));
  return m ? m[1].toLowerCase() : kind === "image" ? "png" : "bin";
}

/** What a file is, by its name: a picture the tab can show, or a file. */
export const kindOf = (name) => (IMAGE[dataExt("file", name)] ? "image" : "file");
export const typeOf = (name) => IMAGE[dataExt("file", name)] ?? "application/octet-stream";

/** A clip's record (clip.json), from what was added. */
export function clipRecord({ id, kind, name, size, from, at, pinned = false }) {
  const n = kind === "text" ? "text.txt" : String(name || (kind === "image" ? "picture.png" : "file")).split(/[\\/]/).pop();
  return { id, kind, name: n, type: kind === "text" ? "text/plain" : typeOf(n), size: Number(size) || 0, from: from ?? null, at, pinned: Boolean(pinned), data: `data.${dataExt(kind, n)}` };
}

/** A record read back, or null when it isn't one (a half-written clip, a stray file). */
export function parseRecord(text) {
  let r;
  try { r = JSON.parse(text); } catch { return null; }
  if (!r || typeof r.id !== "string" || !/^[0-9a-z]+-[0-9a-z]+$/.test(r.id) || !["text", "image", "file"].includes(r.kind) || typeof r.at !== "number") return null;
  return r;
}

/** The list as shown: pinned first, then newest first. */
export function ordered(clips) {
  return [...clips].sort((a, b) => (Number(b.pinned) - Number(a.pinned)) || (b.at - a.at));
}

/**
 * What retention removes (D3): unpinned clips older than KEEP_DAYS, then, while the
 * rest is over MAX_BYTES, the oldest unpinned. Returns the ids to delete.
 */
export function expired(clips, now = Date.now(), { days = KEEP_DAYS, maxBytes = MAX_BYTES } = {}) {
  const cutoff = now - days * 86_400_000;
  const gone = new Set(clips.filter((c) => !c.pinned && c.at < cutoff).map((c) => c.id));
  let total = clips.filter((c) => !gone.has(c.id)).reduce((n, c) => n + (c.size || 0), 0);
  for (const c of [...clips].filter((x) => !x.pinned && !gone.has(x.id)).sort((a, b) => a.at - b.at)) {
    if (total <= maxBytes) break;
    gone.add(c.id);
    total -= c.size || 0;
  }
  return [...gone];
}

/** Base64 text in pieces of at most `size` characters, for exec arguments (D5). */
export function chunks(base64, size = CHUNK_IN) {
  const out = [];
  for (let i = 0; i < base64.length; i += size) out.push(base64.slice(i, i + size));
  return out.length ? out : [""];
}

/** A size for people: 12 B, 3.4 KB, 1.2 MB. */
export function sizeLabel(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

/** When, for people: "now", "5 min", "3 h", "2 d". */
export function ageLabel(at, now = Date.now()) {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h`;
  return `${Math.floor(s / 86400)} d`;
}
