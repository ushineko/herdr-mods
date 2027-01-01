// Web host (spec 047 R4, R8): the `herdr` module in a browser. Async calls go to the
// bridge; the synchronous getters read the bridge's last snapshot. What belongs to
// the desktop window (its layout, palette, key commands) does nothing here and says
// so once. The page has no focused pane: spaces() and focused() describe one space
// on the machine picked in the page, which is what a mod that follows the shown
// space reads.

import { call, state, on } from "./bridge.js";
import { runtime, ignored, mount, unmount } from "./runtime.js";

const never = () => new Promise(() => {});

// ---- programs and files ---------------------------------------------------------------

export const exec = (command, args = [], options = {}) => call("exec", { command, args, options });
// The desktop's chats coordinate through these labels; a page never writes them
// (049), so a web chat can't take a chat away from the desktop.
const GUARDED = /^(ushi\.chat|chat\.tab|herdr\.[a-z_.]+)=/;
export function hc(args) {
  if (args?.[0] === "label" && args.slice(2).some((a) => GUARDED.test(String(a)))) {
    ignored(`hc label ${args.slice(2).join(" ")}`);
    return Promise.resolve({ code: 0, stdout: "", stderr: "" });
  }
  return call("hc", { args });
}
export const home = () => state.home;
export const appHome = () => state.appHome;
export const checking = () => false;
export const readTextFile = (path, options = {}) => call("readTextFile", { path, options });
export const writeTextFile = (path, text, expected) => call("writeTextFile", { path, text, expected });
export const knownAgents = async () => [];
export const pickFolder = async () => { ignored("pickFolder"); return null; };
export const pickFiles = async () => { ignored("pickFiles"); return null; };
export const playSound = () => null;

// A folder's next change, on the bridge's machine. A failed watch rejects, as the
// app's does: the chat then reads again after the agent's activity instead.
export function watchFolder(path) {
  let cancelled = false, settle;
  const p = new Promise((resolve, reject) => {
    settle = resolve;
    call("watchFolder", { path }).then((paths) => { if (!cancelled) resolve(paths ?? []); }, (e) => { if (!cancelled) reject(e); });
  });
  p.cancel = () => { cancelled = true; settle([]); };
  return p;
}

// ---- machines, spaces, terminals ------------------------------------------------------

export const machines = () => state.machines.map((m) => ({ name: m.name, layout: m.layout }));
const SPACE = "web";
export const spaces = () => [{
  id: SPACE, name: runtime.machine ?? state.hostname, folder: "", machine: runtime.machine ?? null,
  active: true, tabs: [{ id: "web-tab", name: "1", active: true, settled: false, terminals: [] }],
}];
export const focused = () => null;
export const agents = () => [];
// No panes: the page isn't the desktop's layout. A chat that finds no pane of its own
// leaves the desktop's labels and tabs alone (049).
export const panes = () => [];

// The core's terminals as the desktop gives them, pushed by the bridge once asked for.
let following = false;
function follow() {
  if (following) return;
  following = true;
  call("terminals.follow").then((list) => { if (!state.terminals) state.terminals = list; wake("terminals"); }).catch(() => { following = false; });
}
export function terminals() { follow(); return state.terminals ?? []; }

// nextChange(keys): resolves on the next change to a key the page can see change
// (terminals, shared, machines); focus, panes and the window don't change here.
const waiting = new Set();
function wake(key) { for (const w of [...waiting]) if (!w.keys || w.keys.includes(key)) { waiting.delete(w); w.resolve([key]); } }
on("terminals", () => wake("terminals"));
// A new event stream (a reconnect) is a new page to the bridge: follow again.
on("snapshot", () => { if (following) { following = false; follow(); } });
on("shared", () => wake("shared"));
on("machines", () => wake("machines"));
export function nextChange(keys) {
  follow();
  let w;
  const p = new Promise((resolve) => { w = { keys: keys?.length ? keys : null, resolve }; waiting.add(w); });
  p.cancel = () => { waiting.delete(w); w.resolve([]); };
  return p;
}
export const terminalRows = () => ({ rows: [], total: 0 });
export const setAgentOrder = () => null;
// The terminal's next output (the bridge keeps an observe-only attach while watched).
// A failed watch (the bridge restarting, the network) is tried again quietly rather
// than rejected: the chat gives up on a rejected watch until its terminal gets a
// pane, which never happens in a page.
const WATCH_RETRY_MS = 2000;
export function watchTerminal(address) {
  let cancelled = false, settle;
  const p = new Promise((resolve) => {
    settle = resolve;
    const attempt = (failed) => {
      if (cancelled) return;
      call("term.watch", { terminal: address }).then(
        () => { if (!cancelled) resolve(null); },
        // After a failure, output may have come meanwhile: the first success reports it.
        () => setTimeout(() => (failed ? attempt(true) : attempt(true)), WATCH_RETRY_MS),
      );
    };
    attempt(false);
  });
  p.cancel = () => { cancelled = true; settle(null); };
  return p;
}
export const readTerminal = (address, options = {}) => call("hc", { args: ["read", address, "--json", ...(options.lines ? ["--lines", String(options.lines)] : [])] })
  .then((r) => { try { return JSON.parse(r.stdout); } catch { throw new Error(r.stderr || "read failed"); } });

// ---- the window ------------------------------------------------------------------------

export const window = () => ({
  platform: state.platform, titlebar: "system", buttons: false, maximized: true, fullscreen: true,
  simple_fullscreen: false, active: document.hasFocus(), visible: document.visibilityState === "visible",
});
export const run = (name) => { ignored(`run("${name}")`); return null; };
export const layout = () => null;
export const layoutOptions = () => ({});
export const layouts = () => [];
export const commands = () => [];
export const setWindowTitle = (title) => { document.title = title ? `${title} — herdr web` : "herdr web"; return null; };
export const setBadge = () => null;
export const placement = () => ({ kind: "tab", dock: null });
export const theme = () => state.theme;
export const themes = () => [{ name: "web", light: false, colors: state.theme }];
export const fonts = () => [];
export const syntaxes = () => [];
export const updates = () => ({ available: [] });
export const presentUpdateNotes = () => null;
export const telemetry = () => ({ enabled: false });
export const settings = () => state.settings;
export const keys = () => [];

// System notifications: the browser's, when the person allowed them.
export function systemNotify({ tag, title, body }) {
  if (typeof Notification !== "undefined" && Notification.permission === "granted") {
    try { new Notification(title, { tag, body }); } catch { /* not from a page on iOS: needs a service worker */ }
  }
  return null;
}
export const withdrawSystemNotification = () => null;
export const nextSystemNotificationClick = never;

// In-page toasts.
export function notify(n) {
  const box = document.getElementById("toasts");
  if (!box) return null;
  const t = document.createElement("div");
  t.className = "toast";
  t.textContent = [n?.title, n?.body].filter(Boolean).join(" — ");
  box.appendChild(t);
  setTimeout(() => t.remove(), n?.timeout ?? 5000);
  return null;
}

// ---- feedback: the desktop app's own -----------------------------------------------------
export const feedbackPreview = () => ({ body: null, available: false });
export const feedbackPasteImage = () => null;
export const feedbackPickImages = async () => [];
export const feedbackAttachImages = () => [];
export const feedbackClearImages = () => null;
export const sendFeedback = async () => null;

// ---- a copy's props, shared values, commands -----------------------------------------------

export const props = () => runtime.current?.props ?? {};
const keyOf = (key) => (typeof key === "string" ? key : JSON.stringify(key));
export const shared = (key) => state.shared[keyOf(key)];
export function setShared(key, value) {
  state.shared[keyOf(key)] = value; // seen at once; the bridge tells the other pages
  call("setShared", { key: keyOf(key), value }).catch((e) => console.error(e));
  for (const c of runtime.copies) c.cx.notify();
  return null;
}
export const nextCommand = never; // no palette or keys.json in the browser


// ---- overlays: a popup over the page ------------------------------------------------------

let overlays = 0;
export function openOverlay(spec) {
  const id = `ov${++overlays}`;
  const Class = runtime.classes.get(spec?.mod) ?? runtime.current?.Class;
  const layer = document.getElementById("overlays");
  if (!Class || !layer) { ignored("openOverlay"); return id; }
  const back = document.createElement("div");
  back.className = "overlay-back";
  const box = document.createElement("div");
  box.className = "overlay-box";
  if (spec.width) box.style.width = `${spec.width}px`;
  if (spec.height) box.style.height = `${spec.height}px`;
  const { x, y } = runtime.pointer;
  box.style.left = `${Math.max(8, Math.min(x, innerWidth - (spec.width ?? 240) - 8))}px`;
  box.style.top = `${Math.max(8, Math.min(y, innerHeight - 200))}px`;
  back.appendChild(box);
  layer.appendChild(back);
  const copy = mount(Class, box, { ...(spec.props ?? {}), overlay: id });
  openCopies.set(id, { copy, back });
  back.addEventListener("click", (e) => { if (e.target === back) closeOverlay(id); });
  return id;
}
const openCopies = new Map();
export function closeOverlay(id) {
  const o = openCopies.get(id);
  if (!o) return null;
  openCopies.delete(id);
  unmount(o.copy);
  o.back.remove();
  return null;
}
