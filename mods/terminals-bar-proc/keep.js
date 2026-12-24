// Closing a tab that holds a chat's agent would end that session (spec 008 R12), so
// the tab bar's × asks first (spec 038): the agent is in the chat's tab (a native
// stack's member, or split beside it) or in the chat's partner tab (spec 021). Once
// confirmed, the chat's tab and its partner close together.

import { panes, spaces, terminals, run, shared, setShared, openOverlay } from "herdr";
import { agentsToKeep, returnTab, noteShown, SHOWN_KEY } from "./lib/chat-entries.js";
import { chatPairs, partnerOf, moveIndex } from "./lib/chat-stack.js";

const wait = (cx, ms) => new Promise((done) => cx.timer.after(ms, () => done()));

const historyOf = (space) => shared(SHOWN_KEY)?.[space] ?? [];
const record = (space, history) => setShared(SHOWN_KEY, { ...(shared(SHOWN_KEY) ?? {}), [space]: history });

/**
 * Records the shown space's shown tab (SHOWN_KEY). When the tab recorded last there
 * has closed some other way (a key, its program exiting), the app showed a neighbour
 * of its choosing: the tab shown before it comes back instead.
 */
// Which side of a chat pair (spec 021) was shown last, by the chat's tab id: "chat"
// or "term" (its hidden partner, the agent's pane and nested tabs).
const SIDE_KEY = "terminals-bar.pair-side";

function noteSide(tab) {
  const pairs = chatPairs(terminals());
  const chat = pairs.get(tab.id)?.chat ?? ([...pairs.values()].some((v) => v.chat === tab.id) ? tab.id : null);
  if (!chat) return;
  const side = pairs.has(tab.id) ? "term" : "chat";
  const all = shared(SIDE_KEY) ?? {};
  if (all[chat] !== side) setShared(SIDE_KEY, { ...all, [chat]: side });
}

/** Shows tab `id` from the bar: a chat's tab shows the side of its pair shown last. */
export function openTab(id) {
  const partner = [...chatPairs(terminals())].find(([, v]) => v.chat === id);
  const shown = (x) => spaces().some((s) => s.tabs?.some((t) => t.id === x && t.active));
  if (partner && shared(SIDE_KEY)?.[id] === "term" && !shown(id) && !shown(partner[0])) {
    setShared("nested-tabs.chat-side", { terminal: partner[1].terminal, at: Date.now() });
    run("tab.select", { id: partner[0] });
    return;
  }
  run("tab.select", { id });
}

export function followShown() {
  const space = spaces().find((s) => s.active);
  const tab = space?.tabs?.find((t) => t.active);
  if (!tab) return;
  noteSide(tab);
  const history = historyOf(space.id);
  if (history[0] === tab.id) return;
  const open = new Set(spaces().flatMap((s) => (s.tabs ?? []).map((t) => t.id)));
  if (history[0] && !open.has(history[0])) {
    const back = returnTab(space.tabs, history[0], history);
    if (back && back !== tab.id) {
      run("tab.select", { id: back });
      record(space.id, noteShown(history, back, open));
      return;
    }
  }
  record(space.id, noteShown(history, tab.id, open));
}

/**
 * Before the shown tab closes, shows the tab shown before it (else a visible
 * neighbour) and waits for it: the app would pick a neighbour itself, a chat's hidden
 * (settled) terminal tab included, which flashed up until the chat sent it back.
 */
export async function leaveTab(tab, cx, skip = []) {
  const space = spaces().find((s) => s.tabs?.some((t) => t.id === tab));
  const tabs = (space?.tabs ?? []).filter((t) => t.id === tab || !skip.includes(t.id));
  if (!tabs.find((t) => t.id === tab)?.active) return;
  const next = returnTab(tabs, tab, historyOf(space.id));
  if (!next) return;
  run("tab.select", { id: next });
  const shown = () => spaces().some((s) => s.tabs?.some((t) => t.id === next && t.active));
  for (let i = 0; i < 20 && !shown(); i++) await wait(cx, 50);
}

/**
 * Closes tab `tab` (of `space`, named `name`). A tab with a chat's agent in it, or a
 * chat with a partner tab, asks first (spec 038); the rest close at once.
 */
export function closeTab(tab, space, name, cx) {
  const partner = partnerOf(chatPairs(terminals()), tab);
  const agents = partner ? [partner.terminal] : agentsToKeep(tab, panes(), terminals());
  if (!agents.length) {
    cx.spawn(async (cx) => { await leaveTab(tab, cx); run("tab.close", { id: tab }); });
    return;
  }
  const names = [...new Set(agents.map((a) => agentName(terminals().find((t) => t.address === a))))];
  const tabsLeft = spaces().find((s) => s.id === space)?.tabs?.filter((t) => t.id !== tab && t.id !== partner?.tab).length ?? 0;
  openOverlay({ mod: "terminals-bar-proc", kind: "dialog", width: 420, height: 190,
    props: { menu: "close-pair", chat: tab, partner: partner?.tab ?? null, name, agent: names.join(" and "), last: tabsLeft === 0 } });
}

// An agent's name for the close dialog: its program's slug as words ("Claude Code").
function agentName(term) {
  const raw = term?.program?.name || term?.name || "";
  if (/^[a-z0-9]+(-[a-z0-9]+)+$/.test(raw)) return raw.split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
  return raw || "the agent";
}

/**
 * Closes chat tab `chat` and its partner tab `partner`, if any (spec 038 R3): a tab
 * outside them is shown first, then the partner closes, then the chat. Either may
 * have closed meanwhile; what is still open closes.
 */
export async function closePair(chat, partner, cx) {
  const open = (id) => spaces().some((s) => s.tabs?.some((t) => t.id === id));
  await leaveTab(chat, cx, [partner]);
  if (partner) await leaveTab(partner, cx, [chat]);
  if (partner && open(partner)) run("tab.close", { id: partner, confirmed: true });
  if (open(chat)) run("tab.close", { id: chat, confirmed: true });
}

/**
 * Moves the shown tab one place left (-1) or right (1) among the tabs the bar draws
 * (spec 021): a chat's partner tab shown moves its chat's tab, and hidden tabs are
 * passed over, so a move is always seen.
 */
export function moveShown(by) {
  const space = spaces().find((s) => s.active);
  const shown = space?.tabs?.find((t) => t.active);
  if (!shown) return;
  const pairs = chatPairs(terminals());
  const id = pairs.get(shown.id)?.chat ?? shown.id;
  const index = moveIndex(space.tabs, id, by, new Set(pairs.keys()));
  if (index != null) run("tab.move", { id, index });
}
