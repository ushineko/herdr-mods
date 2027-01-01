// Web terminals (spec 048 R1, R2): herdr-core's terminals through `hc connect`,
// which speaks the core's API over stdin/stdout the same way on every platform.
// A list is one short unframed session; an open terminal is one framed session
// of its own, kept while the page shows it.

import { spawn } from "node:child_process";
import { hcProgram, cleanEnv } from "./host.js";
import { encode, FrameReader, KIND, u32, size, readSize, groupTerminals } from "./frames.js";

const HELLO = (framed) => JSON.stringify({ jsonrpc: "2.0", id: 1, method: "hello", params: { generation: 1, framed } }) + "\n";
const rpc = (id, method, params) => Buffer.from(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
const rpcError = (e) => new Error(e?.data?.kind ? `${e.data.kind}: ${e.message}` : (e?.message ?? "failed"));

/** The terminals the core reaches, grouped for the page (048 D3). */
export const listTerminals = async (core, timeoutMs) => groupTerminals(await rawTerminals(core, timeoutMs));

/**
 * A core terminal as the desktop's terminals() gives it (049 D5): `status` a plain
 * word, the agent's report under `report`, and no screen text.
 */
export function asDesktop(t) {
  const { screen: _, status, ...rest } = t;
  return { ...rest, status: status?.state ?? null, report: status ?? null, selection: null };
}

/** The core's live terminals, as terminal.list gives them. */
export function rawTerminals(core, timeoutMs = 15_000) {
  return new Promise((resolve, reject) => {
    const hc = spawn(hcProgram(), ["connect"], { stdio: ["pipe", "pipe", "ignore"], env: cleanEnv(core), windowsHide: true });
    let out = "";
    const timer = setTimeout(() => { hc.kill(); reject(new Error("the core didn't answer")); }, timeoutMs);
    hc.on("error", (e) => { clearTimeout(timer); reject(e); });
    hc.stdout.on("data", (d) => {
      out += d.toString("utf8");
      const lines = out.split("\n");
      if (lines.length < 3) return; // hello's answer, then the list's
      clearTimeout(timer);
      hc.kill();
      try {
        const r = JSON.parse(lines[1]);
        if (r.error) throw rpcError(r.error);
        resolve(r.result?.terminals ?? r.result ?? []);
      } catch (e) { reject(e); }
    });
    hc.stdin.write(HELLO(false) + JSON.stringify({ jsonrpc: "2.0", id: 2, method: "terminal.list", params: {} }) + "\n");
  });
}

/**
 * One open terminal. `on` receives { data: Buffer } | { resize: {cols, rows} } |
 * { closed: reason }. open() resolves with the size it attached at: the terminal's
 * own unless a size is given (D2).
 */
export class Attachment {
  constructor(address, on, core) {
    this.address = address;
    this.core = core; // the herdr-core session (050 D6)
    this.on = on;
    this.channel = null;
    this.closed = false;
    this.pending = new Map(); // rpc id -> { resolve, reject }
    this.nextId = 2;
    this.attachId = null;
  }

  async open({ cols, rows, history = 1000, observe = false } = {}) {
    this.hc = spawn(hcProgram(), ["connect"], { stdio: ["pipe", "pipe", "ignore"], env: cleanEnv(this.core), windowsHide: true });
    this.hc.on("error", (e) => this.end(`hc: ${e.message}`));
    this.hc.on("close", () => this.end("the stream ended"));
    const reader = new FrameReader();
    let framed = false, pre = Buffer.alloc(0);
    const hello = new Promise((resolve, reject) => { this.pending.set(1, { resolve, reject }); });
    this.hc.stdout.on("data", (d) => {
      try {
        if (!framed) {
          pre = Buffer.concat([pre, d]);
          const nl = pre.indexOf(10);
          if (nl < 0) return;
          const r = JSON.parse(pre.subarray(0, nl).toString("utf8"));
          framed = true;
          this.settle(1, r);
          d = pre.subarray(nl + 1);
          if (!d.length) return;
        }
        for (const f of reader.push(d)) this.frame(f);
      } catch (e) { this.end(`bad stream: ${e.message}`); }
    });
    this.hc.stdin.write(HELLO(true));
    await hello;
    // Its size before this page: kept to put back when the page leaves (048 D2).
    const t = await this.call("terminal.get", { terminal: this.address });
    this.native = { cols: t.cols || 80, rows: t.rows || 24 };
    if (!cols || !rows) ({ cols, rows } = this.native);
    this.ours = { cols, rows }; // the size this page last set
    this.taken = false; // another viewer has resized it since
    // frame() takes the stream's channel from this call's answer as soon as it is
    // read: the first frames on it can come in the same chunk, before this resumes.
    this.attachId = this.nextId;
    const r = await this.call("terminal.attach", { terminal: this.address, cols, rows, history, observe, resize_notifications: true });
    this.channel = r.channel;
    this.observe = observe;
    if (!observe) this.send(KIND.FOCUS, Buffer.from([1]));
    return { cols, rows, nativeCols: this.native.cols, nativeRows: this.native.rows, terminal: r.terminal };
  }

  call(method, params) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.hc.stdin.write(encode(0, KIND.DATA, rpc(id, method, params)));
      setTimeout(() => { if (this.pending.delete(id)) reject(new Error(`${method}: no answer`)); }, 15_000);
    });
  }

  settle(id, r) {
    const p = this.pending.get(id);
    if (!p) return;
    this.pending.delete(id);
    if (r.error) p.reject(rpcError(r.error));
    else p.resolve(r.result);
  }

  frame({ channel, kind, payload }) {
    if (channel === 0) {
      if (kind === KIND.DATA) {
        const r = JSON.parse(payload.toString("utf8"));
        if (r.id === this.attachId && r.result?.channel !== undefined) this.channel = r.result.channel;
        if (r.id !== undefined) this.settle(r.id, r);
      }
      return;
    }
    if (channel !== this.channel) return;
    if (kind === KIND.DATA) {
      this.send(KIND.CREDIT, u32(payload.length)); // or the core stops sending
      this.on({ data: payload });
    } else if (kind === KIND.RESIZE) {
      const s = readSize(payload);
      if (!s) return;
      if (s.cols !== this.ours?.cols || s.rows !== this.ours?.rows) this.taken = true;
      this.on({ resize: s });
    } else if (kind === KIND.CLOSE) this.end("the terminal closed");
  }

  send(kind, payload) {
    if (this.closed || this.channel === null) return;
    this.hc.stdin.write(encode(this.channel, kind, payload));
  }

  keys(bytes) { this.send(KIND.DATA, bytes); }
  resize(cols, rows) {
    this.ours = { cols, rows };
    this.taken = false;
    this.send(KIND.RESIZE, size(cols, rows));
  }
  focus(on) { this.send(KIND.FOCUS, Buffer.from([on ? 1 : 0])); }

  // Leaving: a terminal this page resized goes back to the size it had, unless
  // another viewer (the desktop, sat at again) has resized it since.
  close() {
    if (this.closed) return;
    const n = this.native, o = this.ours;
    if (!this.observe && n && o && !this.taken && (n.cols !== o.cols || n.rows !== o.rows)) this.send(KIND.RESIZE, size(n.cols, n.rows));
    this.send(KIND.CLOSE);
    this.end("closed");
  }

  end(reason) {
    if (this.closed) return;
    this.closed = true;
    for (const p of this.pending.values()) p.reject(new Error(reason));
    this.pending.clear();
    try { this.hc?.stdin.end(); } catch { /* gone */ }
    setTimeout(() => { try { this.hc?.kill(); } catch { /* gone */ } }, 1000).unref();
    this.on({ closed: reason });
  }
}
