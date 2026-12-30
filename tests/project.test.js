import { test } from "node:test";
import assert from "node:assert/strict";
import { folderName, nameProblem, childPath, existsCommand, within, projectTab, chatChoices } from "../lib/project.js";

test("a folder's name: its last part, whatever the separators", () => {
  assert.equal(folderName("/home/user/git/hayami"), "hayami");
  assert.equal(folderName("/home/user/git/hayami/"), "hayami");
  assert.equal(folderName("C:\\Users\\user\\git\\hayami"), "hayami");
  assert.equal(folderName("C:\\Users\\user\\git\\hayami\\"), "hayami");
  assert.equal(folderName("/"), "/");
  assert.equal(folderName("C:\\"), "C:");
});

test("a new project's name: refused with a reason, or accepted", () => {
  for (const bad of ["", "  ", " lead", "trail ", ".", "..", "a/b", "a\\b", "a:b", "what?", "star*", "con", "NUL.txt", "dot."])
    assert.equal(typeof nameProblem(bad), "string", `"${bad}" is refused`);
  for (const good of ["hayami", "my-project", "v2.0", "notes app"]) assert.equal(nameProblem(good), null, `"${good}" is accepted`);
});

test("the new folder's path, with the platform's separator", () => {
  assert.equal(childPath("/home/user/git", "x", "linux"), "/home/user/git/x");
  assert.equal(childPath("/home/user/git/", "x", "macos"), "/home/user/git/x");
  assert.equal(childPath("/", "x", "linux"), "/x");
  assert.equal(childPath("C:\\Users\\user\\git", "x", "windows"), "C:\\Users\\user\\git\\x");
  assert.equal(childPath("C:\\", "x", "windows"), "C:\\x");
});

test("the existence check passes the path as a value, not as script", () => {
  const [prog, args] = existsCommand("linux", "/tmp/it's here");
  assert.equal(prog, "sh");
  assert.equal(args.at(-1), "/tmp/it's here");
  const [ps, psArgs] = existsCommand("windows", "C:/Users/a b");
  assert.equal(ps, "powershell");
  assert.ok(!psArgs.at(-1).includes("a b"), "the path goes as character codes");
  assert.ok(psArgs.at(-1).includes("Test-Path"));
});

test("a folder is within itself and its parents, not a sibling sharing a prefix", () => {
  assert.ok(within("/g/hayami", "/g/hayami/", "linux"));
  assert.ok(within("/g/hayami/src", "/g/hayami", "linux"));
  assert.ok(!within("/g/hayami-js", "/g/hayami", "linux"));
  assert.ok(within("c:\\G\\Hayami\\src", "C:\\g\\hayami", "windows"));
  assert.ok(!within("/G/hayami", "/g/hayami", "linux"));
  assert.ok(!within(null, "/g/hayami", "linux"));
});

const space = { id: "s1", tabs: [{ id: "tA", name: "hayami" }, { id: "tB", name: "hayami" }, { id: "tC", name: "other" }] };

test("the project tab: named after the folder with a terminal in it", () => {
  const panes = [{ tab: "tA", cwd: "/g/hayami-js" }, { tab: "tB", cwd: "/g/hayami/src" }, { tab: "tC", cwd: "/g/hayami" }];
  assert.equal(projectTab(space, "/g/hayami", { panes, platform: "linux" }), "tB");
  assert.equal(projectTab(space, "/g/other", { panes, platform: "linux" }), null, "a tab of that name but in another folder");
  assert.equal(projectTab(space, "/x/hayami", { panes, platform: "linux" }), null, "same name, different folder");
});

test("the project tab on the released app: its terminal is behind the chat", () => {
  const panes = [{ tab: "tA", cwd: null, mod: "ushi-naruse" }];
  const terminals = [{ address: "t5", cwd: "/g/hayami", state: "live", labels: { "chat.tab": "tA" } }];
  assert.equal(projectTab(space, "/g/hayami", { panes, terminals, platform: "linux" }), "tA");
  const ended = [{ ...terminals[0], state: "ended" }];
  assert.equal(projectTab(space, "/g/hayami", { panes, terminals: ended, platform: "linux" }), null);
});

test("the chat picked last comes first", () => {
  const e = [{ label: "New Claude Code chat" }, { label: "New Codex chat" }, { label: "New Antigravity chat" }];
  assert.deepEqual(chatChoices(e, "New Codex chat").map((x) => x.label), ["New Codex chat", "New Claude Code chat", "New Antigravity chat"]);
  assert.deepEqual(chatChoices(e, "gone").map((x) => x.label), e.map((x) => x.label));
  assert.deepEqual(chatChoices(undefined, null), []);
});
