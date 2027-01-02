// Nested tabs (pane stacks) for the Herdr app.
//
// Used three ways, told apart by props:
//   - pane header ({ pane, terminal } from the layout): the strip of tabs
//   - popup menu  ({ menu: "tab" | "new", pane, base, target? })
//   - rename dialog ({ rename: true, target, value })
//   - close-chat dialog ({ closePair: true, chat, agent, name }), spec 041
//   - project dialog ({ project: true, space }), spec 045
//
// Mouse: click a tab to show it, double-click to rename, middle-click to
// close, right-click for its menu, wheel over the strip to cycle, drag a tab
// onto another to reorder. "+" adds a shell; right-click "+" to start an agent.
// Keys (keys.json): nested-tabs.add / .next / .prev / .close.

import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { panes, terminals, spaces, props, run, home, theme, focused, nextCommand, openOverlay, closeOverlay, knownAgents, checking, notify, setShared, shared, pickFolder, window as win } from "herdr";
import * as S from "./stack.js";
import * as Panel from "./panel.js";
import * as Chat from "./chat.js";
import * as Project from "./project.js";
import { stripEntries, stepEntry } from "./lib/chat-stack.js";
import { nativeHere, stackMembers, stepMember, stripGroups } from "./lib/native-stack.js";
import * as Native from "./native.js";
import { machineColor } from "./lib/machine-color.js";
import { nameProblem, chatChoices } from "./lib/project.js";

// The + menus' agent and chat entries, per machine (spec 041): kept in shared state
// across restarts, looked up again once per run (lookedUp) and written only on change.
const MENU_CACHE = "nested-tabs.menu-entries";
const lookedUp = new Set();
// An empty answer (a machine not reachable now, nothing installed yet) is shown but
// not kept, and asked again on the next open, as before.
function remember(key, value) {
  if (!value?.length) return;
  lookedUp.add(key);
  const all = shared(MENU_CACHE) ?? {};
  if (JSON.stringify(all[key]) !== JSON.stringify(value)) setShared(MENU_CACHE, { ...all, [key]: value });
}

// The folder New project made its last project in (spec 045).
const PROJECT_PARENT = "nested-tabs.project-parent";

// Each pane header's size (≈ its pane's width), for sizing the panel split.
const sizes = new Map();

const ICON = (name) => `mods/nested-tabs/${name}.svg`;

function short(cwd) {
  if (!cwd) return "";
  const h = home();
  if (cwd === h) return "~";
  return cwd.split("/").filter(Boolean).pop() ?? cwd;
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

// The shown chip's colour: the accent, or the machine's colour in a remote space, as
// the tab bar marks its shown tab (lib/machine-color.js).
function chipColor(tab) {
  const t = theme();
  const all = spaces();
  const machine = all.find((s) => s.tabs?.some((x) => x.id === tab))?.machine;
  return (machine && machineColor(machine, all.map((s) => s.machine))) || t.accent;
}

// A chat's stack (spec 021): the agent's own terminal first, as the strip's split chip
// draws it, then the rest in the stack's order.
const agentFirst = (list) => [...list.filter((m) => m.base), ...list.filter((m) => !m.base)];

// The shown chip: a tint and a bar along its top in `hl`, as the tab bar's shown tab.
const shownChip = (el, hl, t) => el.relative().bg(hl + "24").border_color(hl + "66").text_color(t.foreground)
  .child(div().absolute().top(0).left(6).right(6).h(2).rounded_b(2).bg(hl));

// Chats whose header this mod draws in the pane's row (ushi-naruse publishes what it
// says, "ushi-naruse.heads"; the panes drawn so go to "nested-tabs.folded" and those
// chats leave out their own title row). Filled while drawing, shared by every copy.
const folded = new Set();
const NARUSE_ICON = (name) => `mods/ushi-naruse/icons/${name}.svg`;

function publishFolded() {
  const live = new Set(panes().map((p) => p.pane));
  const list = [...folded].filter((p) => live.has(p)).sort();
  const was = shared("nested-tabs.folded");
  if (JSON.stringify(list) !== JSON.stringify(Array.isArray(was) ? was : [])) setShared("nested-tabs.folded", list);
}

// Several copies get each key command; only the first within a moment acts.
let lastCommand = { name: "", at: 0 };

export default class NestedTabs extends View {
  init(_props, cx) {
    const p = props() ?? {};
    if (p.menu) return this.initMenu(cx);
    if (p.rename) return this.initRename(cx);
    if (p.closePair) return this.initClosePair(cx);
    if (p.project) return this.initProject(cx);
    this.applied = undefined;
    this.drag = null;
    this.over = null;
    this.wheel = 0;
    // The strip scrolls when its tabs don't fit (#9); the shown one is revealed.
    this.scroll = ScrollHandle.new();
    this.revealed = null;
    // Requests older than this copy were for a copy that no longer exists.
    this.seenRequest = Date.now();
    if (checking()) return;
    S.prune();
    // herdr-mods' web host (its spec 052) runs this header too, with window() saying
    // web: the window's housekeeping (ending agents, labels, settling, converting
    // stacks) stays the desktop window's own, so a copy in a page never does it.
    const housekeeping = win()?.web !== true;
    // Agents whose chat pane was closed end (spec 008); whether this pane's machine
    // can show a chat (for Open as chat).
    if (housekeeping) cx.timer.every(2000, () => { Chat.sweep(); });
    cx.timer.every(250, () => {
      publishFolded();
      S.expireChatSide();
      // Label-based nested tabs seen on a fork window become native (spec 023 D2).
      if (this.convertWanted && housekeeping) {
        const w = this.convertWanted;
        this.convertWanted = null;
        Native.convert(w.pane, w.base);
      }
    });
    cx.spawn(async (cx) => { const b = this.base(); if (b && await Chat.check(b)) cx.notify(); });
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        try { await this.command(c, cx); } catch (e) { notify({ title: `nested-tabs.${c} failed`, body: String(e), level: "error" }); }
        cx.notify();
      }
    });
  }

  // ---- pane header -------------------------------------------------------

  base() {
    const p = props() ?? {};
    return p.terminal ?? panes().find((x) => x.pane === p.pane)?.terminal ?? null;
  }

  async command(c, cx) {
    const pane = props()?.pane, base = this.base();
    const f = focused();
    const now = Date.now();
    // A project tab (spec 045): one dialog, whatever has the focus.
    if (c === "project") {
      if (lastCommand.name === c && now - lastCommand.at < 120) return;
      lastCommand = { name: c, at: now };
      Project.dialog(f?.space);
      return;
    }
    // Focus in a layout terminal block (a dock): hand the key to dock-tabs.
    if (f && !f.pane && f.terminal) {
      if (lastCommand.name === c && now - lastCommand.at < 120) return;
      lastCommand = { name: c, at: now };
      setShared("dock-tabs.cmd", { c, at: now });
      return;
    }
    // Close this pane also works on a mod pane (a viewer), which has no terminal.
    if (c === "close-pane" && pane && !base && f?.pane === pane) { Chat.closePane(pane, cx); return; }
    // A chat standing for a stack (spec 021): its keys step and add in that stack.
    const behind = pane && !base && f?.pane === pane ? Chat.stackOfChat(pane) : null;
    if (behind && ["next", "prev", "add"].includes(c)) {
      if (lastCommand.name === c && now - lastCommand.at < 120) return;
      lastCommand = { name: c, at: now };
      if (c === "add") S.add(behind.pane, behind.base);
      else this.step(behind.pane, behind.base, { chatPane: pane }, "chat", c === "next" ? 1 : -1);
      return;
    }
    // A fork window's own stacks (spec 023): the keys drive the app's stack.
    const entry = pane ? panes().find((p) => p.pane === pane) : null;
    if (f?.pane === pane && nativeHere(entry) && ["next", "prev", "add", "close", "move-left", "move-right"].includes(c)) {
      if (lastCommand.name === c && now - lastCommand.at < 120) return;
      lastCommand = { name: c, at: now };
      const members = stackMembers(panes(), pane);
      if (c === "add") Native.add(pane, null);
      else if (!members.length) return;
      else if (c === "next" || c === "prev") { const m = stepMember(members, c === "next" ? 1 : -1); if (m) Native.show(m.pane); }
      else if (c === "close") Native.close(pane);
      else Native.moveBy(pane, c === "move-left" ? -1 : 1);
      return;
    }
    if (!pane || !base || f?.pane !== pane) return;
    if (lastCommand.name === c && now - lastCommand.at < 120) return;
    lastCommand = { name: c, at: now };
    if (c === "panel") await Panel.toggle(cx, "right", sizes);
    else if (c === "panel-portrait") await Panel.toggle(cx, "portrait", sizes);
    else if (c === "add") S.add(pane, base);
    else if (c === "move-left" || c === "move-right") {
      // Behind a chat the agent's own terminal is half of the chat's chip: it doesn't move.
      const shown = S.shownOf(pane, base);
      if (!(shown === base && Chat.pairOfStack(base))) S.move(pane, base, shown, c === "move-left" ? -1 : 1);
    }
    // Chats (spec 008): a new chat (the first agent the + menu offers), Open as chat,
    // and the × (a chat's terminal hides behind it; anything else closes).
    else if (c === "chat") { const on = Chat.machineOf(pane, base); const [e] = shared(MENU_CACHE)?.[`chats:${on ?? ""}`] ?? await Chat.optionsOn(on); if (e) await Chat.open(pane, base, e.run.join(" "), e.label.replace(/^New /, "")); }
    else if (c === "open-chat") {
      const shown = S.shownOf(pane, base), term = terminals().find((t) => t.address === shown);
      // A terminal a chat already shows (after its Show terminal) goes back behind it.
      if (Chat.chatOf(term)) Chat.hideBehindChat(shown);
      // The pane's own agent hides behind its chat, nested tabs and all (spec 021 D1);
      // an agent in a nested tab gets its chat beside the pane (L2).
      else if (Chat.agentOf(term) && await Chat.check(shown)) {
        // A fork window (spec 023): the chat joins the pane's stack instead.
        if (nativeHere(panes().find((p) => p.pane === pane))) await Chat.openNative(pane, shown);
        else await Chat.openExisting(pane, shown, shown === base);
      }
    }
    else if (c === "close-pane") {
      const shown = S.shownOf(pane, base), term = terminals().find((t) => t.address === shown);
      if (Chat.chatOf(term)) Chat.hideBehindChat(shown); else Chat.closePane(pane, cx);
    }
    else if ((c === "next" || c === "prev") && Chat.pairOfStack(base)) this.step(pane, base, Chat.pairOfStack(base), "term", c === "next" ? 1 : -1);
    else if (c === "next") S.cycle(pane, base, 1);
    else if (c === "prev") S.cycle(pane, base, -1);
    else if (c === "close") {
      const shown = S.shownOf(pane, base);
      if (shown === base && S.members(pane, base).length > 1)
        notify({ title: "That's the pane's first tab", body: "Closing it closes the pane and all its tabs: use its menu or × for that.", level: "warning" });
      else S.close(pane, base, shown);
    }
  }

  // Next or previous across a chat and its stack (spec 021 D3); `side` is the one shown.
  step(pane, base, pair, side, dir) {
    const e = stepEntry(stripEntries(agentFirst(S.members(pane, base)), side, S.shownOf(pane, base)), dir);
    if (!e) return;
    if (e.kind === "chat") Chat.toChat(pair.chatTab ?? Chat.pairOfStack(base)?.chatTab, pair.chatPane);
    else S.select(pane, base, e.address);
  }

  // Make the pane show what the shared state says.
  reconcile(pane, base) {
    const want = S.shownOf(pane, base);
    // What the focused pane really shows: a tab shown again (a chat's partner tab, spec
    // 021) shows its pane's own terminal, and a terminal.show sent with the tab.select
    // may land first. Applied again when it differs, at most every 300 ms.
    const f = focused();
    if (f?.pane === pane && (f.shown ?? base) !== want && Date.now() - (this.appliedAt ?? 0) > 300) this.applied = null;
    if (this.applied === want) return;
    this.appliedAt = Date.now();
    const first = this.applied === undefined;
    this.applied = want;
    if (first && want === base) return;
    run("terminal.show", want === base ? { pane } : { terminal: want, pane });
  }

  menu(kind, pane, base, target, member) {
    openOverlay({ mod: "nested-tabs", kind: "popup", width: 260, props: { menu: kind, pane, base, target, member } });
  }

  button(id, icon, tip, onClick, onRight) {
    const t = theme();
    return div()
      .id(id)
      .flex_none()
      .p(4)
      .rounded(5)
      .text_color(t.dim)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); })
      .when(Boolean(onRight), (el) => el.on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); onRight(); }))
      .when(Boolean(icon), (el) => el.child(svg(ICON(icon)).size(15)));
  }

  paneButtons(me, pane, base) {
    // Open as chat (spec 008 R8): the shown terminal runs Claude Code or Codex.
    const shown = base ? S.shownOf(pane, base) : null;
    const term = shown ? terminals().find((t) => t.address === shown) : null;
    const agent = Chat.agentOf(term);
    const chat = Boolean(agent) && Chat.canOpen(shown);
    // Behind a chat (spec 021): the cow and the × go back to the chat; the × never
    // closes this pane, which would end the chat's agent.
    const pair = base ? Chat.pairOfStack(base) : null;
    if (pair) {
      return h_flex().flex_none().gap(1).items_center()
        .child(this.button(`nt-chat-${pane}`, "cow", "Back to the chat", () => Chat.toChat(pair.chatTab, pair.chatPane)))
        .child(this.button(`nt-add-${pane}`, "plus", "New nested tab (right-click: start an agent)",
          () => S.add(pane, base), () => this.menu("new", pane, base)))
        .children([this.fontTools(me)].filter(Boolean))
        .child(this.button(`nt-r-${pane}`, "split-right", "Split right", () => run("pane.split", { direction: "right", pane })))
        .child(this.button(`nt-d-${pane}`, "split-down", "Split down", () => run("pane.split", { direction: "down", pane })))
        .child(this.button(`nt-z-${pane}`, me.zoomed ? "unzoom" : "zoom", me.zoomed ? "Unzoom" : "Zoom", () => run("pane.zoom", { pane })))
        .child(this.button(`nt-x-${pane}`, "close", "Back to the chat (the chat keeps the session)", () => Chat.toChat(pair.chatTab, pair.chatPane)));
    }
    return h_flex()
      .flex_none()
      .gap(1)
      .items_center()
      // The pane's own terminal hides behind the chat with its nested tabs (spec 021 D1);
      // an agent in a nested tab gets its chat beside the pane (L2).
      // One a chat already shows (after the chat's Show terminal): back behind that chat,
      // not a second chat beside it.
      .when(chat, (el) => el.child(Chat.chatOf(term)
        ? this.button(`nt-chat-${pane}`, "cow", "Back to the chat (hides this terminal behind it)", () => Chat.hideBehindChat(shown))
        : this.button(`nt-chat-${pane}`, "cow", "Open as chat (the terminal hides; the chat's Show terminal brings it back)",
          () => (nativeHere(me) ? Chat.openNative(pane, shown) : Chat.openExisting(pane, shown, shown === base)))))
      // A native stack's member adds by pane, so a chat that's a member has "+" too.
      .when(Boolean(base) || (nativeHere(me) && Boolean(me?.stack)), (el) =>
        el.child(this.button(`nt-add-${pane}`, "plus", "New nested tab (right-click: start an agent)",
          () => (nativeHere(me) ? Native.add(pane, null) : S.add(pane, base)), () => this.menu("new", pane, base))))
      .children([this.fontTools(me)].filter(Boolean))
      .child(this.button(`nt-r-${pane}`, "split-right", "Split right", () => run("pane.split", { direction: "right", pane })))
      .child(this.button(`nt-d-${pane}`, "split-down", "Split down", () => run("pane.split", { direction: "down", pane })))
      .child(this.button(`nt-z-${pane}`, me.zoomed ? "unzoom" : "zoom", me.zoomed ? "Unzoom" : "Zoom", () => run("pane.zoom", { pane })))
      // A terminal a chat shows is hidden, not closed: the chat keeps the session (spec 008).
      .child(Chat.chatOf(term)
        ? this.button(`nt-x-${pane}`, "close", "Hide (the chat keeps the session; its Show terminal brings it back)", () => Chat.hideBehindChat(shown))
        : this.button(`nt-x-${pane}`, "close", "Close pane (all its tabs)", (cx) => Chat.closePane(pane, cx)));
  }

  programIcon(g, color) {
    if (!g?.icon) return null;
    return g.tint ? svg(g.icon).size(15).flex_none().text_color(color) : image(g.icon).w(15).h(15).flex_none();
  }

  // One pane, one terminal: the plain header (title, folder) plus "+".
  single(me, pane, base) {
    const t = theme();
    const head = me.mod === "ushi-naruse" ? shared("ushi-naruse.heads")?.[pane] : null;
    if (head) folded.add(pane); else folded.delete(pane);
    if (head) return this.chatHead(me, pane, head);
    const title = me.title || "shell";
    const where = folder(me.cwd);
    const dir = where && !title.includes(where) && !/^[~/]/.test(title) ? where : "";
    // A mod pane has no program; the chat (ushi-naruse, spec 008) shows its cow.
    const icon = me.mod === "ushi-naruse" ? svg(ICON("cow")).size(15).flex_none().text_color(t.foreground) : this.programIcon(me.program, t.foreground);
    return h_flex()
      .id(`nt-head-${pane}`)
      .size_full()
      .pl(12)
      .pr(8)
      .gap(8)
      .items_center()
      .text_size(14)
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(icon), (el) => el.child(icon))
      .child(div().flex_none().max_w(320).truncate().font_semibold().text_color(me.focused ? t.foreground : t.muted).child(title))
      .child(div().flex_1().truncate().text_color(t.dim).child(dir))
      .child(this.paneButtons(me, pane, base));
  }

  // A chat's pane: the chat's own header (agent, conversation, its tools) in this row,
  // so the pane has one header, not two. Its buttons focus the chat and run its commands.
  chatHead(me, pane, head) {
    const t = theme();
    // Standing for a stack in its hidden tab (spec 021): the strip of chat and terminals.
    const behind = Chat.stackOfChat(pane);
    const hl = chipColor(me.tab);
    // The stack behind it may be native (a fork window, spec 023): its members, and a
    // switch to them marked so the chat lets its partner tab stay shown.
    const nat = Boolean(behind) && nativeHere(panes().find((p) => p.pane === behind.pane));
    const mark = () => setShared(S.CHAT_SIDE, { terminal: behind.base, at: Date.now() });
    const list = !behind ? [] : nat
      ? stackMembers(panes(), behind.pane).filter((m) => m.pane !== behind.pane).map((p) => this.nativeEntry(p))
      : S.members(behind.pane, behind.base);
    const ctx = !behind ? null : nat
      ? { t, pane: behind.pane, base: behind.base, native: true, chatSide: behind.base, count: list.length, hl }
      : { t, pane: behind.pane, base: behind.base, shown: null, count: list.length, pair: true, hl };
    return h_flex()
      .id(`nt-head-${pane}`)
      .size_full()
      // With a strip, spaced as the partner tab's own row, so the split chip stays put
      // when its two halves are switched.
      .pl(behind ? 5 : 12)
      .pr(8)
      .gap(behind ? 6 : 8)
      .items_center()
      .text_size(13)
      .on_click(() => run("pane.focus", { pane }))
      .when(!behind, (el) => el
        .child(svg(ICON("cow")).size(15).flex_none().text_color(t.foreground))
        .child(div().flex_none().font_semibold().text_color(me.focused ? t.foreground : t.muted).child(head.agent))
        .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(head.sub)))
      .when(Boolean(behind), (el) => el
        .on_window_mouse_up("left", this.dropIn(behind.pane, behind.base))
        .child(h_flex().id(`nt-strip-${pane}`).flex_1().min_w(0).h_full().gap(3).items_center().overflow_x_scroll()
          .child(this.chatChip(`nt-chatchip-${pane}`, "chat", head, terminals().find((x) => x.address === behind.base),
            () => run("pane.focus", { pane }), () => (nat ? (mark(), Native.show(behind.pane)) : S.select(behind.pane, behind.base, behind.base)), hl))
          .children(nat
            ? list.map((m, i) => this.chip(m, i + 1, ctx))
            : agentFirst(list).map((m, i) => (m.base ? null : this.chip(m, i, ctx))).filter(Boolean)))
        .child(this.button(`nt-add-${pane}`, "plus", "New nested tab (right-click: start an agent)",
          () => (nat ? (mark(), Native.add(behind.pane, null)) : S.add(behind.pane, behind.base)), () => this.menu("new", behind.pane, behind.base))))
      .child(this.chatTools(pane, head))
      .child(div().flex_none().w(1).h(16).bg(t.border))
      .child(this.paneButtons(me, pane, null));
  }

  // The chat's own tools in its header (spec 021 #41): search, text size, its
  // terminal, back to the terminal. They focus the chat and run its commands.
  chatTools(pane, head) {
    const t = theme();
    const chat = (c) => () => { run("pane.focus", { pane }); run(`ushi-naruse.${c}`); };
    const tool = (id, icon, tip, on, action) => this.button(`nt-${id}-${pane}`, null, tip, action)
      .when(on, (el) => el.bg(t.hover).text_color(t.foreground))
      .child(svg(NARUSE_ICON(icon)).size(15));
    const text = (id, label, tip, action, color) => this.textButton(`nt-${id}-${pane}`, label, tip, action, color);
    return h_flex().flex_none().gap(1).items_center()
        .child(tool("search", "search", "Search the chat", head.searching, chat("search")))
        .child(text("font-down", "A−", "Smaller text in chats", chat("font-smaller")))
        .child(text("font-size", String(head.font),
          head.fontSet ? `Chat text ${head.font} px (terminals ${head.termFont}): click to match them` : `Chat text matches the terminals (${head.termFont} px)`,
          chat("font-reset"), head.fontSet ? t.foreground : t.dim))
        .child(text("font-up", "A+", "Larger text in chats", chat("font-bigger")))
        .child(tool("term", "terminal-side", head.termOn ? "Hide the agent's terminal (the chat keeps the session)" : "Show the agent's terminal",
          head.termOn, chat("terminal")))
        .child(tool("back", "terminal-window", "Close this chat and continue in the terminal (the session keeps running)", false, chat("back")));
  }

  // A word as a button (A−, a size, A+), as the chat's text size controls.
  textButton(id, label, tip, action, color) {
    const t = theme();
    return div().id(id).flex_none().px(5).py(2).rounded(5).cursor_pointer()
      .text_color(color ?? t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); action(); }).child(label);
  }

  // A terminal pane's own text size (spec 024; the fork's pane.font, its spec 002):
  // A−, the size, A+, for the pane a stack shows. Nothing on the released app (no
  // `font` in panes()) or for a pane without a terminal.
  fontTools(me) {
    const target = (me?.stack && panes().find((p) => p.stack?.id === me.stack.id && p.stack.shown)) || me;
    const font = target?.font;
    if (!font) return null;
    const t = theme();
    const pane = target.pane;
    const app = font.size - font.offset;
    const step = (n) => () => run("pane.font", { pane, step: n });
    return h_flex().flex_none().gap(1).items_center().text_size(13)
      .child(this.textButton(`nt-font-down-${me.pane}`, "A−", "Smaller text in this pane", step(-1)))
      .child(this.textButton(`nt-font-size-${me.pane}`, String(Math.round(font.size)),
        font.offset ? `Text ${font.size} px in this pane (app ${app}): click to match the app` : `Text matches the app (${font.size} px)`,
        () => run("pane.font", { pane, reset: true }), font.offset ? t.foreground : t.dim))
      .child(this.textButton(`nt-font-up-${me.pane}`, "A+", "Larger text in this pane", step(1)));
  }

  chip(m, index, ctx) {
    const { t, pane, base, shown, count } = ctx;
    const active = ctx.native ? Boolean(m.shown) && !ctx.chatSide : m.address === shown;
    const term = m.term;
    const name = m.name || S.label(m, null);
    const where = short(term?.cwd);
    const status = term?.status;
    const dot = status && status !== "idle" && t[status] ? t[status] : null;
    const icon = this.programIcon(term?.program, active ? t.foreground : t.muted);
    const target = this.drag && this.drag !== m.address && this.over === m.address;
    return h_flex()
      .id(`nt-chip-${pane}-${m.address}`)
      .flex_none()
      .max_w(240)
      .h(24)
      .pl(8)
      .pr(3)
      .gap(6)
      .items_center()
      .rounded(8)
      .border_1()
      .cursor_pointer()
      .text_size(13)
      // Marked as the tab bar marks its shown tab (operator, 2026-11-27).
      .when(active, (el) => shownChip(el, ctx.hl ?? t.accent, t))
      .when(!active, (el) => el.border_color("#00000000").text_color(t.muted).hover((s) => s.bg(t.hover)))
      .when(target, (el) => el.border_color(t.accent))
      .tooltip(`${name}${term?.cwd ? " · " + folder(term.cwd) : ""} · ${m.address}${m.base ? " (pane's own)" : ""}`)
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.drag = m.address; })
      .on_hover((hovered, cx) => {
        if (!this.drag) return;
        if (hovered) this.over = m.address;
        else if (this.over === m.address) this.over = null;
        cx.notify();
      })
      .on_click((e) => {
        if (e.click_count >= 2) this.rename(m);
        else if (ctx.native) {
          if (ctx.chatSide) setShared(S.CHAT_SIDE, { terminal: ctx.chatSide, at: Date.now() });
          Native.show(m.pane);
        }
        else S.select(pane, base, m.address);
      })
      .on_mouse_down("middle", (_e, cx) => { cx.stop_propagation(); ctx.native ? Native.close(m.pane) : S.close(pane, base, m.address); })
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.menu("tab", pane, base, m.address, ctx.native ? m.pane : null); })
      .child(div().flex_none().text_size(11).text_color(t.dim).child(String(index + 1)))
      .when(Boolean(icon), (el) => el.child(icon))
      .child(div().flex_none().max_w(150).truncate().child(name))
      .when(Boolean(where) && where !== name, (el) => el.child(div().truncate().text_size(12).text_color(t.dim).child(where)))
      .when(Boolean(dot), (el) => el.child(div().flex_none().w(7).h(7).rounded_full().bg(dot)))
      // Every tab has a close button (herdr-mods): the pane's own tab closes the pane.
      // Behind a chat (spec 021) the agent's own has none: closing it ends the chat's agent.
      .when(!(m.base && ctx.pair), (el) => el.child(
        div()
          .id(`nt-chip-x-${pane}-${m.address}`)
          .flex_none()
          .p(3)
          .rounded(5)
          .text_color(t.dim)
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip(m.base ? "Close pane (all its tabs)" : "Close tab")
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { cx.stop_propagation(); ctx.native ? Native.close(m.pane) : S.close(pane, base, m.address); })
          .child(svg(ICON("x")).size(12)),
      ));
  }

  // The chat's entry in a strip (spec 021): one chip, first, for the agent: the chat on
  // the left, its own terminal (a small terminal icon) on the right, the shown half
  // marked. It isn't dragged and nothing is dropped into it, so the two stay together.
  // `side`: "chat", "term" or null (a nested shell shown); `term` the agent's terminal.
  // `close` (spec 041): { tip, act } for an × at its end, as every tab has.
  chatChip(id, side, head, term, onChat, onTerm, hl, close = null) {
    const t = theme();
    const color = hl ?? t.accent;
    const status = term?.status;
    const dot = status && status !== "idle" && t[status] ? t[status] : null;
    const half = (key, shown, tip, onClick) => h_flex()
      .id(`${id}-${key}`)
      .h_full()
      .items_center()
      .cursor_pointer()
      .tooltip(tip)
      .when(shown, (el) => shownChip(el, color, t))
      .when(!shown, (el) => el.text_color(t.muted).hover((s) => s.bg(t.hover)))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(); });
    return h_flex()
      .id(id)
      .flex_none()
      .h(24)
      .items_center()
      .rounded(8)
      .border_1()
      .border_color(side ? color + "66" : t.border)
      .overflow_hidden()
      .text_size(13)
      .child(half("chat", side === "chat", `Chat${head?.sub ? " · " + head.sub : ""}`, onChat)
        .pl(8).pr(7).gap(6)
        .child(svg(ICON("cow")).size(15).flex_none())
        .child(div().flex_none().max_w(150).truncate().child(head?.agent ? `${head.agent} chat` : "Chat")))
      .child(div().flex_none().w(1).h_full().bg(side ? color + "66" : t.border))
      .child(half("term", side === "term", `${head?.agent ?? "The agent"}'s terminal`, onTerm)
        .px(6).gap(4)
        .child(svg(ICON("terminal")).size(13).flex_none())
        .when(Boolean(dot), (el) => el.child(div().flex_none().w(6).h(6).rounded_full().bg(dot))))
      .when(Boolean(close), (el) => el.child(
        div()
          .id(`${id}-x`)
          .flex_none()
          .p(3)
          .mr(3)
          .rounded(5)
          .text_color(t.dim)
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip(close.tip)
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { cx.stop_propagation(); close.act(); })
          .child(svg(ICON("x")).size(12)),
      ));
  }

  // A drop at the end of a drag in a strip: the window's mouse-up comes before the
  // chip's own (seen in the tab bar), so the move is made here, onto the chip last hovered.
  dropIn(pane, base) {
    return (_e, cx) => {
      const from = this.drag, onto = this.over;
      if (!from) return;
      this.drag = null;
      this.over = null;
      if (onto && onto !== from) S.reorder(pane, base, from, onto);
      cx.notify();
    };
  }

  rename(m) {
    openOverlay({ mod: "nested-tabs", kind: "dialog", width: 380, props: { rename: true, target: m.address, value: m.term?.labels?.[S.TITLE] ?? "" } });
  }

  onWheel(e, pane, base) {
    const lines = e.delta_lines;
    const d = lines ? (lines.y || lines.x) : (e.delta.y || e.delta.x) / 40;
    this.wheel += d;
    while (this.wheel >= 1) { S.cycle(pane, base, -1); this.wheel -= 1; }
    while (this.wheel <= -1) { S.cycle(pane, base, 1); this.wheel += 1; }
  }

  renderHeader() {
    const p = props() ?? {};
    const me = panes().find((x) => x.pane === p.pane);
    if (!me) return div();
    const pane = me.pane, base = this.base();
    const sized = (el) => el.on_size_change((size) => { sizes.set(pane, size); });
    if (nativeHere(me)) return sized(this.renderNative(me, pane, base));
    if (!base) return sized(this.single(me, pane, null));
    // Another mod (the spaces bar's agent picker) asking to show a nested tab here.
    const req = shared("nested-tabs.request");
    if (req && req.pane === pane && req.at > (this.seenRequest ?? 0)) {
      this.seenRequest = req.at;
      if (S.members(pane, base).some((m) => m.address === req.terminal)) S.select(pane, base, req.terminal);
    }
    this.reconcile(pane, base);
    const list = S.members(pane, base);
    const pair = Chat.pairOfStack(base);
    if (list.length < 2 && !pair) return sized(this.single(me, pane, base));
    const t = theme();
    const ctx = { t, pane, base, shown: S.shownOf(pane, base), count: list.length, pair: Boolean(pair), hl: chipColor(me.tab) };
    const head = pair ? shared("ushi-naruse.heads")?.[pair.chatPane] : null;
    const at = list.findIndex((m) => m.address === ctx.shown);
    const key = `${ctx.shown}:${list.length}`;
    if (at >= 0 && key !== this.revealed) { this.revealed = key; this.scroll.scroll_to_item(at); }
    return sized(h_flex())
      .id(`nt-head-${pane}`)
      .size_full()
      .pl(5)
      .pr(8)
      .gap(6)
      .items_center()
      .on_click(() => S.focus(pane, base))
      .on_window_mouse_up("left", this.dropIn(pane, base))
      .child(
        h_flex()
          .id(`nt-strip-${pane}`)
          .flex_1()
          .min_w(0)
          .h_full()
          .gap(3)
          .items_center()
          .overflow_x_scroll()
          .track_scroll(this.scroll)
          .on_scroll_wheel((e) => this.onWheel(e, pane, base))
          .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.menu("new", pane, base); })
          .when(Boolean(pair), (el) => el.child(this.chatChip(`nt-chatchip-${pane}`, ctx.shown === base ? "term" : null, head,
            terminals().find((x) => x.address === base), () => Chat.toChat(pair.chatTab, pair.chatPane), () => S.select(pane, base, base), ctx.hl)))
          .children((pair ? agentFirst(list) : list).map((m, i) => (pair && m.base ? null : this.chip(m, i, ctx))).filter(Boolean)),
      )
      .child(this.paneButtons(me, pane, base));
  }

  // A fork window's own stack (spec 023): the members from panes(), switched with
  // pane.show. Label-based nested tabs still on this pane are converted first.
  renderNative(me, pane, base) {
    // Only this machine's label-based tabs are converted (another machine's window may
    // still run the released app).
    if (base && !pane.includes("/") && S.members(pane, base).length > 1) this.convertWanted = { pane, base };
    const all = panes();
    const members = stackMembers(all, pane);
    // A spec 021 chat (its partner tab is this one): the agent's member is drawn as
    // the split chip whose chat half goes back to the chat's tab.
    const owner = [me, ...members].find((m) => m.terminal && Chat.pairOfStack(m.terminal));
    const pair = owner ? Chat.pairOfStack(owner.terminal) : null;
    if (members.length < 2 && !pair) return this.single(me, pane, base);
    const t = theme();
    const ctx = { t, pane, base, native: true, count: members.length, hl: chipColor(me.tab) };
    // A chat and its agent's member: one split chip, first (spec 023 D3). The chat's
    // own header row is drawn here when it's the shown member (it leaves its own out).
    const heads = shared("ushi-naruse.heads") ?? {};
    const groups = stripGroups(members, terminals());
    const myHead = me.mod === "ushi-naruse" ? heads[pane] : null;
    if (myHead) folded.add(pane); else folded.delete(pane);
    const at = members.findIndex((m) => m.stack.shown);
    const key = `${pane}:${at}:${members.length}`;
    if (at >= 0 && key !== this.revealed) { this.revealed = key; this.scroll.scroll_to_item(at); }
    const entries = (members.length ? members : [me]).map((p) => this.nativeEntry(p));
    return h_flex()
      .id(`nt-head-${pane}`)
      .size_full()
      .pl(5)
      .pr(8)
      .gap(6)
      .items_center()
      .on_click(() => run("pane.focus", { pane }))
      .on_window_mouse_up("left", (_e, cx) => {
        const from = this.drag, onto = this.over;
        if (!from) return;
        this.drag = null;
        this.over = null;
        const to = entries.findIndex((m) => m.address === onto);
        const moved = entries.find((m) => m.address === from);
        if (moved && to >= 0 && onto !== from) Native.moveTo(moved.pane, groups.chat ? Math.max(2, to) : to);
        cx.notify();
      })
      .child(
        h_flex()
          .id(`nt-strip-${pane}`)
          .flex_1()
          .min_w(0)
          .h_full()
          .gap(3)
          .items_center()
          .overflow_x_scroll()
          .track_scroll(this.scroll)
          .on_scroll_wheel((e) => {
            const lines = e.delta_lines;
            this.wheel += lines ? (lines.y || lines.x) : (e.delta.y || e.delta.x) / 40;
            while (Math.abs(this.wheel) >= 1) {
              const m = stepMember(members, this.wheel > 0 ? -1 : 1);
              if (m) Native.show(m.pane);
              this.wheel -= Math.sign(this.wheel);
            }
          })
          .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.menu("new", pane, base); })
          .when(Boolean(pair), (el) => el.child(this.chatChip(`nt-chatchip-${pane}`, (owner.stack ? owner.stack.shown : true) ? "term" : null,
            heads[pair.chatPane], terminals().find((x) => x.address === owner.terminal),
            () => Chat.toChat(pair.chatTab, pair.chatPane), () => Native.show(owner.pane), ctx.hl)))
          // Each chat and its agent's member: one split chip, where the chat is (spec 041).
          .children(entries.map((m, i) => {
            if (pair && m.pane === owner.pane) return null;
            const g = !pair && groups.groups.find((x) => x.chat.pane === m.pane || x.agent.pane === m.pane);
            if (!g) return this.chip(m, i, ctx);
            if (m.pane !== g.chat.pane) return null;
            const agentTerm = terminals().find((x) => x.address === g.agent.terminal);
            // A chat's own agent (the + started it for the chat) closes with it, as a
            // terminal's tab does; an agent the chat was opened over stays as a tab.
            const own = String(agentTerm?.labels?.["hm.chat"] ?? "").split("/").pop() === String(g.chat.pane).split("/").pop();
            const close = own
              ? { tip: "Close chat and its terminal", act: () => openOverlay({ mod: "nested-tabs", kind: "dialog", width: 400,
                props: { closePair: true, chat: g.chat.pane, agent: g.agent.pane, name: heads[g.chat.pane]?.agent ?? "The agent" } }) }
              : { tip: "Close chat (the terminal stays)", act: () => Native.close(g.chat.pane) };
            return this.chatChip(`nt-chatchip-${pane}-${g.chat.pane}`, g.chat.stack.shown ? "chat" : g.agent.stack.shown ? "term" : null,
              heads[g.chat.pane], agentTerm, () => Native.show(g.chat.pane), () => Native.show(g.agent.pane), ctx.hl, close);
          }).filter(Boolean)),
      )
      .when(Boolean(myHead), (el) => el.child(this.chatTools(pane, myHead)).child(div().flex_none().w(1).h(16).bg(t.border)))
      .child(this.paneButtons(me, pane, base));
  }

  // A native member as a chip's entry: its terminal (or mod) and whether it's shown.
  nativeEntry(p) {
    return {
      address: p.terminal ?? p.pane, pane: p.pane, base: false, shown: p.stack?.shown,
      term: p.terminal ? terminals().find((t) => t.address === p.terminal) ?? null : null,
      name: p.name || (p.mod ? p.title : null),
    };
  }

  // ---- popup menu --------------------------------------------------------

  initMenu(cx) {
    this.at = 0;
    this.agents = [];
    this.chats = [];
    this.handle = cx.focus_handle();
    this.handle.focus();
    const where = props()?.on ?? "this computer";
    // What the agent entries are waiting on, or why there are none (a remote
    // machine's check can be slow, or fail): shown as a note in the menu.
    this.agentNote = `Looking for agents on ${where}…`;
    const { base, menu, on } = props() ?? {};
    // The tab bar's + (menu "top") asks for its space's machine; a pane's, for this
    // computer's agents and the chats of the pane's machine.
    const agentsKey = `agents:${menu === "top" ? on ?? "" : ""}`;
    const chatsOn = menu === "top" ? on ?? null : Chat.machineOf(props()?.pane, base);
    const chatsKey = `chats:${chatsOn ?? ""}`;
    const showAgents = (list) => {
      this.agents = list;
      this.agentNote = list.length ? null : `No agents found on ${where}`;
    };
    // Spec 041: what was found last (kept across restarts) shows at once; it is looked
    // up again once per run of the app, out of sight, and replaced when it changed.
    const known = shared(MENU_CACHE) ?? {};
    if (known[agentsKey]) showAgents(known[agentsKey]);
    if (known[chatsKey]) this.chats = known[chatsKey];
    cx.spawn(async (cx) => {
      if (!lookedUp.has(agentsKey)) {
        try {
          const list = (await (menu === "top" ? Chat.agentsOn(on ?? null) : knownAgents())).filter((a) => a.installed && a.run?.length).slice(0, 4);
          remember(agentsKey, list);
          // An empty answer leaves what was found last on show.
          if (list.length || !known[agentsKey]) showAgents(list);
        } catch (e) {
          if (!known[agentsKey]) {
            this.agents = [];
            this.agentNote = `Couldn't list agents on ${where}: ${String(e?.message ?? e).split("\n")[0].slice(0, 120)}`;
          }
        }
        cx.notify();
      }
      if (!lookedUp.has(chatsKey)) {
        const chats = await Chat.optionsOn(chatsOn);
        remember(chatsKey, chats);
        if (chats.length || !known[chatsKey]) this.chats = chats;
        cx.notify();
      }
    });
  }

  menuItems() {
    const { menu, pane, base, target, member } = props() ?? {};
    if (menu === "top") return this.topItems();
    const native = nativeHere(panes().find((p) => p.pane === pane));
    const add = (command) => (native ? Native.add(pane, command ?? null) : S.add(pane, base, command));
    const newItems = [
      { label: "New tab", icon: "terminal", act: () => add() },
      ...this.agents.map((a) => ({ label: `New ${a.name} tab`, icon: "terminal", act: () => add(a.run.join(" ")) })),
      ...this.chats.map((c) => ({ label: c.label, icon: "layers", act: () => Chat.open(pane, base, c.run.join(" "), c.label.replace(/^New /, "")) })),
    ];
    if (menu !== "tab") return newItems;
    if (native && member) return this.nativeTabItems(member, newItems);
    const list = S.members(pane, base);
    const i = list.findIndex((m) => m.address === target);
    const m = list[i];
    if (!m) return newItems;
    const items = [];
    if (S.shownOf(pane, base) !== target) items.push({ label: "Show", icon: "layers", act: () => S.select(pane, base, target) });
    items.push({ label: "Rename…", icon: "square-pen", act: () => this.rename(m) });
    items.push({ sep: true }, ...newItems, { sep: true });
    if (i > 0) items.push({ label: "Move left", icon: "chevron-left", act: () => S.move(pane, base, target, -1) });
    if (i < list.length - 1) items.push({ label: "Move right", icon: "chevron-right", act: () => S.move(pane, base, target, 1) });
    if (!m.base) {
      items.push({ label: "Move to own pane (right)", icon: "split-right", act: () => S.popOut(pane, base, target, "right") });
      items.push({ label: "Move to own pane (below)", icon: "split-down", act: () => S.popOut(pane, base, target, "down") });
    }
    items.push({ sep: true });
    if (list.length > 1) items.push({ label: "Close other tabs", icon: "x", act: () => S.closeOthers(pane, base, target) });
    items.push(m.base
      ? { label: "Close pane (all tabs)", icon: "close", act: () => run("pane.close", { pane }) }
      : { label: "Close tab", icon: "x", act: () => S.close(pane, base, target) });
    return items.filter((it, k, all) => !(it.sep && (k === 0 || k === all.length - 1 || all[k - 1]?.sep)));
  }

  // The tab bar's + (right-click): a new top-level tab in the shown space, as a shell,
  // an agent, or a chat (spec 008). A chat starts in the focused terminal's folder there.
  // A native member's menu (spec 023): show, move, take out, close.
  nativeTabItems(member, newItems) {
    const members = stackMembers(panes(), member);
    const i = members.findIndex((p) => p.pane === member);
    if (i < 0) return newItems;
    const items = [];
    if (!members[i].stack.shown) items.push({ label: "Show", icon: "layers", act: () => Native.show(member) });
    items.push({ sep: true }, ...newItems, { sep: true });
    if (i > 0) items.push({ label: "Move left", icon: "chevron-left", act: () => Native.moveBy(member, -1) });
    if (i < members.length - 1) items.push({ label: "Move right", icon: "chevron-right", act: () => Native.moveBy(member, 1) });
    items.push({ label: "Move to own pane (right)", icon: "split-right", act: () => Native.unstack(member, "right") });
    items.push({ label: "Move to own pane (below)", icon: "split-down", act: () => Native.unstack(member, "down") });
    items.push({ sep: true }, { label: "Close tab", icon: "x", act: () => Native.close(member) });
    return items.filter((it, k, all) => !(it.sep && (k === 0 || k === all.length - 1 || all[k - 1]?.sep)));
  }

  topItems() {
    const { space, on, folder } = props() ?? {};
    // The folder the tab bar read when + was clicked (this popup has the focus now).
    const f = focused();
    const cwd = folder || (f?.space === space && panes().find((p) => p.pane === f.pane)?.cwd) || spaces().find((s) => s.id === space)?.folder || null;
    return [
      { label: "New tab", icon: "terminal", act: () => run("tab.new", { space, ...(cwd ? { folder: cwd } : {}) }) },
      ...this.agents.map((a) => ({ label: `New ${a.name} tab`, icon: "terminal", act: () => run("tab.new", { space, argv: a.run, ...(cwd ? { folder: cwd } : {}) }) })),
      ...this.chats.map((c) => ({ label: c.label, icon: "layers", act: () => Chat.openIn(space, on ?? null, cwd, c.run.join(" "), c.label.replace(/^New /, "")) })),
      // Spec 045: this computer's folders only (D7).
      ...(on ? [] : [{ sep: true }, { label: "New project tab…", icon: "plus", act: () => Project.dialog(space) }]),
      ...(this.agentNote ? [{ note: this.agentNote }] : []),
    ];
  }

  // Run the entry, then close: closing the popup cancels its pending calls,
  // so an async action (hc run, hc send) must finish first.
  choose(it, cx) {
    if (!it || it.sep || it.note || this.busy) return;
    this.busy = true;
    const overlay = props()?.overlay;
    cx.spawn(async () => {
      try { await it.act(); }
      finally { closeOverlay(overlay); }
    });
  }

  renderMenu() {
    const t = theme();
    const items = this.menuItems();
    const real = items.map((it, k) => (it.sep || it.note ? -1 : k)).filter((k) => k >= 0);
    if (!real.includes(this.at)) this.at = real[0] ?? 0;
    return v_flex()
      .id("nt-menu")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(5)
      .bg(t.popover)
      .text_size(12.8)
      .on_key_down((e, cx) => {
        const pos = real.indexOf(this.at);
        if (e.key === "down") this.at = real[(pos + 1) % real.length];
        else if (e.key === "up") this.at = real[(pos - 1 + real.length) % real.length];
        else if (e.key === "enter") this.choose(items[this.at], cx);
        else if (e.key === "escape") closeOverlay(props().overlay);
        else return;
        cx.notify();
      })
      .children(
        items.map((it, k) =>
          it.note
            ? div().px(8).py(5).text_size(11.5).text_color(t.dim).child(it.note)
          : it.sep
            ? div().mx(7).my(4).h(1).bg(t.border)
            : h_flex()
                .id(`nt-mi-${k}`)
                .h(31)
                .px(8)
                .gap(9)
                .rounded(7)
                .items_center()
                .text_color(t.foreground)
                .when(k === this.at, (el) => el.bg(t.selected))
                .hover((s) => s.bg(t.hover))
                .on_click((_e, cx) => this.choose(it, cx))
                .child(svg(ICON(it.icon)).size(14).flex_none().text_color(t.muted))
                .child(div().flex_1().truncate().child(it.label)),
        ),
      );
  }

  // ---- close-chat dialog (spec 041, as spec 038 asks on the tab bar) -------

  initClosePair(cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.timer.after(600, () => this.handle.focus());
  }

  // The agent's member first, then the chat: closing the chat alone would leave the
  // agent's member shown for a moment. The dialog closes last: a closed popup's
  // calls not yet made are dropped (the chat stayed open).
  submitClosePair() {
    const p = props();
    if (panes().some((x) => x.pane === p.agent)) Native.close(p.agent);
    if (panes().some((x) => x.pane === p.chat)) Native.close(p.chat);
    closeOverlay(p.overlay);
  }

  renderClosePair() {
    const t = theme();
    const p = props() ?? {};
    const button = (id, text, primary, action) => h_flex().id(id).h(32).px(14).items_center().rounded(8)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).cursor_pointer()
      .hover((s) => s.opacity(0.88)).on_click(action).child(text);
    return v_flex()
      .id("nt-close-pair")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") { closeOverlay(p.overlay); cx.stop_propagation(); }
        else if (e.key === "enter") { this.submitClosePair(); cx.stop_propagation(); }
      })
      .w_full()
      .min_h(0)
      .p(18)
      .gap(12)
      .bg(t.popover)
      .text_color(t.foreground)
      .child(div().text_size(14).font_semibold().child(`Close the chat and ${p.name}'s terminal?`))
      .child(div().text_size(12).text_color(t.dim).child(`${p.name}'s session ends with its terminal.`))
      .child(
        h_flex()
          .gap(8)
          .justify_end()
          .child(button("nt-cp-cancel", "Cancel", false, () => closeOverlay(p.overlay)))
          .child(button("nt-cp-ok", "Close both", true, () => this.submitClosePair())),
      );
  }

  // ---- project dialog (spec 045) -------------------------------------------

  initProject(cx) {
    this.mode = "open";
    this.folder = null;
    this.parent = shared(PROJECT_PARENT) ?? null;
    this.error = null;
    this.busy = false;
    this.name = InputState.new({ value: "" });
    this.name.on("submit", () => this.submitProject(cx));
    this.name.on("change", () => { this.error = null; cx.notify(); });
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.timer.after(600, () => (this.mode === "new" ? this.name.focus() : this.handle.focus()));
    // This computer's chat entries (spec 041's cache, else asked now), the one picked last first.
    const order = (list) => {
      const last = Project.lastChat();
      this.chats = chatChoices(list, last);
      this.chat = last === Project.NO_CHAT ? null : (this.chats[0] ?? null);
    };
    order(shared(MENU_CACHE)?.["chats:"] ?? []);
    if (!this.chats.length) cx.spawn(async (cx) => { order(await Chat.optionsOn(null)); cx.notify(); });
  }

  setMode(mode) {
    this.mode = mode;
    this.error = null;
    if (mode === "new") this.name.focus(); else this.handle.focus();
  }

  pickPath(kind, cx) {
    cx.spawn(async (cx) => {
      const path = await pickFolder({ prompt: kind === "parent" ? "Choose" : "Open" });
      if (!path) return;
      if (kind === "parent") { this.parent = path; setShared(PROJECT_PARENT, path); this.name.focus(); }
      else this.folder = path;
      this.error = null;
      cx.notify();
    });
  }

  // The dialog stays open, saying so, until the tab is made: a closed overlay's calls
  // not yet made are dropped.
  submitProject(cx) {
    if (this.busy) return;
    const p = props();
    cx.spawn(async (cx) => {
      let folder = this.folder;
      if (this.mode === "open" && !folder) { this.error = "Choose a folder."; cx.notify(); return; }
      if (this.mode === "new") {
        const name = this.name.value();
        this.error = !this.parent ? "Choose the folder to make it in." : nameProblem(name);
        if (!this.error) {
          const path = Project.childOf(this.parent, name);
          const there = await Project.exists(path);
          if (there !== false) this.error = there ? `${path} already exists.` : `Couldn't tell whether ${path} exists.`;
        }
        if (this.error) { cx.notify(); return; }
        this.busy = true;
        cx.notify();
        folder = await Project.create(this.parent, name);
        if (!folder) { this.busy = false; cx.notify(); return; }
      }
      this.busy = true;
      cx.notify();
      try { await Project.open(p.space, folder, this.chat); }
      catch (e) { notify({ title: "New project tab failed", body: String(e?.message ?? e).slice(0, 300), level: "error" }); }
      closeOverlay(p.overlay);
    });
  }

  renderProject() {
    const t = theme();
    const p = props() ?? {};
    const button = (id, text, primary, action) => h_flex().id(id).h(32).px(14).items_center().rounded(8)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).cursor_pointer()
      .when(this.busy, (el) => el.opacity(0.5))
      .hover((s) => s.opacity(0.88)).on_click((_e, cx) => { if (!this.busy) action(cx); }).child(text);
    const pill = (id, text, on, action) => h_flex().id(id).h(28).px(11).items_center().rounded(7)
      .border_1().border_color(on ? t.accent : t.input).bg(on ? t.accent + "24" : t.raised)
      .text_color(t.foreground).text_size(12).cursor_pointer()
      .hover((s) => s.opacity(0.88)).on_click((_e, cx) => { if (!this.busy) { action(); cx.notify(); } }).child(text);
    const caption = (text) => div().text_size(11.5).text_color(t.dim).child(text);
    const pathRow = (id, path, empty, kind) => h_flex().gap(8).items_center()
      .child(div().flex_1().min_w(0).h(32).px(10).flex().items_center().rounded(8).border_1().border_color(t.input).bg(t.background)
        .text_size(12.5).text_color(path ? t.foreground : t.dim).truncate().child(path ?? empty))
      .child(button(id, "Choose…", false, (cx) => this.pickPath(kind, cx)));
    const open = this.mode === "open";
    const chatLabel = (c) => c.label.replace(/^New /, "").replace(/ chat$/, "");
    return v_flex()
      .id("nt-project")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") { if (!this.busy) closeOverlay(p.overlay); cx.stop_propagation(); }
        else if (e.key === "enter" && open) { this.submitProject(cx); cx.stop_propagation(); }
      })
      .w_full()
      .min_h(0)
      .p(18)
      .gap(12)
      .bg(t.popover)
      .text_color(t.foreground)
      .child(div().text_size(14).font_semibold().child("New project tab"))
      .child(h_flex().gap(6)
        .child(pill("nt-pj-open", "Open folder", open, () => this.setMode("open")))
        .child(pill("nt-pj-new", "New project", !open, () => this.setMode("new"))))
      .when(open, (el) => el
        .child(caption("A tab named after the folder, with a chat and a shell there."))
        .child(pathRow("nt-pj-folder", this.folder, "No folder chosen", "folder")))
      .when(!open, (el) => el
        .child(caption("Makes the folder, runs git init in it, and opens it as a tab."))
        .child(pathRow("nt-pj-parent", this.parent, "Folder to make it in", "parent"))
        .child(Input.new(this.name).h(34).px(10).rounded(8).border_1().border_color(t.input).bg(t.background)))
      .child(caption("Chat"))
      .child(h_flex().gap(6).flex_wrap()
        .children(this.chats.map((c, i) => pill(`nt-pj-chat-${i}`, chatLabel(c), this.chat === c, () => { this.chat = c; })))
        .child(pill("nt-pj-chat-none", "None (shell only)", this.chat === null, () => { this.chat = null; })))
      .when(Boolean(this.error), (el) => el.child(div().text_size(12).text_color(t.blocked).child(this.error)))
      .when(this.busy, (el) => el.child(caption(open ? "Opening…" : "Making the project…")))
      .child(
        h_flex()
          .gap(8)
          .justify_end()
          .child(button("nt-pj-cancel", "Cancel", false, () => closeOverlay(p.overlay)))
          .child(button("nt-pj-ok", open ? "Open" : "Create", true, (cx) => this.submitProject(cx))),
      );
  }

  // ---- rename dialog -----------------------------------------------------

  initRename(cx) {
    const value = props()?.value ?? "";
    this.input = InputState.new({ value });
    if (value) this.input.set_selected_range({ start: 0, end: value.length });
    this.input.on("submit", () => this.submitRename());
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    this.handle = cx.focus_handle();
  }

  submitRename() {
    const p = props();
    closeOverlay(p.overlay);
    S.rename(p.target, this.input.value());
  }

  renderRename() {
    const t = theme();
    const button = (id, text, primary, action) => h_flex().id(id).h(32).px(14).items_center().rounded(8)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).cursor_pointer()
      .hover((s) => s.opacity(0.88)).on_click(action).child(text);
    return v_flex()
      .id("nt-rename")
      .track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(props().overlay); cx.stop_propagation(); } })
      .w_full()
      .min_h(0)
      .p(18)
      .gap(12)
      .bg(t.popover)
      .text_color(t.foreground)
      .child(div().text_size(14).font_semibold().child("Rename nested tab"))
      .child(div().text_size(11.5).text_color(t.dim).child("Empty: back to the program's own title."))
      .child(Input.new(this.input).h(34).px(10).rounded(8).border_1().border_color(t.input).bg(t.background))
      .child(
        h_flex()
          .gap(8)
          .justify_end()
          .child(button("nt-rn-cancel", "Cancel", false, () => closeOverlay(props().overlay)))
          .child(button("nt-rn-ok", "Rename", true, () => this.submitRename())),
      );
  }

  render() {
    const p = props() ?? {};
    if (p.menu) return this.renderMenu();
    if (p.rename) return this.renderRename();
    if (p.closePair) return this.renderClosePair();
    if (p.project) return this.renderProject();
    return this.renderHeader();
  }
}
