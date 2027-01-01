// Web host (spec 047 R5, R9): the `websocket` module. The page can't connect anywhere
// but the bridge (D6), so the bridge opens the socket, on its own machine's loopback
// only, and its messages come back on the event stream.
import { call, on, toBase64, fromBase64 } from "./bridge.js";

const sockets = new Map(); // id -> socket state
const early = new Map(); // id -> messages that came before ws.open answered

on("ws", (m) => {
  const s = sockets.get(m.id);
  const data = m.text !== undefined ? m.text : fromBase64(m.base64);
  if (s) s.push(data);
  else { if (!early.has(m.id)) early.set(m.id, []); early.get(m.id).push(data); }
});
on("ws-close", (m) => { sockets.get(m.id)?.end(new Error(m.reason)); if (!sockets.has(m.id)) early.set(m.id, [new Error(m.reason)]); });
// A new event stream (the bridge restarted, or the page lost it) has none of the old sockets.
on("snapshot", () => { for (const s of sockets.values()) s.end(new Error("the connection ended")); });

function socket(id) {
  const queue = [], waiting = [];
  let ended = null;
  const s = {
    push(data) { const w = waiting.shift(); if (w) w.resolve(data); else queue.push(data); },
    end(err) {
      if (ended) return;
      ended = err;
      sockets.delete(id);
      for (const w of waiting.splice(0)) w.reject(err);
    },
  };
  sockets.set(id, s);
  for (const m of early.get(id) ?? []) (m instanceof Error ? s.end(m) : s.push(m));
  early.delete(id);
  return {
    read() {
      if (queue.length) return Promise.resolve(queue.shift());
      if (ended) return Promise.reject(ended);
      return new Promise((resolve, reject) => waiting.push({ resolve, reject }));
    },
    write: (data) => (ended ? Promise.reject(ended)
      : call("ws.write", typeof data === "string" ? { id, text: data } : { id, base64: toBase64(data) }).then(() => {})),
    close: () => { s.end(new Error("closed")); return call("ws.close", { id }).then(() => {}, () => {}); },
  };
}

export const WebSocket = {
  async connect(url) {
    const id = await call("ws.open", { url });
    return socket(id);
  },
};
