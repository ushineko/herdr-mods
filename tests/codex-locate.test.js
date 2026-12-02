// Which Codex rollout a chat follows (spec 032 R1): the real scripts, against a real
// process holding fake rollouts open (POSIX), or a real process's start time (Windows).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, realpathSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CODEX_LOCATE_SH, CODEX_LOCATE_PS } from "../lib/codex-locate.js";
import { powershell } from "../lib/powershell.js";

const posix = process.platform !== "win32";
const meta = (cwd, source, threadSource) => JSON.stringify({ timestamp: "2026-12-02T20:00:00Z", type: "session_meta", payload: { id: "x", cwd, source, thread_source: threadSource, base_instructions: "…" } }) + "\n";

function sessions() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "codex-locate-")));
  const dir = join(home, ".codex", "sessions", "2026", "12", "02");
  mkdirSync(dir, { recursive: true });
  const put = (name, text) => { const f = join(dir, `rollout-${name}.jsonl`); writeFileSync(f, text); return f; };
  return { home, put };
}

// A process holding `files` open (fds 3…), and its pid once it is running.
async function holder(files) {
  const redirs = files.map((_, i) => `${i + 3}<"$${i + 1}"`).join(" ");
  const p = spawn("sh", ["-c", `exec ${redirs}; sleep 30`, "sh", ...files], { stdio: "ignore" });
  await new Promise((r) => setTimeout(r, 300));
  return p;
}

// A stand-in for Codex's shared app-server daemon: a process outside the terminal's tree
// whose command line says "codex app-server", holding rollouts of every session.
async function daemon(files) {
  const redirs = files.map((_, i) => `${i + 3}<"$${i + 1}"`).join(" ");
  // The trailing ":" keeps the shell (dash would exec sleep and lose the command line).
  const p = spawn("sh", ["-c", `exec ${redirs}; sleep 30; :`, "codex app-server", ...files], { stdio: "ignore" });
  await new Promise((r) => setTimeout(r, 300));
  return p;
}

const locate = (home, pid, cwd, cur = "") =>
  execFileSync("sh", ["-c", CODEX_LOCATE_SH, "sh", String(pid), cwd, cur], { env: { ...process.env, HOME: home }, encoding: "utf8" }).trim();

test("AC1: the user's own rollout, not a reviewer's or a subagent's", { skip: !posix }, async () => {
  const { home, put } = sessions();
  const review = put("a-review", meta("/w", { subagent: { other: "guardian" } }, "guardian_review"));
  const sub = put("b-sub", meta("/w", { subagent: "review" }, "subagent"));
  const mine = put("c-mine", meta("/w", "cli", "user"));
  const p = await holder([review, sub, mine]);
  try { assert.equal(locate(home, p.pid, "/w"), mine); } finally { p.kill(); }
});

test("AC1: the rollout followed now is kept while it is open", { skip: !posix }, async () => {
  const { home, put } = sessions();
  const older = put("a-older", meta("/w", "cli", "user"));
  const newer = put("b-newer", meta("/w", "cli", "user"));
  utimesSync(older, new Date(Date.now() - 60000), new Date(Date.now() - 60000));
  const p = await holder([older, newer]);
  try {
    assert.equal(locate(home, p.pid, "/w", older), older);
    assert.equal(locate(home, p.pid, "/w"), newer);
    // One the chat followed that is no longer open: the open one.
    assert.equal(locate(home, p.pid, "/w", join(home, "gone.jsonl")), newer);
  } finally { p.kill(); }
});

test("AC1: none open: no log yet, though the folder has an older session's", { skip: !posix }, async () => {
  const { home, put } = sessions();
  put("a-earlier", meta("/w", "cli", "user"));
  const p = await holder([]);
  try { assert.equal(locate(home, p.pid, "/w"), ""); } finally { p.kill(); }
});

test("AC1: a rollout held by Codex's app-server daemon, for this folder only", { skip: !posix }, async () => {
  const { home, put } = sessions();
  const other = put("a-other", meta("/elsewhere", "cli", "user"));
  const review = put("b-review", meta("/w", { subagent: { other: "guardian" } }, "guardian_review"));
  const mine = put("c-mine", meta("/w", "cli", "user"));
  const tui = await holder([]);
  const d = await daemon([other, review, mine]);
  try {
    assert.equal(locate(home, tui.pid, "/w"), mine);
    assert.equal(locate(home, tui.pid, "/nowhere"), "", "nothing for a folder the daemon has no session of");
  } finally { tui.kill(); d.kill(); }
});

test("AC2: Windows: the newest counting rollout for the folder written since Codex started", { skip: posix }, async () => {
  const { home, put } = sessions();
  const before = put("a-before", meta("C:\\w", "cli", "user"));
  utimesSync(before, new Date(Date.now() - 3600000), new Date(Date.now() - 3600000));
  const p = spawn("powershell", ["-NoProfile", "-Command", "Start-Sleep 30"], { stdio: "ignore" });
  await new Promise((r) => setTimeout(r, 1500));
  const mine = put("b-mine", meta("C:\\w", "cli", "user"));
  const review = put("c-review", meta("C:\\w", { subagent: { other: "guardian" } }, "guardian_review"));
  const elsewhere = put("d-elsewhere", meta("C:\\other", "cli", "user"));
  const run = (cur = "") => { const [prog, args] = powershell(CODEX_LOCATE_PS, String(p.pid), "C:\\w", cur);
    return execFileSync(prog, args, { env: { ...process.env, USERPROFILE: home }, encoding: "utf8" }).trim(); };
  try {
    assert.equal(run(), mine);
    assert.equal(run(before), mine, "an older session is not followed");
    void review; void elsewhere;
  } finally { p.kill(); }
});
