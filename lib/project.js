// Project tabs (spec 045): a folder opened, or created, as a tab named after it with a
// chat and a shell. Pure: names, paths, the check for a name already taken, and the
// project tab already open for a folder.

import { powershell, win } from "./powershell.js";

const SEP = /[\\/]/;

// A path without its trailing separators, a root kept as it is ("/", "C:\").
function trimmed(path) {
  const p = String(path ?? "");
  const t = p.replace(/[\\/]+$/, "");
  if (!t) return p ? p[0] : "";
  return /^[A-Za-z]:$/.test(t) && p.length > t.length ? t + p[t.length] : t;
}

/** The folder's own name: its last part ("hayami"), a root as it is ("/", "C:"). */
export function folderName(path) {
  const t = trimmed(path);
  if (t === "/" || t === "\\") return t;
  if (/^[A-Za-z]:[\\/]?$/.test(t)) return t.slice(0, 2);
  return t.split(SEP).filter(Boolean).pop() ?? "";
}

// Characters no file name may hold on Windows (and the separators everywhere).
const FORBIDDEN = /[<>:"/\\|?*\u0000-\u001f]/;
const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

/** Why `name` can't be a new project's folder name, or null when it can. */
export function nameProblem(name) {
  const n = String(name ?? "");
  if (!n.trim()) return "Type a name for the project.";
  if (n !== n.trim()) return "The name can't start or end with a space.";
  if (n === "." || n === "..") return "That name is taken by the folder itself.";
  if (FORBIDDEN.test(n)) return "The name can't hold / \\ : * ? \" < > | or control characters.";
  if (RESERVED.test(n)) return "Windows reserves that name.";
  if (n.endsWith(".")) return "The name can't end with a dot.";
  return null;
}

/** `name` inside folder `parent`, with the platform's separator. */
export function childPath(parent, name, platform) {
  const sep = platform === "windows" ? "\\" : "/";
  const p = trimmed(parent);
  return SEP.test(p.slice(-1)) ? p + name : p + sep + name;
}

/** [program, args] that exit 0 when `path` exists (file or folder) and 1 when it doesn't. */
export function existsCommand(platform, path) {
  if (platform === "windows") return powershell("if (Test-Path -LiteralPath $args[0]) { exit 0 } else { exit 1 }", win(path));
  return ["sh", ["-c", 'test -e "$1"', "sh", String(path)]];
}

// A folder compared across spellings: "/" separators, no trailing one, Windows' case ignored.
function norm(path, platform) {
  const p = trimmed(path).replaceAll("\\", "/");
  return platform === "windows" ? p.toLowerCase() : p;
}

/** Whether folder `cwd` is `folder` or inside it. */
export function within(cwd, folder, platform) {
  if (!cwd || !folder) return false;
  const c = norm(cwd, platform), f = norm(folder, platform);
  return c === f || c.startsWith(f.endsWith("/") ? f : f + "/");
}

const localId = (id) => String(id ?? "").slice(String(id ?? "").lastIndexOf("/") + 1);

/**
 * The id of the tab of `space` (a spaces() entry) open for `folder`, or null: a tab
 * named after the folder with a terminal there or below it, in the tab itself (its
 * panes, `panes()`) or behind its chat (a terminal whose `chat.tab` label names the
 * tab: the released app's partner tab, spec 027). `terminals` is terminals().
 */
export function projectTab(space, folder, { panes = [], terminals = [], platform = null } = {}) {
  const name = folderName(folder);
  for (const tab of space?.tabs ?? []) {
    if (tab.name !== name) continue;
    const here = panes.filter((p) => p.tab === tab.id).map((p) => p.cwd);
    const behind = terminals.filter((t) => t?.state !== "ended" && t?.labels?.["chat.tab"] && localId(t.labels["chat.tab"]) === localId(tab.id)).map((t) => t.cwd);
    if ([...here, ...behind].some((cwd) => within(cwd, folder, platform))) return tab.id;
  }
  return null;
}

/** The chat entries in the dialog's order: the one picked last (`last`, a label) first. */
export function chatChoices(entries, last) {
  const list = [...(entries ?? [])];
  const at = list.findIndex((e) => e.label === last);
  if (at > 0) list.unshift(...list.splice(at, 1));
  return list;
}
