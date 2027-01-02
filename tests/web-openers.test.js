// A mod's "open it with the desktop's app" in the web host (spec 050, 051): never on
// the desktop's screen; the file it names opens on the person's device instead.
import { test } from "node:test";
import assert from "node:assert/strict";
import { opensOnDesktop, openedFile, deviceType, copiedText, pastedImageFile } from "../web/shim/openers.js";
import { readFileSync } from "node:fs";

// The viewer's Windows commands carry values as character codes (cria-file-preview/platform.js).
const psValue = (text) => `(-join [char[]]@(${Array.from(text, (c) => c.charCodeAt(0)).join(",")}))`;

test("the openers themselves", () => {
  assert.ok(opensOnDesktop("open", ["/tmp/x.png"]));
  assert.ok(opensOnDesktop("/usr/bin/xdg-open", ["/tmp/x.png"]));
  assert.ok(opensOnDesktop("explorer.exe", ["C:\\x.png"]));
});

test("a shell that runs one (the chat's openFile, the viewer's default app)", () => {
  assert.ok(opensOnDesktop("sh", ["-c", 'if command -v open >/dev/null 2>&1 && [ "$(uname)" = Darwin ]; then open "$1"; else xdg-open "$1" >/dev/null 2>&1 & fi', "/tmp/x.png"]));
  assert.ok(opensOnDesktop("powershell", ["-Command", "Invoke-Item -LiteralPath $args[0]"]));
});

test("a program started detached is a desktop app (the Zettlr rule)", () => {
  assert.ok(opensOnDesktop("setsid", ["-f", "zettlr", "/home/u/notes.md"]));
  assert.ok(opensOnDesktop("nohup", ["gwenview", "/tmp/x.png"]));
});

test("ordinary commands are not openers", () => {
  assert.equal(opensOnDesktop("git", ["diff", "--", "open.js"]), false);
  assert.equal(opensOnDesktop("sh", ["-c", "cat opened.txt; echo open"]), false);
  assert.equal(opensOnDesktop("sh", ["-c", "uname -s"]), false);
  assert.equal(openedFile("cat", ["/tmp/x.png"]), null);
  // Checking that an opener exists runs none (the viewer's ⋯ menu).
  assert.equal(opensOnDesktop("sh", ["-c", "command -v xdg-open"]), false);
});

test("the file an opener names", () => {
  assert.equal(openedFile("open", ["/tmp/a b.pdf"]), "/tmp/a b.pdf");
  assert.equal(openedFile("open", ["-a", "Zettlr", "/Users/u/n.md"]), "/Users/u/n.md");
  assert.equal(openedFile("setsid", ["-f", "zettlr", "/home/u/n.md"]), "/home/u/n.md");
  assert.equal(openedFile("sh", ["-c", 'xdg-open "$1"', "open", "/home/u/doc.pdf"]), "/home/u/doc.pdf");
  assert.equal(openedFile("cmd", ["/c", "start", "", "C:\\Users\\u\\doc.pdf"]), "C:\\Users\\u\\doc.pdf");
  assert.equal(openedFile("powershell", ["-NoProfile", "-Command", `& { Invoke-Item -LiteralPath $args[0] } ${psValue("C:\\Users\\u\\pic.png")}`]), "C:\\Users\\u\\pic.png");
});

test("an opener that names no file is refused, not guessed", () => {
  assert.equal(openedFile("open", ["-R"]), null);
  assert.equal(openedFile("xdg-open", ["docs/readme.md"]), null); // relative
  assert.equal(openedFile("powershell", ["-Command", "Start-Process explorer.exe"]), null);
});

test("only pictures, PDFs and text are shown in the page's origin", () => {
  assert.equal(deviceType("/a/b.PNG"), "image/png");
  assert.equal(deviceType("/a/doc.pdf"), "application/pdf");
  assert.equal(deviceType("/a/README.md"), "text/plain");
  for (const f of ["/a/page.html", "/a/icon.svg", "/a/x.xhtml", "/a/noext", "/a/archive.zip"]) assert.equal(deviceType(f), "application/octet-stream", f);
});

test("the chat's copy is the device's: its text, from the script it runs", () => {
  // The chat's own copyText script (mods/ushi-naruse/platform.js), as it runs it.
  const src = readFileSync(new URL("../mods/ushi-naruse/platform.js", import.meta.url), "utf8");
  const script = /copyText[\s\S]*?sh\(`([\s\S]*?)`, text\)/.exec(src)[1];
  assert.equal(copiedText("sh", ["-c", script, "sh", "line 1\nline \"2\""]), "line 1\nline \"2\"");
  assert.equal(copiedText("sh", ["-c", 'printf "%s" "$1" | pbcopy', "sh", ""]), "");
});

test("other scripts and clipboard reads are not copies", () => {
  assert.equal(copiedText("sh", ["-c", "command -v wl-copy"]), null);
  assert.equal(copiedText("sh", ["-c", 'wl-paste --type image/png > "$1"', "sh", "/tmp/x.png"]), null);
  assert.equal(copiedText("git", ["-c", "x", "y"]), null);
});

test("the chat's clipboard picture is the one pasted on the device", () => {
  const src = readFileSync(new URL("../mods/ushi-naruse/platform.js", import.meta.url), "utf8");
  const body = src.slice(src.indexOf("export async function pasteImage"));
  // The script as the chat runs it: a template literal, its escapes applied.
  const script = new Function(`return \`${/sh\(`([\s\S]*?)`, path\)/.exec(body)[1]}\`;`)();
  assert.equal(pastedImageFile("sh", ["-c", script, "sh", "/home/u/.config/herdr-app/data/ushi-naruse/paste-1.png"]), "/home/u/.config/herdr-app/data/ushi-naruse/paste-1.png");
  assert.equal(pastedImageFile("sh", ["-c", 'wl-paste --type image/png > "$1"', "sh", "relative.png"]), null);
  assert.equal(pastedImageFile("sh", ["-c", 'cat "$1"', "sh", "/tmp/x.png"]), null);
  assert.equal(copiedText("sh", ["-c", script, "sh", "/tmp/x.png"]), null);
});
