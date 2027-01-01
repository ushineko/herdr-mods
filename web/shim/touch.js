// Web host (spec 049 D4, D3): pure helpers for touch and layout.

/**
 * A finger's drag as wheel deltas, and what follows it: feed samples while the finger
 * moves, release() when it lifts, then step() once per frame for the momentum.
 * Deltas use gpui's sign: positive y scrolls up (the content moves down with the
 * finger).
 */
export class Fling {
  constructor({ friction = 0.95, minSpeed = 0.02, window = 100 } = {}) {
    this.friction = friction; // per 16 ms frame
    this.minSpeed = minSpeed; // px/ms below which momentum stops
    this.window = window; // ms of samples the release velocity is taken from
    this.samples = [];
    this.vx = 0;
    this.vy = 0;
  }

  /** A finger position at time t (ms): the delta since the last one, or null at the start. */
  move(x, y, t) {
    const last = this.samples[this.samples.length - 1];
    this.samples.push({ x, y, t });
    while (this.samples.length > 2 && t - this.samples[0].t > this.window) this.samples.shift();
    if (!last) return null;
    return { x: x - last.x, y: y - last.y };
  }

  /** The finger lifted: the velocity it had over the last `window` ms (px/ms). */
  release() {
    const s = this.samples;
    this.samples = [];
    if (s.length < 2) { this.vx = this.vy = 0; return; }
    const a = s[0], b = s[s.length - 1];
    const dt = Math.max(1, b.t - a.t);
    this.vx = (b.x - a.x) / dt;
    this.vy = (b.y - a.y) / dt;
  }

  /** The next momentum delta for `dt` ms, or null once it has stopped. */
  step(dt = 16) {
    if (Math.hypot(this.vx, this.vy) < this.minSpeed) { this.vx = this.vy = 0; return null; }
    const d = { x: this.vx * dt, y: this.vy * dt };
    const k = Math.pow(this.friction, dt / 16);
    this.vx *= k;
    this.vy *= k;
    return d;
  }

  stop() { this.vx = this.vy = 0; this.samples = []; }
}

/** The page's layout class for a width (D3). */
export function layoutFor(width) {
  if (width < 760) return "phone";
  if (width < 1100) return "tablet";
  return "wide";
}

/**
 * Whether a key event matches a gpui keystroke ("up", "escape", "ctrl-f", "cmd-;",
 * "shift-tab"). `e` has key (gpui's name, lowercase) and the modifier flags.
 */
export function keystrokeMatches(stroke, e) {
  const parts = String(stroke).toLowerCase().split("-");
  let key = parts.pop();
  if (key === "" && parts[parts.length - 1] === "") { parts.pop(); key = "-"; } // "ctrl--"
  const want = { ctrl: false, cmd: false, alt: false, shift: false };
  for (const p of parts) {
    if (p === "ctrl" || p === "control") want.ctrl = true;
    else if (p === "cmd" || p === "super" || p === "platform") want.cmd = true;
    else if (p === "alt" || p === "option") want.alt = true;
    else if (p === "shift") want.shift = true;
  }
  return key === e.key && want.ctrl === Boolean(e.ctrl) && want.cmd === Boolean(e.cmd)
    && want.alt === Boolean(e.alt) && want.shift === Boolean(e.shift);
}

/**
 * Whether a key-context predicate holds for a chain of contexts, outermost first
 * (each element's list of names). Supports "A", "A > B" (B the innermost, A any
 * ancestor of it), "A && B", "!A" and "A || B".
 */
export function contextMatches(predicate, chain) {
  if (!predicate) return true;
  const p = predicate.trim();
  if (p.includes("||")) return p.split("||").some((x) => contextMatches(x, chain));
  if (p.includes(">")) {
    const [outer, inner] = p.split(">").map((s) => s.trim());
    const last = chain[chain.length - 1] ?? [];
    if (!contextMatches(inner, [last])) return false;
    return contextMatches(outer, chain.slice(0, -1));
  }
  if (p.includes("&&")) return p.split("&&").every((x) => contextMatches(x, chain));
  const all = chain.flat();
  if (p.startsWith("!")) return !all.includes(p.slice(1).trim());
  return all.includes(p);
}
