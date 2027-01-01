// Web host (spec 050 D4): spaces and tabs as the page shows them, from the grouped
// terminal list (frames.js groupTerminals). Pure.

/**
 * [{ key, machine, name, tabs: [{ key, name, terminals }] }]: one entry per space and
 * machine, its tabs in the order their terminals come, and a tab's terminals with
 * an agent first (the one a tab opens to).
 */
export function tabsModel(groups, { agentsOnly = false } = {}) {
  const out = [];
  for (const g of groups ?? []) {
    for (const s of g.spaces ?? []) {
      const terms = agentsOnly ? s.terminals.filter((t) => t.app) : s.terminals;
      if (!terms.length) continue;
      const tabs = new Map();
      for (const t of terms) {
        const name = t.tab || "1";
        if (!tabs.has(name)) tabs.set(name, []);
        tabs.get(name).push(t);
      }
      const key = `${g.machine ?? ""}/${s.name}`;
      out.push({
        key, machine: g.machine ?? null, name: s.name,
        tabs: [...tabs.entries()].map(([name, list]) => ({
          key: `${key}/${name}`, name,
          terminals: [...list.filter((t) => t.app), ...list.filter((t) => !t.app)],
        })),
      });
    }
  }
  return out;
}

/** The space and tab an entry is in (by its address, or a mod pane's pane id), or null. */
export function whereIs(model, address, pane = null) {
  for (const s of model) for (const t of s.tabs) if (t.terminals.some((x) => (address && x.address === address) || (pane && x.pane === pane))) return { space: s, tab: t };
  return null;
}

const machineOf = (address) => (String(address ?? "").includes("/") ? String(address).split("/")[0] : null);

/**
 * Spaces and tabs as the desktop window has them (herdr-app ls, ushineko spec 012),
 * with the core's facts about each terminal (title, folder, status: the grouped list).
 * Settled tabs are left out, as the desktop's lists leave them out. A tab's panes come
 * in the window's order: terminals then mod panes, each with its nested-tab `stack`
 * ({ id, index, shown }) and `paneName`. The same shape as tabsModel, plus `id`s.
 */
export function tabsFromApp(app, groups, { agentsOnly = false } = {}) {
  const facts = new Map();
  for (const g of groups ?? []) for (const s of g.spaces ?? []) for (const t of s.terminals ?? []) facts.set(t.address, t);
  const out = [];
  for (const sp of app?.spaces ?? []) {
    const tabs = [];
    for (const tab of sp.tabs ?? []) {
      if (tab.settled) continue;
      const entries = [
        ...(tab.terminals ?? []).map((t) => {
          const f = facts.get(t.terminal) ?? {};
          return {
            ...f, address: t.terminal, pane: t.pane, paneName: t.pane_name ?? null, stack: t.stack ?? null,
            machine: f.machine ?? machineOf(t.terminal), space: sp.name, tab: tab.name,
            app: f.app ?? t.app ?? null, status: f.status ?? (typeof t.status === "string" ? t.status : t.status?.state ?? null),
            title: f.title || t.pane_name || "",
          };
        }),
        ...(tab.mods ?? []).map((m) => ({
          address: null, mod: m.mod, props: m.props ?? {}, pane: m.pane, paneName: m.pane_name ?? null, stack: m.stack ?? null,
          machine: sp.machine ?? null, space: sp.name, tab: tab.name, app: null, status: null, title: m.pane_name || m.mod,
        })),
      ].filter((e) => !agentsOnly || e.app);
      if (!entries.length) continue;
      tabs.push({ key: `${sp.id}/${tab.id}`, id: tab.id, name: tab.name, terminals: entries });
    }
    if (tabs.length) out.push({ key: sp.id, id: sp.id, machine: sp.machine ?? null, name: sp.name, folder: sp.folder ?? null, tabs });
  }
  return out;
}

/** The entry a tab opens to: the member its window shows, else the first. */
export const leadOf = (tab) => tab.terminals.find((t) => t.stack?.shown) ?? tab.terminals[0];

/** A tab's entries grouped as the window holds them: nested-tab stacks (by index) and single panes. */
export function panesOf(tab) {
  const out = [], stacks = new Map();
  for (const t of tab.terminals) {
    if (!t.stack) { out.push({ stack: null, members: [t] }); continue; }
    let g = stacks.get(t.stack.id);
    if (!g) { g = { stack: t.stack.id, members: [] }; stacks.set(t.stack.id, g); out.push(g); }
    g.members.push(t);
  }
  for (const g of stacks.values()) g.members.sort((a, b) => a.stack.index - b.stack.index);
  return out;
}
