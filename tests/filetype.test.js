import { test } from "node:test";
import assert from "node:assert/strict";
import { fileType, extension, baseName, isBinary, bounded, lineCount, editorLanguage } from "../lib/filetype.js";

test("markdown extensions", () => {
  for (const p of ["/a/README.md", "/a/b.markdown", "x.mdx", "NOTES.MD"]) {
    assert.deepEqual(fileType(p), { kind: "markdown", lang: "markdown" }, p);
  }
});

test("images", () => {
  for (const p of ["a.png", "a.JPG", "a.jpeg", "a.gif", "a.webp", "icon.svg"]) {
    assert.equal(fileType(p).kind, "image", p);
  }
});

test("code: extensions map to editor languages", () => {
  const cases = {
    "main.go": "go", "lib.rs": "rs", "x.py": "py", "s.sh": "sh", "s.zsh": "sh",
    "a.ts": "js", "a.tsx": "js", "a.mjs": "js", "c.json": "json", "c.jsonc": "json",
    "c.yml": "yaml", "Cargo.toml": "yaml", "i.html": "html", "s.css": "css",
    "m.c": "c", "m.h": "c", "m.hpp": "cpp", "J.java": "java", "r.rb": "rb",
    "l.lua": "lua", "q.sql": "sql",
  };
  for (const [p, lang] of Object.entries(cases)) {
    assert.deepEqual(fileType(p), { kind: "code", lang }, p);
  }
});

test("code: names without an extension", () => {
  assert.deepEqual(fileType("/r/Dockerfile"), { kind: "code", lang: "dockerfile" });
  assert.deepEqual(fileType("/r/Makefile"), { kind: "code", lang: "make" });
  assert.deepEqual(fileType("/r/PKGBUILD"), { kind: "code", lang: "sh" });
  assert.deepEqual(fileType("/home/u/.zshrc"), { kind: "code", lang: "sh" });
});

test("unknown and extensionless files are text", () => {
  assert.deepEqual(fileType("/a/LICENSE"), { kind: "text", lang: null });
  assert.deepEqual(fileType("/a/data.weird"), { kind: "text", lang: null });
  // A leading dot is a hidden file, not an extension.
  assert.equal(extension("/a/.hidden"), "");
});

test("baseName handles both separators", () => {
  assert.equal(baseName("/a/b/c.txt"), "c.txt");
  assert.equal(baseName("C:\\a\\b.md"), "b.md");
});

test("binary detection", () => {
  assert.equal(isBinary("abc\0def"), true);
  assert.equal(isBinary("plain text"), false);
  assert.equal(isBinary(null), false);
});

test("bounded cuts at a line end and says so", () => {
  assert.deepEqual(bounded("short", 100), { text: "short", cut: false });
  const r = bounded("aaa\nbbb\nccc", 9);
  assert.equal(r.cut, true);
  assert.equal(r.text, "aaa\nbbb");
});

test("lineCount", () => {
  assert.equal(lineCount(""), 0);
  assert.equal(lineCount("a"), 1);
  assert.equal(lineCount("a\n"), 1);
  assert.equal(lineCount("a\nb"), 2);
  assert.equal(lineCount("a\nb\n"), 2);
});

// Spec 046: Blood files, coloured by the app's Blood grammar when it has one.

test("a .blood file is code, in the blood language", () => {
  assert.deepEqual(fileType("/g/shop/cart.blood"), { kind: "code", lang: "blood" });
});

test("blood: its own grammar when the app lists one, else Rust's", () => {
  const fork = [{ name: "Rust", extensions: ["rs"], user: false }, { name: "Blood", extensions: ["blood"], user: true }];
  assert.equal(editorLanguage("blood", fork), "blood");
  assert.equal(editorLanguage("blood", [{ name: "blood", extensions: [] }]), "blood", "claimed by name");
  assert.equal(editorLanguage("blood", [{ name: "Rust", extensions: ["rs"] }]), "rs", "fork without the grammar installed");
  assert.equal(editorLanguage("blood", null), "rs", "released app: no syntaxes()");
});

test("languages the app always has pass through unchanged", () => {
  assert.equal(editorLanguage("js", null), "js");
  assert.equal(editorLanguage("rust", []), "rust");
  assert.equal(editorLanguage("text", null), "text");
});
