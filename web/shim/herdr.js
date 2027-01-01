// Web host (spec 047 R4, R8): the `herdr` module in a browser. Async calls go to the
// bridge; the synchronous getters read the bridge's last snapshot. What belongs to
// the desktop window (its layout, palette, key commands) does nothing here and says
// so once. The page has no focused pane: spaces() and focused() describe one space
// on the machine picked in the page, which is what a mod that follows the shown
// space reads.

import { call, state } from "./bridge.js";
import { runtime, ignored, mount, unmount } from "./runtime.js";

const never = () => new Promise(() => {});

// ---- programs and files ---------------------------------------------------------------

export const exec = (command, args = [], options = {}) => call("exec", { command, args, options });
export const hc = (args) => call("hc", { args });
export const home = () => state.home;
export const appHome = () => state.appHome;
export const checking = () => false;
export const readTextFile = (path, options = {}) => call("readTextFile", { path, options });
export const writeTextFile = (path, text, expected) => call("writeTextFile", { path, text, expected });
export const knownAgents = async () => [];
export const pickFolder = async () => { ignored("pickFolder"); return null; };
export const pickFiles = async () => { ignored("pickFiles"); return null; };
export const playSound = () => null;

export function watchFolder() {
  ignored("watchFolder");
  let cancel;
  const p = new Promise((r) => { cancel = () => r([]); });
  p.cancel = cancel;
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
export const panes = () => [];
export const terminals = () => [];
export const terminalRows = () => ({ rows: [], total: 0 });
export const setAgentOrder = () => null;
export function watchTerminal() { ignored("watchTerminal"); const p = never(); p.cancel = () => {}; return p; }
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
export function nextChange() { const p = never(); p.cancel = () => {}; return p; }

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
