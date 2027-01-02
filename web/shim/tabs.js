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
      ];
      foldChats(entries, facts, sp, tab);
      const kept = entries.filter((e) => !e.gone && (!agentsOnly || e.app));
      if (!kept.length) continue;
      tabs.push({ key: `${sp.id}/${tab.id}`, id: tab.id, name: tab.name, terminals: kept });
    }
    if (tabs.length) out.push({ key: sp.id, id: sp.id, machine: sp.machine ?? null, name: sp.name, folder: sp.folder ?? null, tabs });
  }
  return out;
}

// A chat pane (ushi-naruse, props.terminal: its agent) and its agent are one thing in
// the page: the agent, shown as its chat (049 D2, Chat | Terminal). The agent's entry
// takes the chat pane's place (its nested-tab slot, shown as the chat is); an agent
// whose terminal isn't in this tab (a chat's hidden terminal) gets an entry here.
const CHAT = "ushi-naruse";
// A chat pane's props are its machine's own: in a space on another machine its bare
// `t5r` is that machine's, as the window's own addresses (`machine/t5r`) say.
const onMachine = (address, machine) => (machine && !String(address).includes("/") ? `${machine}/${address}` : String(address));
function foldChats(entries, facts, sp, tab) {
  for (const e of entries) {
    if (e.mod !== CHAT || !e.props?.terminal) continue;
    const address = onMachine(e.props.terminal, sp.machine);
    const agent = entries.find((x) => x.address === address);
    if (agent) {
      agent.chatPane = e.pane;
      if (e.stack) { agent.stack = { ...e.stack }; }
      agent.paneName = agent.paneName ?? e.paneName;
      e.gone = true;
      continue;
    }
    const f = facts.get(address) ?? {};
    Object.assign(e, {
      ...f, address, mod: null, chatPane: e.pane, machine: f.machine ?? machineOf(address),
      space: sp.name, tab: tab.name, app: f.app ?? "claude-code", title: f.title || e.paneName || "",
    });
  }
  // A folded pair leaves the stack with one member: no longer a set of nested tabs.
  const counts = new Map();
  for (const e of entries) if (!e.gone && e.stack) counts.set(e.stack.id, (counts.get(e.stack.id) ?? 0) + 1);
  for (const e of entries) if (!e.gone && e.stack && counts.get(e.stack.id) === 1) e.stack = null;
}

// The agents' names as the chat's header gives them (ushi-naruse AGENTS), by herdr's app.
const AGENT_NAMES = { "claude-code": "Claude Code", claude: "Claude Code", codex: "Codex", antigravity: "Antigravity", opencode: "OpenCode" };

/**
 * A pane's name in the tab's strip, as the desktop's nested-tab strip names it: an agent
 * shown as its chat by its agent ("Claude Code chat", nested-tabs' chat chip); else
 * (stack.js label) a name given to the nested tab, the pane's name, an agent's session
 * title or its app, the terminal's title, the program it runs.
 */
export const entryLabel = (x) => (x.chatPane ? `${AGENT_NAMES[x.app] ?? "Agent"} chat` : null)
  || x.tabTitle || x.paneName || (x.app ? (x.title || x.app) : x.title) || x.program || x.mod || x.address;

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
