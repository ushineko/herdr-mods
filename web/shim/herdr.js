// Web host (spec 047 R4, R8): the `herdr` module in a browser. Async calls go to the
// bridge; the synchronous getters read the bridge's last snapshot. What belongs to
// the desktop window (its layout, palette, key commands) does nothing here and says
// so once. The page has no focused pane: spaces() and focused() describe one space
// on the machine picked in the page, which is what a mod that follows the shown
// space reads.

import { call, state, on, fetchFile } from "./bridge.js";
import { runtime, ignored, mount, unmount, currentCopy, redrawAll } from "./runtime.js";
import { withView, desktopDrive } from "./window-state.js";
import { opensOnDesktop, openedFile, copiedText, pastedImageFile, copiedPictureFile } from "./openers.js";
import { writeFile } from "./fs.js";

const never = () => new Promise(() => {});

// ---- programs and files ---------------------------------------------------------------

// Opening a file with the desktop's own apps (open, xdg-open, Invoke-Item...) would show
// it on the desktop's screen, not the person's (a picture opened Gwenview on
// linux-desktop, 050). The page opens the file on the person's device instead (051),
// through the handler it sets; what names no file (a folder, a script) is refused.
export { opensOnDesktop } from "./openers.js";
let deviceOpener = null;
export function setDeviceOpener(fn) { deviceOpener = fn; }
// The picture pasted into a text field on this device (gpui-base's paste), for the
// chat's "save the clipboard image": taken once, within a minute.
let pasted = null;
export function setPastedImage(file) { pasted = file ? { file, at: Date.now() } : null; }
async function savePasted(path) {
  const p = pasted;
  pasted = null;
  if (!p || Date.now() - p.at > 60_000) return { code: 2, stdout: "", stderr: "no picture was pasted" };
  let blob = p.file;
  if (blob.type !== "image/png") {
    // The chat saves the paste as PNG: a JPEG or HEIC from the device is drawn again as one.
    const bitmap = await createImageBitmap(blob);
    const canvas = Object.assign(document.createElement("canvas"), { width: bitmap.width, height: bitmap.height });
    canvas.getContext("2d").drawImage(bitmap, 0, 0);
    blob = await new Promise((r) => canvas.toBlob(r, "image/png"));
  }
  const dir = path.replace(/[\\/][^\\/]*$/, "");
  await call("fs.mkdir", { path: dir, recursive: true }).catch(() => {});
  await writeFile(path, new Uint8Array(await blob.arrayBuffer()));
  return { code: 0, stdout: "", stderr: "" };
}

// A mod driving a desktop window (spaces-bar's showInWindow, a bare herdr-app do):
// the page switches to that window's session instead, or refuses (052 D4).
let windowSwitcher = null;
export function setWindowSwitcher(fn) { windowSwitcher = fn; }

export function exec(command, args = [], options = {}) {
  const drive = options?.on ? null : desktopDrive(command, args);
  if (drive) {
    if (drive.home && windowSwitcher) { windowSwitcher(drive); return Promise.resolve({ code: 0, stdout: "", stderr: "" }); }
    ignored("herdr-app do from a mod (the page asks the desktop itself)");
    return Promise.resolve({ code: 1, stdout: "", stderr: "the web host doesn't drive the desktop's windows" });
  }
  // A picture put on the clipboard (clips' Copy, 053): this device's clipboard, as PNG.
  // The write starts now, inside the tap, with the picture to come (Safari's rule).
  const pictureOut = options?.on ? null : copiedPictureFile(command, args);
  if (pictureOut) {
    if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") return Promise.resolve({ code: 3, stdout: "", stderr: "this browser can't copy pictures" });
    const png = fetchFile(pictureOut).then(async (bytes) => {
      const blob = new Blob([bytes]);
      if (/\.png$/i.test(pictureOut)) return new Blob([bytes], { type: "image/png" });
      const bitmap = await createImageBitmap(blob);
      const canvas = Object.assign(document.createElement("canvas"), { width: bitmap.width, height: bitmap.height });
      canvas.getContext("2d").drawImage(bitmap, 0, 0);
      return new Promise((r) => canvas.toBlob(r, "image/png"));
    });
    return navigator.clipboard.write([new ClipboardItem({ "image/png": png })]).then(() => ({ code: 0, stdout: "", stderr: "" }),
      (e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
  }
  const pasteTo = options?.on ? null : pastedImageFile(command, args);
  if (pasteTo) return savePasted(pasteTo).catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
  // The desktop's clipboard tools copy on the bridge's machine: this device's instead.
  const copied = options?.on ? null : copiedText(command, args);
  if (copied !== null) {
    if (!navigator.clipboard?.writeText) return Promise.resolve({ code: 3, stdout: "", stderr: "no clipboard in this browser" });
    return navigator.clipboard.writeText(copied).then(() => ({ code: 0, stdout: "", stderr: "" }),
      (e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
  }
  if (opensOnDesktop(command, args)) {
    const file = openedFile(command, args);
    if (file && deviceOpener) {
      return deviceOpener(file, options?.on ?? null).then(() => ({ code: 0, stdout: "", stderr: "" }),
        (e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
    }
    notify({ title: "Not opened", body: "The web host doesn't open files with the desktop's apps." });
    return Promise.reject(new Error("the web host doesn't open files on the desktop's screen"));
  }
  return call("exec", { command, args, options });
}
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
// The device's file picker (053: clips; on iOS the photo library, the camera, Files):
// the files go up to the bridge's machine, under the app home's data/herdr-web/uploads,
// and their paths there come back, as the desktop's picker gives paths. Called from a
// tap, as a file picker must be. 12 MB a file at most (a call's body is 16 MB).
const MAX_UPLOAD = 12 * 1024 * 1024;
export function pickFiles(options = {}) {
  return new Promise((resolve) => {
    const input = Object.assign(document.createElement("input"), { type: "file", multiple: options?.multiple !== false });
    input.style.display = "none";
    let done = false;
    const finish = (v) => { if (!done) { done = true; input.remove(); resolve(v); } };
    input.addEventListener("cancel", () => finish([]));
    input.addEventListener("change", async () => {
      const dir = `${state.appHome}/data/herdr-web/uploads`;
      await call("fs.mkdir", { path: dir, recursive: true }).catch(() => {});
      const paths = [];
      for (const f of input.files ?? []) {
        if (f.size > MAX_UPLOAD) { notify({ title: "Too large to send", body: `${f.name} is over 12 MB.` }); continue; }
        const name = `${Date.now().toString(36)}-${f.name.replace(/[\\/:*?"<>|]/g, "_")}`;
        await writeFile(`${dir}/${name}`, new Uint8Array(await f.arrayBuffer()));
        paths.push(`${dir}/${name}`);
      }
      finish(paths);
    });
    document.body.append(input);
    input.click();
  });
}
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

// The desktop window's state (052 D3: herdr-app ls --api), when the page has it, with
// the page's view in place of the window's (D4). Without it, the page's own (below).
let windowApi = null, pageView = {}, viewed = null;
const win = () => (windowApi ? (viewed ??= withView(windowApi, pageView)) : null);
/** The window's state from the bridge (null: none for this session). Mods redraw when it changes. */
export function setWindowState(api) {
  const same = api && windowApi && JSON.stringify(api) === JSON.stringify(windowApi);
  if (same) return false;
  windowApi = api ?? null;
  viewed = null;
  for (const k of ["spaces", "panes", "focused", "agents", "terminals", "machines", "layout"]) wake(k);
  redrawAll();
  return true;
}
/** What the page shows: { space, tab, pane, shown }, the active and focused ones for mods. */
export function setView(view) {
  pageView = view ?? {};
  viewed = null;
  for (const k of ["spaces", "panes", "focused", "agents"]) wake(k);
  redrawAll();
}
export const windowState = () => win();
/** The page's dock, as the layout() mods read: the window's, with the page's changes (052 D4). */
let layoutOverride = null;
export function setLayout(tree) { layoutOverride = tree; wake("layout"); redrawAll(); }

export const machines = () => win()?.machines ?? state.machines.map((m) => ({ name: m.name, layout: m.layout }));
const SPACE = "web";
// Where the person is working (050 D3): the terminal or chat the page has open, as the
// desktop would describe a focused terminal pane: its space (with its machine), its
// tab and one pane holding it. The dock's mods (git, nav, hayami) follow it as they
// follow focus on the desktop. Nothing is written anywhere: this only describes the
// page. The pane holds the terminal, never a chat mod, so a chat still finds no pane of
// its own and leaves the desktop's labels and tabs alone (049).
const WEB_PANE = "web-pane";
const onMachine = (f, id) => (f.machine ? `${f.machine}/${id}` : id);
const spaceIdOf = (f) => onMachine(f, f.spaceId ?? `web-${f.space ?? "space"}`);
const tabIdOf = (f) => onMachine(f, f.tabId ?? `web-${f.tab ?? "tab"}`);
export const spaces = () => {
  if (win()) return win().spaces;
  const f = runtime.focus;
  if (f) return [{
    id: spaceIdOf(f), name: f.space ?? "", folder: "", machine: f.machine ?? null, active: true,
    tabs: [{ id: tabIdOf(f), name: f.tab ?? "", active: true, settled: false, terminals: [f.address] }],
  }];
  return [{
    id: SPACE, name: runtime.machine ?? state.hostname, folder: "", machine: runtime.machine ?? null,
    active: true, tabs: [{ id: "web-tab", name: "1", active: true, settled: false, terminals: [] }],
  }];
};
export const focused = () => {
  if (win()) return win().focused;
  const f = runtime.focus;
  if (!f) return null;
  return { space: spaceIdOf(f), tab: tabIdOf(f), pane: WEB_PANE, terminal: f.address, shown: null, agent: f.app ? f.address : null, cwd: f.cwd || null, selection: null };
};
export const agents = () => win()?.agents ?? [];
export const panes = () => {
  if (win()) return win().panes;
  const f = runtime.focus;
  if (!f) return [];
  return [{ pane: WEB_PANE, terminal: f.address, cwd: f.cwd || null, tab: tabIdOf(f), space: spaceIdOf(f), focused: true, zoomed: false, mod: null }];
};

/** The page opened another terminal or chat (or none): the mods that follow focus look again. */
export function focusChanged() { wake("focused"); wake("panes"); wake("spaces"); }

// The core's terminals as the desktop gives them, pushed by the bridge once asked for.
let following = false;
function follow() {
  if (following) return;
  following = true;
  call("terminals.follow").then((list) => { if (!state.terminals) state.terminals = list; wake("terminals"); }).catch(() => { following = false; });
}
export function terminals() { follow(); return win()?.terminals ?? state.terminals ?? []; }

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

// `web`: this is herdr-mods' web host (052), so a mod can leave the desktop window's
// housekeeping to the window (nested-tabs does). The desktop's window() has no such key.
export const window = () => ({
  web: true, platform: state.platform, titlebar: "system", buttons: false, maximized: true, fullscreen: true,
  simple_fullscreen: false, active: document.hasFocus(), visible: document.visibilityState === "visible",
});
// Layout commands are the desktop's; the page answers the few that open things
// (051 D1: tab.new, agent.focus) through the view that shows them.
let runHandler = null;
export function setRunHandler(fn) { runHandler = fn; }
export const run = (name, args) => {
  if (runHandler?.(name, args ?? {})) return null;
  ignored(`run("${name}")`);
  return null;
};
export const layout = () => layoutOverride ?? win()?.layout ?? null;
export const layoutOptions = () => win()?.layout_options ?? ({});
export const layouts = () => [];
export const commands = () => [];
export const setWindowTitle = (title) => { document.title = title ? `${title} — herdr web` : "herdr web"; return null; };
export const setBadge = () => null;
export const placement = () => ({ kind: "tab", dock: null });
// The desktop's background colours can be translucent (its window shows the wallpaper
// through them). In a page, a strip drawn in one over the conversation (the chat's pinned
// message) let the text under it show through (operator, iPad): mods get them solid,
// laid over the theme's chrome, as the desktop's backdrop is. Overlays (hover, selected)
// keep their alpha.
const SOLID_KEYS = ["background", "canvas", "surface", "popover", "raised", "input"];
let solidFor = null, solidOut = null;
export function solidTheme(t) {
  if (!t) return t;
  const rgb = (h) => { const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(String(h)); return m ? { c: [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)), a: m[2] ? parseInt(m[2], 16) / 255 : 1 } : null; };
  const base = rgb(t.chrome)?.c ?? [27, 30, 35];
  const out = { ...t };
  for (const k of SOLID_KEYS) {
    const v = rgb(t[k]);
    if (!v || v.a >= 1) continue;
    out[k] = "#" + v.c.map((x, i) => Math.round(x * v.a + base[i] * (1 - v.a)).toString(16).padStart(2, "0")).join("");
  }
  return out;
}
export const theme = () => {
  const t = win()?.theme ?? state.theme;
  if (t !== solidFor) { solidFor = t; solidOut = solidTheme(t); }
  return solidOut;
};
export const themes = () => [{ name: "web", light: false, colors: state.theme }];
export const fonts = () => [];
export const syntaxes = () => [];
export const updates = () => ({ available: [] });
export const presentUpdateNotes = () => null;
export const telemetry = () => ({ enabled: false });
export const settings = () => win()?.settings ?? state.settings;
export const keys = () => win()?.keys ?? [];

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

export const props = () => currentCopy()?.props ?? {};
const keyOf = (key) => (typeof key === "string" ? key : JSON.stringify(key));
// Values the page answers for itself (052): while no nested-tabs pane header runs in
// the page (a phone, or without the window's state), no chat's header is folded into
// one, whatever the desktop's shared.json says. The page sets and clears them.
const PAGE_SHARED = {};
export function setPageShared(key, value) { if (value === undefined) delete PAGE_SHARED[key]; else PAGE_SHARED[key] = value; redrawAll(); }
export const shared = (key) => { const k = keyOf(key); return k in PAGE_SHARED ? PAGE_SHARED[k] : state.shared[k]; };
// Each page is a window of its own (052): it starts from the desktop's shared.json and
// keeps its changes to itself, as each desktop window has its own. Passed to the other
// pages, the values mods publish about what their page shows (nested-tabs' folded chat
// headers, spaces-bar's recent tabs) made two pages overwrite each other, and a pane
// header flashed between its forms.
export function setShared(key, value) {
  state.shared[keyOf(key)] = value;
  wake("shared"); // what the bridge's echo did before
  for (const c of runtime.copies) c.cx.notify();
  return null;
}
// A mod's key commands (keys.json "ctrl-tab": "spaces-bar.switch", 052 R5): the page
// sends them to the mod, each of its copies waiting in nextCommand() getting it, as on
// the desktop. Kept by mod name: after an await, the copy that asks can't be told apart
// from another copy of the same mod (a dialog), so a per-copy queue lost them.
const commandWaiters = new Map(); // mod -> [resolve]
const commandQueue = new Map(); // mod -> [command], sent while none waited
export function nextCommand() {
  const mod = currentCopy()?.name;
  if (!mod) return never();
  const queued = commandQueue.get(mod);
  if (queued?.length) return Promise.resolve(queued.shift());
  return new Promise((resolve) => { if (!commandWaiters.has(mod)) commandWaiters.set(mod, []); commandWaiters.get(mod).push(resolve); });
}
/** A key command for a mod: true if one of its copies runs (it gets it now, or at its next wait). */
export function sendCommand(mod, command) {
  if (![...runtime.copies].some((c) => c.name === mod && !c.closed)) return false;
  const waiters = commandWaiters.get(mod) ?? [];
  commandWaiters.set(mod, []);
  if (waiters.length) for (const w of waiters) w(command);
  else { if (!commandQueue.has(mod)) commandQueue.set(mod, []); const q = commandQueue.get(mod); q.push(command); if (q.length > 8) q.shift(); }
  return true;
}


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
  if (spec.kind === "dialog") {
    // A dialog (052: the Ctrl+Tab switcher, the Ctrl+Space finder): centred near the
    // top, as the desktop places it, no wider than the page.
    const w = Math.min(spec.width ?? 480, innerWidth - 16);
    box.style.width = `${w}px`;
    box.style.left = `${Math.round((innerWidth - w) / 2)}px`;
    box.style.top = `${Math.round(innerHeight * 0.12)}px`;
    box.classList.add("dialog");
  } else {
    const { x, y } = runtime.pointer;
    box.style.left = `${Math.max(8, Math.min(x, innerWidth - (spec.width ?? 240) - 8))}px`;
    box.style.top = `${Math.max(8, Math.min(y, innerHeight - 200))}px`;
  }
  back.appendChild(box);
  layer.appendChild(back);
  const copy = mount(Class, box, { ...(spec.props ?? {}), overlay: id }, spec?.mod ?? runtime.current?.name ?? null);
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
