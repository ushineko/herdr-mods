import { test } from "node:test";
import assert from "node:assert/strict";
import { resumeCommand, shellReady, commandShown, runsClaude, needsLogin } from "../lib/resume.js";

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
    { name: "win11-kvm", state: "needs_login" },
    { name: "njv-mbp-m1", state: "connected" },
    { name: "gamerson-w11", state: "needs_login" },
  ] };
  assert.deepEqual(needsLogin(ls), ["win11-kvm", "gamerson-w11"]);
  assert.deepEqual(needsLogin({}), []);
  assert.deepEqual(needsLogin(null), []);
});
