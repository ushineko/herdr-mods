// The desktop's bars in the page (spec 052): spaces-bar, terminals-bar-proc and
// dock-tabs, the installed mods, run with the desktop window's state (herdr-app ls --api,
// the app fork's ushineko spec 013) and the page's view in place of the window's. Their
// commands change what the page shows (D4); the desktop's key bindings reach them (R5);
// the page's colours and sizes are the desktop's (D5). Without that state (the app not
// running for this session, or a build without --api), none of this runs and the page
// keeps its own bars.

import { call, state, homeBase, chooseSession } from "/web/shim/bridge.js";
import { runtime, mount, unmount } from "/web/shim/runtime.js";
import { setWindowState, setView, setWindowSwitcher, sendCommand, windowState } from "/web/shim/herdr.js";
import { commandKind, keyAction, modCommand, ctrlStandIn } from "/web/shim/window-state.js";
import { keyName } from "/web/shim/gpui-kit.js";
import { whereIs, leadOf } from "/web/shim/tabs.js";

const POLL_MS = 1000;
const RETRY_MS = 30_000; // after the state couldn't be had: the app may start later
const PENDING_KEY = "herdr-web.pending-open"; // a tab to open after switching session
// The desktop layout's bar heights (px), as its blocks size them.
export const BARS = [["spaces-bar", 24], ["terminals-bar-proc", 32]];
const DOCK_TABS_H = 38;

const el = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };

async function loadMod(name) {
  let Class = runtime.classes.get(name);
  if (!Class) {
    Class = (await import(`${homeBase()}/mods/${encodeURIComponent(name)}/main.js`)).default;
    runtime.classes.set(name, Class);
  }
  return Class;
}

// The layout's block for a mod (its props: dock-tabs' dock, stack and other dock).
function findBlock(node, test) {
  if (!node || typeof node !== "object") return null;
  if (test(node)) return node;
  for (const c of node.children ?? []) { const f = findBlock(c, test); if (f) return f; }
  return null;
}

export class DesktopBars {
  constructor(view) {
    this.view = view; // the TerminalsView
    this.api = null;
    this.down = 0;
    this.copies = new Map(); // container -> copy
    this.lastTab = new Map(); // space id -> the tab the page last showed there
    this.dockHidden = false;
    this.onKey = (e) => this.key(e);
    document.addEventListener("keydown", this.onKey, true);
    setWindowSwitcher((drive) => this.otherWindow(drive));
    this.poll();
  }

  get active() { return Boolean(this.api); }

  destroy() {
    clearTimeout(this.timer);
    document.removeEventListener("keydown", this.onKey, true);
    setWindowSwitcher(null);
    document.getElementById("desk-nav")?.remove();
    document.getElementById("desk-hidden-bar")?.remove();
    for (const c of this.copies.values()) unmount(c);
    this.copies.clear();
    this.head = null;
    setWindowState(null);
  }

  // ---- the window's state ------------------------------------------------------------

  async poll() {
    clearTimeout(this.timer);
    if (document.visibilityState === "visible" && (!this.down || Date.now() - this.down > RETRY_MS)) {
      try {
        const api = await call("app.api");
        const first = !this.api;
        this.api = api;
        this.down = 0;
        if (setWindowState(api) || first) this.applyLook();
        if (first) { this.view.barsChanged(); this.openPending(); this.placeButtons(); }
      } catch {
        if (this.api) { this.api = null; setWindowState(null); this.view.barsChanged(); this.placeButtons(); }
        this.down = Date.now();
      }
    }
    this.timer = setTimeout(() => this.poll(), POLL_MS);
  }

  /** What the page shows, as the window's mods should see it (D4). */
  viewChanged() {
    const cur = this.view.current;
    if (!cur) { setView({}); return; }
    const where = whereIs(this.view.model, cur.t.address, cur.t.pane ?? cur.pane);
    const pane = cur.pane ?? (cur.mode === "chat" && cur.t.chatPane ? cur.t.chatPane : cur.t.pane) ?? null;
    const stack = cur.t.stack;
    const view = {
      space: where?.space.id ?? null, tab: where?.tab.id ?? null, pane,
      shown: stack ? { [stack.id]: pane } : {},
    };
    if (view.space && view.tab) this.lastTab.set(view.space, view.tab);
    setView(view);
  }

  // The desktop's colours and sizes for the page's own parts (D5).
  applyLook() {
    const t = this.api?.theme, s = this.api?.settings ?? {};
    const root = document.documentElement.style;
    if (t) {
      for (const [k, v] of Object.entries(t)) if (typeof v === "string") root.setProperty(`--${k.replace(/_/g, "-")}`, v);
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t.chrome ?? t.background);
    }
    if (s.ui_font_size) root.setProperty("--ui-font-size", `${s.ui_font_size}px`);
    if (s.font_size) root.setProperty("--font-size", `${s.font_size}px`);
    const fam = (name, fallback) => (name ? `"${String(name).replace(/"/g, "")}", ${fallback}` : fallback);
    // The app's settings() names them ui_font_family and font_family.
    const ui = s.ui_font_family ?? s.ui_font, mono = s.font_family ?? s.font;
    if (ui) root.setProperty("--ui-font", fam(ui, "system-ui, -apple-system, sans-serif"));
    if (mono) root.setProperty("--mono-font", fam(mono, 'ui-monospace, "SF Mono", Menlo, monospace'));
  }

  // ---- the bars ----------------------------------------------------------------------

  /** The desktop's top bars into `box` (spaces-bar, terminals-bar-proc), mounted once. */
  placeTop(box) {
    if (box.dataset.desktopBars) return;
    box.replaceChildren();
    box.dataset.desktopBars = "1";
    for (const [name, h] of BARS) {
      const slot = el("div", "desk-bar");
      slot.style.height = `${h}px`;
      slot.dataset.mod = name;
      box.append(slot);
      this.mountInto(slot, name, {});
    }
  }

  /** Back to the page's own rows (the state went away, or a phone). */
  clearTop(box) {
    if (!box.dataset.desktopBars) return;
    for (const slot of box.querySelectorAll(".desk-bar")) this.unmountFrom(slot);
    delete box.dataset.desktopBars;
    box.replaceChildren();
  }

  /** The layout's pane header mod for the main area (nested-tabs) and its height, or null. */
  paneHeaderSpec() {
    const main = findBlock(this.api?.layout, (n) => n.id === "main" && n.content?.pane?.header?.content?.mod);
    const h = main?.content?.pane?.header;
    return h ? { mod: h.content.mod, height: h.height ?? 30 } : null;
  }

  /** Whether the page draws the desktop's pane header (iPad and wider, with the state). */
  paneHeaderOn(layout) { return this.active && layout !== "phone" && Boolean(this.paneHeaderSpec()); }

  /**
   * The pane header for `pane`, as the desktop layout gives each pane one (nested-tabs,
   * props { pane }): one copy, kept while the page shows the same pane, so a header
   * rebuilt around it doesn't start it again.
   */
  paneHeader(pane) {
    const spec = this.paneHeaderSpec();
    if (!pane || !spec) return null;
    if (this.head?.pane === pane && this.head.mod === spec.mod) return this.head.slot;
    if (this.head) this.unmountFrom(this.head.slot);
    const slot = el("div", "desk-bar desk-pane-head");
    slot.style.height = `${spec.height}px`;
    this.mountInto(slot, spec.mod, { pane });
    this.head = { pane, mod: spec.mod, slot };
    return slot;
  }

  /** dock-tabs for a dock ("dock-right", "dock-bottom"), with the layout's props. */
  dockStrip(dock) {
    const block = findBlock(this.api?.layout, (n) => n.type === "block" && n.content?.mod === "dock-tabs" && n.content?.props?.dock === dock);
    if (!block) return null;
    const slot = el("div", "desk-bar desk-dock-tabs");
    slot.style.height = `${DOCK_TABS_H}px`;
    this.mountInto(slot, "dock-tabs", block.content.props ?? { dock });
    return slot;
  }

  /** The children of a dock's stack in the layout: [{ id, mod }] (mod null: the panels). */
  dockChildren(dock) {
    const stack = findBlock(this.api?.layout, (n) => n.id === `${dock}-stack`);
    return (stack?.children ?? []).map((c) => ({ id: c.id, mod: c.type === "block" ? c.content?.mod ?? null : null }));
  }

  async mountInto(slot, name, props) {
    try {
      const Class = await loadMod(name);
      if (!slot.isConnected && !slot.parentNode) await null;
      const node = el("div", "desk-bar-mod");
      slot.replaceChildren(node);
      this.copies.set(slot, mount(Class, node, props, name));
    } catch (e) {
      slot.textContent = `${name} didn't load: ${e?.message ?? e}`;
    }
  }

  unmountFrom(slot) {
    const c = this.copies.get(slot);
    if (c) { unmount(c); this.copies.delete(slot); }
  }

  // ---- commands (D4) -----------------------------------------------------------------

  /** A mod's run(): true when the page answered it. */
  run(name, args = {}) {
    if (!this.api) return false;
    // A terminal's text size (nested-tabs' A− A+): this page's, kept per device.
    if (name === "pane.font") { this.view.zoom(args.reset ? 0 : Math.sign(Number(args.step) || 1)); return true; }
    const kind = commandKind(name, args);
    const v = this.view;
    if (kind === "view") return this.select(name, args);
    if (kind === "dock") return v.dockCommand(name, args);
    if (kind === "confirm") { if (name === "pane.close") this.closePane(args.pane); else this.closeTab(args.id); return true; }
    if (kind === "name") {
      const label = name === "tab.rename" ? "Rename tab" : name === "pane.rename" ? "Name this nested tab" : "Rename space";
      const to = prompt(label, "");
      if (to) this.desktop(name, { ...args, name: to });
      return true;
    }
    if (kind === "desktop") {
      if (name === "tab.new" && !args.mod && !args.argv) { v.newTab(v.spaceOfView() ?? v.model[0]); return true; }
      if (name === "space.new" && !args.folder) { v.newSpaceForm(document.body); return true; }
      if (name === "tab.new" || name === "space.new") return false; // the page's own openers (051)
      this.desktop(name, args);
      return true;
    }
    return false;
  }

  async desktop(name, args) {
    try { await call("app.do", { command: name, args }); await this.view.refresh(); } catch (e) { this.view.toast(`${name}: ${e.message}`); }
  }

  // A space, tab or pane shown in the page (the desktop stays where it is).
  select(name, args) {
    const v = this.view, model = v.model;
    const tabs = model.flatMap((sp) => sp.tabs.map((tab) => ({ sp, tab })));
    // What the page shows already stays as it is: a dialog closing gives the keyboard
    // back with pane.focus, and reopening the tab redrew the whole page (052).
    const shown = (e, mode) => {
      const c = v.current;
      if (!c || !e) return false;
      if (e.mod) return c.mode === "mod" && c.pane === e.pane;
      return c.t.address === e.address && (!mode || c.mode === mode);
    };
    const open = (e, mode) => { if (shown(e, mode)) { v.focusShown?.(); return; } if (mode) v.show(e, mode); else v.openEntry(e); };
    const openTab = (x) => { if (x) open(leadOf(x.tab)); return Boolean(x); };
    if (name === "tab.select") {
      if (args.id) return openTab(tabs.find((x) => x.tab.id === args.id));
      const sp = v.spaceOfView();
      return openTab(sp && typeof args.index === "number" ? { sp, tab: sp.tabs[args.index - 1] } : null);
    }
    if (name === "space.select") {
      const sp = args.id ? model.find((x) => x.id === args.id) : model[(args.index ?? 0) - 1];
      if (!sp) return false;
      const want = this.lastTab.get(sp.id) ?? windowState()?.spaces.find((x) => x.id === sp.id)?.tabs.find((t) => t.active)?.id;
      return openTab({ sp, tab: sp.tabs.find((t) => t.id === want) ?? sp.tabs[0] });
    }
    // A terminal shown in the pane for now (nested-tabs' strip): the page shows it.
    if (name === "terminal.show") {
      if (!args.terminal) return true;
      const e = tabs.flatMap(({ tab }) => tab.terminals).find((x) => x.address === args.terminal);
      if (e) open(e, "terminal");
      return Boolean(e);
    }
    if (name === "pane.focus" || name === "pane.show") {
      for (const { tab } of tabs) {
        const e = tab.terminals.find((x) => x.pane === args.pane || x.chatPane === args.pane);
        // A chat and its agent are one entry (051): its chat pane shows the chat, its
        // own pane the agent's terminal.
        if (e) { if (e.chatPane === args.pane) open(e, "chat"); else if (e.chatPane && e.address) open(e, "terminal"); else open(e); return true; }
      }
      return false;
    }
    if (/^(space|tab)\.(next|prev)$/.test(name)) {
      const step = name.endsWith("next") ? 1 : -1;
      const sp = v.spaceOfView();
      if (name.startsWith("space")) {
        const i = model.indexOf(sp);
        const to = model[(i + step + model.length) % model.length];
        return to ? this.select("space.select", { id: to.id }) : false;
      }
      if (!sp) return false;
      const cur = v.current && whereIs(model, v.current.t.address)?.tab;
      const i = sp.tabs.indexOf(cur);
      return openTab({ sp, tab: sp.tabs[(i + step + sp.tabs.length) % sp.tabs.length] });
    }
    return false;
  }

  // A tab's ×: asked here, as the desktop asks, then closed on the desktop (D2).
  async closeTab(id) {
    const tab = this.view.model.flatMap((sp) => sp.tabs).find((t) => t.id === id)
      ?? windowState()?.spaces.flatMap((s) => s.tabs).find((t) => t.id === id);
    const n = tab?.terminals?.filter((x) => x.address).length ?? 0;
    const what = n > 1 ? `its ${n} terminals end` : n === 1 ? "its terminal ends" : "it closes on the desktop too";
    if (!confirm(`Close tab "${tab?.name ?? id}"? ${what[0].toUpperCase()}${what.slice(1)}.`)) return;
    const showing = this.view.current && whereIs(this.view.model, this.view.current.t.address)?.tab.id === id;
    await this.desktop("tab.close", { id, confirmed: true });
    if (showing) this.view.openAfterClose();
  }

  // A nested tab's ×: asked here, then closed on the desktop; the page shows the tab's
  // next member, or the tab's lead.
  async closePane(pane) {
    const v = this.view;
    const id = pane ?? v.current?.pane ?? v.current?.t.pane;
    if (!id) return;
    const e = v.model.flatMap((sp) => sp.tabs).flatMap((t) => t.terminals).find((x) => x.pane === id || x.chatPane === id);
    if (!confirm(`Close "${e?.paneName || e?.title || "this nested tab"}"?${e?.address && e.pane === id ? " Its terminal ends." : ""}`)) return;
    const where = e && whereIs(v.model, e.address, e.pane);
    await this.desktop("pane.close", { pane: id });
    const tab = where && v.model.flatMap((sp) => sp.tabs).find((t) => t.id === where.tab.id);
    if (tab) v.openEntry(leadOf(tab)); else v.openAfterClose();
  }

  // ---- keys (R5) ---------------------------------------------------------------------

  // The desktop's bindings that name a mod's command (ctrl-tab: spaces-bar.switch) go
  // to that mod, as the desktop sends them, before the focused element sees the key.
  key(e) {
    if (!this.api || e.isComposing) return;
    // With Option held, Apple keyboards type a character (Option+Space is a no-break
    // space): the physical key names Tab and Space then.
    const physical = e.altKey && (e.code === "Tab" || e.code === "Space") ? e.code.toLowerCase() : null;
    const k = { key: physical ?? keyName(e), ctrl: e.ctrlKey, cmd: e.metaKey, alt: e.altKey, shift: e.shiftKey };
    let action = keyAction(this.api.keys, k), standIn = false;
    // Option+Tab, Option+Space: the Ctrl keys iPadOS keeps for itself (052).
    if (!action && ctrlStandIn(k)) { action = keyAction(this.api.keys, ctrlStandIn(k)); standIn = Boolean(action); }
    if (!action) return;
    const mods = new Set([...this.copies.values()].map((c) => c.name));
    const mc = modCommand(action, mods);
    if (mc) {
      if (sendCommand(mc.mod, mc.command)) {
        e.preventDefault();
        e.stopPropagation();
        // The switcher opened with Option: Option is its Ctrl until it's released.
        if (standIn) this.holdOptionAsCtrl();
      }
      return;
    }
    // An app command the page answers itself (tab.next, space.select ...).
    const [cmd, json] = action.split(/\s+(.*)/);
    let args = {};
    try { if (json) args = JSON.parse(json); } catch { /* a bare command */ }
    if (commandKind(cmd, args) === "view" && this.select(cmd, args)) { e.preventDefault(); e.stopPropagation(); }
  }

  holdOptionAsCtrl() {
    if (runtime.ctrlFromAlt) return;
    runtime.ctrlFromAlt = true;
    const up = (e) => {
      if (e.key !== "Alt") return;
      document.removeEventListener("keyup", up, true);
      setTimeout(() => { runtime.ctrlFromAlt = false; }, 0); // after the dialog has seen it
    };
    document.addEventListener("keyup", up, true);
  }

  // ---- buttons in the page's bar (052): the switcher and the finder by touch ------------

  /** Recent tabs and Find, in the page's top bar, while the page has the window's state. */
  placeButtons() {
    const bar = document.getElementById("bar");
    if (!bar) return;
    let box = document.getElementById("desk-nav");
    if (!this.active) { box?.remove(); return; }
    if (box) return;
    box = el("span", "desk-nav");
    box.id = "desk-nav";
    for (const [label, tip, command] of [["⇆", "Recent tabs (Option+Tab)", "switch"], ["⌕", "Find a tab (Option+Space)", "find"]]) {
      const b = el("button", "desk-nav-btn");
      b.textContent = label;
      b.title = tip;
      b.setAttribute("aria-label", tip);
      b.addEventListener("click", async () => { await this.commandCopy(); sendCommand("spaces-bar", command); });
      box.append(b);
    }
    bar.insertBefore(box, document.getElementById("more")); // before ⋯, or last without it
  }

  // spaces-bar takes the commands; on a phone, where its bar isn't drawn, a copy kept
  // out of sight does.
  async commandCopy() {
    if ([...this.copies.values()].some((c) => c.name === "spaces-bar")) return;
    let slot = document.getElementById("desk-hidden-bar");
    if (!slot) { slot = el("div", "desk-hidden"); slot.id = "desk-hidden-bar"; document.body.append(slot); }
    await this.mountInto(slot, "spaces-bar", {});
    await new Promise((r) => setTimeout(r, 50)); // its init starts waiting for commands
  }

  // ---- another window (spaces-bar's switcher and finder, 052 D4) -------------------------

  // A row from the other window: the page switches to that window's session and opens
  // the tab its steps select there.
  otherWindow(drive) {
    const norm = (p) => String(p ?? "").replace(/[\\/]+$/, "");
    const name = Object.entries(state.sessionHomes ?? {}).find(([, home]) => norm(home) === norm(drive.home))?.[0];
    if (!name) { this.view.toast("That window isn't one of this page's sessions."); return; }
    const tab = [...drive.steps].reverse().find(([c]) => c === "tab.select")?.[1]?.id ?? null;
    const space = drive.steps.find(([c]) => c === "space.select")?.[1]?.id ?? null;
    if (name === state.session) { if (tab) this.select("tab.select", { id: tab }); else if (space) this.select("space.select", { id: space }); return; }
    sessionStorage.setItem(PENDING_KEY, JSON.stringify({ space, tab }));
    sessionStorage.removeItem("herdr-web.open");
    chooseSession(name);
    location.reload();
  }

  // After switching session for another window's tab: open it once the state is here.
  openPending() {
    let p = null;
    try { p = JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? "null"); } catch { /* none */ }
    if (!p) return;
    sessionStorage.removeItem(PENDING_KEY);
    const go = () => (p.tab ? this.select("tab.select", { id: p.tab }) : p.space ? this.select("space.select", { id: p.space }) : true);
    if (!go()) this.view.refresh().then(go);
  }
}
