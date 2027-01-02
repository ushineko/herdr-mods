// The clips store (spec 053 D1, D4, D5): `~/.local/share/herdr-clips/<id>/` on the
// store's machine, `clip.json` written last. Every step is an sh script run through
// exec: here, or on the store's machine (`on`), as `fs/promises` writes only inside the
// app home. A picture or file goes to another machine in base64 chunks and comes back in
// slices (D5). What the tab shows and copies comes from a cache in the app home
// (data/clips/), which image() can read.
import { exec, appHome, home, readTextFile, window as win } from "herdr";
import * as fs from "fs/promises";
import { parseRecord, expired, chunks, CHUNK_OUT } from "./lib/clips.js";
import { powershell, win as winPath } from "./lib/powershell.js";

const DIR = '"$HOME/.local/share/herdr-clips"';
const ID = /^[0-9a-z]+-[0-9a-z]+$/;
const DATA = /^data\.[a-z0-9]{1,8}$/;

const S = {
  // exit 0 at the end: with no clips, the loop's last test fails (and an empty store is fine).
  list: `d=${DIR}; [ -d "$d" ] || exit 0; for c in "$d"/*/clip.json; do [ -f "$c" ] && { cat "$c"; echo; }; done; exit 0`,
  chunk: `d=${DIR}/"$1"; mkdir -p "$d" && printf %s "$3" | base64 -d >> "$d/$2"`,
  copyIn: `d=${DIR}/"$1"; mkdir -p "$d" && cp "$3" "$d/$2"`,
  commit: `d=${DIR}/"$1"; [ -d "$d" ] && printf %s "$2" > "$d/clip.json.tmp" && mv "$d/clip.json.tmp" "$d/clip.json"`,
  slice: `dd if=${DIR}/"$1"/"$2" bs=1048576 skip="$3" count="$4" 2>/dev/null | base64`,
  copyOut: `cp ${DIR}/"$1"/"$2" "$3"`,
  remove: `rm -rf ${DIR}/"$1"`,
  text: `cat ${DIR}/"$1"/data.txt`,
};
const run = (script, args, on) => exec("sh", ["-c", script, "sh", ...args.map(String)], { ...(on ? { on } : {}), timeout: 60_000 })
  .then((r) => { if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n")[0] || `exit ${r.code}`); return r.stdout; });

// This computer's own file commands (the source of a clip, the cache): sh, or PowerShell on Windows.
const windows = () => win()?.platform === "windows";
const local = {
  size: (path) => (windows() ? exec(...powershell("(Get-Item -LiteralPath $args[0]).Length", winPath(path))) : exec("sh", ["-c", 'wc -c < "$1"', "sh", path])).then((r) => Number(r.stdout.trim()) || 0),
  slice: (path, n) => (windows()
    ? exec(...powershell("$b = [IO.File]::ReadAllBytes($args[0]); $o = [int]$args[1] * 3145728; $l = [Math]::Min(3145728, $b.Length - $o); if ($l -gt 0) { [Convert]::ToBase64String($b, $o, $l) }", winPath(path), String(n)))
    : exec("sh", ["-c", 'dd if="$1" bs=1048576 skip="$2" count=3 2>/dev/null | base64', "sh", path, String(n * 3)])).then((r) => r.stdout.replace(/\s+/g, "")),
  decode: (b64file, out) => (windows()
    ? exec(...powershell("[IO.File]::WriteAllBytes($args[1], [Convert]::FromBase64String([IO.File]::ReadAllText($args[0]))); Remove-Item -LiteralPath $args[0]", winPath(b64file), winPath(out)))
    : exec("sh", ["-c", 'base64 -d < "$1" > "$2" && rm -f "$1"', "sh", b64file, out])),
};

/** Where the store is: { on } (a machine name, from ~/.config/herdr-mods/clips.json), or { on: null } here. */
export async function storeConfig() {
  try { const c = JSON.parse(await readTextFile(`${home()}/.config/herdr-mods/clips.json`) ?? "{}"); return { on: typeof c.store === "string" && c.store ? c.store : null }; }
  catch { return { on: null }; }
}

/** The store's own path for a clip's data, when the store is on this computer. */
export const storePath = (clip) => `${home().replace(/\\/g, "/")}/.local/share/herdr-clips/${clip.id}/${clip.data}`;

/** Every complete clip (a half-written one has no clip.json yet). */
export async function list(on) {
  const out = await run(S.list, [], on);
  return out.split("\n").map((l) => l.trim()).filter(Boolean).map(parseRecord).filter(Boolean);
}

/**
 * Adds a clip: `source` is { text } or { path } (a file on this computer). The data goes
 * first, the record last; then retention (D3) runs.
 */
export async function add(record, source, on) {
  if (!ID.test(record.id) || !DATA.test(record.data)) throw new Error("not a clip");
  if (source.path && !on) await run(S.copyIn, [record.id, record.data, source.path]);
  else {
    let b64;
    if (source.text !== undefined) b64 = utf8Base64(source.text);
    else {
      const parts = [];
      for (let n = 0; n * CHUNK_OUT < Math.max(1, record.size); n++) parts.push(await local.slice(source.path, n));
      b64 = parts.join("");
    }
    // Slices are 3 MB, a multiple of 3 bytes, so their base64 joins with no padding
    // inside; chunks are cut at multiples of 4 characters, so each decodes on its own.
    for (const c of chunks(b64)) await run(S.chunk, [record.id, record.data, c], on);
  }
  await run(S.commit, [record.id, JSON.stringify(record)], on);
  await prune(on);
}

export const sizeOf = (path) => local.size(path);

/** Pinned or not: the record written again. */
export const setPinned = (clip, pinned, on) => run(S.commit, [clip.id, JSON.stringify({ ...clip, pinned })], on);

export function remove(clip, on) {
  if (!ID.test(clip.id)) return Promise.reject(new Error("not a clip"));
  return run(S.remove, [clip.id], on);
}

/** A text clip's text. */
export const textOf = (clip, on) => run(S.text, [clip.id], on);

async function prune(on) {
  for (const id of expired(await list(on))) if (ID.test(id)) await run(S.remove, [id], on).catch(() => {});
}

const cacheDir = () => `${appHome().replace(/\\/g, "/")}/data/clips`;
/** The clip's data in this app home's cache (data/clips/<id>.<ext>), copied there once. */
export async function cached(clip, on) {
  const ext = clip.data.split(".").pop();
  const path = `${cacheDir()}/${clip.id}.${ext}`;
  if (await fs.exists(path).catch(() => false)) return path;
  await fs.mkdir(cacheDir(), { recursive: true }).catch(() => {});
  if (!on) { await run(S.copyOut, [clip.id, clip.data, path]); return path; }
  const parts = [];
  for (let n = 0; n * CHUNK_OUT < Math.max(1, clip.size); n++) parts.push((await run(S.slice, [clip.id, clip.data, n * 3, 3], on)).replace(/\s+/g, ""));
  await fs.writeFile(`${path}.b64`, parts.join(""));
  const r = await local.decode(`${path}.b64`, path);
  if (r.code !== 0) throw new Error((r.stderr || "could not copy it here").trim());
  return path;
}

/** A file only on its way into a clip: a paste's picture here, a browser's upload (052). */
export const isTemporary = (path) => /\/data\/clips\/paste-\d+\.png$|\/data\/herdr-web\/uploads\//.test(String(path).replace(/\\/g, "/"));

/** The cache keeps only what the store still has (and pastes still on their way, a minute). */
export async function pruneCache(clips) {
  const keep = new Set(clips.map((c) => c.id));
  let names = [];
  try { names = await fs.readdir(cacheDir()); } catch { return; }
  for (const n of names) {
    const m = /^([0-9a-z]+-[0-9a-z]+)\./.exec(n);
    const paste = /^paste-(\d+)\.png$/.exec(n);
    if ((m && !keep.has(m[1]) && !n.endsWith(".b64")) || (paste && Date.now() - Number(paste[1]) > 60_000)) await fs.unlink(`${cacheDir()}/${n}`).catch(() => {});
  }
}

/** The clip saved as a file at `dest` on this computer. */
export async function saveTo(clip, dest, on) {
  if (!on) return run(S.copyOut, [clip.id, clip.data, dest]);
  const from = await cached(clip, on);
  const r = windows() ? await exec(...powershell("Copy-Item -LiteralPath $args[0] -Destination $args[1]", winPath(from), winPath(dest)))
    : await exec("sh", ["-c", 'cp "$1" "$2"', "sh", from, dest]);
  if (r.code !== 0) throw new Error((r.stderr || "could not save it").trim());
}

// Text as UTF-8 base64 (QuickJS has no Buffer): escape to bytes, then btoa's table.
function utf8Base64(text) {
  const bytes = unescape(encodeURIComponent(String(text)));
  const T = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes.charCodeAt(i), b = bytes.charCodeAt(i + 1), c = bytes.charCodeAt(i + 2);
    const n = (a << 16) | ((b || 0) << 8) | (c || 0);
    out += T[(n >> 18) & 63] + T[(n >> 12) & 63] + (i + 1 < bytes.length ? T[(n >> 6) & 63] : "=") + (i + 2 < bytes.length ? T[n & 63] : "=");
  }
  return out;
}
