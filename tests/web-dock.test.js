// The desktop's dock as the web host draws it (spec 050 D2), from a layout's shape.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dockFromLayout } from "../web/bridge/dock.js";

const block = (id, mod) => ({ id, type: "block", content: { mod } });
// The shape of the operator's terminals-dock layout (2027-01-01), trimmed.
const LAYOUT = {
  id: "root", type: "column", children: [
    block("spaces-bar", "spaces-bar"),
    { id: "work", type: "column", children: [
      { id: "body", type: "row", children: [
        { id: "main-col", type: "column", children: [
          { id: "main", type: "block" },
          { id: "dock-bottom", type: "column", children: [
            block("dock-bottom-tabs", "dock-tabs"),
            { id: "dock-bottom-stack", type: "stack", children: [
              { id: "dock-bottom-panels", type: "column", children: [
                { id: "dock-bottom-navgit", type: "row", children: [block("b-nav", "nav"), block("b-git", "git")] },
                block("b-hayami", "hayami"),
              ] },
              block("dock-bottom-mod-viewer", "jira-viewer"),
            ] },
          ] },
        ] },
        { id: "dock-right", type: "column", children: [
          block("dock-right-tabs", "dock-tabs"),
          { id: "dock-right-stack", type: "stack", children: [
            { id: "dock-right-panels", type: "column", children: [block("r-nav", "nav"), block("r-git", "git"), block("r-hayami", "hayami")] },
            block("dock-right-mod-viewer", "jira-viewer"),
          ] },
        ] },
      ] },
    ] },
  ],
};

test("the right dock is the column, the bottom dock the bottom, rows as laid out", () => {
  const d = dockFromLayout(LAYOUT);
  assert.deepEqual(d.column, { rows: [["nav"], ["git"], ["hayami"]], tabs: ["jira-viewer"] });
  assert.deepEqual(d.bottom, { rows: [["nav", "git"], ["hayami"]], tabs: ["jira-viewer"] });
});

test("the tab strip is never a panel", () => {
  const d = dockFromLayout(LAYOUT);
  assert.ok(!d.column.rows.flat().includes("dock-tabs"));
  assert.ok(!d.bottom.tabs.includes("dock-tabs"));
});

test("a layout with one dock lends it to the other", () => {
  const onlyBottom = structuredClone(LAYOUT);
  onlyBottom.children[1].children[0].children.pop(); // drop dock-right
  const d = dockFromLayout(onlyBottom);
  assert.deepEqual(d.column.rows, [["nav"], ["git"], ["hayami"]]);
  assert.deepEqual(d.bottom.rows, [["nav", "git"], ["hayami"]]);
});

test("a layout without a dock gets nav, git and hayami", () => {
  const d = dockFromLayout({ id: "root", type: "column", children: [block("main", null)] });
  assert.deepEqual(d.column.rows, [["nav"], ["git"], ["hayami"]]);
  assert.deepEqual(d.bottom.rows, [["nav", "git"], ["hayami"]]);
  assert.deepEqual(dockFromLayout(null).column.tabs, []);
});

test("a block hidden in the layout is left out; a hidden dock is still read", () => {
  const l = structuredClone(LAYOUT);
  const walk = (n) => { if (n.content?.mod === "hayami") n.hidden = true; if (n.id === "dock-bottom") n.hidden = true; (n.children ?? []).forEach(walk); };
  walk(l);
  const d = dockFromLayout(l);
  assert.deepEqual(d.column.rows, [["nav"], ["git"]]);
  assert.deepEqual(d.bottom.rows, [["nav", "git"]]);
});
