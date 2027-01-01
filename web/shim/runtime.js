// Web host (spec 047 R3, R4): mounts a mod's View in the page and redraws it. One
// record per mounted copy (the mod's pane, or an overlay it opened): its props,
// its context, and where it draws. `current` is the copy whose code is running,
// which is what props() reads.

import { render, wireBindings, bindings } from "./gpui-kit.js";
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
    // Application-wide, as gpui's: the page keeps one list (gpui-kit's dispatcher).
    bind_keys: (list) => {
      let n = 0;
      for (const b of list ?? []) {
        if (!b?.keystroke || !b?.action) continue;
        if (!bindings.some((x) => x.keystroke === b.keystroke && x.action === b.action && x.context === b.context)) bindings.push({ ...b });
        n++;
      }
      return n;
    },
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

let mounts = 0;

/**
 * The copy running now: while its code runs synchronously, `current`; after an await
 * (a mod's async loading), the mod named in the caller's stack (/mods/<name>/), its
 * most recently opened copy. In the desktop app each copy has its own module, so
 * props() never has to ask; here modules are shared between copies (051).
 */
export function currentCopy() {
  if (runtime.current) return runtime.current;
  const m = /\/mods\/([^/]+)\//.exec(new Error().stack ?? "");
  if (!m) return null;
  const name = decodeURIComponent(m[1]);
  let best = null;
  for (const c of runtime.copies) if (c.name === name && (!best || c.at > best.at)) best = c;
  return best;
}

/** Draws `Class` in `node` with `props`; returns the copy. */
export function mount(Class, node, props = {}, name = null) {
  const copy = { Class, node, props, name, at: ++mounts, instance: null, cx: null, pending: false, error: null, sizes: new Map(), sized: new Map(), closed: false, focusWanted: null };
  copy.cx = makeContext(copy);
  wireBindings(copy);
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
  copy.observer?.disconnect();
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
  let tree;
  try { tree = withCurrent(copy, () => copy.instance.render(copy.cx)); } catch (e) { report(copy, e); return; }
  // Patched in place (049): focus, the caret and the keyboard survive a redraw.
  try { render(tree, copy, copy.node); } catch (e) { report(copy, e); }
}
