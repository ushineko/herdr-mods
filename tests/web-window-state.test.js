// The desktop window's state with the page's view in place, what commands mean in the
// page, and the desktop's key bindings (spec 052).
import { test } from "node:test";
import assert from "node:assert/strict";
import { withView, commandKind, keyAction, modCommand } from "../web/shim/window-state.js";

// The shape of herdr-app ls --api (the app fork's ushineko spec 013), trimmed.
const API = {
  spaces: [
    { id: "sp1", name: "mods", machine: null, active: true, tabs: [{ id: "tb1", name: "1", active: true }, { id: "tb2", name: "2", active: false }] },
    { id: "mac-laptop/sp2", name: "sysadmin", machine: "mac-laptop", active: false, tabs: [{ id: "mac-laptop/tb3", name: "1", active: true }] },
  ],
  panes: [
    { pane: "p1", terminal: "t1", tab: "tb1", focused: true, app: null, cwd: "/h/mods", stack: null },
    { pane: "p2", terminal: "t2", tab: "tb2", focused: false, app: "claude-code", cwd: "/h/mods", stack: { id: "s1", index: 0, shown: true } },
    { pane: "p3", terminal: "t3", tab: "tb2", focused: false, app: null, cwd: "/h", stack: { id: "s1", index: 1, shown: false } },
  ],
  agents: [{ address: "t2", pane: "p2", focused: false }],
  focused: { space: "sp1", tab: "tb1", pane: "p1", terminal: "t1" },
  theme: { background: "#21252b" }, settings: { font_size: 15 }, keys: [],
};

test("without a view, the window's state as it is", () => {
  const s = withView(API, {});
  assert.deepEqual(s.spaces, API.spaces);
  assert.deepEqual(s.focused, API.focused);
  assert.equal(withView(null, {}), null);
});

test("the page's space and tab are the active ones; other spaces keep the window's", () => {
  const s = withView(API, { space: "sp1", tab: "tb2", pane: "p3" });
  assert.deepEqual(s.spaces[0].tabs.map((t) => t.active), [false, true]);
  assert.equal(s.spaces[0].active, true);
  assert.equal(s.spaces[1].active, false);
  assert.deepEqual(s.spaces[1].tabs, API.spaces[1].tabs);
  const mac = withView(API, { space: "mac-laptop/sp2", tab: "mac-laptop/tb3", pane: null });
  assert.deepEqual(mac.spaces.map((x) => x.active), [false, true]);
  assert.deepEqual(mac.spaces[0].tabs, API.spaces[0].tabs, "the window's tabs where the page isn't");
});

test("the page's pane is focused, its nested tab shown; focused() and agents() follow", () => {
  const s = withView(API, { space: "sp1", tab: "tb2", pane: "p2", shown: { s1: "p2" } });
  assert.deepEqual(s.panes.map((p) => p.focused), [false, true, false]);
  assert.deepEqual(s.panes.filter((p) => p.stack).map((p) => p.stack.shown), [true, false]);
  assert.deepEqual(s.focused, { space: "sp1", tab: "tb2", pane: "p2", terminal: "t2", shown: null, agent: "t2", cwd: "/h/mods", selection: null });
  assert.equal(s.agents[0].focused, true);
  const other = withView(API, { space: "sp1", tab: "tb2", pane: "p3", shown: { s1: "p3" } });
  assert.deepEqual(other.panes.filter((p) => p.stack).map((p) => p.stack.shown), [false, true]);
  assert.equal(other.focused.agent, null);
});

test("the rest is untouched, and the input isn't changed", () => {
  const before = structuredClone(API);
  const s = withView(API, { space: "sp1", tab: "tb2", pane: "p2" });
  assert.deepEqual(API, before);
  assert.equal(s.theme, API.theme);
  assert.equal(s.settings, API.settings);
});

test("what a command means in the page", () => {
  for (const c of ["space.select", "tab.select", "pane.focus", "pane.show"]) assert.equal(commandKind(c, {}), "view", c);
  for (const c of ["layout.toggle", "layout.select", "layout.hide"]) assert.equal(commandKind(c, {}), "dock", c);
  for (const c of ["tab.new", "pane.stack", "space.new", "tab.move"]) assert.equal(commandKind(c, {}), "desktop", c);
  assert.equal(commandKind("tab.close", { id: "tb1" }), "confirm");
  assert.equal(commandKind("tab.rename", {}), "name");
  assert.equal(commandKind("tab.rename", { name: "x" }), "desktop");
  for (const c of ["layout.set", "app.palette", "app.quit", "window.close"]) assert.equal(commandKind(c, {}), "ignore", c);
  // nested-tabs' (052): the stack's members and the desktop's panes.
  assert.equal(commandKind("terminal.show", { terminal: "t1" }), "view");
  for (const c of ["pane.split", "pane.move_in_stack", "pane.unstack", "terminal.keep"]) assert.equal(commandKind(c, {}), "desktop", c);
  assert.equal(commandKind("pane.close", { pane: "p1" }), "confirm");
  assert.equal(commandKind("pane.rename", {}), "name");
  for (const c of ["pane.zoom", "pane.font", "pane.resize", "tab.settle", "tab.unsettle"]) assert.equal(commandKind(c, {}), "ignore", c);
});

test("the desktop's bindings: a single keystroke names its action", () => {
  const keys = [
    { section: "app", keys: "ctrl-tab", action: "spaces-bar.switch" },
    { section: "app", keys: "ctrl-shift-tab", action: "spaces-bar.switch-back" },
    { section: "app", keys: "ctrl-space", action: "spaces-bar.find" },
    { section: "app", keys: "ctrl-k ctrl-s", action: "app.keys" },
  ];
  assert.equal(keyAction(keys, { key: "tab", ctrl: true }), "spaces-bar.switch");
  assert.equal(keyAction(keys, { key: "tab", ctrl: true, shift: true }), "spaces-bar.switch-back");
  assert.equal(keyAction(keys, { key: "space", ctrl: true }), "spaces-bar.find");
  assert.equal(keyAction(keys, { key: "k", ctrl: true }), null, "a chord's first key is not matched");
  assert.equal(keyAction(keys, { key: "tab" }), null);
});

test("a mod's command, from either spelling, only for a mod the page runs", () => {
  const mods = new Set(["spaces-bar"]);
  assert.deepEqual(modCommand("spaces-bar.switch", mods), { mod: "spaces-bar", command: "switch" });
  assert.deepEqual(modCommand("spaces-bar:find", mods), { mod: "spaces-bar", command: "find" });
  assert.equal(modCommand("nav.focus", mods), null);
  assert.equal(modCommand("tab.next", mods), null);
});

test("a mod driving a desktop window is caught: showInWindow's script, a bare herdr-app do", async () => {
  const { desktopDrive } = await import("../web/shim/window-state.js");
  const { readFileSync } = await import("node:fs");
  // spaces-bar's own script and call (mods/spaces-bar/others.js).
  const src = readFileSync(new URL("../mods/spaces-bar/others.js", import.meta.url), "utf8");
  const RAISE = new Function(`return String.raw\`${/const RAISE = String\.raw`([\s\S]*?)`;/.exec(src)[1]}\`;`)();
  const lines = 'space.select {"id":"sp9"}\ntab.select {"id":"tb9"}';
  assert.deepEqual(desktopDrive("sh", ["-c", RAISE, "sh", "/h/.config/herdr-app-work", lines, "work"]), {
    home: "/h/.config/herdr-app-work", steps: [["space.select", { id: "sp9" }], ["tab.select", { id: "tb9" }]], window: "work",
  });
  assert.deepEqual(desktopDrive("/home/u/.local/bin/herdr-app", ["do", "layout.set", "{}"]), { home: null, steps: [], window: null });
  assert.equal(desktopDrive("herdr-app", ["ls"]), null);
  assert.equal(desktopDrive("sh", ["-c", "uname -s"]), null);
  assert.equal(desktopDrive("git", ["status"]), null);
});

test("Option+Tab and Option+Space stand in for the Ctrl keys iPadOS keeps (052)", async () => {
  const { ctrlStandIn, keyAction } = await import("../web/shim/window-state.js");
  const keys = [{ keys: "ctrl-tab", action: "spaces-bar.switch" }, { keys: "ctrl-shift-tab", action: "spaces-bar.switch-back" }, { keys: "ctrl-space", action: "spaces-bar.find" }];
  assert.equal(keyAction(keys, ctrlStandIn({ key: "tab", alt: true })), "spaces-bar.switch");
  assert.equal(keyAction(keys, ctrlStandIn({ key: "tab", alt: true, shift: true })), "spaces-bar.switch-back");
  assert.equal(keyAction(keys, ctrlStandIn({ key: "space", alt: true })), "spaces-bar.find");
  assert.equal(ctrlStandIn({ key: "e", alt: true }), null, "Option+letter types a character");
  assert.equal(ctrlStandIn({ key: "tab", alt: true, ctrl: true }), null);
  assert.equal(ctrlStandIn({ key: "tab" }), null);
});

test("the desktop's translucent backgrounds made solid over its chrome, overlays left alone", async () => {
  // herdr.js imports the page's bridge; the pure function is read from the source.
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../web/shim/herdr.js", import.meta.url), "utf8");
  const body = src.slice(src.indexOf("const SOLID_KEYS"), src.indexOf("export const theme = ()"));
  const solidTheme = new Function(`${body.replace("export function", "function")}; return solidTheme;`)();
  const t = solidTheme({ chrome: "#101114", background: "#131619bf", canvas: "#13161900", surface: "#17191c", hover: "#ffffff0d" });
  assert.equal(t.background, "#121518");
  assert.equal(t.canvas, "#101114", "clear: the chrome itself");
  assert.equal(t.surface, "#17191c", "opaque already");
  assert.equal(t.hover, "#ffffff0d", "an overlay keeps its alpha");
});
