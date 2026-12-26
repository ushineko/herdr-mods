import { test } from "node:test";
import assert from "node:assert/strict";
import { resumeCommand, wrappersFound, shellReady, commandShown, runsClaude, needsLogin } from "../lib/resume.js";

const sid = "f23aa476-fa03-44d2-8ecc-1506c20d51b1";

test("resumeCommand: on Linux the wrapper by profile, else by app home", () => {
  assert.equal(resumeCommand(sid, { profile: "work" }), ` claude-work --resume ${sid}`);
  assert.equal(resumeCommand(sid, { profile: "max", workHome: true }), ` claude-max --resume ${sid}`);
  assert.equal(resumeCommand(sid, { workHome: true }), ` claude-work --resume ${sid}`);
  assert.equal(resumeCommand(sid, {}), ` claude-max --resume ${sid}`);
});

test("resumeCommand: on macOS plain claude unless the label names a profile", () => {
  assert.equal(resumeCommand(sid, { workHome: true, platform: "macos" }), ` claude --resume ${sid}`);
  assert.equal(resumeCommand(sid, { profile: "", platform: "macos" }), ` claude --resume ${sid}`);
  assert.equal(resumeCommand(sid, { profile: "work", platform: "macos" }), ` claude-work --resume ${sid}`);
});

test("resumeCommand: plain claude on Windows, whatever the profile", () => {
  assert.equal(resumeCommand(sid, { profile: "work", platform: "windows" }), ` claude --resume ${sid}`);
});

test("resumeCommand: a wrapper the machine lacks falls back to plain claude (spec 043)", () => {
  assert.equal(resumeCommand(sid, { installed: [] }), ` claude --resume ${sid}`);
  assert.equal(resumeCommand(sid, { workHome: true, installed: ["claude-max"] }), ` claude --resume ${sid}`);
  assert.equal(resumeCommand(sid, { profile: "work", platform: "macos", installed: [] }), ` claude --resume ${sid}`);
});

test("resumeCommand: a wrapper the machine has, or an unknown set, keeps the wrapper", () => {
  assert.equal(resumeCommand(sid, { installed: ["claude-max"] }), ` claude-max --resume ${sid}`);
  assert.equal(resumeCommand(sid, { workHome: true, installed: ["claude-max", "claude-work"] }), ` claude-work --resume ${sid}`);
  assert.equal(resumeCommand(sid, { installed: null }), ` claude-max --resume ${sid}`);
});

test("wrappersFound: the wrappers command -v printed, by path or bare name", () => {
  assert.deepEqual(wrappersFound("/home/u/.local/bin/claude-max\n/usr/local/bin/claude-work\n"), ["claude-max", "claude-work"]);
  assert.deepEqual(wrappersFound("claude-work\r\n"), ["claude-work"]);
  assert.deepEqual(wrappersFound("/usr/bin/claude-maxx\n"), []);
  assert.deepEqual(wrappersFound(""), []);
  assert.deepEqual(wrappersFound(null), []);
});

test("resumeCommand: nothing for an id that isn't one", () => {
  assert.equal(resumeCommand("x; rm -rf ~", {}), null);
  assert.equal(resumeCommand("", {}), null);
});

test("shellReady: a blank screen is not ready, a prompt is", () => {
  assert.equal(shellReady(""), false);
  assert.equal(shellReady("\n   \n"), false);
  assert.equal(shellReady(null), false);
  assert.equal(shellReady("  ~/git/hotaru  main\n❯ "), true);
});

test("commandShown: only this conversation's resume counts", () => {
  assert.equal(commandShown(`❯  claude-max --resume ${sid}\nNo conversation found`, sid), true);
  assert.equal(commandShown("❯ ", sid), false);
  assert.equal(commandShown(`❯ claude --resume 0eccd7ab-0e80-4bb2-81aa-4bf78a0461ad`, sid), false);
  assert.equal(commandShown(`--resume ${sid}`, ""), false);
});

test("runsClaude: by agent or program", () => {
  assert.equal(runsClaude({ agent: "claude-code" }), true);
  assert.equal(runsClaude({ agent: "zsh", program: { key: "claude" } }), true);
  assert.equal(runsClaude({ agent: "zsh" }), false);
  assert.equal(runsClaude(undefined), false);
});

test("needsLogin: the names of machines waiting for a login", () => {
  const ls = { machines: [
    { name: "win-vm", state: "needs_login" },
    { name: "mac-laptop", state: "connected" },
    { name: "win-pc", state: "needs_login" },
  ] };
  assert.deepEqual(needsLogin(ls), ["win-vm", "win-pc"]);
  assert.deepEqual(needsLogin({}), []);
  assert.deepEqual(needsLogin(null), []);
});
