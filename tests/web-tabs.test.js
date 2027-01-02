// Spaces and tabs in the web host (spec 050 D4).
import { test } from "node:test";
import assert from "node:assert/strict";
import { groupTerminals } from "../web/bridge/frames.js";
import { tabsModel, whereIs } from "../web/shim/tabs.js";

const T = (address, where, extra = {}) => ({ address, state: "live", labels: { where, "herdr.space": `sp-${where.split(" / ")[0]}`, "herdr.tab": `tb-${where}` }, ...extra });
const groups = groupTerminals([
  T("t1", "notes / 1"),
  T("t2", "notes / 1", { status: { app: "claude-code", state: "idle" } }),
  T("t3", "notes / 2"),
  T("t4", "mods / 1"),
  T("linux-desktop-default/t9", "notes / 1", { status: { app: "codex", state: "done" } }),
]);

test("spaces per machine, then their tabs, the agent first in a tab", () => {
  const m = tabsModel(groups);
  assert.deepEqual(m.map((s) => s.key), ["/mods", "/notes", "linux-desktop-default/notes"]);
  const notes = m[1];
  assert.deepEqual(notes.tabs.map((t) => t.name), ["1", "2"]);
  assert.deepEqual(notes.tabs[0].terminals.map((t) => t.address), ["t2", "t1"]);
});

test("the desktop's space and tab ids ride along", () => {
  const t = tabsModel(groups)[1].tabs[0].terminals[0];
  assert.equal(t.spaceId, "sp-notes");
  assert.equal(t.tabId, "tb-notes / 1");
  assert.equal(tabsModel(groups)[2].tabs[0].terminals[0].machine, "linux-desktop-default");
});

test("agents only: spaces and tabs without an agent go", () => {
  const m = tabsModel(groups, { agentsOnly: true });
  assert.deepEqual(m.map((s) => s.key), ["/notes", "linux-desktop-default/notes"]);
  assert.deepEqual(m[0].tabs.map((t) => t.name), ["1"]);
});

test("whereIs finds a terminal's space and tab", () => {
  const m = tabsModel(groups);
  assert.equal(whereIs(m, "t3").tab.name, "2");
  assert.equal(whereIs(m, "nope"), null);
});

import { tabsFromApp, leadOf, panesOf, entryLabel } from "../web/shim/tabs.js";

// The shape of herdr-app ls with ushineko spec 012 (2027-01-01), trimmed.
const LS = { spaces: [
  { id: "sp1", name: "mods", folder: "/h/mods", machine: null, tabs: [
    { id: "tb1", name: "1", settled: false, terminals: [
      { terminal: "t1", pane: "p1", app: null, status: null, pane_name: "shell", stack: { id: "s1", index: 1, shown: false } },
      { terminal: "t2", pane: "p2", app: "claude-code", status: "idle", pane_name: null, stack: { id: "s1", index: 0, shown: true } },
      { terminal: "t3", pane: "p3", app: null, status: null, pane_name: null, stack: null },
    ], mods: [{ pane: "p4", mod: "cria-file-preview", props: { file: "/h/mods/a.md" }, pane_name: "a.md", stack: null }] },
    { id: "tb2", name: "hidden", settled: true, terminals: [{ terminal: "t9", pane: "p9", stack: null }], mods: [] },
  ] },
  { id: "linux-desktop/sp2", name: "remote", machine: "linux-desktop", tabs: [
    { id: "linux-desktop/tb3", name: "2", settled: false, terminals: [{ terminal: "linux-desktop/t5", pane: "p5", stack: null }], mods: [] },
  ] },
] };
const FACTS = groupTerminals([{ address: "t2", state: "live", title: "Fixing it", cwd: "/h/mods", labels: { where: "mods / 1" }, status: { app: "claude-code", state: "working" } }]);

test("tabs as the window has them, settled tabs left out, mod tabs in", () => {
  const m = tabsFromApp(LS, FACTS);
  assert.deepEqual(m.map((s) => s.key), ["sp1", "linux-desktop/sp2"]);
  assert.deepEqual(m[0].tabs.map((t) => t.name), ["1"]);
  assert.deepEqual(m[0].tabs[0].terminals.map((t) => t.address ?? t.mod), ["t1", "t2", "t3", "cria-file-preview"]);
  assert.equal(m[1].tabs[0].terminals[0].machine, "linux-desktop");
});

test("the core's facts win for a terminal, the window's for its place", () => {
  const t2 = tabsFromApp(LS, FACTS)[0].tabs[0].terminals[1];
  assert.equal(t2.title, "Fixing it");
  assert.equal(t2.status, "working");
  assert.deepEqual(t2.stack, { id: "s1", index: 0, shown: true });
});

test("a tab opens to its shown nested tab; panes grouped by stack, in order", () => {
  const tab = tabsFromApp(LS, FACTS)[0].tabs[0];
  assert.equal(leadOf(tab).address, "t2");
  const g = panesOf(tab);
  assert.deepEqual(g.map((x) => x.members.map((t) => t.address ?? t.mod)), [["t2", "t1"], ["t3"], ["cria-file-preview"]]);
});

test("agents only keeps the agents", () => {
  const m = tabsFromApp(LS, FACTS, { agentsOnly: true });
  assert.deepEqual(m.flatMap((s) => s.tabs).flatMap((t) => t.terminals).map((t) => t.address), ["t2"]);
});

test("a chat pane and its agent are one entry: the agent, in the chat's nested-tab slot", () => {
  const ls = { spaces: [{ id: "sp1", name: "work", machine: null, tabs: [{ id: "tb1", name: "1", settled: false,
    terminals: [{ terminal: "t23", pane: "p2", app: "claude-code", pane_name: null, stack: { id: "s", index: 1, shown: false } }],
    mods: [{ pane: "p1", mod: "ushi-naruse", props: { id: "x", terminal: "t23" }, pane_name: null, stack: { id: "s", index: 0, shown: true } }] }] }] };
  const tab = tabsFromApp(ls, []).at(0).tabs[0];
  assert.deepEqual(tab.terminals.map((t) => t.address), ["t23"]);
  assert.equal(tab.terminals[0].chatPane, "p1");
  assert.equal(tab.terminals[0].stack, null, "one member left: not a stack");
  assert.equal(leadOf(tab).address, "t23");
});

test("a chat whose agent's terminal is elsewhere (hidden) stands for the agent", () => {
  const ls = { spaces: [{ id: "sp1", name: "v", machine: null, tabs: [{ id: "tb1", name: "1", settled: false,
    terminals: [], mods: [{ pane: "p1", mod: "ushi-naruse", props: { hide: true, terminal: "t15" }, pane_name: null, stack: null }] }] }] };
  const e = tabsFromApp(ls, groupTerminals([{ address: "t15", state: "live", title: "Spec work", labels: { where: "v / 9" }, status: { app: "claude-code", state: "idle" } }])).at(0).tabs[0].terminals[0];
  assert.equal(e.address, "t15");
  assert.equal(e.mod, null);
  assert.equal(e.title, "Spec work");
  assert.equal(e.app, "claude-code");
});

test("a chat pane in a space on another machine names that machine's agent", () => {
  // The mac-laptop space as linux-desktop's window lists it (2027-01-01): the chat's
  // props say `t5r`, the Mac's own name; a local t5r (a new tab here) is another terminal.
  const ls = { spaces: [
    { id: "mac-laptop/sp1", name: "herdr-mods", machine: "mac-laptop", tabs: [{ id: "mac-laptop/tb1", name: "1", settled: false,
      terminals: [{ terminal: "mac-laptop/t5r", pane: "mac-laptop/p2", app: "claude-code", stack: { id: "mac-laptop/s", index: 1, shown: false } }],
      mods: [{ pane: "mac-laptop/p1", mod: "ushi-naruse", props: { terminal: "t5r" }, stack: { id: "mac-laptop/s", index: 0, shown: true } }] }] },
    { id: "sp2", name: "sysadmin", machine: null, tabs: [{ id: "tb2", name: "6", settled: false,
      terminals: [{ terminal: "t5r", pane: "p9", app: "claude-code", stack: null }], mods: [] }] },
  ] };
  const [mac, local] = tabsFromApp(ls, []);
  assert.deepEqual(mac.tabs[0].terminals.map((t) => t.address), ["mac-laptop/t5r"]);
  assert.equal(mac.tabs[0].terminals[0].chatPane, "mac-laptop/p1");
  assert.deepEqual(local.tabs[0].terminals.map((t) => t.address), ["t5r"]);
});

test("nested tabs are named as the desktop's strip names them", () => {
  const facts = groupTerminals([
    { address: "t3", state: "live", title: "", foreground: { name: "bash" }, labels: { where: "acme / 1" } },
    { address: "t4", state: "live", title: "", foreground: { name: "bash" }, labels: { where: "acme / 1", "nt.title": "server" } },
    { address: "t5", state: "live", title: "npm test", foreground: { name: "node" }, labels: { where: "acme / 1" } },
  ]);
  const ls = { spaces: [{ id: "sp", name: "acme", machine: null, tabs: [{ id: "tb", name: "1", settled: false, mods: [], terminals: [
    { terminal: "t3", pane: "p", stack: { id: "s", index: 0, shown: true } },
    { terminal: "t4", pane: "p4", stack: { id: "s", index: 1, shown: false } },
    { terminal: "t5", pane: "p5", stack: { id: "s", index: 2, shown: false } },
  ] }] }] };
  const names = tabsFromApp(ls, facts)[0].tabs[0].terminals.map(entryLabel);
  assert.deepEqual(names, ["bash", "server", "npm test"], "the program, a given name, the title");
  assert.equal(entryLabel({ address: "t9", paneName: "logs", tabTitle: "api" }), "api", "a given name over the pane's");
  assert.equal(entryLabel({ address: "t6", app: "claude-code", title: "Orders route", chatPane: "p1" }), "Claude Code chat", "a chat by its agent");
  assert.equal(entryLabel({ address: "t7", app: "opencode", title: "x", chatPane: "p2" }), "OpenCode chat");
  assert.equal(entryLabel({ address: "t6", app: "claude-code", title: "Orders route" }), "Orders route", "an agent shown as its terminal: its title");
});
