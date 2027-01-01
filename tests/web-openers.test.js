// The web host refuses to open files with the desktop's own apps (spec 050/051).
import { test } from "node:test";
import assert from "node:assert/strict";

// herdr.js imports the page's bridge (fetch, EventSource); only the pure check is
// needed, so it is read from the source and evaluated on its own.
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../web/shim/herdr.js", import.meta.url), "utf8");
const body = src.slice(src.indexOf("const OPENERS"), src.indexOf("export function exec"));
const opensOnDesktop = new Function(`${body.replace("export function", "function")}; return opensOnDesktop;`)();

test("the openers themselves", () => {
  assert.ok(opensOnDesktop("open", ["/tmp/x.png"]));
  assert.ok(opensOnDesktop("/usr/bin/xdg-open", ["/tmp/x.png"]));
  assert.ok(opensOnDesktop("explorer.exe", ["C:\\x.png"]));
});

test("a shell that runs one (the chat's openFile, the viewer's default app)", () => {
  assert.ok(opensOnDesktop("sh", ["-c", 'if command -v open >/dev/null 2>&1 && [ "$(uname)" = Darwin ]; then open "$1"; else xdg-open "$1" >/dev/null 2>&1 & fi', "/tmp/x.png"]));
  assert.ok(opensOnDesktop("powershell", ["-Command", "Invoke-Item -LiteralPath $args[0]"]));
});

test("ordinary commands are not openers", () => {
  assert.equal(opensOnDesktop("git", ["diff", "--", "open.js"]), false);
  assert.equal(opensOnDesktop("sh", ["-c", "cat opened.txt; echo open"]), false);
  assert.equal(opensOnDesktop("sh", ["-c", "uname -s"]), false);
});
