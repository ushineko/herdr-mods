// Web host (spec 047 R2): who may use the bridge, and its command line. Pure.
//
// The bridge runs commands for the page, so it is a shell for whoever reaches it.
// It listens on 127.0.0.1 only and is published with `tailscale serve`, which
// answers over HTTPS and adds Tailscale-User-Login (and drops one a client sent).
// A request is allowed when all of these hold:
//   - Tailscale-User-Login is one of --allow: it came through `tailscale serve`
//     from one of those people.
//   - Host is the bridge's own name (--host, else any *.ts.net name): a page on
//     another site that rebinds its name to 127.0.0.1 is refused.
//   - Not cross-site (Sec-Fetch-Site, Origin): a page on another site open in the
//     same browser would otherwise go through `tailscale serve` as the person.
//   - A call (POST) says X-Herdr-Web: 1 and sends JSON, which a form on another
//     site can't send without a CORS preflight, which the bridge never grants.

export const DEFAULT_PORT = 7788;

/** { allow, port, home, host, theme } from argv, or throws with what's wrong. */
export function parseArgs(argv, env = {}) {
  const out = { allow: [], port: DEFAULT_PORT, home: null, host: null, theme: null, sessions: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const [flag, inline] = a.startsWith("--") && a.includes("=") ? [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] : [a, null];
    const value = () => {
      if (inline !== null) return inline;
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) throw new Error(`${flag} needs a value`);
      return v;
    };
    switch (flag) {
      case "--allow": out.allow.push(...value().split(",").map((s) => s.trim()).filter(Boolean)); break;
      case "--port": {
        const p = Number(value());
        if (!Number.isInteger(p) || p < 1 || p > 65535) throw new Error("--port must be 1-65535");
        out.port = p;
        break;
      }
      case "--home": out.home = value(); break;
      case "--host": out.host = value().toLowerCase(); break;
      case "--theme": out.theme = value(); break;
      // Another herdr session (050 D6): `name=appHome[,hcSession]`, e.g. a work window's
      // `work=~/.config/herdr-app-work,work`. The default session is --home's.
      case "--session": {
        const v = value();
        const m = /^([a-z0-9][a-z0-9_-]{0,31})=([^,]+)(?:,([A-Za-z0-9_.-]+))?$/.exec(v);
        if (!m) throw new Error(`--session takes name=appHome[,hcSession], not ${v}`);
        if (m[1] === "default" || out.sessions.some((x) => x.name === m[1])) throw new Error(`--session ${m[1]} is given twice`);
        out.sessions.push({ name: m[1], home: m[2], hcSession: m[3] ?? null });
        break;
      }
      default: throw new Error(`unknown argument: ${a}`);
    }
  }
  if (!out.allow.length) throw new Error("--allow <tailscale login> is required: the bridge runs commands for whoever it lets in");
  out.home ??= env.HERDR_APP_HOME || null;
  return out;
}

const header = (headers, name) => {
  const v = headers[name.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
};

const hostName = (h) => String(h ?? "").toLowerCase().replace(/:\d+$/, "");

/** { ok: true } or { ok: false, status, reason } for a request ({ method, headers }). */
export function checkRequest({ method, headers }, { allow, host }) {
  const login = header(headers, "tailscale-user-login");
  if (!login || !allow.includes(login)) return { ok: false, status: 403, reason: "not an allowed Tailscale login" };
  const name = hostName(header(headers, "host"));
  if (host ? name !== host : !name.endsWith(".ts.net")) return { ok: false, status: 403, reason: "wrong host" };
  const site = header(headers, "sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return { ok: false, status: 403, reason: "cross-site request" };
  const origin = header(headers, "origin");
  if (origin && origin !== "null") {
    let o;
    try { o = new URL(origin).hostname.toLowerCase(); } catch { return { ok: false, status: 403, reason: "bad origin" }; }
    if (o !== name) return { ok: false, status: 403, reason: "cross-origin request" };
  }
  if (method === "POST") {
    if (header(headers, "x-herdr-web") !== "1") return { ok: false, status: 403, reason: "missing X-Herdr-Web" };
    if (!/^application\/json\b/.test(String(header(headers, "content-type") ?? ""))) return { ok: false, status: 415, reason: "calls are JSON" };
  } else if (method !== "GET" && method !== "HEAD") return { ok: false, status: 405, reason: "method not allowed" };
  return { ok: true };
}

/** Whether a mod's socket may go to `url` (R9): loopback on the bridge's host only. */
export function socketAllowed(url) {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== "ws:" && u.protocol !== "wss:") return false;
  return ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname);
}

/**
 * The file under `root` that the URL path `rel` names, or null if it would leave
 * `root`. `sep` is the platform's separator.
 */
export function within(root, rel, sep = "/") {
  let parts;
  try { parts = decodeURIComponent(rel).split(/[\\/]+/).filter(Boolean); } catch { return null; }
  if (parts.some((p) => p === ".." || p === "." || p.includes("\0") || /^[a-zA-Z]:$/.test(p))) return null;
  return [root.replace(/[\\/]+$/, ""), ...parts].join(sep);
}

// Pictures a mod draws from the app home (spec 050 D5): the chat's cache of images and
// diagrams is under data/. Served read-only, these types only.
export const DATA_TYPES = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "pdf"]);

/** The file under `<appHome>/data` that `rel` names, if it's one of DATA_TYPES; else null. */
export function dataFile(appHome, rel, sep = "/") {
  const ext = String(rel).split(/[?#]/)[0].split(".").pop().toLowerCase();
  if (!DATA_TYPES.has(ext)) return null;
  return within(`${String(appHome).replace(/[\\/]+$/, "")}${sep}data`, rel, sep);
}

/**
 * The app home's program icon that the URL path `rel` names (icons/<name>.svg, .png), or
 * null: pictures only, and never outside icons/ (052: the desktop's bars draw them).
 */
const ICON_TYPES = new Set(["svg", "png"]);
export function iconFile(appHome, rel, sep = "/") {
  const ext = String(rel).split(/[?#]/)[0].split(".").pop().toLowerCase();
  if (!ICON_TYPES.has(ext)) return null;
  return within(`${String(appHome).replace(/[\\/]+$/, "")}${sep}icons`, rel, sep);
}
