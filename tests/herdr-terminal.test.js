// bin/herdr-terminal and herdr-request's use of it (spec 028): which terminal a
// Claude Code session runs in when the daemon hosts it and its environment is the
// daemon's. A stand-in `hc` (HERDR_HC) answers `hc ls --json [--label k=v]` per
// session from files, and records what identity it was run with.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, realpathSync, chmodSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseRequest } from "../lib/requests.js";

const BIN = join(dirname(fileURLToPath(import.meta.url)), "..", "bin");
const bash = spawnSync("bash", ["--version"]).status === 0 && process.platform !== "win32";

const HC = `#!/usr/bin/env bash
printf '%s\\n' "\${HC_SESSION:-}|\${HC_TERMINAL_ID:-}|\${HC_TERMINAL_SOCKET:-}" >> "$FAKE/calls"
label=
while [[ $# -gt 0 ]]; do case $1 in --label) label=$2; shift 2 ;; *) shift ;; esac; done
f="$FAKE/$HC_SESSION.json"
[[ -n $label ]] && f="$FAKE/$HC_SESSION.$label.json"
[[ -f $f ]] && cat "$f" || printf '{"terminals":[]}\\n'
`;

// A world: sessions → terminals ({address, agent, cwd, state, labels}).
function world(sessions) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "herdr-terminal-")));
  const fake = join(root, "fake"), state = join(root, "state", "herdr-core");
  mkdirSync(fake, { recursive: true });
  for (const [s, terms] of Object.entries(sessions)) {
    mkdirSync(join(state, s), { recursive: true });
    const entry = (t) => ({ address: t.address, agent: t.agent ?? "claude-code", cwd: t.cwd, state: t.state ?? "live", status: "idle", where: "x / 1" });
    // hc pretty-prints when asked; the parser must not care.
    writeFileSync(join(fake, `${s}.json`), JSON.stringify({ terminals: terms.map(entry) }, null, 2));
    const labels = new Set(terms.flatMap((t) => Object.entries(t.labels ?? {}).map(([k, v]) => `${k}=${v}`)));
    for (const kv of labels) {
      writeFileSync(join(fake, `${s}.${kv}.json`), JSON.stringify({ terminals: terms.filter((t) => t.labels && `${Object.keys(t.labels)[0]}=${Object.values(t.labels)[0]}` === kv).map(entry) }));
    }
  }
  const hc = join(root, "hc");
  writeFileSync(hc, HC);
  chmodSync(hc, 0o755);
  return { root, fake, hc, xdg: join(root, "state") };
}

// The environment Claude Code's daemon gives a session: no HC_* of its own.
const daemonEnv = (w, extra = {}) => ({
  ...process.env,
  HERDR_HC: w.hc, FAKE: w.fake, XDG_STATE_HOME: w.xdg,
  CLAUDECODE: "1", CLAUDE_CODE_SESSION_KIND: "bg", CLAUDE_CODE_SESSION_ID: "conv-1",
  HC_TERMINAL_ID: "", HC_SESSION: "", HC_TERMINAL_SOCKET: "", HERDR_REQUEST_DRY_RUN: "",
  ...extra,
});
const find = (w, args, env, cwd) => spawnSync(join(BIN, "herdr-terminal"), args, { encoding: "utf8", env: daemonEnv(w, env), cwd });

test("herdr-terminal: a normal session's environment wins", { skip: !bash }, () => {
  const w = world({ default: [] });
  try {
    const r = find(w, [], { CLAUDE_CODE_SESSION_KIND: "", HC_TERMINAL_ID: "t9", HC_TERMINAL_SOCKET: "/run/user/1000/herdr-core/work.sock" });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), "work t9");
  } finally { rmSync(w.root, { recursive: true, force: true }); }
});

test("herdr-terminal: a daemon-hosted session's HC_* are ignored; the label finds it", { skip: !bash }, () => {
  const w = world({
    default: [{ address: "t1", cwd: "/repo" }],
    work: [{ address: "t7", cwd: "/repo", labels: { "claude.session": "conv-1" } }],
  });
  try {
    const r = find(w, [], { HC_TERMINAL_ID: "t99", HC_SESSION: "default", HC_TERMINAL_SOCKET: "/x/herdr-core/default.sock" });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), "work t7");
    // hc was never run as the inherited terminal.
    for (const line of readFileSync(join(w.fake, "calls"), "utf8").trim().split("\n")) assert.match(line, /^(default|work)\|\|$/);
  } finally { rmSync(w.root, { recursive: true, force: true }); }
});

test("herdr-terminal: else the Claude terminal whose folder is the deepest holding this one", { skip: !bash }, () => {
  const w = world({
    default: [
      { address: "t1", cwd: "/" },
      { address: "t2", cwd: "/" }, // a tie, but not the deepest
      { address: "t3", cwd: "/somewhere/else" },
      { address: "t4", cwd: "PLACEHOLDER", agent: "codex" },
    ],
    work: [{ address: "t7", cwd: "PLACEHOLDER" }, { address: "t8", cwd: "PLACEHOLDER", state: "finished" }],
  });
  try {
    const repo = join(w.root, "repo"), sub = join(repo, "sub");
    mkdirSync(sub, { recursive: true });
    for (const s of ["default", "work"]) {
      const f = join(w.fake, `${s}.json`);
      writeFileSync(f, readFileSync(f, "utf8").replaceAll("PLACEHOLDER", repo));
    }
    let r = find(w, [], {}, sub);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), "work t7");
    r = find(w, ["--cwd", repo], {}, "/");
    assert.equal(r.stdout.trim(), "work t7");
    // Only the shallow tie holds /tmp: ambiguous.
    r = find(w, ["--cwd", "/tmp"]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /more than one/);
    // --label-only never guesses by folder.
    r = find(w, ["--label-only"], {}, sub);
    assert.equal(r.status, 1);
  } finally { rmSync(w.root, { recursive: true, force: true }); }
});

test("herdr-terminal: two terminals with the conversation fall back to the folder", { skip: !bash }, () => {
  const w = world({ default: [{ address: "t1", cwd: "/nowhere", labels: { "claude.session": "conv-1" } }, { address: "t2", cwd: "/", labels: { "claude.session": "conv-1" } }] });
  try {
    const r = find(w, ["--cwd", "/tmp"]);
    assert.equal(r.stdout.trim(), "default t2");
    assert.equal(find(w, ["--label-only"]).status, 1);
  } finally { rmSync(w.root, { recursive: true, force: true }); }
});

test("herdr-terminal: outside Claude Code without HC_TERMINAL_ID it fails", { skip: !bash }, () => {
  const w = world({ default: [{ address: "t1", cwd: "/" }] });
  try {
    const r = find(w, [], { CLAUDECODE: "", CLAUDE_CODE_SESSION_KIND: "" });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /not in a Herdr terminal/);
  } finally { rmSync(w.root, { recursive: true, force: true }); }
});

test("herdr-request: a daemon-hosted session's request goes to its terminal's window", { skip: !bash }, () => {
  const w = world({ work: [{ address: "t7", cwd: "/repo", labels: { "claude.session": "conv-1" } }], default: [] });
  const home = join(w.root, "home");
  mkdirSync(home);
  try {
    let r = spawnSync(join(BIN, "herdr-request"), ["open", "/repo/a.md"], { encoding: "utf8", env: daemonEnv(w, { HOME: home, HC_SESSION: "default", HC_TERMINAL_ID: "t99" }) });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(readdirSync(join(home, ".cache/herdr-mods/inbox")), ["work"]);
    const [file] = readdirSync(join(home, ".cache/herdr-mods/inbox/work"));
    const q = parseRequest(readFileSync(join(home, ".cache/herdr-mods/inbox/work", file), "utf8"), Date.now());
    assert.equal(q.req.terminal, "t7");
    // None found: exit 2, nothing sent, and the reason.
    r = spawnSync(join(BIN, "herdr-request"), ["open", "/repo/a.md"], { encoding: "utf8", env: daemonEnv(w, { HOME: home, CLAUDE_CODE_SESSION_ID: "other" }), cwd: "/" });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /no Herdr terminal found[\s\S]*no Claude terminal in Herdr holds \/[\s\S]*do not set HC_TERMINAL_ID/);
    assert.equal(readdirSync(join(home, ".cache/herdr-mods/inbox/work")).length, 1);
  } finally { rmSync(w.root, { recursive: true, force: true }); }
});

test("herdr-request: linked alone (an install older than herdr-terminal), it finds it through the link", { skip: !bash }, () => {
  const dir = mkdtempSync(join(tmpdir(), "herdr-links-"));
  try {
    symlinkSync(join(BIN, "herdr-request"), join(dir, "herdr-request"));
    const r = spawnSync(join(dir, "herdr-request"), ["open", "/tmp/a"], { encoding: "utf8", env: { ...process.env, CLAUDECODE: "", CLAUDE_CODE_SESSION_KIND: "", HC_SESSION: "", HC_TERMINAL_ID: "t5", HC_TERMINAL_SOCKET: "", HERDR_REQUEST_DRY_RUN: "1" } });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(parseRequest(r.stdout, Date.now()).req.terminal, "t5");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
