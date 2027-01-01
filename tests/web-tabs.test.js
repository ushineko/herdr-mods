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
