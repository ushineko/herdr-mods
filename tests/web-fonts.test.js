// The desktop's terminal font for the web host (spec 052 D5): which of a family's faces
// the page gets, from fontconfig or from file names, and their @font-face rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cssWeight, facesFromFontconfig, facesFromFiles, fontFaceCss } from "../web/bridge/fonts.js";

// fc-list --format "%{file}|%{family}|%{style}|%{weight}|%{slant}\n" on linux-desktop, trimmed.
const FC = [
  "/usr/share/fonts/TTF/VictorMonoNerdFontMono-BoldItalic.ttf|VictorMono Nerd Font Mono,VictorMono NFM|Bold Italic|200|100",
  "/usr/share/fonts/TTF/VictorMonoNerdFontMono-BoldOblique.ttf|VictorMono Nerd Font Mono,VictorMono NFM,VictorMono NFM Obl|Bold Oblique,Bold Italic|200|110",
  "/usr/share/fonts/TTF/VictorMonoNerdFontMono-Bold.ttf|VictorMono Nerd Font Mono,VictorMono NFM|Bold|200|0",
  "/usr/share/fonts/TTF/VictorMonoNerdFontMono-Italic.ttf|VictorMono Nerd Font Mono,VictorMono NFM|Italic|80|100",
  "/usr/share/fonts/TTF/VictorMonoNerdFontMono-Light.ttf|VictorMono Nerd Font Mono,VictorMono NFM,VictorMono NFM Light|Light,Regular|50|0",
  "/usr/share/fonts/TTF/VictorMonoNerdFontMono-Regular.ttf|VictorMono Nerd Font Mono,VictorMono NFM|Regular|80|0",
  "/usr/share/fonts/TTF/DejaVuSansMono.ttf|DejaVu Sans Mono|Book|80|0",
].join("\n");

test("fontconfig's weights as CSS's", () => {
  assert.equal(cssWeight(80), 400);
  assert.equal(cssWeight(200), 700);
  assert.equal(cssWeight(50), 300);
  assert.equal(cssWeight(0), 100);
});

test("the four faces of a family from fontconfig, italic before oblique, other families out", () => {
  assert.deepEqual(facesFromFontconfig(FC, "VictorMono Nerd Font Mono"), [
    { file: "/usr/share/fonts/TTF/VictorMonoNerdFontMono-Regular.ttf", weight: 400, style: "normal" },
    { file: "/usr/share/fonts/TTF/VictorMonoNerdFontMono-Bold.ttf", weight: 700, style: "normal" },
    { file: "/usr/share/fonts/TTF/VictorMonoNerdFontMono-Italic.ttf", weight: 400, style: "italic" },
    { file: "/usr/share/fonts/TTF/VictorMonoNerdFontMono-BoldItalic.ttf", weight: 700, style: "italic" },
  ]);
  assert.equal(facesFromFontconfig(FC, "victormono nfm").length, 4, "any of its names, any case");
  assert.deepEqual(facesFromFontconfig(FC, "Nope"), []);
});

test("by file name where there is no fontconfig (macOS, Windows)", () => {
  const files = ["/Library/Fonts/VictorMonoNerdFontMono-Regular.ttf", "/Library/Fonts/VictorMonoNerdFontMono-Bold.ttf",
    "/Library/Fonts/VictorMonoNerdFontMono-Light.ttf", "C:\\Windows\\Fonts\\VictorMonoNerdFontMono-BoldItalic.ttf", "/Library/Fonts/Other-Regular.ttf", "/Library/Fonts/notes.txt"];
  assert.deepEqual(facesFromFiles(files, "VictorMono Nerd Font Mono").map((f) => [f.weight, f.style]), [[400, "normal"], [700, "normal"], [700, "italic"]]);
  assert.deepEqual(facesFromFiles(files, "Missing Font"), []);
});

test("@font-face rules, with a name that can't break out of its quotes", () => {
  const css = fontFaceCss('Victor"Mono', [{ file: "/x.ttf", weight: 400, style: "normal" }], (i) => `/desktop-font/default/${i}`);
  assert.equal(css, '@font-face { font-family: "VictorMono"; src: url("/desktop-font/default/0"); font-weight: 400; font-style: normal; font-display: block; }');
});
