// Web host page (spec 047 R6): pick a mod and the machine it follows, and draw it.
// Mods come from the bridge (D6): /home/mods/<name>/main.js, the installed copy.

import { connect, ready, state, on, chooseSession, homeBase } from "/web/shim/bridge.js";
import { runtime, mount, unmount, redrawAll } from "/web/shim/runtime.js";
import { windowState } from "/web/shim/herdr.js";
import { TerminalsView } from "/web/page/terminals.js";
import "/web/page/device-open.js"; // a mod's "open with the desktop's app" opens here (051)

const TERMINALS = "terminals"; // the view picker's value for spec 048's Terminals view
const CHATS = "chats"; // spec 049: the agents only, each opening as a chat

const $ = (id) => document.getElementById(id);
const status = (text, offline = false) => { $("status").textContent = text; $("status").classList.toggle("offline", offline); };

// The desktop's terminal font, served by the bridge for this session (052 D5): its
// @font-face rules, which the browser fetches only for the faces it draws.
function desktopFonts() {
  let link = document.getElementById("desktop-fonts");
  if (!link) { link = document.createElement("link"); link.id = "desktop-fonts"; link.rel = "stylesheet"; document.head.append(link); }
  const href = `/desktop-fonts.css?session=${encodeURIComponent(state.session)}`;
  if (link.getAttribute("href") !== href) link.setAttribute("href", href);
}

// The desktop's theme when the page has the window's state (052 D5), else the bridge's.
function applyTheme() {
  const theme = windowState()?.theme ?? state.theme;
  for (const [k, v] of Object.entries(theme)) if (typeof v === "string") document.documentElement.style.setProperty(`--${k.replace(/_/g, "-")}`, v);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme.chrome ?? "#1b1e23");
}

document.addEventListener("pointerdown", (e) => { runtime.pointer = { x: e.clientX, y: e.clientY }; }, true);

function fillMachines() {
  const sel = $("machine");
  const want = localStorage.getItem("herdr-web.machine") ?? "";
  sel.replaceChildren(new Option(`${state.hostname} (this machine)`, ""),
    ...state.machines.map((m) => new Option(m.layout === "ready" ? m.name : `${m.name} (offline)`, m.name)));
  sel.value = [...sel.options].some((o) => o.value === want) ? want : "";
  runtime.machine = sel.value || null;
}

// The herdr sessions the bridge knows (050 D6): a dropdown when there's more than one.
function fillSessions() {
  const sel = $("session");
  sel.hidden = state.sessions.length < 2;
  const label = (n) => n.charAt(0).toUpperCase() + n.slice(1);
  sel.replaceChildren(...state.sessions.map((n) => new Option(label(n), n)));
  sel.value = state.session;
}

let shown = null, terms = null;
async function show(name) {
  if (shown) { unmount(shown); shown = null; }
  if (terms) { terms.destroy(); terms = null; }
  location.hash = name;
  // The machine picker is for mods; the terminal list has every machine already.
  $("machine").hidden = name === TERMINALS || name === CHATS;
  if (name === TERMINALS || name === CHATS) {
    const node = document.createElement("div");
    $("view").replaceChildren(node);
    terms = new TerminalsView(node, { agentsOnly: name === CHATS });
    status("");
    return;
  }
  status(`loading ${name}…`);
  try {
    const mod = await import(`${homeBase()}/mods/${encodeURIComponent(name)}/main.js`);
    const Class = mod.default;
    if (typeof Class !== "function") throw new Error(`${name} has no default View`);
    runtime.classes.set(name, Class);
    const node = document.createElement("div");
    $("view").replaceChildren(node);
    shown = mount(Class, node, {}, name);
    status("");
  } catch (e) {
    console.error(e);
    const pre = document.createElement("pre");
    pre.className = "herdr-web-error";
    pre.textContent = `${name} didn't load:\n${e?.stack ?? e}`;
    $("view").replaceChildren(pre);
    status("");
  }
}

// ?keys in the address: the last key events as the page gets them, on screen (052: what
// an iPad keyboard sends, for keys that don't work). Off unless asked for.
const KEY_LOG_KEY = "herdr-web.key-log";

// ⋯ in the bar: the page's own switches (the key log).
function moreMenu(anchor) {
  document.querySelector(".terms-menu")?.remove();
  const m = document.createElement("div");
  m.className = "terms-menu";
  const item = document.createElement("button");
  item.className = "terms-menu-item";
  item.textContent = keyLogOn() ? "Key log: on (turn off)" : "Key log";
  item.addEventListener("click", () => { localStorage.setItem(KEY_LOG_KEY, keyLogOn() ? "" : "1"); location.reload(); });
  m.append(item);
  const r = anchor.getBoundingClientRect();
  m.style.top = `${r.bottom + 4}px`;
  m.style.left = `${Math.max(8, r.right - 200)}px`;
  document.body.append(m);
  const away = (e) => { if (!m.contains(e.target) && e.target !== anchor) { m.remove(); document.removeEventListener("pointerdown", away, true); } };
  setTimeout(() => document.addEventListener("pointerdown", away, true), 0);
}
const keyLogOn = () => new URLSearchParams(location.search).has("keys") || localStorage.getItem(KEY_LOG_KEY) === "1";
function keyLog() {
  if (!keyLogOn()) return;
  const box = document.createElement("div");
  box.className = "key-log";
  document.body.append(box);
  const lines = [];
  const note = (type) => (e) => {
    const mods = ["ctrl", "alt", "shift", "meta"].filter((m) => e[`${m}Key`]).join("+");
    const where = e.target?.className ? String(e.target.className).split(" ")[0] : e.target?.tagName;
    lines.push(`${type} key=${JSON.stringify(e.key)} code=${e.code} ${mods} → ${where}${e.defaultPrevented ? " (taken)" : ""}`);
    while (lines.length > 8) lines.shift();
    box.textContent = lines.join("\n");
  };
  // Seen first (xterm stops its keys from going on), written down once the event is
  // done, so whether a handler took it shows.
  addEventListener("keydown", (e) => setTimeout(() => note("down")(e), 0), true);
  addEventListener("keyup", (e) => setTimeout(() => note("up")(e), 0), true);
  addEventListener("beforeinput", (e) => { lines.push(`input ${e.inputType} ${JSON.stringify(e.data)}`); while (lines.length > 8) lines.shift(); box.textContent = lines.join("\n"); });
}

async function start() {
  keyLog();
  connect();
  status("connecting…");
  on("offline", () => status("offline: retrying", true));
  on("snapshot", (m) => { status(""); desktopFonts(); applyTheme(); fillMachines(); fillSessions(); redrawAll(); checkVersion(m.version); });
  on("version", (m) => checkVersion(m.version));
  on("shared", () => redrawAll());
  on("machines", () => fillMachines());
  await ready;
  const mods = await (await fetch(`/api/mods?session=${encodeURIComponent(state.session)}`, { credentials: "same-origin" })).json();
  // Another session is another set of terminals, chats and settings: the page starts
  // again in it, with nothing open (050 D6).
  $("session").addEventListener("change", (e) => {
    chooseSession(e.target.value);
    sessionStorage.removeItem("herdr-web.open");
    location.reload();
  });
  $("machine").addEventListener("change", (e) => {
    localStorage.setItem("herdr-web.machine", e.target.value);
    runtime.machine = e.target.value || null;
    redrawAll();
  });
  $("more").addEventListener("click", (e) => moreMenu(e.currentTarget));
  // Terminals is the page (operator, 2027-01-01: the view picker went); a link naming a
  // mod or #chats (…/#hayami) still opens that alone, for trying a mod.
  const first = decodeURIComponent(location.hash.slice(1));
  show(first === CHATS || mods.some((m) => m.name === first) ? first : TERMINALS);
}

// ---- updates (spec 049) ----------------------------------------------------------------
// The bridge names what it serves with a version. A home-screen app keeps the page it
// loaded until it's closed, so when the version changes the page reloads itself,
// unless the person is typing, when a notice offers the reload instead.
let loadedVersion = null;
const homeScreenApple = () => (navigator.standalone === true || matchMedia("(display-mode: standalone)").matches)
  && /iPad|iPhone|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 0;
function typing() {
  const a = document.activeElement;
  if (a?.closest?.(".xterm")) return true; // a terminal with the keyboard
  return (a?.tagName === "TEXTAREA" || a?.tagName === "INPUT") && a.value.trim() !== "";
}
function checkVersion(v) {
  if (!v) return;
  if (!loadedVersion) { loadedVersion = v; return; }
  if (v === loadedVersion) return;
  // Not in an iPad's or iPhone's home-screen app: reloaded by itself there, iPadOS went
  // on passing letters but not Return or Option keys until the app was quit (operator,
  // 2027-01-01). There the notice asks for a tap instead.
  if (!typing() && !homeScreenApple()) { location.reload(); return; }
  if (document.getElementById("update-note")) return;
  const b = document.createElement("button");
  b.id = "update-note";
  b.className = "update-note";
  b.textContent = "Updated · tap to reload";
  b.addEventListener("click", () => location.reload());
  document.body.append(b);
}

// iOS: the on-screen keyboard shrinks the visual viewport, not the layout one. The
// page follows it, so the terminal's key bar sits just above the keyboard; and it
// follows the window too (Split View, Stage Manager, a rotation iOS reports late),
// which left a blank gap at the bottom when only the keyboard was followed (050).
{
  // And where it starts: opening the keyboard, iOS pans the visible area down to the
  // input (the terminal's sits at its cursor), and the page, drawn from the top, went
  // off the top of the screen (operator, iPhone). The page is kept on the visible area.
  const follow = () => {
    const v = window.visualViewport;
    const h = v?.height ?? innerHeight;
    window.scrollTo(0, 0);
    document.body.style.height = `${Math.round(h)}px`;
    document.body.style.transform = v && v.offsetTop > 0 ? `translateY(${Math.round(v.offsetTop)}px)` : "";
  };
  const soon = () => { follow(); setTimeout(follow, 250); setTimeout(follow, 700); };
  window.visualViewport?.addEventListener("resize", follow);
  window.visualViewport?.addEventListener("scroll", follow);
  addEventListener("resize", soon);
  addEventListener("orientationchange", soon);
  follow();
}

start();
