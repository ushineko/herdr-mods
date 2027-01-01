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

/** The space and tab an address is in, or null. */
export function whereIs(model, address) {
  for (const s of model) for (const t of s.tabs) if (t.terminals.some((x) => x.address === address)) return { space: s, tab: t };
  return null;
}
