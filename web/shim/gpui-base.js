// Web host (spec 047 R3, 049 D6): gpui-base's layout helpers and the components the
// chat uses, as DOM: TextView.markdown (lib/md-html.js, which escapes raw HTML and
// refuses script URLs), Textarea/Input over a <textarea>/<input> that lives as long
// as its state object, and Popover (a trigger with anchored content).

import { div, el, Node_, handle } from "./gpui-kit.js";
import { runtime } from "./runtime.js";
import { markdownToHtml } from "/web/lib/md-html.js";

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
      if (!text && e.clipboardData?.files?.length) this.fire("paste_other", {});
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
  // the keyboard up whenever the chat redraws.
  focus() { if (!touch || runtime.event) this.dom.focus({ preventScroll: true }); }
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
      .child(div().id(`${this._gid}-trigger`).on_click(() => change(!open)).child(this._trigger))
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
