// Web host page (spec 047 R6): pick a mod and the machine it follows, and draw it.
// Mods come from the bridge (D6): /home/mods/<name>/main.js, the installed copy.

import { connect, ready, state, on } from "/web/shim/bridge.js";
import { runtime, mount, unmount, redrawAll } from "/web/shim/runtime.js";

const $ = (id) => document.getElementById(id);
const status = (text, offline = false) => { $("status").textContent = text; $("status").classList.toggle("offline", offline); };

function applyTheme() {
  for (const [k, v] of Object.entries(state.theme)) document.documentElement.style.setProperty(`--${k.replace(/_/g, "-")}`, v);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", state.theme.chrome ?? "#1b1e23");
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

let shown = null;
async function show(name) {
  if (shown) { unmount(shown); shown = null; }
  location.hash = name;
  localStorage.setItem("herdr-web.mod", name);
  status(`loading ${name}…`);
  try {
    const mod = await import(`/home/mods/${encodeURIComponent(name)}/main.js`);
    const Class = mod.default;
    if (typeof Class !== "function") throw new Error(`${name} has no default View`);
    runtime.classes.set(name, Class);
    const node = document.createElement("div");
    $("view").replaceChildren(node);
    shown = mount(Class, node, {});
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

async function start() {
  connect();
  status("connecting…");
  on("offline", () => status("offline: retrying", true));
  on("snapshot", () => { status(""); applyTheme(); fillMachines(); redrawAll(); });
  on("shared", () => redrawAll());
  on("machines", () => fillMachines());
  await ready;
  const mods = await (await fetch("/api/mods", { credentials: "same-origin" })).json();
  const sel = $("mod");
  sel.replaceChildren(...mods.map((m) => new Option(m.name, m.name)));
  $("machine").addEventListener("change", (e) => {
    localStorage.setItem("herdr-web.machine", e.target.value);
    runtime.machine = e.target.value || null;
    redrawAll();
  });
  sel.addEventListener("change", (e) => show(e.target.value));
  const first = decodeURIComponent(location.hash.slice(1)) || localStorage.getItem("herdr-web.mod") || "hayami";
  const pick = mods.some((m) => m.name === first) ? first : mods[0]?.name;
  if (pick) { sel.value = pick; show(pick); } else status("no mods installed in the bridge's app home");
}

start();
