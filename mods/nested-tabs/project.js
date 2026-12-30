// Project tabs (spec 045): a folder of this computer opened as a tab of a space,
// named after the folder, with a chat and a shell in it; or a new folder made with
// `git init` and opened so. A fork window: the shell's pane, the chat stacked in
// front of it with its agent (spec 041), the chat shown. The released app: the chat's
// tab (spec 027), named after the folder, the shell a label-based nested tab behind
// it, of the agent's pane (stack.js).

import { exec, run, panes, spaces, terminals, window, notify, shared, setShared, openOverlay } from "herdr";
import * as Chat from "./chat.js";
import * as Native from "./native.js";
import * as S from "./stack.js";
import { isNative } from "./lib/native-stack.js";
import { folderName, childPath, existsCommand, projectTab } from "./lib/project.js";

// The chat entry picked last (its label, or NO_CHAT), first in the dialog next time.
export const LAST_CHAT = "nested-tabs.project-chat";
export const NO_CHAT = "No chat";

const platform = () => window().platform;
const pause = () => (platform() === "windows"
  ? exec("powershell", ["-NoProfile", "-Command", "Start-Sleep -Milliseconds 100"])
  : exec("sh", ["-c", "sleep 0.1"]));
const localId = (id) => String(id ?? "").slice(String(id ?? "").lastIndexOf("/") + 1);

async function waitFor(find, tries = 50) {
  for (let i = 0; i < tries; i++) {
    const got = find();
    if (got) return got;
    await pause();
  }
  return null;
}

/** Whether `path` exists on this computer (null when that can't be told). */
export async function exists(path) {
  const [program, args] = existsCommand(platform(), path);
  try {
    const r = await exec(program, args, { timeout: 10000 });
    return r.code === 0 ? true : r.code === 1 ? false : null;
  } catch { return null; }
}

/** `name` in folder `parent`, as this computer spells paths. */
export const childOf = (parent, name) => childPath(parent, name, platform());

/** Makes folder `name` in `parent` with `git init`: its path, or null once git's error is shown. */
export async function create(parent, name) {
  const path = childPath(parent, name, platform());
  let r;
  try { r = await exec("git", ["init", path], { timeout: 30000 }); }
  catch (e) { notify({ title: "New project failed", body: String(e?.message ?? e).slice(0, 300), level: "error" }); return null; }
  if (r.code !== 0) { notify({ title: "New project failed", body: (r.stderr || r.stdout).trim().slice(0, 300), level: "error" }); return null; }
  return path;
}

/**
 * Opens folder `folder` as a project tab of space `space` (an id), with chat entry
 * `chat` ({ label, run }; null: the shell alone). A tab already open for the folder
 * is selected instead.
 */
export async function open(space, folder, chat) {
  setShared(LAST_CHAT, chat?.label ?? NO_CHAT);
  const info = spaces().find((s) => s.id === space);
  const open = projectTab(info, folder, { panes: panes(), terminals: terminals(), platform: platform() });
  if (open) { run("tab.select", { id: open }); return; }
  const name = folderName(folder);
  const command = chat ? chat.run.join(" ") : null, label = chat?.label.replace(/^New /, "") ?? null;
  // The released app has no stacks: the chat's tab holds the shell behind it.
  const all = panes();
  if (chat && !all.some(isNative)) return openReleased(space, folder, name, command);
  const before = new Set(all.map((p) => p.pane));
  const tabsBefore = new Set((info?.tabs ?? []).map((t) => t.id));
  run("tab.new", { space, name, folder });
  const shell = await waitFor(() => panes().find((p) => !before.has(p.pane) && p.terminal && !tabsBefore.has(p.tab)));
  if (!shell) { notify({ title: "New project tab", body: "The shell's tab didn't come.", level: "error" }); return; }
  if (!chat) return;
  const agent = await Chat.open(shell.pane, shell.terminal, command, label);
  if (!agent) return;
  // The chat and its agent go in front of the shell, the chat shown (D5). One at a
  // time: run() doesn't keep calls in order.
  const owner = () => localId(terminals().find((t) => t.address === agent)?.labels?.["ushi.chat"]);
  const chatPane = await waitFor(() => owner() && panes().find((p) => p.mod === "ushi-naruse" && p.stack && localId(p.pane) === owner()));
  const agentPane = await waitFor(() => panes().find((p) => p.terminal === agent && p.stack));
  if (chatPane) { Native.moveTo(chatPane.pane, 0); await pause(); }
  if (agentPane) { Native.moveTo(agentPane.pane, 1); await pause(); }
  if (chatPane) run("pane.show", { pane: chatPane.pane });
}

// The released app (R5): the chat's tab named after the folder, kept so (no
// conversation title), and the shell nested behind it on the agent's pane.
async function openReleased(space, folder, name, command) {
  const agent = await Chat.openIn(space, null, folder, command, name, { titled: false });
  if (!agent) return;
  const pane = await waitFor(() => panes().find((p) => p.terminal === agent), 80);
  if (!pane) { notify({ title: "New project tab", body: "The chat's terminal didn't get a pane; no shell was added.", level: "warning" }); return; }
  await S.add(pane.pane, agent, null, { show: false, cwd: folder });
}

/** The entry picked last, for the dialog. */
export const lastChat = () => shared(LAST_CHAT) ?? null;

/**
 * Opens the project dialog for space `space` (an id; else the shown space). Projects
 * are this computer's folders (D7): another machine's space is refused with a note.
 */
export function dialog(space) {
  const all = spaces();
  const s = all.find((x) => x.id === space) ?? all.find((x) => x.active);
  if (s?.machine) {
    notify({ title: "New project tab", body: `Projects open in this computer's spaces; the folder picker can't browse ${s.machine}.`, level: "warning" });
    return;
  }
  openOverlay({ mod: "nested-tabs", kind: "dialog", modal: true, width: 480, props: { project: true, space: s?.id ?? null } });
}
