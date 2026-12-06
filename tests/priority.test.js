import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseConfig, commandsFor, unlockArgv, parseStatus, failure, clock,
  isLit, clickAction, tooltip, menuRows,
} from "../lib/priority.js";

const CONFIG = {
  default_duration: "2h",
  durations: ["30m", "2h", " "],
  linux: { status: ["prio", "status", "--json"], lock: ["prio", "lock"], unlock: ["prio", "unlock", "{duration}"] },
  macos: { status: ["prio-mac", "status"], lock: ["prio-mac", "lock"] },
};

test("parseConfig: no file is no config; bad JSON and non-objects are errors", () => {
  assert.deepEqual(parseConfig(null), { config: null, error: null });
  assert.deepEqual(parseConfig("  \n"), { config: null, error: null });
  assert.match(parseConfig("{nope").error, /^priority\.json: /);
  assert.equal(parseConfig("[1]").error, "priority.json is not an object");
  assert.deepEqual(parseConfig('{"linux": {}}').config, { linux: {} });
});

test("commandsFor: the platform's complete entry, with durations cleaned", () => {
  const c = commandsFor(CONFIG, "linux");
  assert.deepEqual(c.status, ["prio", "status", "--json"]);
  assert.equal(c.defaultDuration, "2h");
  assert.deepEqual(c.durations, ["30m", "2h"]);
});

test("commandsFor: null for no config, a missing platform, or an incomplete entry", () => {
  assert.equal(commandsFor(null, "linux"), null);
  assert.equal(commandsFor(CONFIG, "windows"), null);
  assert.equal(commandsFor(CONFIG, "macos"), null, "macos has no unlock");
  assert.equal(commandsFor({ linux: { status: [], lock: ["a"], unlock: ["b"] } }, "linux"), null);
  assert.equal(commandsFor({ linux: { status: ["a", ""], lock: ["a"], unlock: ["b"] } }, "linux"), null);
});

test("commandsFor: no default duration and no durations are fine", () => {
  const c = commandsFor({ linux: CONFIG.linux }, "linux");
  assert.equal(c.defaultDuration, null);
  assert.deepEqual(c.durations, []);
});

test("unlockArgv: fills {duration}, or drops it when there is none", () => {
  assert.deepEqual(unlockArgv(["prio", "unlock", "{duration}"], "2h"), ["prio", "unlock", "2h"]);
  assert.deepEqual(unlockArgv(["prio", "unlock", "{duration}"], null), ["prio", "unlock"]);
  assert.deepEqual(unlockArgv(["prio", "--for={duration}"], "30m"), ["prio", "--for=30m"]);
  assert.deepEqual(unlockArgv(["prio", "--for={duration}"], null), ["prio", "--for="]);
  assert.deepEqual(unlockArgv(["prio", "unlock"], "2h"), ["prio", "unlock"]);
});

test("parseStatus: every state, with and without relock_at", () => {
  for (const state of ["locked", "unlocked", "mixed", "none"]) {
    assert.deepEqual(parseStatus(JSON.stringify({ state })), { state, relockAt: null });
  }
  assert.deepEqual(parseStatus('{"state":"unlocked","relock_at":1796590230,"units":[]}\n'), { state: "unlocked", relockAt: 1796590230 });
  assert.deepEqual(parseStatus('{"state":"locked","relock_at":null}'), { state: "locked", relockAt: null });
});

test("parseStatus: bad JSON and unknown states are errors", () => {
  assert.deepEqual(parseStatus("state: locked"), { error: "status did not print JSON" });
  assert.deepEqual(parseStatus(""), { error: "status did not print JSON" });
  assert.deepEqual(parseStatus('{"state":"boosted"}'), { error: 'unknown state: "boosted"' });
  assert.deepEqual(parseStatus("{}"), { error: "unknown state: null" });
});

test("failure: the first non-empty line of stderr, else stdout, else the exit code", () => {
  assert.equal(failure({ code: 1, stderr: "\n prio: not found\nmore", stdout: "x" }), "prio: not found");
  assert.equal(failure({ code: 2, stderr: "", stdout: "out line\n" }), "out line");
  assert.equal(failure({ code: 3, stderr: "", stdout: "" }), "exit code 3");
});

test("isLit and clickAction follow the state (D2, D3)", () => {
  assert.equal(isLit({ state: "unlocked" }), true);
  assert.equal(isLit({ state: "mixed" }), true);
  assert.equal(isLit({ state: "locked" }), false);
  assert.equal(isLit({ error: "x" }), false);
  assert.deepEqual(clickAction({ state: "locked" }, "2h"), { kind: "unlock", duration: "2h" });
  assert.deepEqual(clickAction({ state: "locked" }, null), { kind: "unlock", duration: null });
  assert.deepEqual(clickAction({ state: "mixed" }, "2h"), { kind: "lock" });
  assert.equal(clickAction({ state: "none" }, "2h"), null);
  assert.equal(clickAction({ error: "x" }, "2h"), null);
});

test("tooltip: the state, the re-lock time, and what a click does (D5)", () => {
  const at = 1796590230;
  assert.equal(tooltip({ state: "locked", relockAt: null }, "2h"), "Priority: locked. Click to unlock for 2h");
  assert.equal(tooltip({ state: "locked", relockAt: null }, null), "Priority: locked. Click to unlock");
  assert.equal(tooltip({ state: "unlocked", relockAt: at }, "2h"), `Priority: unlocked (re-locks at ${clock(at)}). Click to lock`);
  assert.equal(tooltip({ state: "none", relockAt: null }, "2h"), "Priority: nothing to act on");
  assert.equal(tooltip({ error: "prio: not found" }, "2h"), "Priority: prio: not found");
  assert.equal(tooltip(null, "2h"), "Priority: checking…");
});

test("clock: local HH:MM", () => {
  const d = new Date(2026, 11, 6, 9, 5, 0);
  assert.equal(clock(d.getTime() / 1000), "09:05");
});

test("menuRows: the state as a note, the durations, no limit, and lock (D4)", () => {
  const rows = menuRows({ state: "locked", relockAt: null }, ["30m", "2h"]);
  assert.deepEqual(rows[0], { note: "Priority: locked" });
  assert.deepEqual(rows.slice(1).map((r) => r.label), ["Unlock for 30m", "Unlock for 2h", "Unlock (no limit)", "Lock"]);
  assert.deepEqual(rows[2].action, { kind: "unlock", duration: "2h" });
  assert.deepEqual(rows[3].action, { kind: "unlock", duration: null });
  assert.deepEqual(rows[4].action, { kind: "lock" });
  assert.equal(menuRows({ state: "locked" }, []).length, 3);
});
