// Web terminals (spec 048 R3): the list of the core's terminals and the open one,
// drawn with the vendored xterm.js (D5). A terminal opens at its own size, with the
// font scaled to the width (D2); Fit resizes it to this screen. On a touch screen a
// key bar supplies esc, tab, ctrl and arrows (D4).

import { Terminal } from "/web/vendor/xterm/xterm.mjs";
import { FitAddon } from "/web/vendor/xterm/addon-fit.mjs";
import { call, on, state, toBase64, fromBase64, homeBase } from "/web/shim/bridge.js";
import { runtime, mount, unmount, redrawAll, withCurrent, schedule } from "/web/shim/runtime.js";
import { layoutFor } from "/web/shim/touch.js";
import { tabsModel, tabsFromApp, whereIs, leadOf, panesOf } from "/web/shim/tabs.js";
import { focusChanged, setRunHandler } from "/web/shim/herdr.js";
import { showPicture } from "/web/page/device-open.js";
import { keyboardInUse } from "/web/shim/gpui-base.js";
import { DesktopBars } from "/web/page/desktop-bars.js";
import { setLayout as setLayoutTree, settings, theme, setPageShared } from "/web/shim/herdr.js";

// The chat mod (spec 049): an agent terminal opens as a chat, from the installed copy.
const CHAT_MOD = "ushi-naruse";
const OPEN_KEY = "herdr-web.open"; // sessionStorage: { address, mode } of the open one

// The terminal's font size (Cmd+/−, 050), per device.
const TERM_FONT_KEY = "herdr-web.term-font";
const DEFAULT_FONT = 14, FONT_MIN = 8, FONT_MAX = 24;
// The desktop's terminal size (settings().font_size, 052 D5) until the person sets one here.
// A phone starts smaller: the desktop's size leaves a terminal of 40 columns there.
const PHONE_FONT = 11;
const phoneSized = () => matchMedia("(max-width: 759px)").matches;
const baseFont = () => Math.min(FONT_MAX, Math.max(FONT_MIN, Number(localStorage.getItem(TERM_FONT_KEY))
  || (phoneSized() ? PHONE_FONT : Number(settings()?.font_size) || DEFAULT_FONT)));
// The key bar's repeat, as a keyboard's: after a moment, then steadily.
const KEY_DELAY_MS = 400, KEY_REPEAT_MS = 60;
const LIST_REFRESH_MS = 5000;
const KEY_BATCH_MS = 6;
const touch = matchMedia("(pointer: coarse)").matches;
const REFIT_MS = 250;
// How a terminal opens (D2, revised after the iPad): "fit" takes this screen's size,
// "native" keeps the terminal's own and scales the font. Per device; touch screens
// start on fit.
const SIZE_KEY = "herdr-web.term-size";
const sizeMode = () => localStorage.getItem(SIZE_KEY) ?? (touch ? "fit" : "native");

// The dock's size, per device class (050 R5): a column's width, the bottom's height.
const DOCK_W_KEY = "herdr-web.dock-width", DOCK_H_KEY = "herdr-web.dock-height";
const DOCK_W = 340, DOCK_H = 0.38; // px; a share of the body's height
// A dock panel that sizes itself (hayami fits its readings); the others share the rest.
const NATURAL = new Set(["hayami"]);

// The terminal's fonts: a monospace face, then the Nerd Font symbols for the icons
// prompts draw (050), one cell wide.
const FALLBACK_FONTS = 'ui-monospace, "SF Mono", Menlo, "DejaVu Sans Mono", "Symbols Nerd Font Mono", monospace';
// The desktop's terminal font first (052 D5), used where this device has it.
// settings() says font_family (the app's); settings.json says font.
const monoFamily = () => settings()?.font_family ?? settings()?.font ?? null;
const termFonts = () => (monoFamily() ? `"${String(monoFamily()).replace(/"/g, "")}", ${FALLBACK_FONTS}` : FALLBACK_FONTS);
// Loaded before a terminal first measures its cells, so icons don't draw as boxes.
const iconsReady = document.fonts?.load('14px "Symbols Nerd Font Mono"', "\ue0b0").catch(() => {}) ?? Promise.resolve();

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

function xtermTheme(t) {
  const a = (i) => t[`ansi${i}`];
  return {
    background: t.background, foreground: t.foreground, cursor: t.foreground, cursorAccent: t.background,
    selectionBackground: t.selection,
    black: a(0), red: a(1), green: a(2), yellow: a(3), blue: a(4), magenta: a(5), cyan: a(6), white: a(7),
    brightBlack: a(8), brightRed: a(9), brightGreen: a(10), brightYellow: a(11), brightBlue: a(12), brightMagenta: a(13), brightCyan: a(14), brightWhite: a(15),
  };
}

export class TerminalsView {
  constructor(root, { agentsOnly = false } = {}) {
    this.root = root;
    this.agentsOnly = agentsOnly; // the Chats view (049): agents only
    // What was open before a reload (an update reloads the page): opened again.
    try { this.reopen = JSON.parse(sessionStorage.getItem(OPEN_KEY) ?? "null"); } catch { this.reopen = null; }
    this.open = null; // { id, address, term, fit, cols, rows, box }
    this.chat = null; // the mounted chat copy, when the open agent shows as a chat
    this.current = null; // the list entry shown, and how: { t, mode: "chat" | "terminal" }
    this.listTimer = null;
    root.classList.add("terms");
    window.herdrTerms = this; // a handle for looking into the page from devtools
    this.model = []; // spaces and tabs (050 D4)
    this.selSpace = null; // the space whose tabs the strip shows
    this.dockCopies = []; // the dock's mounted mods
    this.dockSpec = null; // the desktop's dock, from its layout (050 D2)
    this.listBox = el("div", "terms-list");
    this.pane = el("div", "terms-pane");
    this.tabsBar = el("div", "terms-tabs");
    this.dockBox = el("div", "terms-dock");
    this.handle = el("div", "terms-handle");
    this.body = el("div", "terms-body");
    this.body.append(this.dockBox, this.handle, this.pane);
    root.append(this.tabsBar, this.body, this.listBox);
    this.wireHandle();
    // Layout by device class (049 D3): phone, tablet (the list is a drawer) or wide.
    this.setLayout();
    this.pane.addEventListener("pointerdown", () => { if (this.root.classList.contains("drawer")) this.setDrawer(false); }, true);
    // The first paint comes on the event stream as soon as the core attaches, which
    // can be before term.open's answer names its id: hold it until then.
    this.early = new Map(); // id -> [bytes]
    this.offs = [
      on("term-data", (m) => {
        if (m.id === this.open?.id) this.open.term.write(fromBase64(m.base64));
        else if (this.open && !this.open.id) {
          if (!this.early.has(m.id)) this.early.set(m.id, []);
          this.early.get(m.id).push(fromBase64(m.base64));
        }
      }),
      on("term-resize", (m) => { if (m.id === this.open?.id) this.sized(m.cols, m.rows); }),
      on("term-closed", (m) => { if (m.id === this.open?.id) this.closedBy(m.reason); }),
      on("snapshot", () => { if (this.open) this.closedBy("the bridge reconnected"); }),
    ];
    // Rotation, the on-screen keyboard, a window resize: refit, or rescale.
    this.onResize = () => {
      this.setLayout();
      clearTimeout(this.refitTimer);
      this.refitTimer = setTimeout(() => (this.open?.mode === "fit" ? this.fitToScreen() : this.scale()), REFIT_MS);
      // Once more after it has settled: a second resize can land after the first refit.
      clearTimeout(this.refitLate);
      this.refitLate = setTimeout(() => (this.open?.mode === "fit" ? this.fitToScreen() : this.scale()), REFIT_MS * 4);
    };
    // From the boxes themselves, not window events: a window event comes before the new
    // layout settles, and the terminal sometimes didn't refill (050).
    this.resizer = new ResizeObserver(() => this.onResize());
    this.resizer.observe(this.root);
    this.resizer.observe(this.pane);
    // Leaving the page ends its terminal at once; otherwise the bridge only notices
    // when its event stream's ping fails through tailscale serve (about 45 s).
    this.onHide = () => {
      if (!this.open?.id) return;
      fetch("/api/call", {
        method: "POST", keepalive: true, credentials: "same-origin",
        headers: { "content-type": "application/json", "x-herdr-web": "1" },
        body: JSON.stringify({ client: state.client, op: "term.close", args: { id: this.open.id } }),
      }).catch(() => {});
    };
    addEventListener("pagehide", this.onHide);
    // Cmd+/− and Cmd+0 (Ctrl outside a terminal): the chat's text size, or the terminal's.
    this.onKey = (e) => {
      if (!(e.metaKey || (e.ctrlKey && !e.target?.closest?.(".xterm")))) return;
      const step = e.key === "=" || e.key === "+" ? 1 : e.key === "-" || e.key === "_" ? -1 : e.key === "0" ? 0 : null;
      if (step === null || !this.current) return;
      e.preventDefault();
      e.stopPropagation();
      this.zoom(step);
    };
    document.addEventListener("keydown", this.onKey, true);
    // What mods ask the desktop to open (051 D1): answered here, in the main area.
    setRunHandler((name, args) => this.onRun(name, args));
    // The desktop's own bars, once the window's state is here (052).
    this.bars = new DesktopBars(this);
    this.refresh();
    this.listTimer = setInterval(() => this.refresh(), LIST_REFRESH_MS);
  }

  destroy() {
    clearInterval(this.listTimer);
    this.resizer?.disconnect();
    clearTimeout(this.refitTimer);
    clearTimeout(this.refitLate);
    removeEventListener("pagehide", this.onHide);
    document.removeEventListener("keydown", this.onKey, true);
    setRunHandler(null);
    this.bars?.destroy();
    for (const off of this.offs) off();
    this.closeTerminal();
    if (this.chat) { unmount(this.chat); this.chat = null; }
    this.clearDock();
    runtime.focus = null;
    focusChanged();
    this.root.replaceChildren();
    this.root.classList.remove("terms", "showing", "drawer", "dock-open");
  }

  // ---- layout (049 D3) -------------------------------------------------------------

  setLayout() {
    const layout = layoutFor(this.root.clientWidth || innerWidth);
    if (this.root.dataset.layout === layout) return;
    this.root.dataset.layout = layout;
    for (const b of this.root.querySelectorAll(".terms-listbtn")) b.textContent = layout === "phone" ? "‹" : "☰";
    // On an iPad the tabs lead, and the list is a drawer (050 D1): open while nothing is.
    this.setDrawer(!this.current);
    this.root.classList.remove("dock-open");
    this.applyDockSize();
    this.buildDock();
    this.replaceHeader(); // the header differs per device; what's open stays open
    this.renderTabs();
  }

  setDrawer(open) { this.root.classList.toggle("drawer", open && this.root.dataset.layout !== "phone"); }

  replaceHeader() {
    const old = this.pane.querySelector(".terms-head");
    if (!old || !this.current) return;
    if (this.current.mode === "mod") return; // its header is the same on every device
    const head = this.header(this.current.t, this.current.mode);
    if (this.current.mode === "terminal") { head.append(this.sizeButton()); }
    old.replaceWith(head);
    this.showMode();
  }

  sizeButton() {
    const b = el("button", "terms-btn terms-size");
    b.addEventListener("click", () => this.setMode(this.open?.mode === "fit" ? "native" : "fit"));
    return b;
  }

  // Text size (050). A chat: its own setFont, as its A−/A+ (the chat applies its font
  // commands only in a pane of its own, which the page never gives it). A terminal: the
  // page's size for terminals, kept per device; a fitted terminal refits to it.
  zoom(step) {
    const c = this.chat;
    if (this.current?.mode === "chat" && c?.instance?.setFont) {
      withCurrent(c, () => c.instance.setFont(step));
      schedule(c);
      return;
    }
    const o = this.open;
    if (!o) return;
    // Cmd 0: back to the desktop's size (no size of this device's own).
    if (step === 0) localStorage.removeItem(TERM_FONT_KEY);
    const next = step === 0 ? baseFont() : Math.min(FONT_MAX, Math.max(FONT_MIN, baseFont() + step));
    if (step !== 0) localStorage.setItem(TERM_FONT_KEY, String(next));
    if (o.mode === "fit") this.fitToScreen();
    else { o.term.options.fontSize = next; this.scale(); }
  }

  // A tab's nested tabs and other panes, in the header (iPad) or as a dropdown (iPhone).
  paneStrip(tab, open) {
    const isOpen = (x) => (x.address && x.address === open.address) || (x.pane && x.pane === this.current?.pane);
    const label = (x) => x.paneName || (x.app ? (x.title || x.app) : x.title) || x.mod || x.address;
    if (this.root.dataset.layout === "phone") {
      const pick = el("select", "terms-tabpick terms-panepick");
      panesOf(tab).forEach((g, gi) => g.members.forEach((x, i) => pick.append(new Option(`${g.stack ? "↳ " : ""}${label(x)}`, `${gi}:${i}`))));
      const groups = panesOf(tab);
      groups.forEach((g, gi) => g.members.forEach((x, i) => { if (isOpen(x)) pick.value = `${gi}:${i}`; }));
      pick.addEventListener("change", () => { const [gi, i] = pick.value.split(":").map(Number); this.openEntry(groups[gi].members[i]); });
      return pick;
    }
    const strip = el("span", "terms-peers");
    for (const g of panesOf(tab)) {
      const box = el("span", g.stack ? "terms-nested" : "terms-single");
      for (const x of g.members) {
        const b = el("button", `terms-btn${isOpen(x) ? " on" : ""}`, label(x));
        b.title = x.address ?? x.mod;
        b.addEventListener("click", () => { if (!isOpen(x)) this.openEntry(x); });
        box.append(b);
      }
      if (g.stack && this.fromApp) {
        const shown = g.members.find((x) => x.stack?.shown) ?? g.members[0];
        const add = el("button", "terms-btn terms-plus", "+");
        add.title = "New nested tab";
        add.addEventListener("click", () => this.newNested(shown.pane));
        box.append(add);
      }
      strip.append(box);
    }
    return strip;
  }

  // A new nested tab in `pane`'s stack, as the desktop's nested-tab + (pane.stack).
  async newNested(pane) {
    const before = new Set(this.model.flatMap((x) => x.tabs).flatMap((x) => x.terminals).map((x) => x.address));
    try {
      await call("app.do", { command: "pane.stack", args: { pane } });
      await this.openNew(before, false);
    } catch (e) { this.toast(`Couldn't make the nested tab: ${e.message}`); }
  }

  // ---- "+" as the desktop's (051 D4) -------------------------------------------------
  // The desktop app does the work (space.new, tab.new through its command line, never
  // moving its own view); the page waits for the new terminal and opens it.

  // A + that makes a new tab in `sp` on a tap; a long press or right click opens the
  // menu the desktop's + has (New tab, an agent, a chat).
  plusButton(sp, cls = "terms-tab-btn terms-plus") {
    const b = el("button", cls, "+");
    b.title = "New tab (long press: an agent, a chat)";
    let pressed = false, timer = null;
    const menu = () => { pressed = true; this.newMenu(b, sp); };
    b.addEventListener("contextmenu", (e) => { e.preventDefault(); menu(); });
    b.addEventListener("touchstart", () => { pressed = false; timer = setTimeout(menu, 500); }, { passive: true });
    b.addEventListener("touchend", () => clearTimeout(timer));
    b.addEventListener("click", () => { if (pressed) { pressed = false; return; } this.newTab(sp); });
    return b;
  }

  // The desktop's ids for a space of the model: as its window names them.
  spaceIdOf(sp) {
    if (sp.id) return sp.id;
    const t = sp.tabs.flatMap((x) => x.terminals).find((x) => x.spaceId);
    return t ? (sp.machine ? `${sp.machine}/${t.spaceId}` : t.spaceId) : null;
  }

  // Where a new tab starts: the open terminal's folder when it's in that space, else
  // the space's first terminal's (the desktop's + starts where the shown tab works).
  folderOf(sp) {
    const here = this.current?.t && whereIs(this.model, this.current.t.address);
    if (here?.space.key === sp.key && this.current.t.cwd) return this.current.t.cwd;
    return sp.tabs[0]?.terminals[0]?.cwd || null;
  }

  async newTab(sp, { argv = null, chat = false } = {}) {
    const space = this.spaceIdOf(sp);
    const before = new Set(this.model.flatMap((x) => x.tabs).flatMap((x) => x.terminals).map((x) => x.address));
    try {
      await call("app.do", { command: "tab.new", args: { ...(space ? { space } : {}), ...(this.folderOf(sp) ? { folder: this.folderOf(sp) } : {}), ...(argv ? { argv } : {}) } });
      await this.openNew(before, chat);
    } catch (e) { this.toast(`Couldn't make the tab: ${e.message}`); }
  }

  // The terminal the desktop just made, once the core lists it.
  // For a chat, until the core knows it is an agent (a chat needs its agent); if it
  // never says so, the terminal.
  async openNew(before, chat) {
    let found = null;
    for (let i = 0; i < 25; i++) {
      await new Promise((r) => setTimeout(r, 600));
      await this.refresh();
      const t = this.model.flatMap((x) => x.tabs).flatMap((x) => x.terminals).find((x) => x.address && !before.has(x.address));
      if (t && (!chat || t.app)) { this.show(t, chat ? "chat" : "terminal"); return; }
      found = t ?? found;
    }
    if (found) this.show(found, "terminal");
    else this.toast("Made; it will show in the list shortly.");
  }

  toast(text) {
    const box = document.getElementById("toasts");
    if (!box) return;
    const t = el("div", "toast", text);
    box.append(t);
    setTimeout(() => t.remove(), 5000);
  }

  // A small menu at `anchor`: [label, action] rows.
  popup(anchor, rows) {
    document.querySelector(".terms-menu")?.remove();
    const m = el("div", "terms-menu");
    for (const row of rows) {
      if (!row) { m.append(el("div", "terms-menu-sep")); continue; }
      const [label, act] = row;
      const b = el("button", "terms-menu-item", label);
      b.addEventListener("click", () => { m.remove(); act(); });
      m.append(b);
    }
    const r = anchor.getBoundingClientRect();
    m.style.left = `${Math.max(8, Math.min(r.left, innerWidth - 240))}px`;
    m.style.top = `${Math.min(r.bottom + 4, innerHeight - 40)}px`;
    document.body.append(m);
    const away = (e) => { if (!m.contains(e.target)) { m.remove(); document.removeEventListener("pointerdown", away, true); } };
    setTimeout(() => document.addEventListener("pointerdown", away, true), 0);
    return m;
  }

  // The desktop's + menu: New tab, an agent in a new tab, a chat (an agent, opened as
  // its chat); and on a phone, where the spaces row isn't, New space.
  async newMenu(anchor, sp) {
    const m = this.popup(anchor, [["New tab", () => this.newTab(sp)], null, ["Looking for agents…", () => {}]]);
    let agents = [];
    try { agents = await call("app.agents", { on: sp.machine ?? null }); } catch { /* none listed */ }
    if (!m.isConnected) return;
    const rows = [["New tab", () => this.newTab(sp)]];
    if (agents.length) rows.push(null);
    for (const a of agents) rows.push([`${a.key}`, () => this.newTab(sp, { argv: a.run })]);
    for (const a of agents) rows.push([`Chat with ${a.key}`, () => this.newTab(sp, { argv: a.run, chat: true })]);
    if (this.root.dataset.layout === "phone") rows.push(null, ["New space…", () => this.newSpaceForm(anchor)]);
    m.remove();
    this.popup(anchor, rows);
  }

  // New space: its machine, folder and name, asked here (the desktop would ask in its
  // own dialogs, on its own screen), then space.new.
  newSpaceForm(anchor) {
    document.querySelector(".terms-menu")?.remove();
    const f = el("div", "terms-menu terms-form");
    const machine = el("select", "terms-input");
    machine.append(new Option(`${state.hostname} (this machine)`, ""), ...state.machines.map((x) => new Option(x.name, x.name)));
    machine.value = runtime.focus?.machine ?? "";
    const folder = el("input", "terms-input");
    folder.placeholder = "Folder (default: the machine's home)";
    folder.value = runtime.focus?.cwd && (runtime.focus.machine ?? "") === machine.value ? runtime.focus.cwd : "";
    machine.addEventListener("change", () => { folder.value = ""; });
    const name = el("input", "terms-input");
    name.placeholder = "Name (default: after its folder)";
    const go = el("button", "terms-btn on", "Create space");
    go.addEventListener("click", async () => {
      f.remove();
      const before = new Set(this.model.flatMap((x) => x.tabs).flatMap((x) => x.terminals).map((x) => x.address));
      try {
        await call("app.do", { command: "space.new", args: { machine: machine.value, ...(folder.value.trim() ? { folder: folder.value.trim() } : {}), ...(name.value.trim() ? { name: name.value.trim() } : {}) } });
        await this.openNew(before, false);
      } catch (e) { this.toast(`Couldn't make the space: ${e.message}`); }
    });
    f.append(el("div", "terms-form-title", "New space"), machine, folder, name, go);
    const r = anchor.getBoundingClientRect();
    f.style.left = `${Math.max(8, Math.min(r.left, innerWidth - 300))}px`;
    f.style.top = `${Math.min(r.bottom + 4, innerHeight - 220)}px`;
    document.body.append(f);
    const away = (e) => { if (!f.contains(e.target)) { f.remove(); document.removeEventListener("pointerdown", away, true); } };
    setTimeout(() => document.addEventListener("pointerdown", away, true), 0);
  }

  // ---- the dock (050 D1, D2) ---------------------------------------------------------

  clearDock() {
    for (const c of this.dockCopies) unmount(c);
    this.dockCopies = [];
    this.dockBox.replaceChildren();
  }

  // The desktop's dock: a column on the right on a wide screen, and on a phone (shown on its own),
  // along the bottom on a tablet. Each panel is the installed mod, given the dock it
  // sits in as the desktop gives it (props.dock).
  async buildDock() {
    const layout = this.root.dataset.layout;
    const gen = (this.dockGen = (this.dockGen ?? 0) + 1);
    try { this.dockSpec ??= await call("dock"); } catch { this.dockSpec = { column: { rows: [["nav"], ["git"], ["hayami"]], tabs: [] }, bottom: { rows: [["nav", "git"], ["hayami"]], tabs: [] } }; }
    if (gen !== this.dockGen) return;
    this.clearDock();
    const bottom = layout === "tablet";
    const spec = bottom ? this.dockSpec.bottom : this.dockSpec.column;
    const props = { dock: bottom ? "dock-bottom" : "dock-right" };
    if (layout === "phone") {
      const bar = el("div", "terms-dock-bar");
      const close = el("button", "terms-btn", "Done");
      close.addEventListener("click", () => this.root.classList.remove("dock-open"));
      bar.append(el("span", "terms-title", "Dock"), close);
      this.dockBox.append(bar);
    }
    const panels = el("div", `terms-dock-panels ${bottom ? "bottom" : "column"}`);
    const views = [["Panels", panels]];
    spec.rows.forEach((row, ri) => {
      const r = el("div", "terms-dock-row");
      if (row.some((m) => NATURAL.has(m)) && row.length === 1) r.classList.add("natural");
      row.forEach((m, ci) => {
        const cell = el("div", `terms-dock-cell${NATURAL.has(m) ? " natural" : ""}`);
        cell.dataset.mod = m;
        if (ci > 0) r.append(this.splitter(r, "x", `${layout}.r${ri}`));
        r.append(cell);
        this.mountDockMod(m, cell, props);
      });
      if (ri > 0) panels.append(this.splitter(panels, "y", `${layout}.rows`));
      panels.append(r);
    });
    this.restoreSplits(panels, layout, spec.rows.length);
    for (const m of spec.tabs) {
      const cell = el("div", "terms-dock-cell terms-dock-tab");
      views.push([m, cell, () => this.mountDockMod(m, cell, props)]);
    }
    // The desktop's dock-tabs for the strip when the page has the window's state (052):
    // its tabs are the dock's stack's children, the panels or a mod each.
    const deskStrip = this.bars?.active ? this.bars.dockStrip(props.dock) : null;
    if (deskStrip) {
      const kids = this.bars.dockChildren(props.dock);
      this.dockShow = (childId) => {
        const kid = kids.find((k) => k.id === childId) ?? kids[0];
        const i = kid?.mod ? Math.max(0, views.findIndex(([name]) => name === kid.mod)) : 0;
        views.forEach(([, node, lazy], j) => {
          node.hidden = i !== j;
          if (i === j && lazy && !node.dataset.mounted) { node.dataset.mounted = "1"; lazy(); }
        });
        this.dockShown = kid?.id ?? null;
        this.dockLayout();
      };
      this.dockBox.append(deskStrip, ...views.map(([, node]) => node));
      this.dockShow(this.dockShown);
      return;
    }
    if (views.length > 1) {
      const strip = el("div", "terms-dock-strip");
      const show = (i) => {
        views.forEach(([, node, lazy], j) => {
          node.hidden = i !== j;
          if (i === j && lazy && !node.dataset.mounted) { node.dataset.mounted = "1"; lazy(); }
        });
        strip.querySelectorAll("button").forEach((b, j) => b.classList.toggle("on", i === j));
      };
      views.forEach(([name], i) => {
        const b = el("button", "terms-dock-tabbtn", name);
        b.addEventListener("click", () => show(i));
        strip.append(b);
      });
      this.dockBox.append(strip, ...views.map(([, node]) => node));
      show(0);
    } else this.dockBox.append(panels);
  }

  // The dock commands the desktop's dock-tabs and terminals-bar-proc send (052 D4).
  dockCommand(name, args) {
    const dock = this.root.dataset.layout === "tablet" ? "dock-bottom" : "dock-right";
    if (name === "layout.select" && args.child) { this.dockShow?.(args.child); return true; }
    if (name === "layout.hide" || name === "layout.show" || name === "layout.toggle") {
      if (args.id && !/^dock-(right|bottom)$/.test(args.id)) return false;
      if (args.id && args.id !== dock) return true; // the other dock: not drawn in the page
      const hide = name === "layout.hide" ? true : name === "layout.show" ? false : !this.root.classList.contains("dock-hidden");
      this.root.classList.toggle("dock-hidden", hide);
      this.dockLayout();
      return true;
    }
    return false;
  }

  // layout() as dock-tabs reads it: the window's, with the page's dock (its shown tab,
  // hidden or not) in place.
  dockLayout() {
    const tree = this.bars?.api?.layout;
    if (!tree) return;
    const copy = JSON.parse(JSON.stringify(tree));
    const dock = this.root.dataset.layout === "tablet" ? "dock-bottom" : "dock-right";
    const walk = (n) => {
      if (!n || typeof n !== "object") return;
      if (n.id === `${dock}-stack` && this.dockShown) n.active = this.dockShown;
      if (n.id === dock) n.hidden = this.root.classList.contains("dock-hidden");
      for (const c of n.children ?? []) walk(c);
    };
    walk(copy);
    setLayoutTree(copy);
  }

  // The window's state came or went (052): the bars and the dock's strip follow.
  barsChanged() {
    this.renderTabs();
    this.buildDock();
    this.replaceHeader();
  }

  // While the program takes the mouse (OpenCode, a TUI's prompts), a tap is a click
  // for it: the terminal's input is marked inputmode "none", so iOS keeps its keyboard
  // down (operator, iPhone: tapping a prompt's answer brought it up). ⌨ asks for it.
  syncKeyboard(o) {
    const ta = o.box.querySelector(".xterm-helper-textarea");
    if (!ta) return;
    const mouse = o.term.modes.mouseTrackingMode !== "none";
    const want = mouse && !o.wantKeyboard ? "none" : "text";
    if (ta.getAttribute("inputmode") !== want) ta.setAttribute("inputmode", want);
    if (!mouse) o.wantKeyboard = false; // back in a shell: a tap brings it up again
  }

  // A finger drag scrolls the terminal (operator, iPhone: there was no way to): its own
  // history in a shell; in a full-screen program, the wheel when it takes the mouse,
  // else ↑ and ↓. A tap without a drag still brings the keyboard up.
  touchScroll(box) {
    let y = null, acc = 0, y0 = null, dragged = false;
    box.addEventListener("touchstart", (e) => { y = y0 = e.touches.length === 1 ? e.touches[0].clientY : null; acc = 0; dragged = false; }, { passive: true, capture: true });
    box.addEventListener("touchmove", (e) => {
      const o = this.open;
      if (y === null || !o) return;
      const now = e.touches[0].clientY;
      acc += y - now;
      y = now;
      const row = box.querySelector(".xterm-rows > div")?.offsetHeight || 16;
      if (Math.abs(now - y0) > 8) dragged = true;
      const n = Math.trunc(acc / row);
      if (!n) return;
      acc -= n * row;
      e.preventDefault();
      this.scrollTerm(o, n);
    }, { passive: false, capture: true });
    box.addEventListener("touchend", (e) => {
      if (!dragged && y0 !== null && this.open) this.tapAt(this.open, e.changedTouches[0]?.clientY ?? y0);
      y = null;
    }, { passive: true, capture: true });
  }

  // A tap in a program that takes the mouse: on the cursor's row (give or take one),
  // where a program's input box puts it, the keyboard comes up, as for a text field;
  // elsewhere it's a click only, and the keyboard goes away (operator, OpenCode: its
  // input needs the keyboard, its answers don't).
  tapAt(o, clientY) {
    const t = o.term;
    if (t.modes.mouseTrackingMode === "none") return;
    const screen = o.box.querySelector(".xterm-screen")?.getBoundingClientRect();
    if (!screen || !t.rows) return;
    const row = Math.floor(((clientY - screen.top) / screen.height) * t.rows);
    const onCursor = Math.abs(row - t.buffer.active.cursorY) <= 1;
    if (onCursor === Boolean(o.wantKeyboard)) return;
    o.wantKeyboard = onCursor;
    this.syncKeyboard(o);
    const ta = o.box.querySelector(".xterm-helper-textarea");
    // Focused again from here: xterm may have focused it in this tap while it said "none",
    // and iOS brings its keyboard up only on a new focus.
    if (onCursor) { ta?.blur(); t.focus(); } else ta?.blur();
  }

  // n rows: positive toward the newest (a finger moving up), as on a phone.
  scrollTerm(o, n) {
    const t = o.term;
    if (t.buffer.active.type !== "alternate") { t.scrollLines(n); return; }
    const times = Math.min(Math.abs(n), 10);
    let seq = "";
    if (t.modes.mouseTrackingMode !== "none") {
      const col = Math.max(1, Math.floor(t.cols / 2)), r = Math.max(1, Math.floor(t.rows / 2));
      for (let i = 0; i < times; i++) seq += `\x1b[<${n < 0 ? 64 : 65};${col};${r}M`;
    } else {
      const k = n < 0 ? "A" : "B";
      for (let i = 0; i < times; i++) seq += t.modes.applicationCursorKeysMode ? `\x1bO${k}` : `\x1b[${k}`;
    }
    if (o.id) { o.queue += seq; this.type(""); }
  }

  // The keyboard back to what's shown (a dialog closed over it): the terminal, or the
  // chat's message box.
  focusShown() {
    if (touch && !keyboardInUse()) return; // a tap closed it: no on-screen keyboard
    if (this.open?.term) { this.open.term.focus(); return; }
    this.pane.querySelector(".terms-chat textarea, .terms-chat-root textarea")?.focus({ preventScroll: true });
  }

  // The space the page shows (for + and the bars' next/prev).
  spaceOfView() {
    const here = this.current && whereIs(this.model, this.current.t.address, this.current.t.pane ?? this.current.pane);
    return here?.space ?? this.model.find((x) => x.key === this.selSpace) ?? null;
  }

  // After the shown tab closed: its space's next tab, else the list.
  async openAfterClose() {
    const sp = this.spaceOfView();
    await this.refresh();
    const still = sp && this.model.find((x) => x.id === sp.id);
    const tab = still?.tabs[0];
    if (tab) this.openEntry(leadOf(tab));
    else { this.closeAll(); this.current = null; this.root.classList.remove("showing"); this.setDrawer(true); }
  }

  async mountDockMod(name, cell, props) {
    // After the rest of the dock is built: buildDock attaches the panels once it has
    // laid them all out, and a mod already loaded would otherwise mount before that.
    await null;
    try {
      let Class = runtime.classes.get(name);
      if (!Class) {
        Class = (await import(`${homeBase()}/mods/${encodeURIComponent(name)}/main.js`)).default;
        runtime.classes.set(name, Class);
      }
      if (!cell.isConnected) return;
      const node = el("div", "terms-dock-mod");
      cell.replaceChildren(node);
      this.dockCopies.push(mount(Class, node, props, name));
    } catch (e) {
      cell.replaceChildren(el("div", "terms-note", `${name} didn't load: ${e?.message ?? e}`));
    }
  }

  // A divider between two of the dock's panels (rows, or cells side by side): dragging
  // shares the space between its two neighbours. The shares are kept per device class
  // and layout (050 R5; the operator found the panels couldn't be resized).
  splitter(container, axis, key) {
    const s = el("div", `terms-split ${axis}`);
    s.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      try { s.setPointerCapture(e.pointerId); } catch { /* the document listeners below still follow it */ }
      const items = [...container.children].filter((c) => !c.classList.contains("terms-split"));
      const i = items.indexOf(s.nextElementSibling);
      const a = items[i - 1], b = items[i];
      if (!a || !b) return;
      const dim = axis === "y" ? "height" : "width";
      const sizes = items.map((c) => c.getBoundingClientRect()[dim]);
      // From now on each item's share is its size: dragging moves size between a and b.
      items.forEach((c, k) => { c.style.flex = `${sizes[k]} 1 0`; });
      const start = axis === "y" ? e.clientY : e.clientX;
      const [sa, sb] = [sizes[i - 1], sizes[i]];
      const MIN = 60;
      const move = (ev) => {
        const d = Math.max(MIN - sa, Math.min(sb - MIN, (axis === "y" ? ev.clientY : ev.clientX) - start));
        a.style.flex = `${sa + d} 1 0`;
        b.style.flex = `${sb - d} 1 0`;
      };
      const up = () => {
        document.removeEventListener("pointermove", move);
        document.removeEventListener("pointerup", up);
        document.removeEventListener("pointercancel", up);
        const shares = items.map((c) => parseFloat(c.style.flex) || 1);
        localStorage.setItem(`herdr-web.dock-split.${key}`, JSON.stringify(shares));
      };
      document.addEventListener("pointermove", move);
      document.addEventListener("pointerup", up);
      document.addEventListener("pointercancel", up);
    });
    return s;
  }

  // The shares a person dragged the dock's panels to, put back when it's built again.
  restoreSplits(panels, layout, rowCount) {
    const apply = (container, key) => {
      let shares;
      try { shares = JSON.parse(localStorage.getItem(`herdr-web.dock-split.${key}`) ?? "null"); } catch { shares = null; }
      const items = [...container.children].filter((c) => !c.classList.contains("terms-split"));
      if (Array.isArray(shares) && shares.length === items.length) items.forEach((c, k) => { c.style.flex = `${shares[k]} 1 0`; });
    };
    apply(panels, `${layout}.rows`);
    [...panels.querySelectorAll(":scope > .terms-dock-row")].forEach((r, ri) => { if (ri < rowCount) apply(r, `${layout}.r${ri}`); });
  }

  applyDockSize() {
    const layout = this.root.dataset.layout;
    this.dockBox.style.width = layout === "wide" ? `${Number(localStorage.getItem(DOCK_W_KEY)) || DOCK_W}px` : "";
    const h = Number(localStorage.getItem(DOCK_H_KEY));
    this.dockBox.style.height = layout === "tablet" ? (h ? `${h}px` : `${Math.round(DOCK_H * 100)}%`) : "";
  }

  // Dragging the edge between the dock and the main area resizes the dock.
  wireHandle() {
    this.handle.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      try { this.handle.setPointerCapture(e.pointerId); } catch { /* the document listeners below still follow it */ }
      const layout = this.root.dataset.layout;
      const box = this.body.getBoundingClientRect();
      const move = (ev) => {
        if (layout === "wide") {
          const w = Math.round(Math.min(Math.max(box.right - ev.clientX, 220), box.width * 0.6)); // the dock is on the right
          this.dockBox.style.width = `${w}px`;
          localStorage.setItem(DOCK_W_KEY, String(w));
        } else if (layout === "tablet") {
          const h = Math.round(Math.min(Math.max(box.bottom - ev.clientY, 140), box.height * 0.75));
          this.dockBox.style.height = `${h}px`;
          localStorage.setItem(DOCK_H_KEY, String(h));
        }
      };
      const up = () => {
        document.removeEventListener("pointermove", move);
        document.removeEventListener("pointerup", up);
        document.removeEventListener("pointercancel", up);
      };
      document.addEventListener("pointermove", move);
      document.addEventListener("pointerup", up);
      document.addEventListener("pointercancel", up);
    });
  }

  // ---- tabs (050 D4) -----------------------------------------------------------------

  // On an iPad: the spaces in a row, the chosen space's tabs under it. A tab opens to
  // its agent (as a chat) or its first terminal.
  renderTabs() {
    const bar = this.tabsBar;
    // No nested-tabs header drawn here: no chat folds its header into one (052).
    const folded = this.bars?.paneHeaderOn(this.root.dataset.layout) ? undefined : [];
    if (JSON.stringify(folded) !== JSON.stringify(this.foldedOverride)) { this.foldedOverride = folded; setPageShared("nested-tabs.folded", folded); }
    // The desktop's spaces-bar and terminals-bar-proc when the page has the window's
    // state, on an iPad or wider (052 D1); a phone keeps its dropdowns.
    if (this.bars?.active && this.root.dataset.layout !== "phone") { this.bars.placeTop(bar); return; }
    this.bars?.clearTop(bar);
    if (this.root.dataset.layout === "phone" || !this.model.length) { bar.replaceChildren(); return; }
    const here = this.current ? whereIs(this.model, this.current.t.address, this.current.pane) : null;
    const space = this.model.find((x) => x.key === this.selSpace) ?? here?.space ?? this.model[0];
    const spacesRow = el("div", "terms-spaces");
    for (const sp of this.model) {
      const b = el("button", `terms-space-btn${sp === space ? " on" : ""}`);
      b.append(el("span", "", sp.name));
      if (sp.machine) b.append(el("span", "terms-space-machine", sp.machine));
      if (sp.tabs.some((t) => t.terminals.some((x) => x.status === "blocked"))) b.classList.add("blocked");
      b.addEventListener("click", () => { this.selSpace = sp.key; this.renderTabs(); });
      spacesRow.append(b);
    }
    const addSpace = el("button", "terms-space-btn terms-plus", "+");
    addSpace.title = "New space";
    addSpace.addEventListener("click", () => this.newSpaceForm(addSpace));
    spacesRow.append(addSpace);
    const tabsRow = el("div", "terms-tabrow");
    for (const tab of space.tabs) {
      const b = el("button", `terms-tab-btn${here?.tab.key === tab.key ? " on" : ""}`);
      const lead = leadOf(tab);
      b.append(el("span", `terms-dot s-${lead.status ?? "none"}`), el("span", "", tab.name));
      b.addEventListener("click", () => this.openEntry(lead));
      tabsRow.append(b);
    }
    tabsRow.append(this.plusButton(space));
    const scroll = [spacesRow.scrollLeft, tabsRow.scrollLeft];
    bar.replaceChildren(spacesRow, tabsRow);
    [spacesRow.scrollLeft, tabsRow.scrollLeft] = scroll;
  }

  // The header every open terminal has: the list button (‹ on a phone, ☰ on a tablet),
  // its name, and Chat | Terminal for an agent.
  header(t, mode) {
    const head = el("div", "terms-head");
    const layout = this.root.dataset.layout;
    const list = this.listButton();
    // The desktop's pane header (nested-tabs: the nested tabs, a chat's controls folded
    // in) when the page has the window's state, on an iPad or wider (052); the page's
    // list button stays before it.
    const deskHead = this.bars?.paneHeaderOn(layout) ? this.bars.paneHeader(mode === "chat" && t.chatPane ? t.chatPane : t.pane) : null;
    if (deskHead) {
      head.classList.add("desk");
      head.append(list, deskHead);
      return head;
    }
    const title = el("span", "terms-title", t.title || t.tab || t.address);
    head.append(list);
    const where = whereIs(this.model, t.address);
    if (layout === "phone" && this.model.length) {
      // The phone's tabs (050 D1): one compact dropdown of space / tab.
      const pick = el("select", "terms-tabpick");
      for (const sp of this.model) {
        const g = document.createElement("optgroup");
        g.label = sp.machine ? `${sp.name} · ${sp.machine}` : sp.name;
        for (const tab of sp.tabs) g.append(new Option(tab.name, tab.key));
        pick.append(g);
      }
      if (where) pick.value = where.tab.key;
      pick.addEventListener("change", () => {
        const tab = this.model.flatMap((sp) => sp.tabs).find((x) => x.key === pick.value);
        if (tab) this.openEntry(leadOf(tab));
      });
      head.append(pick);
    } else head.append(title);
    // The tab's panes as the window holds them: each nested-tab stack as a strip of its
    // members, with a + for another (pane.stack); single panes as buttons.
    if (where && (where.tab.terminals.length > 1 || where.tab.terminals.some((x) => x.stack))) head.append(this.paneStrip(where.tab, t));
    if (t.app) {
      const sw = el("span", "terms-switch");
      for (const [m, label] of [["chat", "Chat"], ["terminal", "Terminal"]]) {
        const b = el("button", `terms-btn${m === mode ? " on" : ""}`, label);
        b.addEventListener("click", () => { if (m !== this.current?.mode) this.show(t, m); });
        sw.append(b);
      }
      head.append(sw);
    }
    if (layout === "phone" && where) head.append(this.plusButton(where.space, "terms-btn"));
    if (layout === "phone") {
      const dock = el("button", "terms-btn", "Dock");
      dock.addEventListener("click", () => this.root.classList.toggle("dock-open"));
      head.append(dock);
    }
    return head;
  }

  // ☰ (‹ on a phone): the list, as a drawer on an iPad, the first screen on a phone.
  listButton() {
    const layout = this.root.dataset.layout;
    const list = el("button", "terms-btn terms-listbtn", layout === "phone" ? "‹" : "☰");
    list.title = "Terminals";
    list.addEventListener("click", () => {
      if (this.root.dataset.layout === "phone") { this.closeAll(); this.current = null; sessionStorage.removeItem(OPEN_KEY); this.root.classList.remove("showing"); this.refresh(); }
      else this.setDrawer(!this.root.classList.contains("drawer"));
    });
    return list;
  }

  // A tab's entry: a mod pane opens the mod with its props; a terminal shows (as its chat
  // when it's an agent).
  openEntry(e) {
    if (e.mod) return this.openMod(e.mod, e.props ?? {}, e.paneName || e.title || e.mod, e.pane);
    return this.show(e);
  }

  // Shows a list entry: an agent as a chat unless asked otherwise (049 D2).
  show(t, mode = t.app ? "chat" : "terminal") {
    this.closeAll();
    this.back = null;
    this.current = { t, mode };
    sessionStorage.setItem(OPEN_KEY, JSON.stringify({ address: t.address, mode }));
    this.root.classList.add("showing");
    this.setDrawer(false);
    // Where the person is working (050 D3): what the dock's mods follow.
    if (runtime.focus?.address !== t.address || runtime.focus?.cwd !== t.cwd) {
      runtime.focus = t;
      focusChanged();
      redrawAll();
    }
    this.selSpace = null;
    this.renderTabs();
    this.bars?.viewChanged();
    for (const row of this.listBox.querySelectorAll(".terms-item")) row.classList.toggle("active", row.dataset.address === t.address);
    return mode === "chat" ? this.openChat(t) : this.openTerminal(t);
  }

  closeAll() {
    this.closeTerminal();
    if (this.chat) { unmount(this.chat); this.chat = null; }
    if (this.modCopy) { unmount(this.modCopy); this.modCopy = null; }
    this.pane.replaceChildren();
  }

  // ---- what mods open (051 D1) -----------------------------------------------------

  // tab.new and agent.focus, as the desktop would answer them; true when handled.
  onRun(name, args) {
    // The desktop's bars' commands (052 D4): what the page shows, or the desktop's.
    if (this.bars?.run(name, args)) return true;
    if (name === "tab.new" && (args.mod || Array.isArray(args.argv))) { this.tabNew(args); return true; }
    if (name === "agent.focus" && args.terminal) {
      const t = this.model.flatMap((sp) => sp.tabs).flatMap((tab) => tab.terminals).find((x) => x.address === args.terminal);
      if (t) this.show(t);
      return Boolean(t);
    }
    return false;
  }

  // tab.new from a mod: the desktop makes the tab (the operator's window gets the same
  // viewer or editor tab, without moving), and the page opens it. Without the desktop
  // app for this session, the page opens the mod itself, or starts the program.
  async tabNew(args) {
    const f = runtime.focus;
    const space = f?.spaceId ? (f.machine ? `${f.machine}/${f.spaceId}` : f.spaceId) : null;
    if (this.fromApp) {
      const before = new Set(this.model.flatMap((x) => x.tabs).flatMap((x) => x.terminals).map((x) => x.address));
      try {
        await call("app.do", { command: "tab.new", args: { ...args, ...(space ? { space } : {}) } });
        if (args.mod) this.openMod(args.mod, args.props ?? {}, args.name ?? args.mod);
        else await this.openNew(before, false);
        return;
      } catch { /* the desktop refused or isn't there: the page's own way */ }
    }
    if (args.mod) this.openMod(args.mod, args.props ?? {}, args.name ?? args.mod);
    else this.startProgram(args);
  }

  // A mod in the main area with the props it was given (the viewer, from git), until
  // Close brings back what was open.
  async openMod(mod, props, title, pane = null) {
    const back = this.current && this.current.mode !== "mod" ? this.current : this.back ?? null;
    this.closeAll();
    this.back = back;
    this.current = { t: { address: null, title, pane }, mode: "mod", mod, props, pane };
    this.renderTabs();
    this.bars?.viewChanged();
    this.root.classList.add("showing");
    this.setDrawer(false);
    const head = this.modHeader(title, pane);
    const body = el("div", "terms-chat");
    const node = el("div", "terms-chat-root");
    body.append(node);
    this.pane.replaceChildren(head, body);
    try {
      let Class = runtime.classes.get(mod);
      if (!Class) {
        Class = (await import(`${homeBase()}/mods/${encodeURIComponent(mod)}/main.js`)).default;
        runtime.classes.set(mod, Class);
      }
      if (this.current?.mod !== mod || this.current.props !== props) return;
      this.modCopy = mount(Class, node, props, mod);
    } catch (e) {
      node.replaceChildren(el("div", "terms-note", `${mod} didn't load: ${e?.message ?? e}`));
    }
  }

  modHeader(title, pane = null) {
    const head = el("div", "terms-head");
    // A mod tab of the window (a viewer) gets the desktop's pane header too (052).
    const deskHead = pane && this.bars?.paneHeaderOn(this.root.dataset.layout) ? this.bars.paneHeader(pane) : null;
    if (deskHead) {
      head.classList.add("desk");
      head.append(this.listButton(), deskHead);
      return head;
    }
    head.append(el("span", "terms-title", title));
    // A mod tab of the window (a viewer): its tab's other panes and nested tabs.
    const where = pane ? whereIs(this.model, null, pane) : null;
    if (where && where.tab.terminals.length > 1) head.append(this.paneStrip(where.tab, { address: null }));
    const close = el("button", "terms-btn", "Close");
    close.addEventListener("click", () => {
      const back = this.back;
      this.back = null;
      if (back) this.show(back.t, back.mode);
      else { this.closeAll(); this.current = null; this.root.classList.remove("showing"); this.setDrawer(true); }
    });
    head.append(close);
    return head;
  }

  // A program (an editor from git) as a terminal through the session's core, on the
  // machine of the space it was asked for (the open terminal's), shown here.
  async startProgram({ argv, folder, name }) {
    const f = runtime.focus;
    const title = name || argv[0];
    try {
      const r = await call("term.run", {
        argv, cwd: folder ?? null, on: f?.machine ?? null,
        labels: { where: `${f?.space ?? "web"} / ${title}` },
      });
      this.show({ address: r.address, title, tab: title, space: f?.space ?? "web", machine: f?.machine ?? null, cwd: r.cwd ?? folder ?? "", app: null }, "terminal");
    } catch (e) {
      this.pane.append(el("div", "terms-note", `Couldn't start ${argv[0]}: ${e?.message ?? e}`));
    }
  }

  // ---- the chat (049) ----------------------------------------------------------------

  async openChat(t) {
    const head = this.header(t, "chat");
    const body = el("div", "terms-chat");
    const status = el("div", "terms-note", "Opening the chat…");
    this.pane.replaceChildren(head, body);
    body.append(status);
    try {
      let Class = runtime.classes.get(CHAT_MOD);
      if (!Class) {
        Class = (await import(`${homeBase()}/mods/${CHAT_MOD}/main.js`)).default;
        runtime.classes.set(CHAT_MOD, Class);
      }
      if (this.current?.t !== t || this.current.mode !== "chat") return;
      const node = el("div", "terms-chat-root");
      body.replaceChildren(node);
      // A picture tapped in the chat opens here, full screen, to share or save (050).
      // The chat's own action opens it with the system's viewer on the bridge's
      // machine, which from a phone put it on the desktop's screen: the tap is taken
      // before the chat sees it.
      node.addEventListener("click", (e) => {
        const img = e.target?.closest?.("img");
        if (!img || !node.contains(img)) return;
        e.preventDefault();
        e.stopPropagation();
        showPicture(img.currentSrc || img.src);
      }, true);
      this.chat = mount(Class, node, { terminal: t.address }, CHAT_MOD);
    } catch (e) {
      console.error(e);
      status.textContent = `The chat didn't load: ${e?.message ?? e}`;
    }
  }

  // ---- the list -------------------------------------------------------------------

  async refresh() {
    let groups;
    try { groups = await call("term.list"); } catch (e) {
      this.listBox.replaceChildren(el("div", "terms-note", `Couldn't list terminals: ${e.message}`));
      return;
    }
    const scroll = this.listBox.scrollTop;
    const items = [];
    const all = [];
    for (const g of groups) {
      const spaces = g.spaces
        .map((s) => ({ ...s, terminals: this.agentsOnly ? s.terminals.filter((t) => t.app) : s.terminals }))
        .filter((s) => s.terminals.length);
      if (!spaces.length) continue;
      items.push(el("div", "terms-machine", g.machine ?? `${state.hostname} (this machine)`));
      for (const s of spaces) {
        items.push(el("div", "terms-space", s.name));
        for (const t of s.terminals) { items.push(this.item(t)); all.push(t); }
      }
    }
    if (!items.length) items.push(el("div", "terms-note", this.agentsOnly ? "No agents running." : "No live terminals."));
    this.listBox.replaceChildren(...items);
    this.listBox.scrollTop = scroll;
    // The desktop window's structure when its app runs for this session (ushineko spec
    // 012: nested-tab stacks, mod tabs, settled tabs left out); else the core's labels.
    let app = null;
    if (!this.appDown || Date.now() - this.appDown > 30_000) {
      try { app = await call("app.ls"); this.appDown = 0; } catch { this.appDown = Date.now(); }
    }
    this.fromApp = Boolean(app);
    this.model = app ? tabsFromApp(app, groups, { agentsOnly: this.agentsOnly }) : tabsModel(groups, { agentsOnly: this.agentsOnly });
    this.renderTabs();
    // The open one's folder may have moved (a cd, the agent's work): the dock follows.
    const now = this.current && all.find((x) => x.address === this.current.t.address);
    if (now && runtime.focus?.address === now.address && runtime.focus.cwd !== now.cwd) {
      runtime.focus = now;
      focusChanged();
      redrawAll();
    }
    // After a reload: the one that was open, if it's still there.
    if (this.reopen && !this.current) {
      const t = all.find((x) => x.address === this.reopen.address);
      const mode = this.reopen.mode;
      this.reopen = null;
      if (t) this.show(t, mode === "terminal" || !t.app ? "terminal" : "chat");
    }
  }

  item(t) {
    const row = el("button", "terms-item");
    if (this.open?.address === t.address) row.classList.add("active");
    const dot = el("span", `terms-dot s-${t.status ?? "none"}`);
    dot.title = t.status ?? "no status";
    const name = el("span", "terms-name", t.title || t.tab || t.address);
    const meta = el("span", "terms-meta", [t.app, t.chat ? "chat" : null, t.tab && t.title ? `tab ${t.tab}` : null, t.address].filter(Boolean).join(" · "));
    row.append(dot, el("span", "terms-text"));
    row.lastChild.append(name, meta);
    row.dataset.address = t.address;
    row.addEventListener("click", () => this.show(t));
    return row;
  }

  // ---- the open terminal --------------------------------------------------------------

  async openTerminal(t) {
    const head = this.header(t, "terminal");
    head.append(this.sizeButton());
    const box = el("div", "terms-box");
    const status = el("div", "terms-note", `Opening ${t.address}…`);
    this.pane.replaceChildren(head, box, status);
    if (touch) this.pane.append(this.keyBar());
    await iconsReady;
    // The desktop's terminal font (052), served by the bridge: loaded before xterm
    // measures its cells, regular and bold (a few seconds at most on a first visit).
    const fam = monoFamily();
    if (fam && document.fonts) {
      const f = `"${String(fam).replace(/"/g, "")}"`;
      await Promise.race([
        Promise.all([document.fonts.load(`${baseFont()}px ${f}`, "a\ue0b0"), document.fonts.load(`bold ${baseFont()}px ${f}`, "a")]).catch(() => {}),
        new Promise((r) => setTimeout(r, 4000)),
      ]);
    }
    if (this.current?.t !== t) return;

    const term = new Terminal({
      fontFamily: termFonts(),
      fontSize: baseFont(), scrollback: 5000, theme: xtermTheme(theme()),
      allowProposedApi: false, cursorBlink: false, macOptionIsMeta: true,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(box);
    if (touch) this.touchScroll(box);
    const o = { id: null, address: t.address, term, fit, box, status, cols: t.cols || 80, rows: t.rows || 24, ctrl: false, queue: "", timer: null, mode: sizeMode(), native: null };
    this.open = o;
    this.showMode();
    // A touch screen: whether a tap brings the keyboard up follows the program (it may
    // take the mouse, then a tap is a click). Checked as output is parsed.
    if (touch) { this.syncKeyboard(o); term.onWriteParsed(() => this.syncKeyboard(o)); }
    term.onData((d) => this.type(d));
    term.onBinary((d) => { if (o.id) call("term.keys", { id: o.id, base64: toBase64(Uint8Array.from(d, (c) => c.charCodeAt(0) & 255)) }).catch(() => {}); });
    try {
      // Fit: attach at this screen's size straight away (one resize, not two).
      const want = o.mode === "fit" ? o.fit.proposeDimensions() : null;
      const r = await call("term.open", { terminal: t.address, ...(want?.cols && want?.rows ? { cols: want.cols, rows: want.rows } : {}) });
      if (this.open !== o) { call("term.close", { id: r.id }).catch(() => {}); return; }
      o.id = r.id;
      status.remove();
      // The size the terminal had before this screen: what "Desktop size" and
      // leaving a fitted terminal put back.
      o.native = { cols: r.nativeCols ?? r.cols, rows: r.nativeRows ?? r.rows };
      this.sized(r.cols, r.rows, true);
      for (const bytes of this.early.get(r.id) ?? []) term.write(bytes);
      this.early.clear();
      if (!touch) term.focus();
    } catch (e) {
      status.textContent = `Couldn't open ${t.address}: ${e.message}`;
    }
  }

  // Keys go out in small batches, so a paste or a burst is one call.
  type(d) {
    const o = this.open;
    if (!o?.id) return;
    if (o.ctrl && d.length === 1) {
      const c = d.toUpperCase().charCodeAt(0);
      if (c >= 64 && c <= 95) d = String.fromCharCode(c - 64);
      this.setCtrl(false);
    }
    o.queue += d;
    if (o.timer) return;
    o.timer = setTimeout(() => {
      const text = o.queue;
      o.queue = "";
      o.timer = null;
      if (o.id && text) call("term.keys", { id: o.id, text }).catch((e) => console.error(e));
    }, KEY_BATCH_MS);
  }

  // The terminal's size: from opening it, or from the core when a viewer resized it.
  // In fit mode a size that isn't ours means another screen took the terminal (the
  // desktop, sat at again): follow it, scaled, rather than fight over it, until Fit
  // is pressed again.
  sized(cols, rows, opening = false) {
    const o = this.open;
    if (!o) return;
    if (!opening && o.mode === "fit" && (cols !== o.cols || rows !== o.rows)) {
      o.mode = "native";
      this.showMode();
    }
    o.cols = cols;
    o.rows = rows;
    o.term.resize(cols, rows);
    if (o.mode === "fit") o.term.options.fontSize = baseFont();
    else this.scale();
  }

  // Native size: the font shrinks until the whole terminal fits the pane, both ways.
  scale() {
    const o = this.open;
    if (!o) return;
    const screen = o.box.querySelector(".xterm-screen");
    if (!screen?.offsetWidth || !screen.offsetHeight) return;
    const now = o.term.options.fontSize;
    const byWidth = (now * (o.box.clientWidth - 4)) / screen.offsetWidth;
    const byHeight = (now * (o.box.clientHeight - 4)) / screen.offsetHeight;
    const size = Math.max(5, Math.min(baseFont(), Math.floor(Math.min(byWidth, byHeight) * 10) / 10));
    if (Math.abs(size - now) >= 0.1) {
      o.term.options.fontSize = size;
      requestAnimationFrame(() => this.scale()); // line height doesn't scale exactly
    }
  }

  // Fit: the terminal takes this screen's size, at the base font.
  fitToScreen() {
    const o = this.open;
    if (!o?.id) return;
    o.term.options.fontSize = baseFont();
    const d = o.fit.proposeDimensions();
    if (!d?.cols || !d?.rows || (d.cols === o.cols && d.rows === o.rows && o.term.cols === d.cols)) return;
    o.term.resize(d.cols, d.rows);
    o.cols = d.cols;
    o.rows = d.rows;
    call("term.resize", { id: o.id, cols: d.cols, rows: d.rows }).catch((e) => console.error(e));
  }

  // Switches between fit and native size, and remembers it for this device.
  async setMode(mode) {
    const o = this.open;
    if (!o?.id) return;
    localStorage.setItem(SIZE_KEY, mode);
    o.mode = mode;
    this.showMode();
    if (mode === "fit") { this.fitToScreen(); return; }
    // Native: put back the size it had before this screen fitted it.
    const n = o.native;
    if (n?.cols && n?.rows && (n.cols !== o.cols || n.rows !== o.rows)) {
      o.cols = n.cols;
      o.rows = n.rows;
      o.term.resize(n.cols, n.rows);
      call("term.resize", { id: o.id, cols: n.cols, rows: n.rows }).catch((e) => console.error(e));
    }
    this.scale();
  }

  showMode() {
    const b = this.pane.querySelector(".terms-size");
    if (!b || !this.open) return;
    const fit = this.open.mode === "fit";
    b.textContent = fit ? "Desktop size" : "Fit";
    b.title = fit ? "Show the terminal at its own size, the font scaled to fit" : "Resize the terminal to this screen (the desktop's view of it changes too)";
  }

  closedBy(reason) {
    const o = this.open;
    if (!o) return;
    o.id = null;
    const note = el("div", "terms-note", `Closed: ${reason}. `);
    const again = el("button", "terms-btn", "Reopen");
    again.addEventListener("click", () => this.show(this.current?.t ?? { address: o.address }, "terminal"));
    note.append(again);
    this.pane.append(note);
  }

  closeTerminal() {
    const o = this.open;
    if (!o) return;
    this.open = null;
    this.early.clear();
    clearTimeout(o.timer);
    // The bridge puts a fitted terminal back to its own size as it closes.
    if (o.id) call("term.close", { id: o.id }).catch(() => {});
    o.term.dispose();
  }

  // ---- the key bar (D4) ----------------------------------------------------------------

  setCtrl(on) {
    if (!this.open) return;
    this.open.ctrl = on;
    this.pane.querySelector(".k-ctrl")?.classList.toggle("armed", on);
  }

  keyBar() {
    const bar = el("div", "terms-keys");
    const app = () => this.open?.term.modes.applicationCursorKeysMode;
    const arrow = (c) => () => (app() ? `\x1bO${c}` : `\x1b[${c}`);
    // Held down, ⌫ and the arrows repeat, as a keyboard's keys do: iOS doesn't repeat its
    // own Backspace in the terminal's input, which is always empty (operator, iPhone).
    const keys = [
      ["esc", () => "\x1b"], ["tab", () => "\t"], ["⇧tab", () => "\x1b[Z"], ["ctrl", null, "k-ctrl"],
      ["⌫", () => "\x7f", "", true],
      ["↑", arrow("A"), "", true], ["↓", arrow("B"), "", true], ["←", arrow("D"), "", true], ["→", arrow("C"), "", true], ["^C", () => "\x03"],
    ];
    const send = (seq) => { const o = this.open; if (o?.id) { o.queue += seq(); this.type(""); } };
    // ⌨: the on-screen keyboard up or away. A program that takes the mouse gets taps as
    // clicks without it (syncKeyboard); this brings it up to type there.
    const kb = el("button", "terms-key k-kb", "⌨");
    kb.title = "Keyboard";
    kb.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      const o = this.open;
      if (!o) return;
      const ta = o.box.querySelector(".xterm-helper-textarea");
      const up = document.activeElement === ta && ta?.getAttribute("inputmode") !== "none";
      o.wantKeyboard = !up;
      this.syncKeyboard(o);
      if (o.wantKeyboard) o.term.focus(); else ta?.blur();
    });
    bar.append(kb);
    for (const [label, seq, cls, repeats] of keys) {
      const b = el("button", `terms-key ${cls ?? ""}`, label);
      let wait = null, every = null;
      const stop = () => { clearTimeout(wait); clearInterval(every); wait = every = null; };
      // pointerdown, not click, and no default: the keyboard stays up.
      b.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        if (!seq) { this.setCtrl(!this.open?.ctrl); return; }
        send(seq);
        if (repeats) { stop(); wait = setTimeout(() => { every = setInterval(() => send(seq), KEY_REPEAT_MS); }, KEY_DELAY_MS); }
      });
      for (const end of ["pointerup", "pointercancel", "pointerleave"]) b.addEventListener(end, stop);
      bar.append(b);
    }
    // Text size, kept per device (Cmd +/− with a keyboard).
    for (const [label, step] of [["A−", -1], ["A+", 1]]) {
      const b = el("button", "terms-key k-size", label);
      b.addEventListener("pointerdown", (e) => { e.preventDefault(); this.zoom(step); });
      bar.append(b);
    }
    return bar;
  }
}
