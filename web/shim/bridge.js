// Web host (spec 047 D2, D6): the page's one line to the bridge. Calls are POSTs to
// /api/call; what the bridge pushes (a snapshot of what the host's synchronous
// getters return, shared changes, socket messages) comes on one event stream.

export const state = {
  session: "default", sessions: ["default"],
  client: null, theme: {}, settings: {}, shared: {}, machines: [], terminals: null,
  home: "", appHome: "", platform: "linux", hostname: "",
};

const listeners = new Map(); // type -> Set<fn>
export function on(type, fn) {
  if (!listeners.has(type)) listeners.set(type, new Set());
  listeners.get(type).add(fn);
  return () => listeners.get(type).delete(fn);
}
const emit = (msg) => { for (const fn of listeners.get(msg.type) ?? []) { try { fn(msg); } catch (e) { console.error(e); } } };

let readyResolve;
export const ready = new Promise((r) => { readyResolve = r; });

const RECONNECT_MS = 3000;
// The bridge sends a ping every 15 s; a stream silent for this long is dead even if
// it looks open (a proxy can hold the page's side open after the bridge went away).
const SILENT_MS = 40_000;
let es = null, lastHeard = 0, snapshotWaiters = [];

// The herdr session this page works in (050 D6), chosen before connecting; kept per
// device. The bridge falls back to its default for a name it doesn't know.
const SESSION_KEY = "herdr-web.session";
let wanted = localStorage.getItem(SESSION_KEY) || "default";
export function chooseSession(name) { localStorage.setItem(SESSION_KEY, name); wanted = name; }

/** Where a session's files are served: its mods and the chat's pictures. */
export const homeBase = () => (state.session && state.session !== "default" ? `/session/${encodeURIComponent(state.session)}` : "/home");

export function connect() {
  es?.close();
  const mine = (es = new EventSource(`/api/events?session=${encodeURIComponent(wanted)}`));
  lastHeard = Date.now();
  mine.onmessage = (e) => {
    if (mine !== es) return;
    lastHeard = Date.now();
    let msg;
    try { msg = JSON.parse(e.data); } catch { return; }
    if (msg.type === "ping") return;
    if (msg.type === "snapshot") {
      const { type: _, ...rest } = msg;
      Object.assign(state, rest);
      readyResolve();
      for (const w of snapshotWaiters.splice(0)) w();
    } else if (msg.type === "shared") state.shared[msg.key] = msg.value;
    else if (msg.type === "terminals") state.terminals = msg.terminals;
    else if (msg.type === "machines") state.machines = msg.machines;
    emit(msg);
  };
  // EventSource retries a dropped stream by itself, but gives up for good on an
  // answer that isn't 200 (tailscale serve's 502 while the bridge restarts): then
  // the page opens a new stream itself, and the bridge sees a new page.
  mine.onerror = () => {
    if (mine !== es) return;
    emit({ type: "offline" });
    if (mine.readyState === EventSource.CLOSED) setTimeout(() => { if (mine === es) connect(); }, RECONNECT_MS);
  };
  return mine;
}

setInterval(() => { if (es && Date.now() - lastHeard > SILENT_MS) { emit({ type: "offline" }); connect(); } }, 5000);

/** A new stream, resolved once its snapshot (and so its client id) has come. */
function reconnect() {
  const p = new Promise((r) => snapshotWaiters.push(r));
  connect();
  return p;
}

/** Runs a host call on the bridge: its value, or rejects with its error. */
export async function call(op, args = {}, retried = false) {
  await ready;
  const res = await fetch("/api/call", {
    method: "POST",
    headers: { "content-type": "application/json", "x-herdr-web": "1" },
    body: JSON.stringify({ client: state.client, op, args }),
    credentials: "same-origin",
  });
  // The bridge doesn't know this page's stream (it restarted, or dropped it): open a
  // new one and try once more with its client id.
  if (res.status === 409 && !retried) {
    await reconnect();
    return call(op, args, true);
  }
  let body;
  try { body = await res.json(); } catch { throw new Error(`the bridge answered ${res.status}`); }
  if (!body.ok) throw new Error(body.error ?? "failed");
  // A call that waits answers with an id; its result comes on the event stream.
  if (body.value && typeof body.value === "object" && typeof body.value.pending === "string") return waitFor(body.value.pending);
  return body.value;
}

/** A file's bytes from the bridge, here or on `on` (051): an ArrayBuffer, or rejects with why not. */
export async function fetchFile(path, on = null, retried = false) {
  await ready;
  const res = await fetch("/api/file", {
    method: "POST",
    headers: { "content-type": "application/json", "x-herdr-web": "1" },
    body: JSON.stringify({ client: state.client, path, on }),
    credentials: "same-origin",
  });
  if (res.status === 409 && !retried) { await reconnect(); return fetchFile(path, on, true); }
  if (!res.ok) throw new Error((await res.text().catch(() => "")) || `the bridge answered ${res.status}`);
  return res.arrayBuffer();
}

const waits = new Map(); // id -> { resolve, reject }
const doneEarly = new Map(); // a result that came before its id was known
function waitFor(id) {
  const early = doneEarly.get(id);
  if (early) { doneEarly.delete(id); return early.ok ? Promise.resolve(early.value) : Promise.reject(new Error(early.error)); }
  return new Promise((resolve, reject) => waits.set(id, { resolve, reject }));
}
on("done", (m) => {
  const w = waits.get(m.id);
  if (!w) { doneEarly.set(m.id, m); return; }
  waits.delete(m.id);
  if (m.ok) w.resolve(m.value); else w.reject(new Error(m.error));
});
// A new stream is a new page to the bridge: what waited on the old one is gone.
on("snapshot", () => { for (const w of waits.values()) w.reject(new Error("the connection ended")); waits.clear(); doneEarly.clear(); });

// Bytes across the bridge travel as base64.
export function toBase64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromBase64(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
