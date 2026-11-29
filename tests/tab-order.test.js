import { test } from "node:test";
import assert from "node:assert/strict";
import { tabEntry, recordTab, liveOrder, switcherList } from "../lib/tab-order.js";

const space = { id: "sp1", name: "herdr-mods", machine: null };

test("tabEntry: a chat's tab is titled after its agent's conversation, with the project", () => {
  const tab = { id: "tbA", name: "1" };
  const panes = [{ tab: "tbA", pane: "p1", mod: "ushi-naruse", title: "ushi-naruse", focused: true }];
  const terms = [{ address: "t1y", title: "Herdr-mods follow and tab bugs", cwd: "/u/sysadmin", foreground: { cwd: "/u/git/herdr-mods" }, labels: { "chat.tab": "tbA" }, program: { name: "Claude Code", icon: "icons/claude.svg", tint: false } }];
  assert.deepEqual(tabEntry(tab, space, panes, terms), {
    key: "tbA", tab: "tbA", space: "sp1", machine: null, tabName: "1", spaceName: "herdr-mods",
    title: "Herdr-mods follow and tab bugs", project: "herdr-mods", program: { name: "Claude Code", icon: "icons/claude.svg", tint: false }, chat: true,
  });
});

test("tabEntry: a shell's tab: its program's name when the title is a path; a remote space's machine", () => {
  const e = tabEntry({ id: "njv/tbB", name: "3" }, { id: "njv/sp2", name: "projects", machine: "njv-cachyos-default" },
    [{ tab: "njv/tbB", terminal: "njv/t5", title: "~/git/hayami", program: { name: "zsh", icon: null } }],
    [{ address: "njv/t5", title: "~/git/hayami", cwd: "/home/me/git/hayami", program: { name: "zsh", icon: null } }]);
  assert.equal(e.title, "zsh");
  assert.equal(e.project, "hayami");
  assert.equal(e.machine, "njv-cachyos-default");
});

test("recordTab: the shown tab moves to the front; the list is capped", () => {
  let o = [];
  o = recordTab(o, { key: "a" }, 1);
  o = recordTab(o, { key: "b" }, 2);
  o = recordTab(o, { key: "a" }, 3);
  assert.deepEqual(o.map((e) => [e.key, e.at]), [["a", 3], ["b", 2]]);
  for (let i = 0; i < 100; i++) o = recordTab(o, { key: `k${i}` }, i);
  assert.equal(o.length, 60);
});

test("liveOrder: recorded tabs in their order with today's details; gone ones out; new ones after", () => {
  const order = [{ key: "b", title: "old", at: 5 }, { key: "gone", at: 4 }, { key: "a", at: 3 }];
  const got = liveOrder(order, [{ key: "a", title: "A" }, { key: "b", title: "B" }, { key: "c", title: "C" }]);
  assert.deepEqual(got.map((e) => [e.key, e.title, e.at]), [["b", "B", 5], ["a", "A", 3], ["c", "C", 0]]);
});

test("switcherList: the shown tab first, then everything by when it was last shown, other windows included", () => {
  const own = [{ key: "a", at: 9 }, { key: "b", at: 5 }, { key: "c", at: 1 }];
  const others = [{ window: { title: "Work window" }, order: [{ key: "w1", at: 7 }, { key: "w2", at: 2 }] }];
  assert.deepEqual(switcherList(own, others).map((e) => e.key), ["a", "w1", "b", "w2", "c"]);
});

test("tabEntry: a title that's only the terminal's address falls back to the program's name", () => {
  const e = tabEntry({ id: "tbD", name: "4" }, space, [{ tab: "tbD", terminal: "t2d", title: "t2d" }], [{ address: "t2d", title: "t2d", cwd: "/u/git/ag-scripts", program: { name: "zsh" } }]);
  assert.equal(e.title, "zsh");
  assert.equal(e.project, "ag-scripts");
});

test("tabEntry: a chat whose agent shares its stack is titled after the agent's conversation (spec 027)", () => {
  const tab = { id: "tbN", name: "Sky color question" };
  const panes = [
    { tab: "tbN", pane: "pC", mod: "ushi-naruse", title: "ushi-naruse", focused: true, stack: { id: "s1", index: 1, shown: true } },
    { tab: "tbN", pane: "pA", terminal: "t2", title: "Sky color question", stack: { id: "s1", index: 2, shown: false } },
  ];
  const terms = [{ address: "t2", title: "Sky color question", cwd: "/tmp", labels: { "ushi.chat": "pC" }, program: { name: "Claude Code", icon: null } }];
  const e = tabEntry(tab, space, panes, terms);
  assert.equal(e.title, "Sky color question");
  assert.equal(e.program.name, "Claude Code");
  assert.equal(e.chat, true);
});

test("tabEntry: a chat with no agent found goes by its tab's name, else \"Chat\", never the mod's folder name", () => {
  const panes = [{ tab: "tbM", pane: "pC", mod: "ushi-naruse", title: "ushi-naruse", focused: true }];
  assert.equal(tabEntry({ id: "tbM", name: "Fruit naming request" }, space, panes, []).title, "Fruit naming request");
  assert.equal(tabEntry({ id: "tbM", name: "4" }, space, panes, []).title, "Chat");
});
