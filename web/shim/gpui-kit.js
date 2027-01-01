// Web host (spec 047 R3): gpui-kit's builders, drawn as DOM. A chain records its
// style (style.js), children and handlers; build() turns the tree a View renders
// into elements. A method this shim doesn't know is ignored, said once in the
// console, so a mod still draws with what is known.

import { styleFor } from "./style.js";
import { runtime, withCurrent, ignored, schedule } from "./runtime.js";

const kebab = (s) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

class Node_ {
  constructor(kind, src) {
    this._kind = kind; // "div" | "svg" | "img"
    this._src = src ?? null;
    this._style = {};
    this._hoverStyle = null;
    this._kids = [];
    this._gid = null;
    this._title = null;
    this._handlers = {};
    this._focus = null;
  }
  child(c) { if (c !== null && c !== undefined && c !== false && c !== true) this._kids.push(c); return this; }
  children(list) { for (const c of list ?? []) this.child(c); return this; }
  id(name) { this._gid = String(name); return this; }
  when(cond, branch) { return cond ? (branch(this) ?? this) : this; }
  when_some(value, branch) { return value !== null && value !== undefined ? (branch(this, value) ?? this) : this; }
  hover(declare) {
    const h = el("div");
    declare(h);
    this._hoverStyle = { ...(this._hoverStyle ?? {}), ...h.raw._style };
    return this;
  }
  tooltip(text) { this._title = String(text); return this; }
  on_click(fn) { this._handlers.click = fn; return this; }
  on_mouse_down(button, fn) { (this._handlers.down ??= {})[button] = fn; return this; }
  on_mouse_up(button, fn) { (this._handlers.up ??= {})[button] = fn; return this; }
  on_key_down(fn) { this._handlers.key = fn; return this; }
  on_size_change(fn) { this._handlers.size = fn; return this; }
  on_hover(fn) { this._handlers.hover = fn; return this; }
  track_focus(handle) { this._focus = handle; return this; }
  key_context() { return this; }
}

// The chain a mod holds: known methods on the node, style methods through style.js,
// anything else ignored.
function el(kind, src) {
  const raw = new Node_(kind, src);
  const proxy = new Proxy(raw, {
    get(target, name) {
      if (name === "raw") return target;
      if (name === "__herdrNode") return true;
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

export const div = () => el("div");
export const svg = (path) => el("svg", path);
export const image = (src) => el("img", src);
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

// ---- building DOM ------------------------------------------------------------------

// A path a mod names from the app home ("mods/hayami/x.svg"), as the bridge serves it.
function assetUrl(p) {
  const s = String(p ?? "");
  if (/^(data|blob):/.test(s)) return s;
  if (s.startsWith("mods/")) return `/home/${s.split("/").map(encodeURIComponent).join("/")}`;
  return `/home/mods/${s.split("/").map(encodeURIComponent).join("/")}`;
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
const mods = (e) => ({ shift: e.shiftKey, control: e.ctrlKey, alt: e.altKey, platform: e.metaKey, function: false });

function handle(copy, fn, e, arg) {
  runtime.event = e;
  try { withCurrent(copy, () => fn(arg, copy.cx)); } catch (err) { console.error(err); }
  finally { runtime.event = null; }
  schedule(copy); // a handler that changed state redraws, as gpui's do after events
}

const LONG_PRESS_MS = 500;

/** The DOM for what a View rendered. `key` names it for sizes and scroll offsets. */
export function build(item, copy, key) {
  if (item === null || item === undefined) return document.createTextNode("");
  if (typeof item === "string" || typeof item === "number") return document.createTextNode(String(item));
  const n = item.raw ?? item;
  if (!(n instanceof Node_)) return document.createTextNode(String(item));
  const gid = n._gid ?? key;
  const dom = document.createElement(n._kind === "img" ? "img" : "div");
  dom.dataset.gid = gid;
  for (const [k, v] of Object.entries(n._style)) dom.style[k] = typeof v === "number" && !/^(opacity|flexGrow|flexShrink|fontWeight|zIndex)$/.test(k) ? `${v}px` : v;
  if (n._kind === "svg") {
    // gpui draws an svg in the text colour: a mask over currentColor does the same.
    const url = `url("${assetUrl(n._src)}")`;
    dom.classList.add("herdr-svg");
    dom.style.maskImage = url;
    dom.style.webkitMaskImage = url;
  } else if (n._kind === "img") dom.src = assetUrl(n._src);
  if (n._hoverStyle && Object.keys(n._hoverStyle).length) dom.classList.add(hoverClass(n._hoverStyle));
  if (n._title) dom.title = n._title;
  n._kids.forEach((c, i) => dom.appendChild(build(c, copy, `${gid}.${i}`)));

  const h = n._handlers;
  if (h.click) dom.addEventListener("click", (e) => handle(copy, h.click, e, { button: "left", click_count: e.detail || 1, position: { x: e.clientX, y: e.clientY }, modifiers: mods(e) }));
  if (h.down?.left) dom.addEventListener("mousedown", (e) => e.button === 0 && handle(copy, h.down.left, e, { button: "left", position: { x: e.clientX, y: e.clientY }, modifiers: mods(e) }));
  if (h.down?.right) {
    dom.addEventListener("contextmenu", (e) => { e.preventDefault(); handle(copy, h.down.right, e, { button: "right", position: { x: e.clientX, y: e.clientY }, modifiers: mods(e) }); });
    // A long press is a right click on a touch screen, which has no context menu event (iOS).
    let timer = null;
    dom.addEventListener("touchstart", (e) => {
      const t = e.touches[0];
      timer = setTimeout(() => { timer = null; handle(copy, h.down.right, e, { button: "right", position: { x: t.clientX, y: t.clientY }, modifiers: mods(e) }); }, LONG_PRESS_MS);
    }, { passive: true });
    const cancel = () => { if (timer) clearTimeout(timer); timer = null; };
    dom.addEventListener("touchend", cancel);
    dom.addEventListener("touchmove", cancel);
  }
  if (h.hover) {
    dom.addEventListener("mouseenter", (e) => handle(copy, h.hover, e, true));
    dom.addEventListener("mouseleave", (e) => handle(copy, h.hover, e, false));
  }
  if (n._focus) {
    dom.tabIndex = 0;
    n._focus.node = dom;
    if (copy.focusWanted === n._focus) copy.focusNode = dom;
  }
  if (h.key) {
    dom.tabIndex = dom.tabIndex >= 0 ? dom.tabIndex : 0;
    dom.addEventListener("keydown", (e) => handle(copy, h.key, e, { key: KEYS[e.key] ?? e.key.toLowerCase(), key_char: e.key.length === 1 ? e.key : null, modifiers: mods(e) }));
  }
  if (h.size) (copy.sized ??= []).push({ dom, gid, fn: h.size });
  return dom;
}

// After the DOM is in the page: report sizes that changed, and move focus where asked.
export function afterBuild(copy) {
  copy.observer?.disconnect();
  const sized = copy.sized ?? [];
  copy.sized = [];
  if (sized.length) {
    copy.observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const s = sized.find((x) => x.dom === entry.target);
        if (!s) continue;
        const size = { width: Math.round(entry.contentRect.width + padX(s.dom)), height: Math.round(entry.contentRect.height + padY(s.dom)) };
        const last = copy.sizes.get(s.gid);
        if (last && last.width === size.width && last.height === size.height) continue;
        copy.sizes.set(s.gid, size);
        handle(copy, s.fn, null, size);
      }
    });
    for (const s of sized) copy.observer.observe(s.dom);
  }
  if (copy.focusNode) {
    copy.focusNode.focus({ preventScroll: true });
    copy.focusNode = null;
    copy.focusWanted = null;
  }
}

// gpui reports an element's border box; ResizeObserver's contentRect leaves padding out.
const padX = (d) => { const s = getComputedStyle(d); return parseFloat(s.paddingLeft) + parseFloat(s.paddingRight); };
const padY = (d) => { const s = getComputedStyle(d); return parseFloat(s.paddingTop) + parseFloat(s.paddingBottom); };
