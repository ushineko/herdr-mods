// Web host (spec 052): the desktop window's state as the page's mods read it. The
// window's own (`herdr-app ls --api`, the app fork's ushineko spec 013), with what the
// page shows in place of what the window shows (D3, D4), what each command means in the
// page (D4), and which of the desktop's key bindings name a command. Pure, for the tests.

import { keystrokeMatches } from "./touch.js";

/**
 * The window's state with the page's view as the active and focused one:
 * `view` = { space, tab, pane, shown: { [stack id]: pane } } (any may be null: then the
 * window's stays). Spaces: the page's space is the active one and, in it, the page's tab.
 * Panes: the page's pane is the focused one, and a stack shows the member the page
 * shows. focused() and agents()' `focused` follow. Nothing else changes.
 */
export function withView(api, view = {}) {
  if (!api) return null;
  const { space = null, tab = null, pane = null, shown = {} } = view ?? {};
  const spaces = (api.spaces ?? []).map((s) => {
    if (!space) return s;
    const here = s.id === space;
    return {
      ...s, active: here,
      tabs: here && tab ? (s.tabs ?? []).map((t) => ({ ...t, active: t.id === tab })) : s.tabs,
    };
  });
  const panes = (api.panes ?? []).map((p) => {
    const out = { ...p };
    if (pane) out.focused = p.pane === pane;
    if (p.stack && shown?.[p.stack.id]) out.stack = { ...p.stack, shown: shown[p.stack.id] === p.pane };
    return out;
  });
  let focused = api.focused ?? null;
  if (pane) {
    const p = panes.find((x) => x.pane === pane);
    focused = {
      space: space ?? focused?.space ?? null, tab: tab ?? p?.tab ?? null, pane,
      terminal: p?.terminal ?? null, shown: null, agent: p?.app ? p.terminal : null,
      cwd: p?.cwd ?? null, selection: null,
    };
  }
  const agents = (api.agents ?? []).map((a) => (pane ? { ...a, focused: a.pane === pane } : a));
  return { ...api, spaces, panes, focused, agents };
}

/**
 * What a command from a mod means in the page (D4):
 *   "view"    shows a space, tab or pane in the page (the desktop stays where it is)
 *   "dock"    shows, switches or hides the page's dock
 *   "desktop" runs on the desktop through herdr-app do, without moving its window
 *   "confirm" the same, after the page asks (tab.close)
 *   "name"    the same, with a name the page asks for when none was given
 *   "ignore"  nothing
 * The existing openers (tab.new with a mod, agent.focus: 051 D1) stay the page's own.
 */
// Zoom, a pane's text size, settling a tab: the desktop's "this screen only" (they are
// not the page's to change on the window), so "ignore".
const VIEW = new Set(["space.select", "tab.select", "pane.focus", "pane.show", "terminal.show", "space.next", "space.prev", "tab.next", "tab.prev"]);
const DOCK = new Set(["layout.toggle", "layout.select", "layout.hide", "layout.show"]);
const DESKTOP = new Set(["tab.new", "pane.stack", "space.new", "tab.move", "pane.split", "pane.move_in_stack", "pane.unstack", "terminal.keep"]);
const NAMED = new Set(["tab.rename", "space.rename", "pane.rename"]);
const CONFIRM = new Set(["tab.close", "pane.close"]);
export function commandKind(name, args = {}) {
  if (VIEW.has(name)) return "view";
  if (DOCK.has(name)) return "dock";
  if (CONFIRM.has(name)) return "confirm";
  if (NAMED.has(name)) return args?.name ? "desktop" : "name";
  if (DESKTOP.has(name)) return "desktop";
  return "ignore";
}

/**
 * The action a key event names in the desktop's bindings (keys(): [{ section, keys,
 * action }]), or null. `e`: { key, ctrl, cmd, alt, shift } (gpui's key names). Only a
 * single keystroke is matched; a chord's later keys ("ctrl-k ctrl-s") are not.
 */
export function keyAction(keys, e) {
  for (const k of keys ?? []) {
    const strokes = String(k.keys ?? "").trim().split(/\s+/);
    if (strokes.length !== 1 || !strokes[0]) continue;
    if (keystrokeMatches(strokes[0], e)) return String(k.action ?? "") || null;
  }
  return null;
}

/** A mod's command ("spaces-bar.switch", or "spaces-bar:switch" in keys.json) as { mod, command }, or null. */
export function modCommand(action, mods) {
  const m = /^([a-z0-9][a-z0-9_-]*)[.:]([a-z0-9][a-z0-9_.-]*)$/.exec(String(action ?? ""));
  if (!m || !mods.has(m[1])) return null;
  return { mod: m[1], command: m[2] };
}

/**
 * A mod running the desktop app's command line to drive a window (`herdr-app do ...`,
 * or spaces-bar's showInWindow script, which also raises that window): from the page it
 * would move a desktop window (052 D4). Returns null for anything else; else
 * { home, steps: [[command, args]], window } for showInWindow (the page switches to that
 * window's session and opens what the steps name), or { home: null } for a bare
 * `herdr-app do`, which the page refuses.
 */
export function desktopDrive(command, args = []) {
  const base = String(command).split(/[\\/]/).pop();
  if (/^herdr-app(\.exe)?$/i.test(base) && String(args[0]) === "do") return { home: null, steps: [], window: null };
  if (!/^(sh|bash)$/.test(base) || String(args[0]) !== "-c") return null;
  const script = String(args[1] ?? "");
  if (!/HERDR_APP_HOME="\$1"/.test(script) || !/"do"/.test(script)) return null;
  const steps = String(args[4] ?? "").split("\n").map((line) => {
    const m = /^(\S+)\s+(\{.*\})\s*$/.exec(line.trim());
    if (!m) return null;
    try { return [m[1], JSON.parse(m[2])]; } catch { return null; }
  }).filter(Boolean);
  return { home: String(args[3] ?? ""), steps, window: args[5] ? String(args[5]) : null };
}

/**
 * The page's stand-ins for the desktop's Ctrl keys that iPadOS keeps for itself (052:
 * Ctrl+Space switches input sources there, Ctrl+Tab never reaches a page): Option+Tab,
 * Option+Shift+Tab and Option+Space are looked up as Ctrl+Tab, Ctrl+Shift+Tab and
 * Ctrl+Space. Other Option keys type characters, so they are left alone. Returns the key
 * event to look up instead, or null.
 */
export function ctrlStandIn(e) {
  if (!e?.alt || e.ctrl || e.cmd || (e.key !== "tab" && e.key !== "space")) return null;
  return { ...e, alt: false, ctrl: true };
}
