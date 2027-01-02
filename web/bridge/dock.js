// Web host (spec 050 D2): the desktop's dock, read from its layout file, as the page
// draws it. Pure: a layout's JSON in, { column, bottom } out, each
// { rows: [[mod, ...], ...], tabs: [mod, ...] }: rows of panels (mods side by side
// in a row, rows stacked), and the dock's other mod tabs.
//
// In the desktop layout a dock is a column holding its tab strip (the dock-tabs mod)
// and a stack: the stack's first child holds the panels (a column of rows and
// blocks, or one row), and its other children are the other tabs' blocks.

const FALLBACK = {
  column: { rows: [["nav"], ["git"], ["hayami"]], tabs: [] },
  bottom: { rows: [["nav", "git"], ["hayami"]], tabs: [] },
};
const TAB_STRIP = "dock-tabs";

const modOf = (n) => n?.mod ?? (n?.content && typeof n.content === "object" ? n.content.mod : null) ?? null;
const kids = (n) => (Array.isArray(n?.children) ? n.children : []);
// A block hidden in the layout ("hidden": true) isn't drawn on the desktop: nor here.
// (A whole dock may be hidden on the desktop and still be the page's: found by kids.)
const shown = (n) => kids(n).filter((c) => !c?.hidden);

function find(n, id) {
  if (!n || typeof n !== "object") return null;
  if (n.id === id) return n;
  for (const c of kids(n)) { const f = find(c, id); if (f) return f; }
  return null;
}

// The mods of every block under a node, in order.
function mods(n) {
  const m = modOf(n);
  if (m) return m === TAB_STRIP ? [] : [m];
  return shown(n).flatMap(mods);
}

function panels(n) {
  if (!n) return [];
  if (modOf(n)) return mods(n).length ? [mods(n)] : [];
  if (n.type === "row") { const r = mods(n); return r.length ? [r] : []; }
  return shown(n).flatMap((c) => (c.type === "row" ? [mods(c)].filter((r) => r.length) : panels(c)));
}

function dock(node) {
  if (!node) return null;
  const stack = kids(node).find((c) => c.type === "stack");
  if (!stack) { const rows = panels(node); return rows.length ? { rows, tabs: [] } : null; }
  const [first, ...rest] = shown(stack);
  const rows = panels(first);
  const tabs = rest.flatMap(mods).filter((m) => !rows.flat().includes(m));
  return rows.length ? { rows, tabs } : null;
}

/** The dock as a column (the desktop's right dock) and along the bottom. */
export function dockFromLayout(layout) {
  const root = layout?.root ?? layout;
  const right = dock(find(root, "dock-right"));
  const bottom = dock(find(root, "dock-bottom"));
  return {
    column: right ?? (bottom ? { rows: bottom.rows.flat().map((m) => [m]), tabs: bottom.tabs } : FALLBACK.column),
    bottom: bottom ?? (right ? { rows: [right.rows.flat()], tabs: right.tabs } : FALLBACK.bottom),
  };
}
