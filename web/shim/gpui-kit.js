// Web host (spec 047 R3, 049): gpui-kit's builders, drawn as DOM. A chain records its
// style (style.js), children and handlers; render() turns the tree a View returns
// into elements, patching the DOM already there rather than building it again, so
// focus, the caret, scroll offsets and the on-screen keyboard survive a redraw. A
// method this shim doesn't know is ignored, said once in the console.

import { styleFor } from "./style.js";
import { runtime, withCurrent, ignored, schedule } from "./runtime.js";
import { Fling, keystrokeMatches, contextMatches } from "./touch.js";
import { homeBase } from "./bridge.js";

const kebab = (s) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

export class Node_ {
  constructor(kind, src) {
    this._kind = kind; // "div" | "svg" | "img" | "html" | "native" | "popover"
    this._src = src ?? null;
    this._style = {};
    this._hoverStyle = null;
    this._kids = [];
    this._gid = null;
    this._title = null;
    this._handlers = {};
    this._focus = null;
    this._contexts = [];
    this._actions = {};
  }
  child(c) { if (c !== null && c !== undefined && c !== false && c !== true) this._kids.push(c); return this; }
  children(list) { for (const c of list ?? []) this.child(c); return this; }
  id(name) { this._gid = String(name); return this; }
  when(cond, branch) { return cond ? (branch(this) ?? this) : this; }
  when_some(value, branch) { return value !== null && value !== undefined ? (branch(this, value) ?? this) : this; }
  hover(declare) {
    const h = el(new Node_("div"));
    declare(h);
    this._hoverStyle = { ...(this._hoverStyle ?? {}), ...h.raw._style };
    return this;
  }
  tooltip(text) { this._title = String(text); return this; }
  on_click(fn) { this._handlers.click = fn; return this; }
  on_mouse_down(button, fn) { (this._handlers.down ??= {})[button] = fn; return this; }
  on_mouse_up(button, fn) { (this._handlers.up ??= {})[button] = fn; return this; }
  on_key_down(fn) { this._handlers.key = fn; return this; }
  on_key_up(fn) { this._handlers.keyup = fn; return this; }
  on_modifiers_changed(fn) { this._handlers.mods = fn; return this; }
  on_window_mouse_move(fn) { this._handlers.wmove = fn; return this; }
  on_window_mouse_up(button, fn) { this._handlers.wup = typeof button === "function" ? button : fn; return this; } // ("left", fn), as on_mouse_up
  on_size_change(fn) { this._handlers.size = fn; return this; }
  on_hover(fn) { this._handlers.hover = fn; return this; }
  on_scroll_wheel(fn) { this._handlers.wheel = fn; return this; }
  track_focus(handle) { this._focus = handle; return this; }
  track_scroll(handle) { this._scrollHandle = handle; return this; }
  key_context(name) { if (name) this._contexts.push(String(name)); return this; }
  on_action(name, fn) { this._actions[name] = fn; return this; }
}

// The chain a mod holds: known methods on the node, style methods through style.js,
// anything else ignored.
export function el(raw) {
  const proxy = new Proxy(raw, {
    get(target, name) {
      if (name === "raw") return target;
      if (typeof name !== "string") return target[name];
      const own = target[name];
      // Run with the chain as `this`, so a branch (when, when_some) gets the chain too.
      if (typeof own === "function") return (...args) => { const r = own.apply(proxy, args); return r === target ? proxy : r; };
      if (name.startsWith("_")) return own;
      if (name === "then") return undefined; // not a promise
      return (...args) => {
        const css = styleFor(name, args);
        if (css) Object.assign(target._style, css);
        else ignored(`.${name}`);
        return proxy;
      };
    },
  });
  return proxy;
}

export const div = () => el(new Node_("div"));
export const svg = (path) => el(new Node_("svg", path));
export const image = (src) => el(new Node_("img", src));
export const img = image;

export class View {
  constructor(props) { this.props = props; }
}
// Type-only names some mods import; present so their imports link.
export const Element = Node_;
export const NativeElement = Node_;
export const ClickEvent = class {};
export const Anchor = {};
export const Context = class {};

// ---- key bindings (cx.bind_keys) ------------------------------------------------------

export const bindings = [];

// ---- building DOM ----------------------------------------------------------------------

// A path a mod names from the app home ("mods/hayami/x.svg"), as the bridge serves it.
function assetUrl(p) {
  const s = String(p ?? "");
  if (/^(data|blob|https?):/.test(s)) return s;
  if (s.startsWith("/")) return `/api/file?path=${encodeURIComponent(s)}`;
  // Relative to the app home: a mod's own files, the pictures under data/ (050), or
  // the program icons under icons/ (052: the desktop's bars draw them).
  // A session's own (050 D6): /home/... for the default, /session/<name>/... otherwise.
  if (s.startsWith("mods/") || s.startsWith("data/") || s.startsWith("icons/")) return `${homeBase()}/${s.split("/").map(encodeURIComponent).join("/")}`;
  return `${homeBase()}/mods/${s.split("/").map(encodeURIComponent).join("/")}`;
}

let hoverSheet = null;
const hoverClasses = new Map();
function hoverClass(style) {
  const rule = Object.entries(style).map(([k, v]) => `${kebab(k)}: ${v} !important`).join("; ");
  if (hoverClasses.has(rule)) return hoverClasses.get(rule);
  if (!hoverSheet) {
    hoverSheet = new CSSStyleSheet();
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, hoverSheet];
  }
  const name = `hv${hoverClasses.size}`;
  // A hover is a pointer's: on a touch screen it would stick after a tap.
  hoverSheet.insertRule(`@media (hover: hover) { .${name}:hover { ${rule} } }`);
  hoverClasses.set(rule, name);
  return name;
}

const KEYS = { Escape: "escape", Enter: "enter", Tab: "tab", Backspace: "backspace", Delete: "delete", ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right", " ": "space", Home: "home", End: "end", PageUp: "pageup", PageDown: "pagedown" };
const MODIFIER_KEYS = new Set(["Control", "Shift", "Alt", "Meta"]);
export const keyName = (e) => KEYS[e.key] ?? String(e.key).toLowerCase();
// While a dialog the page opened with Option in place of Ctrl is up (the switcher,
// 052), Option counts as Ctrl, so releasing it switches as releasing Ctrl does.
export const mods = (e) => ({ shift: e.shiftKey, control: e.ctrlKey || (runtime.ctrlFromAlt && e.altKey), alt: e.altKey, platform: e.metaKey, function: false });

export function handle(copy, fn, e, arg) {
  runtime.event = e;
  try { withCurrent(copy, () => fn(arg, copy.cx)); } catch (err) { console.error(err); }
  finally { runtime.event = null; }
  schedule(copy); // a handler that changed state redraws, as gpui's do after events
}

const NUMERIC = /^(opacity|flexGrow|flexShrink|fontWeight|zIndex|lineHeight)$/;
const LONG_PRESS_MS = 500;
const TAP_SLOP = 6;

// Listeners are attached once per element and event type; what they call is read from
// the element's current handlers (dom.__h), so a patch only swaps functions.
// `tag` tells apart two uses of one event type (a long press and a scroll both listen
// to touchstart).
function listen(dom, type, fn, opts, tag = type) {
  dom.__on ??= new Set();
  if (dom.__on.has(tag)) return;
  dom.__on.add(tag);
  dom.addEventListener(type, fn, opts);
}

function wireEvents(dom, copy) {
  const h = dom.__h ?? {};
  const pos = (e) => ({ x: e.clientX, y: e.clientY });
  if (h.click) listen(dom, "click", (e) => {
    if (dom.__scrolled) { dom.__scrolled = false; return; } // the end of a touch scroll
    dom.__h.click && handle(copy, dom.__h.click, e, { button: "left", click_count: e.detail || 1, position: pos(e), modifiers: mods(e) });
  });
  if (h.down?.left) listen(dom, "mousedown", (e) => e.button === 0 && dom.__h.down?.left && handle(copy, dom.__h.down.left, e, { button: "left", position: pos(e), modifiers: mods(e) }));
  if (h.down?.right) {
    listen(dom, "contextmenu", (e) => { if (!dom.__h.down?.right) return; e.preventDefault(); handle(copy, dom.__h.down.right, e, { button: "right", position: pos(e), modifiers: mods(e) }); });
    // A long press is a right click on a touch screen, which has no context menu event (iOS).
    listen(dom, "touchstart", (e) => {
      if (!dom.__h.down?.right) return;
      const t = e.touches[0];
      clearTimeout(dom.__lp);
      dom.__lp = setTimeout(() => { dom.__lp = null; dom.__h.down?.right && handle(copy, dom.__h.down.right, e, { button: "right", position: { x: t.clientX, y: t.clientY }, modifiers: mods(e) }); }, LONG_PRESS_MS);
    }, { passive: true }, "press:touchstart");
    const cancel = () => { clearTimeout(dom.__lp); dom.__lp = null; };
    listen(dom, "touchend", cancel, undefined, "press:touchend");
    listen(dom, "touchmove", cancel, undefined, "press:touchmove");
  }
  if (h.hover) {
    listen(dom, "mouseenter", (e) => dom.__h.hover && handle(copy, dom.__h.hover, e, true));
    listen(dom, "mouseleave", (e) => dom.__h.hover && handle(copy, dom.__h.hover, e, false));
  }
  if (h.key) listen(dom, "keydown", (e) => dom.__h.key && handle(copy, dom.__h.key, e, { key: keyName(e), key_char: e.key.length === 1 ? e.key : null, modifiers: mods(e) }));
  // The pointer anywhere on the page (052: terminals-bar-proc drags tabs with these):
  // on the document while the element is on the page, dropped once it's gone.
  for (const [key, type] of [["wmove", "pointermove"], ["wup", "pointerup"]]) {
    if (!h[key] || dom.__on?.has(`window:${type}`)) continue;
    (dom.__on ??= new Set()).add(`window:${type}`);
    const fn = (e) => {
      if (!dom.isConnected) { document.removeEventListener(type, fn, true); return; }
      if (dom.__h[key]) handle(copy, dom.__h[key], e, { position: pos(e), button: "left", pressed_button: e.buttons & 1 ? "left" : null, modifiers: mods(e) });
    };
    document.addEventListener(type, fn, true);
  }
  if (h.keyup) listen(dom, "keyup", (e) => dom.__h.keyup && handle(copy, dom.__h.keyup, e, { key: keyName(e), key_char: e.key.length === 1 ? e.key : null, modifiers: mods(e) }));
  // A modifier pressed or released (052: the Ctrl+Tab switcher switches on Ctrl's release).
  if (h.mods) {
    const send = (e) => { if (MODIFIER_KEYS.has(e.key) && dom.__h.mods) handle(copy, dom.__h.mods, e, { modifiers: mods(e) }); };
    listen(dom, "keydown", send, undefined, "mods:keydown");
    listen(dom, "keyup", send, undefined, "mods:keyup");
  }
  if (h.wheel) wireScroll(dom, copy);
}

// on_scroll_wheel (049 D4): the wheel and a finger both send gpui's wheel event, whose
// positive y scrolls up (the opposite of the DOM's deltaY).
function wireScroll(dom, copy) {
  const send = (e, d) => dom.__h.wheel && handle(copy, dom.__h.wheel, e, { delta: { x: d.x, y: d.y }, precise: true, position: { x: 0, y: 0 }, modifiers: e ? mods(e) : {} });
  listen(dom, "wheel", (e) => {
    if (!dom.__h.wheel) return;
    e.preventDefault();
    const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? dom.clientHeight : 1;
    send(e, { x: -e.deltaX * k, y: -e.deltaY * k });
  }, { passive: false });
  const fling = new Fling();
  let start = null, moving = false, raf = null;
  listen(dom, "touchstart", (e) => {
    if (!dom.__h.wheel || e.touches.length !== 1) return;
    cancelAnimationFrame(raf);
    fling.stop();
    const t = e.touches[0];
    start = { x: t.clientX, y: t.clientY };
    moving = false;
    fling.move(t.clientX, t.clientY, e.timeStamp);
  }, { passive: true }, "scroll:touchstart");
  listen(dom, "touchmove", (e) => {
    if (!start || !dom.__h.wheel) return;
    e.stopPropagation(); // the innermost scroller takes the finger
    const t = e.touches[0];
    if (!moving && Math.hypot(t.clientX - start.x, t.clientY - start.y) < TAP_SLOP) return;
    moving = true;
    e.preventDefault();
    const d = fling.move(t.clientX, t.clientY, e.timeStamp);
    if (d) send(null, d);
  }, { passive: false }, "scroll:touchmove");
  listen(dom, "touchend", (e) => {
    if (!start) return;
    start = null;
    if (!moving) return;
    dom.__scrolled = true; // the click that follows a drag is not a tap
    setTimeout(() => { dom.__scrolled = false; }, 400);
    e.stopPropagation();
    fling.release();
    let last = performance.now();
    const tick = (now) => {
      const d = fling.step(now - last);
      last = now;
      if (!d || !dom.isConnected) return;
      send(null, d);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }, undefined, "scroll:touchend");
}

function applyStyle(dom, style) {
  const old = dom.__style ?? {};
  for (const k of Object.keys(old)) if (!(k in style)) dom.style[k] = "";
  for (const [k, v] of Object.entries(style)) {
    const css = typeof v === "number" && !NUMERIC.test(k) ? `${v}px` : v;
    if (old[k] !== v) dom.style[k] = css;
  }
  dom.__style = style;
}

function setClass(dom, classes) {
  const base = dom.__baseClass ?? "";
  const next = [base, ...classes].filter(Boolean).join(" ");
  if (dom.className !== next) dom.className = next;
}

const sameKind = (dom, n, tag) => dom && dom.nodeType === 1 && dom.__kind === n._kind && dom.tagName === tag && dom.__gid === (n._gid ?? null) && !dom.__native;

/** Patches `dom` (which may be null or the wrong kind) to show `item`; returns the node. */
function patch(parent, dom, item, copy, key) {
  if (item === null || item === undefined) item = "";
  if (typeof item === "string" || typeof item === "number") {
    const s = String(item);
    if (dom && dom.nodeType === 3) { if (dom.data !== s) dom.data = s; return dom; }
    const t = document.createTextNode(s);
    dom ? parent.replaceChild(t, dom) : parent.appendChild(t);
    return t;
  }
  const n = item.raw ?? item;
  if (!(n instanceof Node_)) return patch(parent, dom, String(item), copy, key);
  if (n._render) return patch(parent, dom, n._render(copy), copy, key); // a component that builds a tree
  let node;
  if (n._kind === "native") {
    node = n._native;
    if (dom !== node) dom ? parent.replaceChild(node, dom) : parent.appendChild(node);
  } else {
    const tag = n._kind === "img" ? "IMG" : "DIV";
    if (sameKind(dom, n, tag)) node = dom;
    else {
      node = document.createElement(tag);
      node.__kind = n._kind;
      node.__gid = n._gid ?? null;
      dom ? parent.replaceChild(node, dom) : parent.appendChild(node);
    }
  }
  node.__copy = copy;
  node.dataset.gid = n._gid ?? key;
  applyStyle(node, n._style);
  const classes = [];
  if (n._kind === "svg") {
    classes.push("herdr-svg");
    const url = `url("${assetUrl(n._src)}")`;
    if (node.__mask !== url) { node.style.maskImage = url; node.style.webkitMaskImage = url; node.__mask = url; }
  } else if (n._kind === "img") {
    const src = assetUrl(n._src);
    if (node.__src !== src) { node.src = src; node.__src = src; }
  }
  if (n._hoverStyle && Object.keys(n._hoverStyle).length) classes.push(hoverClass(n._hoverStyle));
  setClass(node, classes);
  if (n._title) node.title = n._title; else if (node.title) node.removeAttribute("title");
  node.__h = n._handlers;
  node.__contexts = n._native ? (node.__contexts ?? []) : n._contexts;
  node.__actions = n._actions;
  wireEvents(node, copy);
  if (n._focus) {
    if (node.tabIndex < 0) node.tabIndex = 0;
    n._focus.node = node;
    if (copy.focusWanted === n._focus) copy.focusNode = node;
  } else if (n._handlers.key && node.tabIndex < 0) node.tabIndex = 0;
  if (n._handlers.size) copy.sized.set(node, { gid: n._gid ?? key, fn: n._handlers.size });

  if (n._kind === "html") {
    if (node.__html !== n._html) { node.innerHTML = n._html; node.__html = n._html; }
  } else if (n._kind !== "native") {
    const kids = n._kids;
    for (let i = 0; i < kids.length; i++) patch(node, node.childNodes[i] ?? null, kids[i], copy, `${node.dataset.gid}.${i}`);
    while (node.childNodes.length > kids.length) node.removeChild(node.lastChild);
  }
  if (n._scrollHandle) {
    const h = n._scrollHandle;
    h.node = node;
    requestAnimationFrame(() => h.apply?.()); // a request made before layout is kept until after it
  }
  n._after?.(node, copy);
  return node;
}

/** Draws what a View rendered into `root`, patching what is there. */
export function render(tree, copy, root) {
  copy.sized = new Map();
  // A text field that moves in the tree (a row above it came or went) is taken out of
  // the document for a moment, and the browser drops its focus: the keys typed next
  // went nowhere (049). Its focus and selection are put back after the patch.
  const active = document.activeElement;
  const kept = active?.__native && root.contains(active)
    ? { node: active, start: active.selectionStart, end: active.selectionEnd, dir: active.selectionDirection } : null;
  patch(root, root.firstChild, tree, copy, "r");
  while (root.childNodes.length > 1) root.removeChild(root.lastChild);
  for (const f of root.querySelectorAll(".herdr-textarea, .herdr-input")) fitCorners(f);
  if (kept && kept.node.isConnected && document.activeElement !== kept.node) {
    kept.node.focus({ preventScroll: true });
    try { kept.node.setSelectionRange(kept.start, kept.end, kept.dir); } catch { /* not a text field */ }
  }
  afterRender(copy);
}

// A text field flush against a rounded ancestor's edge paints its square background
// over that ancestor's corners and border (the chat's composer lost its top corners,
// 049). Clipping the ancestor would also clip the menus that open from inside it, so
// the field takes the ancestor's radius, less its border, at the corners it touches.
function fitCorners(field) {
  let frame = field.parentElement;
  for (let i = 0; frame && i < 3 && parseFloat(getComputedStyle(frame).borderTopLeftRadius) === 0; i++) frame = frame.parentElement;
  if (!frame) return;
  const cs = getComputedStyle(frame);
  const radius = parseFloat(cs.borderTopLeftRadius);
  if (!radius) return;
  const inner = Math.max(0, radius - parseFloat(cs.borderTopWidth));
  const a = field.getBoundingClientRect(), b = frame.getBoundingClientRect();
  const near = (x, y) => Math.abs(x - y) <= parseFloat(cs.borderTopWidth) + 1;
  const top = near(a.top, b.top), bottom = near(a.bottom, b.bottom), left = near(a.left, b.left), right = near(a.right, b.right);
  const r = (v, h) => (v && h ? `${inner}px` : "0px");
  const want = `${r(top, left)} ${r(top, right)} ${r(bottom, right)} ${r(bottom, left)}`;
  if (field.__corners !== want) { field.style.borderRadius = want; field.__corners = want; }
}

// After a patch: report sizes that changed, and move focus where asked.
function afterRender(copy) {
  if (!copy.observer) {
    copy.observed = new Map();
    copy.observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const s = copy.observed.get(entry.target);
        if (!s) continue;
        const d = entry.target;
        const cs = getComputedStyle(d);
        // gpui reports an element's border box; contentRect leaves padding out.
        const size = {
          width: Math.round(entry.contentRect.width + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight)),
          height: Math.round(entry.contentRect.height + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom)),
        };
        const last = copy.sizes.get(s.gid);
        if (last && last.width === size.width && last.height === size.height) continue;
        copy.sizes.set(s.gid, size);
        handle(copy, s.fn, null, size);
      }
    });
  }
  for (const [node, s] of copy.sized) {
    if (!copy.observed.has(node)) copy.observer.observe(node);
    copy.observed.set(node, s);
  }
  for (const node of [...copy.observed.keys()]) {
    if (!copy.sized.has(node)) { copy.observer.unobserve(node); copy.observed.delete(node); }
  }
  if (copy.focusNode) {
    copy.focusNode.focus({ preventScroll: true });
    copy.focusNode = null;
    copy.focusWanted = null;
  }
}

/** Key bindings for a copy (cx.bind_keys): dispatched before the focused element sees the key. */
export function wireBindings(copy) {
  copy.node.addEventListener("keydown", (e) => {
    if (!bindings.length || e.isComposing) return;
    const k = { key: keyName(e), ctrl: e.ctrlKey, cmd: e.metaKey, alt: e.altKey, shift: e.shiftKey };
    const path = [];
    for (let d = e.target; d && d !== copy.node.parentNode; d = d.parentNode) path.push(d);
    const chain = path.slice().reverse().map((d) => d.__contexts ?? []).filter((c) => c.length);
    for (const b of bindings) {
      if (!keystrokeMatches(b.keystroke, k) || !contextMatches(b.context, chain)) continue;
      const owner = path.find((d) => d.__actions?.[b.action]);
      if (!owner) continue;
      e.preventDefault();
      e.stopPropagation();
      handle(copy, owner.__actions[b.action], e, {});
      return;
    }
  }, true);
}
