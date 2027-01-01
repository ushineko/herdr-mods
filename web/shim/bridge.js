// Web host (spec 047 D2, D6): the page's one line to the bridge. Calls are POSTs to
// /api/call; what the bridge pushes (a snapshot of what the host's synchronous
// getters return, shared changes, socket messages) comes on one event stream.

export const state = {
  client: null, theme: {}, settings: {}, shared: {}, machines: [],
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

export function connect() {
  const es = new EventSource("/api/events");
  es.onmessage = (e) => {
    let msg;
    try { msg = JSON.parse(e.data); } catch { return; }
    if (msg.type === "snapshot") {
      const { type: _, ...rest } = msg;
      Object.assign(state, rest);
      readyResolve();
    } else if (msg.type === "shared") state.shared[msg.key] = msg.value;
    else if (msg.type === "machines") state.machines = msg.machines;
    emit(msg);
  };
  es.onerror = () => emit({ type: "offline" });
  return es;
}

/** Runs a host call on the bridge: its value, or rejects with its error. */
export async function call(op, args = {}) {
  await ready;
  const res = await fetch("/api/call", {
    method: "POST",
    headers: { "content-type": "application/json", "x-herdr-web": "1" },
    body: JSON.stringify({ client: state.client, op, args }),
    credentials: "same-origin",
  });
  let body;
  try { body = await res.json(); } catch { throw new Error(`the bridge answered ${res.status}`); }
  if (!body.ok) throw new Error(body.error ?? "failed");
  return body.value;
}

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
