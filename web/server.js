#!/usr/bin/env node
// Web host bridge (spec 047): serves the page, the shim and the installed mods of
// an app home, and runs the mods' host calls. The browser talks to this and
// nothing else (D6). Listens on 127.0.0.1 only; publish it with `tailscale serve`.
//
//   node web/server.js --allow you@example.com [--port 7788] [--home ~/.config/herdr-app]
//                      [--host box.tailnet.ts.net] [--theme colours.json]
//                      [--session work=~/.config/herdr-app-work,work]...

import * as http from "node:http";
import * as fsp from "node:fs/promises";
import { watch as fsWatch } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { parseArgs, checkRequest, socketAllowed, within, dataFile, iconFile } from "./bridge/access.js";
import * as host from "./bridge/host.js";
import { DEFAULT_THEME } from "./bridge/theme.js";
import { listTerminals, rawTerminals, asDesktop, Attachment } from "./bridge/terminals.js";
import { dockFromLayout } from "./bridge/dock.js";
import { findFaces, fontFaceCss } from "./bridge/fonts.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MAX_BODY = 16 * 1024 * 1024;

let cfg;
try { cfg = parseArgs(process.argv.slice(2), process.env); } catch (e) {
  console.error(`herdr-web: ${e.message}`);
  process.exit(2);
}
const readJson = async (file, fallback) => {
  try { return JSON.parse(await fsp.readFile(file, "utf8")); } catch { return fallback; }
};
const expandHome = (p) => (p === "~" || p.startsWith("~/") ? path.join(os.homedir(), p.slice(1)) : p);

// ---- sessions (spec 050 D6) -----------------------------------------------------------
// Each is a herdr session as a desktop window sees it: an app home (its mods, settings,
// shared values, the chat's cache) and a herdr-core session (HC_SESSION; the default
// session keeps the bridge's own). A page works in one, chosen when it connects.
const SESSIONS = new Map();
async function addSession(name, home, core) {
  const appHome = path.resolve(expandHome(home));
  SESSIONS.set(name, {
    name, appHome, core, modsRoot: path.join(appHome, "mods"),
    // shared(): seeded from the desktop app's values; the page's changes stay in the
    // bridge (the desktop's shared.json is the desktop's).
    shared: await readJson(path.join(appHome, "shared.json"), {}),
    machines: await host.machines(core),
    terminals: null, terminalsJson: "", polling: null,
  });
}
await addSession("default", cfg.home ?? path.join(os.homedir(), ".config", "herdr-app"), null);
for (const x of cfg.sessions) await addSession(x.name, x.home, x.hcSession);
const DEFAULT = SESSIONS.get("default");
const sessionNames = [...SESSIONS.keys()];

const themeOverride = cfg.theme ? await readJson(path.resolve(cfg.theme), {}) : {};
setInterval(async () => {
  for (const s of SESSIONS.values()) {
    const next = await host.machines(s.core);
    if (JSON.stringify(next) !== JSON.stringify(s.machines)) { s.machines = next; broadcastTo(s, { type: "machines", machines: next }); }
  }
}, 30_000).unref();

// What the page runs, as one id (049): the page, the shim, lib/ and the installed
// mods, by path, size and time. Looked at every 10 s, so an install is noticed
// without restarting the bridge; open pages are told, and reload.
let version = "";
async function computeVersion() {
  const h = createHash("sha256");
  const walk = async (dir, depth = 0) => {
    let names;
    try { names = (await fsp.readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name)); } catch { return; }
    for (const d of names) {
      const p = path.join(dir, d.name);
      if (d.isDirectory()) { if (depth < 4 && !d.name.startsWith(".") && d.name !== "node_modules") await walk(p, depth + 1); continue; }
      try { const st = await fsp.stat(p); h.update(`${p}\0${st.size}\0${st.mtimeMs}\n`); } catch { /* gone meanwhile */ }
    }
  };
  for (const dir of [path.join(HERE, "page"), path.join(HERE, "shim"), path.join(HERE, "vendor"), path.join(HERE, "..", "lib"), ...[...SESSIONS.values()].map((x) => x.modsRoot)]) await walk(dir);
  return h.digest("hex").slice(0, 16);
}
version = await computeVersion();
setInterval(async () => {
  const next = await computeVersion();
  if (next !== version) { version = next; broadcast({ type: "version", version }); }
}, 10_000).unref();

async function snapshot(client, s) {
  return {
    type: "snapshot", client, version, session: s.name, sessions: sessionNames,
    // Each session's app home, by name (052: spaces-bar names another window by its home).
    sessionHomes: Object.fromEntries([...SESSIONS.values()].map((x) => [x.name, x.appHome])),
    theme: { ...DEFAULT_THEME, ...themeOverride },
    settings: await readJson(path.join(s.appHome, "settings.json"), {}),
    shared: s.shared, machines: s.machines,
    home: os.homedir(), appHome: s.appHome, platform: host.platform(), hostname: os.hostname(),
  };
}

// ---- the event stream, one per page -----------------------------------------------

const clients = new Map(); // id -> { res, sockets: Map<id, WebSocket> }
const send = (res, msg) => res.write(`data: ${JSON.stringify(msg)}\n\n`);
function broadcast(msg) { for (const c of clients.values()) send(c.res, msg); }
function broadcastTo(s, msg) { for (const c of clients.values()) if (c.session === s) send(c.res, msg); }

async function events(req, res, url) {
  const id = randomBytes(12).toString("hex");
  const s = SESSIONS.get(url.searchParams.get("session")) ?? DEFAULT;
  res.writeHead(200, { ...HEADERS, "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
  const c = { res, session: s, sockets: new Map(), terms: new Map(), watches: new Map(), folders: new Map(), follows: false };
  clients.set(id, c);
  send(res, await snapshot(id, s));
  // A data ping, not a comment: the page can see it, and reconnects when they stop.
  const ping = setInterval(() => send(res, { type: "ping" }), 15_000);
  let gone = false;
  const bye = () => {
    if (gone) return;
    gone = true;
    clearInterval(ping);
    for (const ws of c.sockets.values()) { try { ws.close(); } catch { /* gone */ } }
    for (const t of c.terms.values()) t.close(); // its hc connect processes end with it (048)
    for (const w of c.watches.values()) w.a.close();
    for (const f of c.folders.values()) f.close();
    clients.delete(id);
  };
  req.on("close", bye);
  res.on("close", bye);
}

// ---- a mod's sockets, proxied (R5, R9) ----------------------------------------------

function openSocket(c, url) {
  if (!socketAllowed(url)) return Promise.reject(new Error("the web host opens sockets to this machine's loopback only"));
  if (typeof WebSocket !== "function") return Promise.reject(new Error("this Node has no WebSocket client (Node 22 or later)"));
  return new Promise((resolve, reject) => {
    const id = randomBytes(8).toString("hex");
    const ws = new WebSocket(url);
    ws.binaryType = "arraybuffer";
    const timer = setTimeout(() => { try { ws.close(); } catch { /* */ } reject(new Error("the port does not answer")); }, 10_000);
    ws.addEventListener("open", () => { clearTimeout(timer); c.sockets.set(id, ws); resolve(id); });
    ws.addEventListener("error", () => { clearTimeout(timer); reject(new Error("could not connect")); });
    ws.addEventListener("message", (m) => send(c.res, typeof m.data === "string"
      ? { type: "ws", id, text: m.data }
      : { type: "ws", id, base64: Buffer.from(m.data).toString("base64") }));
    ws.addEventListener("close", (e) => {
      if (!c.sockets.delete(id)) return;
      send(c.res, { type: "ws-close", id, reason: `closed ${e.code}${e.reason ? ` ${e.reason}` : ""}` });
    });
  });
}

// ---- terminals (spec 048) ------------------------------------------------------------

async function openTerminal(c, { terminal, cols, rows }) {
  const id = randomBytes(8).toString("hex");
  const a = new Attachment(String(terminal), (m) => {
    if (m.data) send(c.res, { type: "term-data", id, base64: m.data.toString("base64") });
    else if (m.resize) send(c.res, { type: "term-resize", id, ...m.resize });
    else if (m.closed) { c.terms.delete(id); send(c.res, { type: "term-closed", id, reason: m.closed }); }
  }, c.session.core);
  c.terms.set(id, a);
  try {
    const at = await a.open({ cols: Number(cols) || 0, rows: Number(rows) || 0 });
    return { id, cols: at.cols, rows: at.rows, nativeCols: at.nativeCols, nativeRows: at.nativeRows, title: at.terminal?.title ?? "" };
  } catch (e) {
    a.close();
    throw e;
  }
}
const term = (c, id) => {
  const t = c.terms.get(id);
  if (!t) throw new Error("that terminal isn't open");
  return t;
};
const clampSize = (n) => Math.min(Math.max(Math.round(Number(n) || 0), 2), 1000);

// ---- terminal facts and output, for the chat (spec 049 D5) ------------------------------

// terminals(): a session's core's list, pushed to its pages that follow it when it changes.
const FOLLOW_MS = 1500;
async function pollTerminals(s) {
  try {
    const list = (await rawTerminals(s.core)).map(asDesktop);
    const json = JSON.stringify(list);
    if (json === s.terminalsJson) return;
    s.terminals = list;
    s.terminalsJson = json;
    for (const c of clients.values()) if (c.follows && c.session === s) send(c.res, { type: "terminals", terminals: list });
  } catch { /* the core didn't answer: the next poll tries again */ }
}
function follow(c) {
  const s = c.session;
  c.follows = true;
  if (!s.polling) s.polling = setInterval(() => {
    if (![...clients.values()].some((x) => x.follows && x.session === s)) { clearInterval(s.polling); s.polling = null; s.terminals = null; s.terminalsJson = ""; return; }
    pollTerminals(s);
  }, FOLLOW_MS);
  return s.terminals ?? pollTerminals(s).then(() => s.terminals ?? []);
}

// watchTerminal(t): resolves on the terminal's next output, from an observe-only
// attach the page keeps while it watches (dropped after a minute unwatched). The
// first paint on attaching isn't news; output is reported at most every 150 ms.
const WATCH_QUIET_MS = 250, WATCH_IDLE_MS = 60_000, WATCH_EVERY_MS = 150;
async function watchTerminal(c, terminal) {
  let w = c.watches.get(terminal);
  if (!w || w.a.closed) {
    w = { waiters: [], ready: 0, last: 0, timer: null };
    w.a = new Attachment(terminal, (m) => {
      if (m.closed) {
        c.watches.delete(terminal);
        for (const f of w.waiters.splice(0)) f.reject(new Error(m.closed));
        return;
      }
      if (!m.data || Date.now() < w.ready) return;
      const wait = Math.max(0, w.last + WATCH_EVERY_MS - Date.now());
      if (w.timer) return;
      w.timer = setTimeout(() => {
        w.timer = null;
        w.last = Date.now();
        for (const f of w.waiters.splice(0)) f.resolve(null);
      }, wait);
    }, c.session.core);
    c.watches.set(terminal, w);
    await w.a.open({ observe: true, history: 0 });
    w.ready = Date.now() + WATCH_QUIET_MS;
  }
  clearTimeout(w.idle);
  return new Promise((resolve, reject) => {
    w.waiters.push({ resolve, reject });
    w.idle = setTimeout(() => { if (!w.waiters.length) { w.a.close(); c.watches.delete(terminal); } }, WATCH_IDLE_MS);
  });
}

// watchFolder(dir) on the bridge's machine (049): resolves with the paths that changed
// since the last call, or with the next change. One fs.watch per folder and page,
// closed after a minute with nobody waiting.
const FOLDER_IDLE_MS = 60_000;
function watchFolder(c, dir) {
  let f = c.folders.get(dir);
  if (!f) {
    f = { pending: new Set(), waiters: [], idle: null };
    const flush = () => {
      if (!f.pending.size || !f.waiters.length) return;
      const paths = [...f.pending];
      f.pending.clear();
      for (const w of f.waiters.splice(0)) w.resolve(paths);
    };
    try {
      f.watcher = fsWatch(dir, { recursive: true }, (_event, name) => {
        f.pending.add(name ? path.join(dir, String(name)) : dir);
        flush();
      });
    } catch (e) {
      return Promise.reject(new Error(`can't watch ${dir}: ${e.message}`));
    }
    f.watcher.on("error", (e) => { for (const w of f.waiters.splice(0)) w.reject(e); f.close(); });
    f.close = () => { try { f.watcher.close(); } catch { /* gone */ } clearTimeout(f.idle); c.folders.delete(dir); };
    f.flush = flush;
    c.folders.set(dir, f);
  }
  clearTimeout(f.idle);
  f.idle = setTimeout(() => { if (!f.waiters.length) f.close(); }, FOLDER_IDLE_MS);
  return new Promise((resolve, reject) => { f.waiters.push({ resolve, reject }); f.flush(); });
}

// ---- the desktop's own "+" (spec 051 D4) ----------------------------------------------
// The page's "+" asks the desktop app to do what its own "+" does, through its command
// line in the session's app home, so a new tab or space is the desktop's, shown in its
// window too. Only these commands, and never moving the desktop's view (focus false:
// the operator, 2027-01-01).
const API_FRESH_MS = 700;
const apiCache = new Map(); // session name -> { at, value | promise }
function appApi(session) {
  const hit = apiCache.get(session.name);
  if (hit && (hit.promise || Date.now() - hit.at < API_FRESH_MS)) return hit.promise ?? hit.value;
  const promise = host.run(host.appProgram(), ["ls", "--api"], { env: { HERDR_APP_HOME: session.appHome }, core: session.core, timeout: 10_000, maxOutput: 32 * 1024 * 1024 })
    .then((r) => {
      let out = null;
      try { out = JSON.parse(r.stdout); } catch { /* not JSON */ }
      if (r.code !== 0 || !Array.isArray(out?.spaces)) {
        throw new Error(/usage/.test(r.stderr) ? "this desktop app has no ls --api (the fork's spec 013)" : r.stderr.trim() || "the desktop app isn't running for this session");
      }
      apiCache.set(session.name, { at: Date.now(), value: out });
      return out;
    })
    .catch((e) => { apiCache.delete(session.name); throw e; });
  apiCache.set(session.name, { promise });
  return promise;
}

// What the page asks the desktop to do (051 D4, 052 D4). Those that can move the window
// get focus: false, so it stays where it was; the others change tabs without moving it.
const APP_COMMANDS = new Set(["space.new", "tab.new", "pane.stack", "tab.close", "tab.move", "tab.rename", "space.rename",
  "pane.split", "pane.move_in_stack", "pane.unstack", "terminal.keep", "pane.close", "pane.rename"]);
const TAKES_FOCUS = new Set(["space.new", "tab.new", "pane.stack", "terminal.keep"]);
async function appDo(c, command, args) {
  if (!APP_COMMANDS.has(command)) throw new Error(`the page doesn't run ${command}`);
  const r = await host.run(host.appProgram(), ["do", command, JSON.stringify(TAKES_FOCUS.has(command) ? { ...(args ?? {}), focus: false } : (args ?? {}))],
    { env: { HERDR_APP_HOME: c.session.appHome }, core: c.session.core, timeout: 30_000 });
  let out = null;
  try { out = JSON.parse(r.stdout); } catch { /* not JSON */ }
  if (r.code !== 0 || out?.error) throw new Error(out?.error ?? (r.stderr.trim() || `${command} failed (is the desktop app running?)`));
  return out;
}

// The agents a new tab can start (the desktop's menu lists its known agents): the app
// home's programs.json entries that have a `run`, and the usual agents, kept when
// installed on that machine.
const USUAL_AGENTS = [["claude", ["claude"]], ["codex", ["codex"]], ["antigravity", ["agy"]], ["opencode", ["opencode"]]];
async function agentsOn(c, on) {
  const programs = (await readJson(path.join(c.session.appHome, "programs.json"), {}))?.programs ?? {};
  const list = new Map(USUAL_AGENTS);
  for (const [key, p] of Object.entries(programs)) if (Array.isArray(p?.run) && p.run.length) list.set(key, p.run);
  const out = [];
  for (const [key, run] of list) {
    const r = await host.exec("sh", ["-c", 'command -v "$1" >/dev/null 2>&1', "check", run[0]], { on }, c.session.core).catch(() => ({ code: 1 }));
    if (r.code === 0) out.push({ key, run });
  }
  return out;
}

// ---- calls --------------------------------------------------------------------------

const OPS = {
  exec: ({ command, args, options }, c) => host.exec(String(command), args ?? [], options ?? {}, c.session.core),
  hc: ({ args }, c) => host.hc(args ?? [], c.session.core),
  readTextFile: ({ path: p, options }, c) => host.readTextFile(String(p), options ?? {}, c.session.core),
  writeTextFile: ({ path: p, text, expected }) => host.writeTextFile(String(p), String(text), expected ?? null),
  "fs.readFile": ({ path: p, encoding }) => host.fs.readFile(String(p), encoding),
  "fs.writeFile": ({ path: p, text, base64 }) => host.fs.writeFile(String(p), base64 !== undefined ? Buffer.from(base64, "base64") : String(text)),
  "fs.readdir": ({ path: p, withFileTypes }) => host.fs.readdir(String(p), withFileTypes),
  "fs.exists": ({ path: p }) => host.fs.exists(String(p)),
  "fs.unlink": ({ path: p }) => host.fs.unlink(String(p)),
  "fs.mkdir": ({ path: p, recursive }) => host.fs.mkdir(String(p), recursive),
  machines: (_a, c) => c.session.machines,
  setShared: ({ key, value }, c) => {
    const k = typeof key === "string" ? key : JSON.stringify(key);
    c.session.shared[k] = value;
    broadcastTo(c.session, { type: "shared", key: k, value });
    return null;
  },
  "ws.open": ({ url }, c) => openSocket(c, String(url)),
  "ws.write": ({ id, text, base64 }, c) => {
    const ws = c.sockets.get(id);
    if (!ws) throw new Error("the connection ended");
    ws.send(base64 !== undefined ? Buffer.from(base64, "base64") : String(text));
    return null;
  },
  "ws.close": ({ id }, c) => { c.sockets.get(id)?.close(); return null; },
  "term.list": (_a, c) => listTerminals(c.session.core),
  "term.open": (args, c) => openTerminal(c, args),
  "term.keys": ({ id, text, base64 }, c) => { term(c, id).keys(base64 !== undefined ? Buffer.from(base64, "base64") : Buffer.from(String(text), "utf8")); return null; },
  "term.resize": ({ id, cols, rows }, c) => { term(c, id).resize(clampSize(cols), clampSize(rows)); return null; },
  "term.focus": ({ id, on }, c) => { term(c, id).focus(Boolean(on)); return null; },
  "term.close": ({ id }, c) => { c.terms.get(id)?.close(); return null; },
  // A program as a new terminal in the session's core (051 D1): a mod's tab.new with
  // an argv (an editor), or a new tab's shell (D4). Its address comes back.
  "term.run": async ({ argv, cwd, on, labels, name }, c) => {
    if (!Array.isArray(argv) || !argv.length || !argv.every((a) => typeof a === "string")) throw new Error("term.run needs an argv");
    const args = ["run", "--bg", "--json"];
    if (on) args.push("--on", String(on));
    if (cwd) args.push("--cwd", String(cwd));
    if (name && /^[a-z0-9_-]{1,32}$/.test(name)) args.push("--name", name);
    for (const [k, v] of Object.entries(labels ?? {})) if (/^[a-z_][a-z0-9_.]*$/.test(k)) args.push("--label", `${k}=${String(v)}`);
    const r = await host.hc([...args, "--", ...argv], c.session.core);
    let j;
    try { j = JSON.parse(r.stdout.trim().split("\n").pop()); } catch { throw new Error(r.stderr.trim() || "hc run failed"); }
    if (j.error) throw new Error(j.error.message ?? String(j.error));
    return { address: j.address, cwd: j.cwd ?? cwd ?? null };
  },
  "terminals.follow": (_a, c) => follow(c),
  "term.watch": ({ terminal }, c) => watchTerminal(c, String(terminal)),
  watchFolder: ({ path: p }, c) => watchFolder(c, String(p)),
  "app.do": ({ command, args }, c) => appDo(c, String(command), args),
  // The desktop window's spaces, tabs, panes and nested-tab stacks (ushineko spec 012).
  "app.ls": async (_a, c) => {
    const r = await host.run(host.appProgram(), ["ls"], { env: { HERDR_APP_HOME: c.session.appHome }, core: c.session.core, timeout: 10_000 });
    let out = null;
    try { out = JSON.parse(r.stdout); } catch { /* not JSON */ }
    if (r.code !== 0 || !out?.spaces) throw new Error(r.stderr.trim() || "the desktop app isn't running for this session");
    return out;
  },
  // What the window's mods read (052 D3; the app fork's ushineko spec 013): one run
  // per session at a time, kept a moment, as every page polls it.
  "app.api": (_a, c) => appApi(c.session),
  "app.agents": ({ on }, c) => agentsOn(c, on ?? null),
  // The desktop's dock, from the session's layout (050 D2).
  dock: async (_a, c) => {
    const s = c.session;
    const name = String(s.shared.layout ?? (await readJson(path.join(s.appHome, "shared.json"), {})).layout ?? "");
    const layout = /^[\w.-]+$/.test(name) ? await readJson(path.join(s.appHome, "layouts", `${name}.json`), null) : null;
    return dockFromLayout(layout);
  },
};

// Calls that wait (050): a terminal's next output, a folder's next change. Answering
// them when they resolve held an HTTP connection each, and over HTTP/1.1 a browser
// allows six per host: with the chat's and the dock's watches waiting, nothing else
// loaded (the chat's own code hung). They answer at once with an id instead, and
// their result comes on the page's event stream.
const WAITING = new Set(["term.watch", "watchFolder"]);

// A call's JSON body, or null after answering the error.
async function jsonBody(req, res) {
  const chunks = [];
  let size = 0;
  for await (const b of req) {
    size += b.length;
    if (size > MAX_BODY) { reply(res, 413, { ok: false, error: "too large" }); return null; }
    chunks.push(b);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { reply(res, 400, { ok: false, error: "not JSON" }); return null; }
}

async function call(req, res) {
  const body = await jsonBody(req, res);
  if (!body) return;
  const op = OPS[body?.op];
  const c = clients.get(body?.client);
  if (!op) return reply(res, 400, { ok: false, error: `unknown call ${body?.op}` });
  if (!c) return reply(res, 409, { ok: false, error: "no event stream: reload the page" });
  if (WAITING.has(body.op)) {
    const pending = randomBytes(8).toString("hex");
    reply(res, 200, { ok: true, value: { pending } });
    Promise.resolve().then(() => op(body.args ?? {}, c)).then(
      (value) => { if (clients.get(body.client) === c) send(c.res, { type: "done", id: pending, ok: true, value: value ?? null }); },
      (e) => { if (clients.get(body.client) === c) send(c.res, { type: "done", id: pending, ok: false, error: String(e?.message ?? e) }); },
    );
    return;
  }
  try {
    reply(res, 200, { ok: true, value: (await op(body.args ?? {}, c)) ?? null });
  } catch (e) {
    reply(res, 200, { ok: false, error: String(e?.message ?? e) });
  }
}

// A file a mod opened "with the desktop's app", for the person's device instead (051):
// its bytes, which the page shows or shares as a blob. POST with the calls' checks.
async function deviceFile(req, res) {
  const body = await jsonBody(req, res);
  if (!body) return;
  const c = clients.get(body?.client);
  if (!c) return reply(res, 409, "no event stream: reload the page");
  try {
    const bytes = await host.readForDevice(String(body.path ?? ""), body.on ? String(body.on) : null, c.session.core);
    res.writeHead(200, { ...HEADERS, "content-type": "application/octet-stream", "content-length": bytes.length, "cache-control": "no-store" });
    res.end(bytes);
  } catch (e) {
    reply(res, 422, String(e?.message ?? e));
  }
}

// The desktop's terminal font for the page (052 D5): @font-face rules for its four
// faces, and the files by number (never by path). Found once per family and session.
const FONTS_FRESH_MS = 10 * 60_000;
const fontCache = new Map(); // session name -> { family, faces, at }
async function sessionFonts(s) {
  const api = apiCache.get(s.name)?.value;
  const family = String(api?.settings?.font_family ?? api?.settings?.font ?? (await readJson(path.join(s.appHome, "settings.json"), {})).font ?? "");
  const hit = fontCache.get(s.name);
  if (hit && hit.family === family && Date.now() - hit.at < FONTS_FRESH_MS) return hit;
  const faces = family ? await findFaces(family, (cmd, args) => host.run(cmd, args, { timeout: 10_000 })) : [];
  const out = { family, faces, at: Date.now() };
  fontCache.set(s.name, out);
  return out;
}
async function fontCss(res, s) {
  const { family, faces } = await sessionFonts(s);
  const css = faces.length ? fontFaceCss(family, faces, (i) => `/desktop-font/${encodeURIComponent(s.name)}/${i}`) : "/* no desktop font found */";
  res.writeHead(200, { ...HEADERS, "content-type": "text/css; charset=utf-8", "cache-control": "no-cache" });
  res.end(css);
}
async function fontFile(res, s, i) {
  const f = (await sessionFonts(s)).faces[i];
  if (!f) return reply(res, 404, "not found");
  const type = /\.otf$/i.test(f.file) ? "font/otf" : /\.woff2$/i.test(f.file) ? "font/woff2" : /\.woff$/i.test(f.file) ? "font/woff" : "font/ttf";
  const body = await fsp.readFile(f.file);
  // A day: the same file for the same family; the CSS itself is checked each load.
  res.writeHead(200, { ...HEADERS, "content-type": type, "content-length": body.length, "cache-control": "max-age=86400" });
  res.end(body);
}

// ---- files --------------------------------------------------------------------------

const TYPES = {
  ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".json": "application/json",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
  ".webp": "image/webp", ".css": "text/css; charset=utf-8", ".html": "text/html; charset=utf-8",
  ".webmanifest": "application/manifest+json", ".pdf": "application/pdf", ".woff2": "font/woff2", ".ttf": "font/ttf", ".txt": "text/plain; charset=utf-8",
};

async function file(res, p) {
  if (!p) return reply(res, 404, "not found");
  try {
    const st = await fsp.stat(p);
    if (!st.isFile()) return reply(res, 404, "not found");
    res.writeHead(200, { ...HEADERS, "content-type": TYPES[path.extname(p).toLowerCase()] ?? "application/octet-stream", "cache-control": "no-cache" });
    res.end(await fsp.readFile(p));
  } catch { reply(res, 404, "not found"); }
}

// The installed mods a page can show: a folder with main.js and mod.json.
async function modList(s) {
  const out = [];
  for (const name of (await fsp.readdir(s.modsRoot).catch(() => [])).sort()) {
    const dir = path.join(s.modsRoot, name);
    const meta = await readJson(path.join(dir, "mod.json"), null);
    if (meta && await host.fs.exists(path.join(dir, "main.js"))) out.push({ name, title: meta.title ?? name });
  }
  return out;
}

// The page, with its import map inline: the CSP names the map by its hash (R9).
const IMPORTS = {
  herdr: "/web/shim/herdr.js", "gpui-kit": "/web/shim/gpui-kit.js", gpui: "/web/shim/gpui-kit.js",
  "gpui-base": "/web/shim/gpui-base.js", crypto: "/web/shim/crypto.js", "fs/promises": "/web/shim/fs.js",
  websocket: "/web/shim/websocket.js", buffer: "/web/shim/buffer.js",
};
const importMap = JSON.stringify({ imports: IMPORTS });
const mapHash = createHash("sha256").update(importMap).digest("base64");
const CSP = [
  "default-src 'self'", `script-src 'self' 'sha256-${mapHash}'`, "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
  "connect-src 'self'", "font-src 'self'", "manifest-src 'self'", "object-src 'none'", "base-uri 'none'",
  "frame-ancestors 'none'", "form-action 'none'",
].join("; ");
const HEADERS = { "content-security-policy": CSP, "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" };

async function page(res) {
  const html = (await fsp.readFile(path.join(HERE, "page", "index.html"), "utf8"))
    .replace("<!--importmap-->", `<script type="importmap">${importMap}</script>`);
  res.writeHead(200, { ...HEADERS, "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" });
  res.end(html);
}

function reply(res, status, body) {
  const json = typeof body !== "string";
  res.writeHead(status, { ...HEADERS, "content-type": json ? "application/json" : "text/plain; charset=utf-8", "cache-control": "no-store" });
  res.end(json ? JSON.stringify(body) : body);
}

// ---- the server ---------------------------------------------------------------------

const server = http.createServer(async (req, res) => {
  const gate = checkRequest(req, cfg);
  if (!gate.ok) return reply(res, gate.status, gate.reason);
  const url = new URL(req.url, "http://bridge");
  const p = url.pathname;
  try {
    if (req.method === "POST" && p === "/api/call") return await call(req, res);
    if (req.method === "POST" && p === "/api/file") return await deviceFile(req, res);
    if (req.method === "POST") return reply(res, 404, "not found");
    if (p === "/" || p === "/index.html") return await page(res);
    if (p === "/api/events") return await events(req, res, url);
    if (p === "/api/mods") return reply(res, 200, await modList(SESSIONS.get(url.searchParams.get("session")) ?? DEFAULT));
    if (p.startsWith("/web/page/")) return await file(res, within(path.join(HERE, "page"), p.slice(10), path.sep));
    if (p.startsWith("/web/shim/")) return await file(res, within(path.join(HERE, "shim"), p.slice(10), path.sep));
    if (p.startsWith("/web/vendor/")) return await file(res, within(path.join(HERE, "vendor"), p.slice(12), path.sep));
    if (p.startsWith("/web/lib/")) return await file(res, within(path.join(HERE, "..", "lib"), p.slice(9), path.sep));
    // A mod's files, under the app home's mods/ only (icons are named from the app home),
    // and the chat's pictures and diagrams from its cache (050 D5): /home/... for the
    // default session, /session/<name>/... for another (050 D6).
    // The app home's program icons too (052: the desktop's bars draw them).
    const at = /^\/(?:home|session\/([a-z0-9][a-z0-9_-]*))\/(mods|data|icons)\/(.*)$/.exec(p);
    if (at) {
      const s = at[1] ? SESSIONS.get(at[1]) : DEFAULT;
      if (!s) return reply(res, 404, "not found");
      const f = at[2] === "mods" ? within(s.modsRoot, at[3], path.sep) : at[2] === "icons" ? iconFile(s.appHome, at[3], path.sep) : dataFile(s.appHome, at[3], path.sep);
      return await file(res, f);
    }
    if (p === "/desktop-fonts.css") return await fontCss(res, SESSIONS.get(url.searchParams.get("session")) ?? DEFAULT);
    const df = /^\/desktop-font\/([a-z0-9][a-z0-9_-]*)\/(\d{1,2})$/.exec(p);
    if (df) { const s = SESSIONS.get(df[1]); return s ? await fontFile(res, s, Number(df[2])) : reply(res, 404, "not found"); }
    if (p === "/manifest.webmanifest") return await file(res, path.join(HERE, "page", "manifest.webmanifest"));
    return reply(res, 404, "not found");
  } catch (e) {
    if (!res.headersSent) reply(res, 500, String(e?.message ?? e));
  }
});

server.listen(cfg.port, "127.0.0.1", () => {
  for (const s of SESSIONS.values()) console.log(`herdr-web: session ${s.name}: ${s.appHome}${s.core ? `, core session ${s.core}` : ""}`);
  console.log(`herdr-web: http://127.0.0.1:${cfg.port}; allowed: ${cfg.allow.join(", ")}`);
  console.log(`publish it: tailscale serve --bg ${cfg.port}`);
});
