// Web host (spec 047 R3, 049 D6): gpui-base's layout helpers and the components the
// chat uses, as DOM: TextView.markdown (lib/md-html.js, which escapes raw HTML and
// refuses script URLs), Textarea/Input over a <textarea>/<input> that lives as long
// as its state object, and Popover (a trigger with anchored content).

import { div, el, Node_, handle } from "./gpui-kit.js";
import { runtime, schedule } from "./runtime.js";
import { markdownToHtml } from "/web/lib/md-html.js";

// A key pressed in the last two seconds: a hardware keyboard is in use (052).
let lastKeyAt = 0;
if (typeof document !== "undefined") document.addEventListener("keydown", () => { lastKeyAt = Date.now(); }, true);
export const keyboardInUse = () => Date.now() - lastKeyAt < 2000;

// Whether code may give a text field the keyboard: always without a touch screen, or
// with a hardware keyboard in use. On a touch screen otherwise, only during a tap on
// that field itself: a tap on a button that focuses the message box afterwards (the
// chat's Allow, a question's answer) brought the on-screen keyboard up for nothing
// (operator, iPhone).
function mayFocus(field) {
  if (!touch || keyboardInUse()) return true;
  const target = runtime.event?.target;
  return Boolean(target && field && (target === field || field.contains?.(target) || target.contains?.(field)));
}
import { setPastedImage } from "./herdr.js";

/** A row. */
export const h_flex = () => div().flex().flex_row().items_center();
/** A column. */
export const v_flex = () => div().flex().flex_col();

const touch = matchMedia("(pointer: coarse)").matches;

// ---- TextView ----------------------------------------------------------------------------

class TextViewNode extends Node_ {
  constructor(id, html) {
    super("html");
    this._gid = String(id);
    this._html = html;
    this._link = null;
    this._select = null;
    this._after = (node, copy) => wireTextView(node, copy, this);
  }
  on_link_click(fn) { this._link = fn; return this; }
  on_selection_change(fn) { this._select = fn; return this; }
  highlight_range() { return this; }
  selectable() { return this; }
  scrollable() { return this; }
  raw_html() { return this; } // raw HTML is always shown as text here
}

function wireTextView(node, copy, n) {
  node.__baseClass = "herdr-md";
  if (!node.classList.contains("herdr-md")) node.classList.add("herdr-md");
  node.__link = n._link;
  node.__select = n._select;
  if (node.__wiredText) return;
  node.__wiredText = true;
  node.addEventListener("click", (e) => {
    const a = e.target.closest?.("a[href]");
    if (!a || !node.contains(a)) return;
    e.preventDefault();
    const url = a.getAttribute("href");
    if (node.__link) handle(copy, node.__link, e, url);
    else if (/^https?:\/\//.test(url)) window.open(url, "_blank", "noopener,noreferrer");
  });
  const settle = (e) => {
    if (!node.__select) return;
    const sel = window.getSelection();
    const text = sel && !sel.isCollapsed && node.contains(sel.anchorNode) ? sel.toString() : "";
    handle(copy, node.__select, e, text.trim() ? { text, range: { start: 0, end: 0 } } : null);
  };
  node.addEventListener("mouseup", settle);
  node.addEventListener("touchend", () => setTimeout(() => settle(null), 50));
}

export const TextView = {
  markdown: (id, md) => el(new TextViewNode(id, markdownToHtml(String(md ?? "")))),
  html: (id, html) => el(new TextViewNode(id, markdownToHtml(String(html ?? "")))), // shown as text, never as HTML
};

// ---- Textarea and Input --------------------------------------------------------------------

class TextState {
  constructor(multi, opts = {}) {
    this.copy = runtime.current;
    this.multi = multi;
    const d = (this.dom = document.createElement(multi ? "textarea" : "input"));
    d.__native = true;
    d.__baseClass = multi ? "herdr-textarea" : "herdr-input";
    d.className = d.__baseClass;
    d.__contexts = ["Input"];
    d.setAttribute("autocapitalize", "sentences");
    d.setAttribute("autocomplete", "off");
    d.spellcheck = true;
    if (opts.placeholder) d.placeholder = opts.placeholder;
    if (opts.value) d.value = opts.value;
    if (multi) d.rows = opts.rows ?? 1;
    this.handlers = {};
    this.tokenList = [];
    this.grow = null; // [min, max] rows when auto-growing
    this.submitOnEnter = !multi;
    d.addEventListener("input", () => { this.dropStaleTokens(); this.autoGrow(); this.fire("change", {}); });
    d.addEventListener("focus", () => this.fire("focus", {}));
    d.addEventListener("blur", () => this.fire("blur", {}));
    d.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "Enter") {
        if (!this.multi || (this.submitOnEnter && !e.shiftKey)) {
          e.preventDefault();
          this.fire("submit", { shift: false });
        } else if (e.shiftKey && this.submitOnEnter) {
          this.fire("submit", { shift: true }); // the line break still goes in
        }
      } else if (e.key === "Tab" && this.multi && !e.shiftKey) {
        // The message box indents on Tab (a binding, dispatched first, can take it).
        e.preventDefault();
        this.insert("\t");
      }
    });
    d.addEventListener("paste", (e) => {
      const text = e.clipboardData?.getData("text/plain");
      const files = [...(e.clipboardData?.files ?? [])];
      if (text || !files.length) return;
      // A picture pasted on this device: kept for the mod's "save the clipboard image",
      // which the shim answers with it (051; the chat's screenshot paste).
      e.preventDefault();
      setPastedImage(files.find((f) => f.type.startsWith("image/")) ?? null);
      this.fire("paste_other", {});
    });
  }

  fire(type, ev) {
    const fn = this.handlers[type];
    if (fn && this.copy) handle(this.copy, fn, null, ev);
  }

  on(type, fn) { this.handlers[type] = fn; return true; }
  value() { return this.dom.value; }
  set_value(next) {
    const text = typeof next === "string" ? next : String(next?.text ?? "");
    this.dom.value = text;
    this.tokenList = typeof next === "string" ? [] : (next?.tokens ?? []).map((t) => ({ ...t }));
    this.autoGrow();
  }
  content() { return { text: this.dom.value, tokens: this.tokenList.map((t) => ({ ...t })) }; }
  tokens() { return this.tokenList.map((t) => ({ ...t })); }
  selected_range() { return { start: this.dom.selectionStart ?? 0, end: this.dom.selectionEnd ?? 0 }; }
  set_selected_range(r) { try { this.dom.setSelectionRange(r.start, r.end); } catch { /* not focusable yet */ } }
  insert(text) {
    const { start, end } = this.selected_range();
    this.dom.setRangeText(text, start, end, "end");
    this.dropStaleTokens();
    this.autoGrow();
    this.fire("change", {});
  }
  replace(text) { this.insert(String(text)); }
  replace_with_token(token) {
    const { start } = this.selected_range();
    this.insert(token.text);
    this.tokenList.push({ ...token, range: { start, end: start + token.text.length } });
  }
  replace_range_with_token(range, token) {
    this.set_selected_range(range);
    this.replace_with_token(token);
  }
  // A token whose text was edited away is no longer a token.
  dropStaleTokens() {
    const v = this.dom.value;
    this.tokenList = this.tokenList.filter((t) => v.slice(t.range.start, t.range.end) === t.text);
  }
  set_rows(n) { this.dom.rows = n; this.grow = null; this.dom.style.height = ""; }
  set_auto_grow(min, max) { this.grow = [min, max]; this.dom.rows = min; this.autoGrow(); }
  autoGrow() {
    if (!this.grow || !this.multi) return;
    const d = this.dom;
    const cs = getComputedStyle(d);
    const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.35 || 18;
    const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    d.style.height = "auto";
    const h = Math.min(Math.max(d.scrollHeight, this.grow[0] * lh + pad), this.grow[1] * lh + pad);
    d.style.height = `${Math.ceil(h)}px`;
    d.style.overflowY = d.scrollHeight > h + 1 ? "auto" : "hidden";
  }
  set_soft_wrap(wrap) { this.dom.style.whiteSpace = wrap ? "" : "pre"; }
  set_submit_on_enter(v) { this.submitOnEnter = Boolean(v); }
  set_masked(v) { if (!this.multi) this.dom.type = v ? "password" : "text"; }
  set_loading() {}
  set_step() {}
  set_min() {}
  set_max() {}
  // On a touch screen, focus only on a person's tap: a focus from code would pop
  // the keyboard up whenever the chat redraws. With a hardware keyboard in use (a key
  // in the last moments: the finder opened with Option+Space, 052) a dialog's box takes
  // the keyboard as on the desktop; no on-screen keyboard comes up for it.
  focus() { if (mayFocus(this.dom)) this.dom.focus({ preventScroll: true }); }
  blur() { this.dom.blur(); }
  release() { this.dom.remove(); return true; }
}

const native = (dom) => { const n = new Node_("native"); n._native = dom; return el(n); };

export const TextareaState = { new: (opts) => new TextState(true, opts) };
export const InputState = { new: (opts) => new TextState(false, opts) };
export const Textarea = { new: (state) => native(state.dom) };
export const Input = { new: (state) => native(state.dom) };

// ---- Popover -----------------------------------------------------------------------------

const openPopovers = new Set();
document.addEventListener("pointerdown", (e) => {
  for (const node of openPopovers) {
    if (!node.isConnected) { openPopovers.delete(node); continue; }
    if (!node.contains(e.target) && node.__pop?.open) handle(node.__copy, node.__pop.change, e, false);
  }
}, true);
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  for (const node of openPopovers) if (node.isConnected && node.__pop?.open) handle(node.__copy, node.__pop.change, e, false);
});

class PopoverNode extends Node_ {
  constructor(id) {
    super("div");
    this._gid = String(id);
    this._anchorAt = "bottom_left";
    this._isOpen = false;
    this._change = () => {};
    this._trigger = null;
    this._content = null;
    this._render = () => this.tree();
  }
  anchor(a) { this._anchorAt = String(a); return this; }
  open(v) { this._isOpen = Boolean(v); return this; }
  default_open(v) { this._isOpen = Boolean(v); return this; }
  on_open_change(fn) { this._change = fn; return this; }
  trigger(t) { this._trigger = t; return this; }
  content(c) { this._content = c; return this; }
  tree() {
    const open = this._isOpen, change = this._change;
    // Content above the trigger for bottom_* anchors (the chat's menus open up from
    // the composer), below it for top_*; its right or left edge on the trigger's.
    const [v, h] = this._anchorAt.split("_");
    const box = div().id(`${this._gid}-content`).absolute().z_index(40)
      .when(v === "bottom", (e) => e.bottom("100%").mb(6)).when(v !== "bottom", (e) => e.top("100%").mt(6))
      .when(h === "right", (e) => e.right(0)).when(h !== "right", (e) => e.left(0))
      .child(this._content);
    const wrap = div().id(this._gid).relative().flex_none().flex()
      .child(div().id(`${this._gid}-trigger`).on_click((_e, cx) => change(!open, cx)).child(this._trigger)) // with cx, as gpui gives it
      .when(open && this._content, (e) => e.child(box));
    wrap.raw._after = (node) => {
      node.__pop = { open, change };
      openPopovers.add(node);
    };
    return wrap;
  }
}

export const Popover = { new: (id) => el(new PopoverNode(id)) };

// ---- ScrollHandle (050 R3) ------------------------------------------------------------
// A scroll area's position, attached with track_scroll. scroll_to_item reveals a
// direct child with the least scrolling, in this area only (not the page).
class ScrollState {
  constructor() { this.node = null; this.pending = null; }
  offset() { return { x: this.node?.scrollLeft ?? 0, y: this.node?.scrollTop ?? 0 }; }
  content_size() { return { width: this.node?.scrollWidth ?? 0, height: this.node?.scrollHeight ?? 0 }; }
  viewport_size() { return { width: this.node?.clientWidth ?? 0, height: this.node?.clientHeight ?? 0 }; }
  scroll_to_item(index) { this.pending = index; this.apply(); }
  apply() {
    const n = this.node, i = this.pending;
    if (i === null || !n?.isConnected) return;
    const c = n.children[i];
    if (!c) return;
    this.pending = null;
    const cr = c.getBoundingClientRect(), nr = n.getBoundingClientRect();
    if (cr.top < nr.top) n.scrollTop -= nr.top - cr.top;
    else if (cr.bottom > nr.bottom) n.scrollTop += Math.min(cr.bottom - nr.bottom, cr.top - nr.top);
    if (cr.left < nr.left) n.scrollLeft -= nr.left - cr.left;
    else if (cr.right > nr.right) n.scrollLeft += Math.min(cr.right - nr.right, cr.left - nr.left);
  }
  release() { this.node = null; return true; }
}
export const ScrollHandle = { new: () => new ScrollState() };

// ---- Scrollbar, virtual lists (051 D2) ---------------------------------------------------

// The page's own scrollbars do this job: a Scrollbar element draws nothing.
const noBar = () => { const n = div(); n.raw._style.display = "none"; return n; };
export const Scrollbar = { new: noBar, horizontal: noBar, vertical: noBar };

class ListScroll {
  constructor() { this.list = null; this.pending = null; }
  offset() { return { x: this.list?.node?.scrollLeft ?? 0, y: this.list?.node?.scrollTop ?? 0 }; }
  content_size() { return { width: this.list?.node?.scrollWidth ?? 0, height: this.list?.node?.scrollHeight ?? 0 }; }
  viewport_size() { return { width: this.list?.node?.clientWidth ?? 0, height: this.list?.node?.clientHeight ?? 0 }; }
  scroll_to_item(index, strategy = "top") { this.pending = { index, strategy }; this.apply(); }
  scroll_to_bottom() { this.pending = { bottom: true }; this.apply(); }
  apply() {
    const l = this.list, p = this.pending;
    if (!p || !l?.node?.isConnected) return;
    this.pending = null;
    const n = l.node, h = l.axis === "y";
    const view = h ? n.clientHeight : n.clientWidth;
    let to;
    if (p.bottom) to = l.total - view;
    else { const at = l.offsets[Math.max(0, Math.min(p.index, l.count - 1))] ?? 0; to = p.strategy === "center" ? at - (view - l.size(p.index)) / 2 : at; }
    if (h) n.scrollTop = Math.max(0, to); else n.scrollLeft = Math.max(0, to);
  }
  release() { this.list = null; return true; }
}
export const VirtualListScrollHandle = { new: () => new ListScroll() };

// Only the rows on screen (and a few around them) are built; the rest is space.
const OVERSCAN = 6;
class VirtualList extends Node_ {
  constructor(id, count, sizes, getKey, renderItems, axis) {
    super("div");
    this._gid = String(id);
    this._count = Math.max(0, count | 0);
    this._sizes = sizes;
    this._getKey = getKey;
    this._items = renderItems;
    this._axis = axis;
    this._render = (copy) => this.tree(copy);
  }
  track_scroll(handle) { this._scroller = handle; return this; }
  tree(copy) {
    const y = this._axis === "y", n = this._count;
    const size = (i) => (Array.isArray(this._sizes) ? this._sizes[i] ?? 0 : Number(this._sizes) || 0);
    const offsets = new Array(n + 1);
    offsets[0] = 0;
    for (let i = 0; i < n; i++) offsets[i + 1] = offsets[i] + size(i);
    const total = offsets[n];
    const lists = (copy.vlists ??= new Map());
    const st = lists.get(this._gid) ?? { off: 0, view: 800 };
    lists.set(this._gid, st);
    // The first row whose end is past the offset, by halving.
    let lo = 0, hi = n;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (offsets[mid + 1] <= st.off) lo = mid + 1; else hi = mid; }
    const start = Math.max(0, lo - OVERSCAN);
    let end = lo;
    while (end < n && offsets[end] < st.off + st.view) end++;
    end = Math.min(n, end + OVERSCAN);
    st.range = [start, end];
    const items = n ? this._items({ start, end }, copy.cx) ?? [] : [];
    const spacer = div().relative().flex_none();
    spacer.raw._style[y ? "height" : "width"] = `${total}px`;
    spacer.raw._style[y ? "width" : "height"] = "100%";
    items.forEach((item, k) => {
      const i = start + k;
      const cell = div().id(`${this._gid}:${this._getKey?.(i) ?? i}`).absolute();
      Object.assign(cell.raw._style, y ? { top: `${offsets[i]}px`, left: 0, right: 0, height: `${size(i)}px` } : { left: `${offsets[i]}px`, top: 0, bottom: 0, width: `${size(i)}px` });
      spacer.child(cell.child(item));
    });
    const outer = div().id(this._gid).relative().child(spacer);
    Object.assign(outer.raw._style, { ...this._style }, y ? { overflowY: "auto", overflowX: "hidden" } : { overflowX: "auto", overflowY: "hidden" });
    const list = { node: null, offsets, total, count: n, axis: this._axis, size };
    outer.raw._after = (node) => {
      list.node = node;
      if (this._scroller) { this._scroller.list = list; requestAnimationFrame(() => this._scroller.apply()); }
      const measure = () => {
        const off = y ? node.scrollTop : node.scrollLeft, view = y ? node.clientHeight : node.clientWidth;
        const moved = off !== st.off || view !== st.view;
        st.off = off; st.view = view || st.view;
        // Redraw when the rows on screen are no longer the ones built.
        if (moved) {
          let first = 0; while (first < n && offsets[first + 1] <= off) first++;
          let last = first; while (last < n && offsets[last] < off + st.view) last++;
          if (first < st.range[0] || last > st.range[1]) schedule(copy);
        }
      };
      if (!node.__vlist) { node.__vlist = true; node.addEventListener("scroll", measure, { passive: true }); }
      requestAnimationFrame(measure);
    };
    return outer;
  }
}
export const v_virtual_list = (id, count, sizes, getKey, render) => el(new VirtualList(id, count, sizes, getKey, render, "y"));
export const h_virtual_list = (id, count, sizes, getKey, render) => el(new VirtualList(id, count, sizes, getKey, render, "x"));

// ---- Editor (051 D2) ----------------------------------------------------------------------
// A code view: line numbers beside a <textarea>, read-only or editable. No syntax
// colours yet (the desktop's come from syntect, in the app).
class EditorStateImpl {
  constructor(opts = {}) {
    this.copy = runtime.current;
    this.handlers = {};
    const wrap = (this.dom = document.createElement("div"));
    wrap.__native = true;
    wrap.__baseClass = "herdr-editor";
    wrap.className = "herdr-editor";
    wrap.__contexts = ["Editor"];
    this.gutter = document.createElement("pre");
    this.gutter.className = "herdr-editor-gutter";
    this.gutter.hidden = opts.line_numbers === false;
    const ta = (this.ta = document.createElement("textarea"));
    ta.className = "herdr-editor-text";
    ta.spellcheck = false;
    ta.setAttribute("autocapitalize", "off");
    ta.setAttribute("autocomplete", "off");
    ta.readOnly = Boolean(opts.readonly);
    ta.wrap = opts.soft_wrap ? "soft" : "off";
    if (opts.font_family) ta.style.fontFamily = `"${String(opts.font_family).replace(/"/g, "")}", ui-monospace, monospace`;
    if (opts.font_size) { ta.style.fontSize = `${opts.font_size}px`; this.gutter.style.fontSize = `${opts.font_size}px`; }
    if (opts.soft_wrap) this.gutter.hidden = true; // wrapped lines don't match numbered rows
    wrap.append(this.gutter, ta);
    ta.value = opts.value ?? "";
    this.numbers();
    ta.addEventListener("scroll", () => { this.gutter.scrollTop = ta.scrollTop; });
    ta.addEventListener("input", () => { this.numbers(); this.fire("change", {}); });
    ta.addEventListener("focus", () => this.fire("focus", {}));
    ta.addEventListener("blur", () => this.fire("blur", {}));
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Tab" && !ta.readOnly) { e.preventDefault(); this.replace(this.hardTabs ? "\t" : " ".repeat(this.tabSize ?? 2)); }
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) this.fire("submit", { secondary: true });
    });
  }
  numbers() {
    if (this.gutter.hidden) return;
    const n = this.ta.value.split("\n").length;
    if (n === this.lines) return;
    this.lines = n;
    this.gutter.textContent = Array.from({ length: n }, (_, i) => i + 1).join("\n");
  }
  fire(type, ev) { const fn = this.handlers[type]; if (fn && this.copy) handle(this.copy, fn, null, ev); }
  on(type, fn) { this.handlers[type] = fn; return true; }
  value() { return this.ta.value; }
  set_value(v) { this.ta.value = String(v ?? ""); this.numbers(); }
  selected_range() { return { start: this.ta.selectionStart ?? 0, end: this.ta.selectionEnd ?? 0 }; }
  set_selected_range(r) { try { this.ta.setSelectionRange(r.start, r.end); } catch { /* not shown yet */ } }
  replace(text) {
    const { start, end } = this.selected_range();
    this.ta.setRangeText(String(text), start, end, "end");
    this.numbers();
    this.fire("change", {});
  }
  set_tab_size(size, hard) { this.tabSize = size; this.hardTabs = Boolean(hard); this.ta.style.tabSize = String(size); }
  focus() { if (mayFocus(this.ta)) this.ta.focus({ preventScroll: true }); }
  blur() { this.ta.blur(); }
  release() { this.dom.remove(); return true; }
}
export const EditorState = { new: (opts) => new EditorStateImpl(opts) };
export const Editor = { new: (state) => native(state.dom) };
