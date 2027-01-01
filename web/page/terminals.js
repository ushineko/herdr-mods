// Web terminals (spec 048 R3): the list of the core's terminals and the open one,
// drawn with the vendored xterm.js (D5). A terminal opens at its own size, with the
// font scaled to the width (D2); Fit resizes it to this screen. On a touch screen a
// key bar supplies esc, tab, ctrl and arrows (D4).

import { Terminal } from "/web/vendor/xterm/xterm.mjs";
import { FitAddon } from "/web/vendor/xterm/addon-fit.mjs";
import { call, on, state, toBase64, fromBase64, homeBase } from "/web/shim/bridge.js";
import { runtime, mount, unmount } from "/web/shim/runtime.js";
import { layoutFor } from "/web/shim/touch.js";

// The chat mod (spec 049): an agent terminal opens as a chat, from the installed copy.
const CHAT_MOD = "ushi-naruse";
const OPEN_KEY = "herdr-web.open"; // sessionStorage: { address, mode } of the open one

const BASE_FONT = 14;
const LIST_REFRESH_MS = 5000;
const KEY_BATCH_MS = 6;
const touch = matchMedia("(pointer: coarse)").matches;
const REFIT_MS = 250;
// How a terminal opens (D2, revised after the iPad): "fit" takes this screen's size,
// "native" keeps the terminal's own and scales the font. Per device; touch screens
// start on fit.
const SIZE_KEY = "herdr-web.term-size";
const sizeMode = () => localStorage.getItem(SIZE_KEY) ?? (touch ? "fit" : "native");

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
    this.listBox = el("div", "terms-list");
    this.pane = el("div", "terms-pane");
    root.append(this.listBox, this.pane);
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
    };
    window.visualViewport?.addEventListener("resize", this.onResize);
    addEventListener("resize", this.onResize);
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
    this.refresh();
    this.listTimer = setInterval(() => this.refresh(), LIST_REFRESH_MS);
  }

  destroy() {
    clearInterval(this.listTimer);
    removeEventListener("resize", this.onResize);
    window.visualViewport?.removeEventListener("resize", this.onResize);
    clearTimeout(this.refitTimer);
    removeEventListener("pagehide", this.onHide);
    for (const off of this.offs) off();
    this.closeTerminal();
    this.root.replaceChildren();
    this.root.classList.remove("terms", "showing", "drawer");
  }

  // ---- layout (049 D3) -------------------------------------------------------------

  setLayout() {
    const layout = layoutFor(this.root.clientWidth || innerWidth);
    if (this.root.dataset.layout === layout) return;
    this.root.dataset.layout = layout;
    for (const b of this.root.querySelectorAll(".terms-listbtn")) b.textContent = layout === "phone" ? "‹" : "☰";
    // A tablet with nothing open shows the list; once something opens, it's a drawer.
    if (layout === "tablet") this.setDrawer(!this.current);
    else this.setDrawer(false);
  }

  setDrawer(open) { this.root.classList.toggle("drawer", open && this.root.dataset.layout === "tablet"); }

  // The header every open terminal has: the list button (‹ on a phone, ☰ on a tablet),
  // its name, and Chat | Terminal for an agent.
  header(t, mode) {
    const head = el("div", "terms-head");
    const layout = this.root.dataset.layout;
    const list = el("button", "terms-btn terms-listbtn", layout === "phone" ? "‹" : "☰");
    list.title = "Terminals";
    list.addEventListener("click", () => {
      if (this.root.dataset.layout === "phone") { this.closeAll(); this.current = null; sessionStorage.removeItem(OPEN_KEY); this.root.classList.remove("showing"); this.refresh(); }
      else this.setDrawer(!this.root.classList.contains("drawer"));
    });
    const title = el("span", "terms-title", t.title || t.tab || t.address);
    head.append(list, title);
    if (t.app) {
      const sw = el("span", "terms-switch");
      for (const [m, label] of [["chat", "Chat"], ["terminal", "Terminal"]]) {
        const b = el("button", `terms-btn${m === mode ? " on" : ""}`, label);
        b.addEventListener("click", () => { if (m !== this.current?.mode) this.show(t, m); });
        sw.append(b);
      }
      head.append(sw);
    }
    return head;
  }

  // Shows a list entry: an agent as a chat unless asked otherwise (049 D2).
  show(t, mode = t.app ? "chat" : "terminal") {
    this.closeAll();
    this.current = { t, mode };
    sessionStorage.setItem(OPEN_KEY, JSON.stringify({ address: t.address, mode }));
    this.root.classList.add("showing");
    this.setDrawer(false);
    for (const row of this.listBox.querySelectorAll(".terms-item")) row.classList.toggle("active", row.dataset.address === t.address);
    return mode === "chat" ? this.openChat(t) : this.openTerminal(t);
  }

  closeAll() {
    this.closeTerminal();
    if (this.chat) { unmount(this.chat); this.chat = null; }
    this.pane.replaceChildren();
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
      this.chat = mount(Class, node, { terminal: t.address });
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
    const sizeBtn = el("button", "terms-btn terms-size");
    sizeBtn.addEventListener("click", () => this.setMode(this.open?.mode === "fit" ? "native" : "fit"));
    head.append(sizeBtn);
    const box = el("div", "terms-box");
    const status = el("div", "terms-note", `Opening ${t.address}…`);
    this.pane.replaceChildren(head, box, status);
    if (touch) this.pane.append(this.keyBar());

    const term = new Terminal({
      fontFamily: 'ui-monospace, "SF Mono", Menlo, "DejaVu Sans Mono", monospace',
      fontSize: BASE_FONT, scrollback: 5000, theme: xtermTheme(state.theme),
      allowProposedApi: false, cursorBlink: false, macOptionIsMeta: true,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(box);
    const o = { id: null, address: t.address, term, fit, box, status, cols: t.cols || 80, rows: t.rows || 24, ctrl: false, queue: "", timer: null, mode: sizeMode(), native: null };
    this.open = o;
    this.showMode();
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
    if (o.mode === "fit") o.term.options.fontSize = BASE_FONT;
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
    const size = Math.max(5, Math.min(BASE_FONT, Math.floor(Math.min(byWidth, byHeight) * 10) / 10));
    if (Math.abs(size - now) >= 0.1) {
      o.term.options.fontSize = size;
      requestAnimationFrame(() => this.scale()); // line height doesn't scale exactly
    }
  }

  // Fit: the terminal takes this screen's size, at the base font.
  fitToScreen() {
    const o = this.open;
    if (!o?.id) return;
    o.term.options.fontSize = BASE_FONT;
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
    const keys = [
      ["esc", () => "\x1b"], ["tab", () => "\t"], ["⇧tab", () => "\x1b[Z"], ["ctrl", null, "k-ctrl"],
      ["↑", arrow("A")], ["↓", arrow("B")], ["←", arrow("D")], ["→", arrow("C")], ["^C", () => "\x03"],
    ];
    for (const [label, seq, cls] of keys) {
      const b = el("button", `terms-key ${cls ?? ""}`, label);
      // pointerdown, not click, and no default: the keyboard stays up.
      b.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        if (!seq) { this.setCtrl(!this.open?.ctrl); return; }
        const s = seq();
        const o = this.open;
        if (o?.id) { o.queue += s; this.type(""); }
      });
      bar.append(b);
    }
    return bar;
  }
}
