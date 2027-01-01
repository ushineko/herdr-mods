// Web host (spec 047 R1, R4, R8): the host calls a mod makes, run on the bridge's
// machine. Another machine (`on`) is reached through this machine's herdr-core
// (`hc exec --on`, `hc file read --on`), never directly (D5).

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import * as fsp from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";

const MAX_OUTPUT = 8 * 1024 * 1024; // herdr's exec: 8 MiB
const MAX_TEXT = 1024 * 1024; // readTextFile: 1 MiB
const DEFAULT_TIMEOUT = 30_000;
const MAX_TIMEOUT = 600_000;

const clampTimeout = (ms) => Math.min(Math.max(Number(ms) || DEFAULT_TIMEOUT, 1), MAX_TIMEOUT);

/** The hc program: on PATH, else where its installer puts it. */
export function hcProgram() {
  const exe = process.platform === "win32" ? "hc.exe" : "hc";
  for (const dir of String(process.env.PATH ?? "").split(path.delimiter)) {
    if (dir && existsSync(path.join(dir, exe))) return path.join(dir, exe);
  }
  const fallback = path.join(os.homedir(), ".local", "bin", exe);
  return existsSync(fallback) ? fallback : exe;
}

// The bridge acts for a person, not for an agent: a bridge started from an agent's
// terminal inherits its HC_TERMINAL_ID, and herdr-core would then tag what the page
// sends as that agent's ("from t5r"). Programs the bridge runs get the environment
// without it.
const AGENT_VARS = ["HC_TERMINAL_ID", "HC_TERMINAL_SOCKET", "HC_SCOPE", "HC_CALLER"]; // not HC_SESSION: which core is deliberate
// `core` names the herdr-core session a page works in (050 D6): set as HC_SESSION for
// what runs for it. Without one (the default session) the bridge's own is kept.
export function cleanEnv(core, extra = null) {
  const env = { ...process.env };
  for (const k of AGENT_VARS) delete env[k];
  if (core) env.HC_SESSION = core;
  if (extra) Object.assign(env, extra);
  return env;
}

/** The desktop app's command line: on PATH, else where its installer puts it. */
export function appProgram() {
  if (process.platform === "win32") return path.join(os.homedir(), "AppData", "Local", "Programs", "herdr-app", "herdr-app.exe");
  for (const dir of String(process.env.PATH ?? "").split(path.delimiter)) {
    if (dir && existsSync(path.join(dir, "herdr-app"))) return path.join(dir, "herdr-app");
  }
  return path.join(os.homedir(), ".local", "bin", "herdr-app");
}

/** Runs a program (no shell): { code, stdout, stderr }, or rejects when it can't start. */
export function run(command, args = [], { cwd, timeout, input, core, env = null, maxOutput = MAX_OUTPUT } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(command, args.map(String), { cwd: cwd || os.homedir(), env: cleanEnv(core, env), windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    } catch (e) { reject(e); return; }
    const out = [], err = [];
    let size = 0;
    const take = (list) => (b) => { size += b.length; if (size <= maxOutput) list.push(b); };
    child.stdout.on("data", take(out));
    child.stderr.on("data", take(err));
    const timer = setTimeout(() => child.kill("SIGKILL"), clampTimeout(timeout));
    child.on("error", (e) => { clearTimeout(timer); reject(new Error(`${command}: ${e.message}`)); });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve({ code: code ?? (signal ? 128 : 1), stdout: Buffer.concat(out).toString("utf8"), stderr: Buffer.concat(err).toString("utf8") });
    });
    if (input !== undefined) child.stdin.end(input);
    else child.stdin.end();
  });
}

// hc's JSON answer, or throws its error's message.
async function hcJson(args, opts) {
  // --json goes before the rest: after `exec ... --`, it would be the program's.
  const sub = args[0] === "file" || args[0] === "machine" ? 2 : 1;
  const r = await run(hcProgram(), [...args.slice(0, sub), "--json", ...args.slice(sub)], opts);
  let j;
  try { j = JSON.parse(r.stdout); } catch {
    try { j = JSON.parse(r.stderr); } catch { throw new Error(r.stderr.trim() || `hc ${args[0]} failed`); }
  }
  if (j?.error) {
    const e = new Error(j.error.message ?? String(j.error));
    e.kind = j.error.kind;
    throw e;
  }
  return j;
}

const b64 = (s) => (s ? Buffer.from(s, "base64").toString("utf8") : "");

/** herdr's exec: here, or on `on` through the core. */
export async function exec(command, args = [], options = {}, core, maxOutput = MAX_OUTPUT) {
  const { cwd, on, timeout } = options ?? {};
  if (!on) return run(command, args, { cwd, timeout, core, maxOutput });
  const secs = Math.ceil(clampTimeout(timeout) / 1000);
  const j = await hcJson(["exec", "--on", on, ...(cwd ? ["--cwd", cwd] : []), "--timeout", String(secs), "--", command, ...args.map(String)],
    { timeout: clampTimeout(timeout) + 5000, core, maxOutput: maxOutput * 2 });
  return { code: j.code ?? (j.timed_out ? 124 : 1), stdout: b64(j.stdout), stderr: b64(j.stderr) };
}

/** herdr's hc. */
export const hc = (args, core) => run(hcProgram(), args.map(String), { timeout: MAX_TIMEOUT, core });

/** herdr's readTextFile: the text, or null if absent. */
export async function readTextFile(file, options = {}, core) {
  if (options?.on) {
    try {
      const j = await hcJson(["file", "read", "--on", options.on, file], { timeout: DEFAULT_TIMEOUT, core });
      return String(j.text ?? "").slice(0, MAX_TEXT);
    } catch (e) {
      if (e.kind === "not_found") return null;
      throw e;
    }
  }
  try {
    const fh = await fsp.open(file, "r");
    try {
      const b = Buffer.alloc(MAX_TEXT);
      const { bytesRead } = await fh.read(b, 0, MAX_TEXT, 0);
      return b.subarray(0, bytesRead).toString("utf8");
    } finally { await fh.close(); }
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}

/** herdr's writeTextFile: only if the file still holds `expected` (null: a new file). */
export async function writeTextFile(file, text, expected) {
  const now = await readTextFile(file);
  if (now !== expected) throw new Error("the file changed since it was read");
  const tmp = `${file}.herdr-web-${process.pid}-${Date.now()}`;
  await fsp.writeFile(tmp, text, "utf8");
  await fsp.rename(tmp, file);
  return null;
}

/** fs/promises for a mod (this machine only). Binary reads travel as base64. */
export const fs = {
  async readFile(file, encoding) {
    const b = await fsp.readFile(file);
    return encoding ? { text: b.toString("utf8") } : { base64: b.toString("base64") };
  },
  async writeFile(file, contents) { await fsp.writeFile(file, contents); return null; },
  async readdir(file, withFileTypes) {
    if (!withFileTypes) return fsp.readdir(file);
    return (await fsp.readdir(file, { withFileTypes: true })).map((d) => ({ name: d.name, dir: d.isDirectory() }));
  },
  async exists(file) { try { await fsp.access(file); return true; } catch { return false; } },
  async unlink(file) { await fsp.unlink(file); return null; },
  async mkdir(file, recursive) { await fsp.mkdir(file, { recursive: Boolean(recursive) }); return null; },
};

/** The core's machines, as herdr's machines() names them. */
export async function machines(core) {
  try {
    const j = await hcJson(["machine", "ls"], { timeout: DEFAULT_TIMEOUT, core });
    return (j.machines ?? []).map((m) => ({ name: m.name, state: m.state, layout: m.state === "connected" ? "ready" : "unavailable" }));
  } catch { return []; }
}

export const platform = () => ({ darwin: "macos", win32: "windows" })[process.platform] ?? "linux";

// ---- a file for the person's device (spec 051) --------------------------------------

export const MAX_DEVICE_FILE = 50 * 1024 * 1024;
const FETCH = String.raw`[ -f "$1" ] || { echo "Not a file" >&2; exit 1; }
[ "$(wc -c < "$1")" -le ${MAX_DEVICE_FILE} ] || { echo "Too large to send (over 50 MB)" >&2; exit 1; }
base64 < "$1"`;

/** A file's bytes, here or on `on` (through the core; remote files are sh, as the viewer's). */
export async function readForDevice(file, on, core) {
  if (!on) {
    if (!path.isAbsolute(file)) throw new Error("Not an absolute path");
    const st = await fsp.stat(file).catch(() => null);
    if (!st?.isFile()) throw new Error("Not a file");
    if (st.size > MAX_DEVICE_FILE) throw new Error("Too large to send (over 50 MB)");
    return fsp.readFile(file);
  }
  if (!String(file).startsWith("/")) throw new Error("Not an absolute path");
  const r = await exec("sh", ["-c", FETCH, "fetch", file], { on, timeout: 120_000 }, core, Math.ceil(MAX_DEVICE_FILE * 1.4));
  if (r.code !== 0) throw new Error(r.stderr.trim() || "Cannot read this file");
  return Buffer.from(r.stdout.replace(/\s+/g, ""), "base64");
}
