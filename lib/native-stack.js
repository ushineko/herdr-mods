// Native nested tabs (spec 023; the app fork's spec 001): what the strip shows,
// from `panes()` entries. Pure: plain data in and out.
//
// A fork window's `panes()` gives every member of a stack `stack: { id, index,
// shown }` (null outside a stack); a released window's entries have no `stack`
// key at all.

/** Whether the app has native stacks: its `panes()` entries carry a `stack` key. */
export const isNative = (entry) => Boolean(entry) && Object.prototype.hasOwnProperty.call(entry, "stack");

/**
 * Whether nested-tabs drives pane `entry` natively: a fork window, and the pane is
 * on this window's own machine (its id has no machine part) or already in a
 * native stack. Another machine's pane keeps label-based nested tabs, so a window
 * there still running the released app isn't left with a stack it can't switch
 * (spec 023: a linux-desktop window converted a Mac chat's tabs).
 */
export const nativeHere = (entry) => isNative(entry) && (Boolean(entry.stack) || !String(entry.pane ?? "").includes("/"));

/** The members of pane `pane`'s stack, in order ([] outside a stack). */
export function stackMembers(all, pane) {
  const me = (all ?? []).find((p) => p.pane === pane);
  if (!me?.stack) return [];
  return all.filter((p) => p.stack?.id === me.stack.id).sort((a, b) => a.stack.index - b.stack.index);
}

/** The member this window shows (else the first). */
export const shownMember = (members) => members.find((m) => m.stack?.shown) ?? members[0] ?? null;

/** The member `step` places from the shown one, wrapping; null with fewer than two. */
export function stepMember(members, step) {
  if (members.length < 2) return null;
  const at = Math.max(0, members.findIndex((m) => m.stack?.shown));
  return members[(((at + step) % members.length) + members.length) % members.length];
}

/**
 * Chat members and their agents' members, each pair drawn as one split chip
 * (spec 021 D2, spec 023 D3, spec 041): `groups` holds { chat, agent } for each
 * ushi-naruse member whose agent (the terminal labelled `ushi.chat` with that
 * chat's pane id) is also a member; `chat` and `agent` are the first pair (null
 * when none), `rest` the unpaired members in order.
 */
export function stripGroups(members, terminals) {
  const local = (id) => String(id ?? "").slice(String(id ?? "").lastIndexOf("/") + 1);
  // Every chat with its agent's member (spec 041: a pane's + nests more than one).
  const groups = [];
  for (const chat of members.filter((m) => m.mod === "ushi-naruse")) {
    const agent = members.find((m) => m.terminal && !groups.some((g) => g.agent === m)
      && local((terminals ?? []).find((t) => t.address === m.terminal)?.labels?.["ushi.chat"]) === local(chat.pane));
    if (agent) groups.push({ chat, agent });
  }
  const paired = new Set(groups.flatMap((g) => [g.chat, g.agent]));
  return { chat: groups[0]?.chat ?? null, agent: groups[0]?.agent ?? null, groups, rest: members.filter((m) => !paired.has(m)) };
}
