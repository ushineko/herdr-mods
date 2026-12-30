// Chat sessions (spec 008): naruse's chat mod (vendored as mods/chat) in a tab of
// its own, over an agent that runs in a shell started with no pane (operator,
// 2026-11-25: the pane + was clicked in stays out of it). The agent then becomes
// the chat's partner (spec 027): a member of the chat's stack on a fork window,
// else in a settled tab of its own, as the chat's Hide terminal leaves it.
//
// The agent's shell carries CHAT_LABEL=<chat pane> once the chat pane exists, so
// it ends when the chat (or its tab) is closed (sweep).

import { knownAgents, exec, hc, panes, spaces, terminals, run, window, notify, shared, setShared } from "herdr";
import { agentIn, chatEntries, strayChats, orphanedHidden, toSettle, toRename, localId, newChatId, ID_LABEL, returnTab, SHOWN_KEY, CHAT_LABEL, HIDDEN_LABEL, OWNER_LABEL, agentLookup, parseAgentLookup, withLoginAgents, hasChatAgent, platformOf } from "./lib/chat-entries.js";
import { nativeHere } from "./lib/native-stack.js";
import * as S from "./stack.js";

const where = (base) => {
  const i = base.indexOf("/");
  return i < 0 ? { on: null, id: base } : { on: base.slice(0, i), id: base.slice(i + 1) };
};
/**
 * The machine a pane's + starts a chat on (null: this computer): its own terminal's
 * (`base`), else, for a pane with no terminal (a chat shown in a stack), the machine
 * part of the pane's id.
 */
export function machineOf(pane, base) {
  if (base) return where(base).on;
  const p = String(pane ?? ""), i = p.indexOf("/");
  return i < 0 ? null : p.slice(0, i);
}
// A short wait, with this computer's own sleep (spec 014: the window may be Windows).
const pause = () => (window().platform === "windows"
  ? exec("powershell", ["-NoProfile", "-Command", "Start-Sleep -Milliseconds 100"])
  : exec("sh", ["-c", "sleep 0.1"]));

// The system the agent's machine runs (lib/chat-entries.js platformOf).
const platformOn = (on) => platformOf(on, exec, window().platform);

/**
 * knownAgents() for machine `on`; for another machine whose answer has no chat agent,
 * also its own shell's (agentLookup: sh, or PowerShell on Windows): the app asks it with
 * the environment its core started with, which on macOS lacks Homebrew's folder, and
 * with this window's programs.json (linux-desktop's claude is "claude-max", which Windows
 * machines don't have); either way claude was missing from the menus.
 */
export async function agentsOn(on) {
  let list = [], error = null;
  try { list = await knownAgents({ on }); } catch (e) { error = e; }
  if (on && !hasChatAgent(list)) {
    const platform = await platformOn(on), q = agentLookup(platform);
    const r = await exec(q.command, q.args, { on, timeout: 8000 }).catch(() => null);
    const found = parseAgentLookup(r?.stdout, platform);
    if (Object.keys(found).length) return withLoginAgents(list, found);
  }
  if (error) throw error;
  return list;
}

/** The "New … chat" entries for machine `on` (null: this computer). */
export async function optionsOn(on) {
  // The agent's machine decides (spec 014), not this window's.
  const platform = await platformOn(on);
  if (!platform) return [];
  let agents = [], python = false;
  try { agents = await agentsOn(on); } catch {}
  if (platform !== "windows") try { python = (await exec("sh", ["-c", "command -v python3"], { on, timeout: 5000 })).code === 0; } catch {}
  return chatEntries({ platform, python, agents });
}

function fail(r) {
  notify({ title: "New chat failed", body: (r?.stderr || r?.stdout || String(r ?? "")).trim().slice(0, 300), level: "error" });
}

/**
 * A pane's + (spec 041): starts `command` in a pane-less shell on `base`'s machine, in
 * `pane`'s folder, and opens the chat UNDER that pane, as a nested tab of its stack
 * after the shown member, the agent right after the chat (a fork window). Elsewhere
 * (the released app, another machine's pane) the chat opens in a new tab of `pane`'s
 * space, as the tab bar's + does.
 */
export async function open(pane, base, command, name) {
  const all = panes(), me = all.find((p) => p.pane === pane), on = machineOf(pane, base);
  // A chat pane has no folder of its own: the folder of a terminal in its tab.
  const cwd = me?.cwd || (base && terminals().find((t) => t.address === base)?.cwd)
    || all.find((p) => p.tab === me?.tab && p.terminal && p.cwd)?.cwd || null;
  if (!nativeHere(me)) {
    const space = spaces().find((s) => s.tabs?.some((t) => t.id === me?.tab))?.id;
    return openIn(space, on, cwd, command, name);
  }
  const addr = await startAgent(on, cwd, command);
  if (!addr) return;
  const id = await idFor(addr);
  // No tabName: the chat is one member of the stack and leaves the tab's name alone.
  const chat = await openChat(addr, () => run("pane.stack", { pane, mod: "ushi-naruse", props: { terminal: addr, id } }), [CHAT_LABEL]);
  if (chat) await partner(addr, chat);
  return addr;
}

// Starts `command` in a pane-less shell on machine `on` (null: this one), in `cwd`
// (null: that machine's home): its address, or null once the failure is shown.
async function startAgent(on, cwd, command) {
  let r;
  try {
    r = await hc(["run", "--bg", "--json", ...(on ? ["--on", on] : []), "--no-parent",
      "--no-notify", "--rm", ...(cwd ? ["--cwd", cwd] : [])]);
  } catch (e) { fail(e); return null; }
  if (r.code !== 0) { fail(r); return null; }
  let addr;
  try { addr = JSON.parse(r.stdout).address; } catch { fail(r); return null; }
  await hc(["send", addr, command]);
  return addr;
}

/**
 * The same from the tab bar's +: `command` in a pane-less shell on machine `on`, in
 * `cwd` (null: that machine's home), a new tab in `space` holding the chat, and the
 * agent as its partner (spec 027). The chat names its tab after the conversation
 * while the tab keeps `name` (props.tabName); with `titled: false` (a project tab,
 * spec 045) the tab keeps `name` for good.
 */
export async function openIn(space, on, cwd, command, name, { titled = true } = {}) {
  const addr = await startAgent(on, cwd, command);
  if (!addr) return;
  const id = await idFor(addr);
  const chat = await openChat(addr, () => run("tab.new", { ...(space ? { space } : {}), name, mod: "ushi-naruse", props: { terminal: addr, id, ...(titled ? { tabName: name } : {}) } }), [CHAT_LABEL]);
  if (chat) await partner(addr, chat);
  return addr;
}

// A new tab id, as herdr makes them.
const newTabId = () => "tb" + Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");

/**
 * Gives a new chat's pane-less agent `addr` a place beside chat pane `chat` (a panes()
 * entry), so the strip shows them as one (spec 027). A fork window, the chat in this
 * window's own space: the agent joins the chat's stack after it (spec 023 D3), the
 * chat still shown. Elsewhere (the released app, another machine's space): the agent
 * is labelled into a new settled tab of the chat's space with chat.tab naming the
 * chat's, which is where the chat's Hide terminal leaves a terminal (spec 021).
 */
async function partner(addr, chat) {
  if (nativeHere(chat)) {
    run("terminal.keep", { terminal: addr, place: "stack", pane: chat.pane, focus: false });
    let agent = null;
    for (let i = 0; i < 30 && !agent; i++) { await pause(); agent = panes().find((p) => p.terminal === addr && p.stack); }
    if (agent?.stack?.shown) run("pane.show", { pane: chat.pane });
    return;
  }
  const space = spaces().find((s) => s.tabs?.some((t) => t.id === chat.tab))?.id;
  if (!space) return;
  const tab = newTabId(), m = machinePart(addr);
  await hc(["label", addr, `${HIDDEN_LABEL}=${localId(chat.tab)}`, `herdr.space=${localId(space)}`, `herdr.tab=${tab}`]);
  // Herdr adopts it on its next look: settle the tab once it exists.
  for (let i = 0; i < 30; i++) {
    await pause();
    if (spaces().some((s) => s.tabs?.some((t) => t.id === m + tab))) { run("tab.settle", { id: m + tab }); break; }
  }
}

// Runs `make` (which opens a chat pane on `addr`), waits for the new pane and labels
// the agent with its id: OWNER_LABEL always, and each of `more`. The chat's panes()
// entry, or null when it didn't come.
async function openChat(addr, make, more = []) {
  const before = new Set(panes().map((p) => p.pane));
  make();
  for (let i = 0; i < 50; i++) {
    const chat = panes().find((p) => p.mod === "ushi-naruse" && !before.has(p.pane));
    if (chat) { await hc(["label", addr, ...[OWNER_LABEL, ...more].map((k) => `${k}=${localId(chat.pane)}`)]); return chat; }
    await pause();
  }
  return null;
}

/**
 * Closes pane `pane`. When it is the shown tab's last pane, the tab closes with it and
 * the app picks a neighbour itself, a chat's hidden (settled) terminal tab included,
 * which flashed up: the tab shown before it (the tab bar's history), else a visible
 * neighbour, is shown first.
 */
export function closePane(pane, cx) {
  const me = panes().find((p) => p.pane === pane);
  const last = me && !panes().some((p) => p.tab === me.tab && p.pane !== pane);
  const space = spaces().find((s) => s.tabs?.some((t) => t.id === me?.tab));
  const tabs = space?.tabs ?? [];
  const next = last && tabs.find((t) => t.id === me.tab)?.active ? returnTab(tabs, me.tab, shared(SHOWN_KEY)?.[space.id]) : null;
  if (!next) { run("pane.close", { pane }); return; }
  run("tab.select", { id: next });
  cx.spawn(async (cx) => {
    const shown = () => spaces().some((s) => s.tabs?.some((t) => t.id === next && t.active));
    for (let i = 0; i < 20 && !shown(); i++) await new Promise((done) => cx.timer.after(50, () => done()));
    run("pane.close", { pane });
  });
}

/**
 * The chat pane showing terminal `term`, if one is open: the one its label names, else
 * (a chat opened before the label existed) a chat in the same tab as its pane, for a
 * Claude Code, Codex or Antigravity terminal only (a shell beside a chat closes as usual).
 */
export function chatOf(term) {
  const pane = localId(term?.labels?.[OWNER_LABEL]);
  const all = panes();
  const named = pane ? all.find((p) => localId(p.pane) === pane && p.mod === "ushi-naruse") : null;
  if (named) return named;
  if (!agentOf(term)) return null;
  const tab = all.find((p) => p.terminal === term?.address)?.tab;
  return (tab && all.find((p) => p.tab === tab && p.mod === "ushi-naruse")) || null;
}

/** Asks the chat showing `addr` to hide its terminal (the chat's own "Hide terminal"). */
export function hideBehindChat(addr) {
  setShared("ushi-naruse.hide", { terminal: addr, at: Date.now() });
}

// Whether the chat can run on a machine (null: this computer): python3 there on macOS
// and Linux; Windows runs its helpers with PowerShell (spec 014). The window itself
// may be on any system.
// Checked once per machine in a run; undefined until known.
const ready = new Map();

/** Checks, once per machine, whether the chat can run where terminal `addr` runs. */
export async function check(addr) {
  const { on } = where(addr);
  const key = on ?? "";
  if (ready.has(key)) return ready.get(key);
  const platform = await platformOn(on);
  let ok = Boolean(platform);
  if (ok && platform !== "windows") try { ok = (await exec("sh", ["-c", "command -v python3"], { on, timeout: 5000 })).code === 0; } catch { ok = false; }
  ready.set(key, ok);
  return ok;
}

/** What check() found for `addr`'s machine: false until it has. */
export const canOpen = (addr) => ready.get(where(addr).on ?? "") === true;

/** The agent a terminal runs, as the chat names it: "claude", "codex", "antigravity" or null. */
export function agentOf(term) {
  const what = `${term?.report?.app ?? ""} ${term?.foreground?.name ?? ""} ${term?.program?.key ?? ""}`.toLowerCase();
  return agentIn(what);
}

/**
 * Opens a running agent's terminal as a chat (spec 008 R8): a chat pane right of
 * `pane`, in the agent's own tab. With `hide`, the chat then hides the terminal
 * (its "Hide terminal": the terminal moves to a settled tab, "Show terminal" brings
 * it back beside the chat). Closing the chat leaves the agent running (no CHAT_LABEL).
 */
export async function openExisting(pane, addr, hide) {
  const id = await idFor(addr);
  return openChat(addr, () => run("pane.split", { direction: "right", pane, mod: "ushi-naruse", props: { terminal: addr, id, ...(hide ? { hide: true } : {}) } }));
}

/** The agent's ID_LABEL, set now if it has none (a chat in any window finds it by this). */
export async function idFor(addr) {
  const have = terminals().find((t) => t.address === addr)?.labels?.[ID_LABEL];
  if (have) return have;
  const id = newChatId();
  await hc(["label", addr, `${ID_LABEL}=${id}`]);
  return id;
}

// address → when its chat pane was first seen missing, and every pane seen in
// this run (strayChats keeps both).
const missing = new Map();
const seen = new Set();
const hiddenMissing = new Map();
const hiddenSeen = new Set();

/**
 * Ends agents whose chat pane was closed, and shows again an agent terminal the
 * chat had hidden when that chat is closed (its settled tab becomes a normal tab).
 * Every header copy may run it: a second kill or unsettle is harmless.
 */
export async function sweep() {
  const all = panes(), terms = terminals(), now = Date.now();
  const gone = strayChats(terms, all.map((p) => p.pane), missing, now, 3000, seen);
  for (const addr of gone) await hc(["kill", addr]).catch(() => {});
  const chatTabs = all.filter((p) => p.mod === "ushi-naruse").map((p) => p.tab);
  for (const { address, tab } of orphanedHidden(terms, chatTabs, hiddenMissing, now, 3000, hiddenSeen, all.length > 0)) {
    run("tab.unsettle", { id: tab });
    await hc(["label", address, `${HIDDEN_LABEL}=`]).catch(() => {});
  }
  // "Settled" is per window: a terminal hidden from another window shows here as an
  // ordinary tab until this window settles it too.
  const tabs = spaces().flatMap((s) => s.tabs ?? []);
  for (const id of toSettle(terms, chatTabs, tabs)) run("tab.settle", { id });
  // The hidden terminal's tab is named like its chat's (a new tab only has a number),
  // so it keeps the project's name if it comes back.
  for (const { id, name } of toRename(terms, tabs)) run("tab.rename", { id, name });
}

// ---- a chat as a nested tab (spec 021) -----------------------------------

const machinePart = (id) => (String(id).includes("/") ? String(id).slice(0, String(id).lastIndexOf("/") + 1) : "");
// The agent's terminal is in a tab of its own, away from its chat's (Hide terminal).
const awayFromChat = (l) => Boolean(l?.["ushi.chat"] && l["chat.tab"] && l["herdr.tab"] && l["herdr.tab"] !== l["chat.tab"]);

/**
 * The chat a stack's own terminal `base` stands behind: { chatPane, chatTab }, or
 * null when it has no chat or sits beside it.
 */
export function pairOfStack(base) {
  const term = terminals().find((t) => t.address === base);
  if (!awayFromChat(term?.labels)) return null;
  const chat = panes().find((p) => p.mod === "ushi-naruse" && localId(p.pane) === localId(term.labels[OWNER_LABEL]));
  return chat ? { chatPane: chat.pane, chatTab: machinePart(base) + term.labels["chat.tab"] } : null;
}

/**
 * The stack behind chat pane `chatPane`: { base, pane } (the agent's terminal and the
 * pane showing it in the hidden tab), or null when the chat's terminal isn't away.
 */
export function stackOfChat(chatPane) {
  const term = terminals().find((t) => localId(t.labels?.[OWNER_LABEL]) === localId(chatPane) && awayFromChat(t.labels));
  const pane = term && panes().find((p) => p.terminal === term.address);
  return pane ? { base: term.address, pane: pane.pane } : null;
}

/** Shows the chat (its tab, then the chat pane), ending the stack side's mark. */
export function toChat(chatTab, chatPane) {
  setShared(S.CHAT_SIDE, null);
  run("tab.select", { id: chatTab });
  run("pane.focus", { pane: chatPane });
}

/**
 * Opens a running agent (`addr`, shown in member `pane`) as a chat member of its
 * native stack on a fork window (spec 023 D3): the chat goes first, the agent's
 * member right after it, and the chat is shown. Its labels name the chat as
 * Open as chat does, with no partner tab (no chat.tab).
 */
export async function openNative(pane, addr) {
  const id = await idFor(addr);
  await openChat(addr, () => run("pane.stack", { pane, mod: "ushi-naruse", props: { terminal: addr, id } }));
  const stackOf = (p) => panes().find((x) => x.pane === p)?.stack?.id;
  const find = () => panes().find((p) => p.mod === "ushi-naruse" && p.stack && p.stack.id === stackOf(pane)
    && localId(p.pane) === localId(terminals().find((t) => t.address === addr)?.labels?.[OWNER_LABEL]));
  let chat = find();
  for (let i = 0; i < 20 && !chat; i++) { await pause(); chat = find(); }
  if (!chat) return;
  // One at a time: run() doesn't keep calls in order.
  run("pane.move_in_stack", { pane: chat.pane, index: 1 });
  await pause();
  run("pane.move_in_stack", { pane, index: 2 });
}
