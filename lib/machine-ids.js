// Machines by their herdr-core id, the one name every window agrees on.
// A machine's name (`spaces()[i].machine`, a viewer's `on`) belongs to the window
// that uses it: Herdr on the Mac calls linux-desktop's work core "linux-desktop-work",
// Herdr on linux-desktop's work home calls it null (this computer). Mod props are
// shared through the space's core unchanged, so a prop that must mean the same
// machine in every window carries the core id beside the name.
// Pure except loadCoreMap, which is handed the `hc` function from "herdr".

/** { local: this window's core id, names: { name: core id } } from `hc server status --json`
 *  and `hc machine ls --json` output (text). Unparsable or failed output gives nulls / {}. */
export function coreMap(statusText, machinesText) {
  const parse = (t) => { try { return JSON.parse(t); } catch { return null; } };
  const local = parse(statusText)?.core?.id ?? null;
  const names = {};
  for (const m of parse(machinesText)?.machines ?? []) if (m?.name && m?.id) names[m.name] = m.id;
  return { local, names };
}

/** The core id of the machine this window calls `name` (null: this computer), or null if unknown. */
export function coreIdFor(map, name) {
  if (!map) return null;
  return name == null || name === "" ? map.local : (map.names[name] ?? null);
}

/** This window's name for core `id`: null for this computer, a machine name, or
 *  undefined when this window doesn't know that core. */
export function machineFor(map, id) {
  if (!map || !id) return undefined;
  if (id === map.local) return null;
  const hit = Object.entries(map.names).find(([, v]) => v === id);
  return hit ? hit[0] : undefined;
}

/** Where a viewer's file is, in this window's names: the core id when this window
 *  knows it, else the name the opener gave (`on`, tabs from before core ids).
 *  undefined: the file is on another computer this window has no machine for (the
 *  opener's own computer, `on` null, which here would wrongly mean this one). */
export function resolveOn(map, { on = null, core = null } = {}) {
  const name = machineFor(map, core);
  if (name !== undefined) return name;
  return core && map?.local && on == null ? undefined : on;
}

let cached = null, cachedAt = 0;
/** The core map for this window, from `hc` (the herdr function); cached for a minute. */
export async function loadCoreMap(hc) {
  if (cached && Date.now() - cachedAt < 60000) return cached;
  const [s, m] = await Promise.all([
    hc(["server", "status", "--json"]).catch(() => null),
    hc(["machine", "ls", "--json"]).catch(() => null),
  ]);
  const map = coreMap(s?.code === 0 ? s.stdout : "", m?.code === 0 ? m.stdout : "");
  if (map.local) { cached = map; cachedAt = Date.now(); }
  return map;
}
