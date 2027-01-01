// Who may use the web host's bridge, and its command line (spec 047 R2, R9).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseArgs, checkRequest, socketAllowed, within, dataFile, DEFAULT_PORT } from "../web/bridge/access.js";

const cfg = { allow: ["person@example.com"], host: null };
const ok = (extra = {}) => ({ "tailscale-user-login": "person@example.com", host: "linux-desktop.tail0.ts.net", ...extra });

test("without --allow the bridge won't start", () => {
  assert.throws(() => parseArgs([]), /--allow/);
});

test("arguments: --allow (repeated, comma-separated), --port, --home, --host", () => {
  const a = parseArgs(["--allow", "a@x, b@x", "--allow=c@x", "--port", "9000", "--home", "/h", "--host", "Box.ts.net"]);
  assert.deepEqual(a.allow, ["a@x", "b@x", "c@x"]);
  assert.equal(a.port, 9000);
  assert.equal(a.home, "/h");
  assert.equal(a.host, "box.ts.net");
  assert.equal(parseArgs(["--allow", "a@x"]).port, DEFAULT_PORT);
});

test("bad arguments are refused", () => {
  assert.throws(() => parseArgs(["--allow", "a@x", "--port", "0"]), /--port/);
  assert.throws(() => parseArgs(["--allow"]), /needs a value/);
  assert.throws(() => parseArgs(["--allow", "a@x", "--bogus"]), /unknown/);
});

test("HERDR_APP_HOME is the default home", () => {
  assert.equal(parseArgs(["--allow", "a@x"], { HERDR_APP_HOME: "/e" }).home, "/e");
});

test("an allowed login through tailscale serve gets in", () => {
  assert.deepEqual(checkRequest({ method: "GET", headers: ok() }, cfg), { ok: true });
});

test("no login, or another one, is a 403", () => {
  const { "tailscale-user-login": _, ...none } = ok();
  assert.equal(checkRequest({ method: "GET", headers: none }, cfg).status, 403);
  assert.equal(checkRequest({ method: "GET", headers: ok({ "tailscale-user-login": "other@example.com" }) }, cfg).status, 403);
});

test("a name rebound to the bridge (Host not its own) is refused", () => {
  assert.equal(checkRequest({ method: "GET", headers: ok({ host: "evil.example" }) }, cfg).status, 403);
  assert.equal(checkRequest({ method: "GET", headers: ok({ host: "127.0.0.1:7788" }) }, cfg).status, 403);
  const pinned = { ...cfg, host: "linux-desktop.tail0.ts.net" };
  assert.equal(checkRequest({ method: "GET", headers: ok({ host: "other.tail0.ts.net" }) }, pinned).status, 403);
  assert.ok(checkRequest({ method: "GET", headers: ok() }, pinned).ok);
});

test("cross-site requests are refused", () => {
  assert.equal(checkRequest({ method: "GET", headers: ok({ "sec-fetch-site": "cross-site" }) }, cfg).status, 403);
  assert.equal(checkRequest({ method: "GET", headers: ok({ origin: "https://evil.example" }) }, cfg).status, 403);
  assert.ok(checkRequest({ method: "GET", headers: ok({ "sec-fetch-site": "same-origin", origin: "https://linux-desktop.tail0.ts.net" }) }, cfg).ok);
});

test("a call must be JSON with X-Herdr-Web: 1", () => {
  const call = (h) => checkRequest({ method: "POST", headers: ok(h) }, cfg);
  assert.equal(call({ "content-type": "application/json" }).status, 403);
  assert.equal(call({ "x-herdr-web": "1", "content-type": "text/plain" }).status, 415);
  assert.ok(call({ "x-herdr-web": "1", "content-type": "application/json; charset=utf-8" }).ok);
  assert.equal(checkRequest({ method: "PUT", headers: ok() }, cfg).status, 405);
});

test("a mod's socket may go to loopback only", () => {
  assert.ok(socketAllowed("ws://127.0.0.1:4545/v1/ws"));
  assert.ok(socketAllowed("ws://localhost:1/"));
  assert.equal(socketAllowed("ws://10.0.0.5:4545/"), false);
  assert.equal(socketAllowed("http://127.0.0.1:4545/"), false);
  assert.equal(socketAllowed("not a url"), false);
});

test("a served path can't leave its folder", () => {
  assert.equal(within("/h/mods", "hayami/main.js"), "/h/mods/hayami/main.js");
  assert.equal(within("/h/mods/", "/hayami//lib/x.js"), "/h/mods/hayami/lib/x.js");
  assert.equal(within("/h/mods", "../settings.json"), null);
  assert.equal(within("/h/mods", "hayami/%2e%2e/%2e%2e/x"), null);
  assert.equal(within("/h/mods", "a\\..\\..\\x"), null);
  assert.equal(within("C:\\h\\mods", "C:/x", "\\"), null);
  assert.equal(within("C:\\h\\mods", "hayami/main.js", "\\"), "C:\\h\\mods\\hayami\\main.js");
});

test("pictures under the app home's data/ only, image and PDF types only (050 D5)", () => {
  assert.equal(dataFile("/h", "ushi-naruse/ab12.png"), "/h/data/ushi-naruse/ab12.png");
  assert.equal(dataFile("/h/", "ushi-naruse/diagram.SVG"), "/h/data/ushi-naruse/diagram.SVG");
  assert.equal(dataFile("/h", "ushi-naruse/trace-x.log"), null);
  assert.equal(dataFile("/h", "ushi-naruse/settings.json"), null);
  assert.equal(dataFile("/h", "../settings.png"), null);
  assert.equal(dataFile("/h", "a/%2e%2e/%2e%2e/x.png"), null);
  assert.equal(dataFile("C:\\h", "ushi-naruse\\x.jpg", "\\"), "C:\\h\\data\\ushi-naruse\\x.jpg");
});
