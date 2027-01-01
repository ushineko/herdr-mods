// Web host (spec 047 R3, R4): mounts a mod's View in the page and redraws it. One
// record per mounted copy (the mod's pane, or an overlay it opened): its props,
// its context, and where it draws. `current` is the copy whose code is running,
// which is what props() reads.

import { build, afterBuild } from "./gpui-kit.js";
import { state } from "./bridge.js";

export const runtime = {
  current: null,
  copies: new Set(),
  classes: new Map(), // mod name -> its View class (openOverlay mounts another copy)
  machine: null, // the machine the page follows (R6): null is the bridge's own
  event: null, // the DOM event being handled (stop_propagation)
  pointer: { x: 0, y: 0 },
};

const warned = new Set();
/** Says once that a call the web host can't do was ignored (R4). */
export function ignored(name) {
  if (warned.has(name)) return;
  warned.add(name);
  console.info(`herdr-web: ${name}() does nothing in the web host`);
}

export function withCurrent(copy, fn) {
  const prev = runtime.current;
  runtime.current = copy;
  try { return fn(); } finally { runtime.current = prev; }
}

function report(copy, e) {
  console.error(e);
  copy.error = String(e?.stack ?? e?.message ?? e);
  schedule(copy);
}

function task(cancel) { return { cancel, release: cancel }; }

function makeContext(copy) {
  const cx = {
    notify: () => schedule(copy),
    bind_keys: () => 0,
    stop_propagation: () => runtime.event?.stopPropagation(),
    propagate: () => {},
    phase: () => "event",
    theme: () => state.theme,
    open_url: (url) => { if (/^https?:\/\//.test(url)) window.open(url, "_blank", "noopener,noreferrer"); },
    read_from_clipboard: () => undefined,
    write_to_clipboard: (text) => { navigator.clipboard?.writeText(String(text)).catch(() => {}); },
    focus_handle: () => {
      const h = { focused: false, focus: () => { copy.focusWanted = h; schedule(copy); }, blur: () => { h.node?.blur(); }, is_focused: () => h.node === document.activeElement };
      return h;
    },
    new: () => { throw new Error("nested views are not in the web host yet"); },
    spawn: (body) => {
      let live = true;
      Promise.resolve().then(() => live && withCurrent(copy, () => body(cx))).catch((e) => live && report(copy, e));
      return task(() => { live = false; });
    },
    sleep: (ms = 0) => new Promise((r) => setTimeout(r, ms)),
    timer: {
      after: (ms, fn) => {
        const t = setTimeout(() => { try { withCurrent(copy, () => fn(cx)); } catch (e) { report(copy, e); } }, ms);
        return task(() => clearTimeout(t));
      },
      // Measured from the end of one call, as gpui-kit's.
      every: (ms, fn) => {
        let t, live = true;
        const tick = () => {
          if (!live || copy.closed) return;
          try { withCurrent(copy, () => fn(cx)); } catch (e) { report(copy, e); }
          t = setTimeout(tick, ms);
        };
        t = setTimeout(tick, ms);
        return task(() => { live = false; clearTimeout(t); });
      },
    },
  };
  return cx;
}

/** Draws `Class` in `node` with `props`; returns the copy. */
export function mount(Class, node, props = {}) {
  const copy = { Class, node, props, instance: null, cx: null, pending: false, error: null, sizes: new Map(), closed: false, focusWanted: null };
  copy.cx = makeContext(copy);
  runtime.copies.add(copy);
  withCurrent(copy, () => {
    try {
      copy.instance = new Class(props);
      copy.instance.init?.(props, copy.cx);
    } catch (e) { report(copy, e); }
  });
  draw(copy);
  return copy;
}

export function unmount(copy) {
  if (copy.closed) return;
  copy.closed = true;
  runtime.copies.delete(copy);
  try { withCurrent(copy, () => copy.instance?.close?.(copy.cx)); } catch (e) { console.error(e); }
  copy.node.replaceChildren();
}

export function schedule(copy) {
  if (copy.pending || copy.closed) return;
  copy.pending = true;
  requestAnimationFrame(() => { copy.pending = false; draw(copy); });
}

/** Redraws every copy: after a theme, shared value or machine change. */
export function redrawAll() { for (const c of runtime.copies) schedule(c); }

function draw(copy) {
  if (copy.closed) return;
  if (copy.error) {
    const pre = document.createElement("pre");
    pre.className = "herdr-web-error";
    pre.textContent = copy.error;
    copy.node.replaceChildren(pre);
    return;
  }
  // Keep scroll offsets across the rebuild, by element id.
  const scrolls = new Map();
  for (const el of copy.node.querySelectorAll("[data-gid]")) {
    if (el.scrollTop || el.scrollLeft) scrolls.set(el.dataset.gid, [el.scrollTop, el.scrollLeft]);
  }
  let tree;
  try { tree = withCurrent(copy, () => copy.instance.render(copy.cx)); } catch (e) { report(copy, e); return; }
  const dom = build(tree, copy, "r");
  copy.node.replaceChildren(dom);
  for (const el of copy.node.querySelectorAll("[data-gid]")) {
    const s = scrolls.get(el.dataset.gid);
    if (s) { el.scrollTop = s[0]; el.scrollLeft = s[1]; }
  }
  afterBuild(copy);
}
