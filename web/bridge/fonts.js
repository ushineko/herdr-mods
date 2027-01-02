// The desktop's own fonts for the page (spec 052 D5): the terminal font the desktop
// draws with (settings().font), found on the bridge's machine and served to the device,
// so the page's text and its Nerd Font icons come from one font with matching cells, as
// on the desktop. Only the four faces a terminal draws: regular, bold, italic, bold italic.
//
// Where fonts are found, by platform (AGENTS/CLAUDE: one entry per platform):
//   linux    fontconfig (`fc-list`), which knows every installed family and face
//   darwin   the font folders (~/Library/Fonts, /Library/Fonts, /System/Library/Fonts),
//            by file name; fc-list first when Homebrew's fontconfig is there
//   win32    %WINDIR%\Fonts and %LOCALAPPDATA%\Microsoft\Windows\Fonts, by file name

import { readdir } from "node:fs/promises";
import * as path from "node:path";
import * as os from "node:os";

const FONT_FILE = /\.(ttf|otf|woff2?)$/i;

// ---- pure: which faces ----------------------------------------------------------------

/** fontconfig's weight scale as CSS's (80 regular = 400, 200 bold = 700). */
export function cssWeight(fc) {
  const table = [[0, 100], [40, 200], [50, 300], [80, 400], [100, 500], [180, 600], [200, 700], [205, 800], [210, 900]];
  let best = table[0];
  for (const row of table) if (Math.abs(row[0] - fc) < Math.abs(best[0] - fc)) best = row;
  return best[1];
}

/**
 * The four faces from fc-list lines ("file|families|style|weight|slant"), for a family
 * named exactly (any of a face's family names): [{ file, weight, style }], regular
 * first. Italic is preferred to oblique; a face missing is left out.
 */
export function facesFromFontconfig(lines, family) {
  const want = String(family).trim().toLowerCase();
  const all = String(lines).split("\n").map((l) => l.split("|")).filter((p) => p.length >= 5).map(([file, fams, , w, s]) => ({
    file, families: fams.split(",").map((f) => f.trim().toLowerCase()), weight: cssWeight(Number(w)), slant: Number(s),
  })).filter((f) => f.families.includes(want) && FONT_FILE.test(f.file));
  const pick = (weight, italic) => {
    const c = all.filter((f) => f.weight === weight && (italic ? f.slant >= 100 : f.slant === 0));
    return c.sort((a, b) => a.slant - b.slant)[0] ?? null; // 100 (italic) before 110 (oblique)
  };
  return [[400, false], [700, false], [400, true], [700, true]].map(([w, i]) => {
    const f = pick(w, i);
    return f && { file: f.file, weight: w, style: i ? "italic" : "normal" };
  }).filter(Boolean);
}

/**
 * The four faces by file name, where there is no fontconfig: the family's name without
 * spaces, then -Regular, -Bold, -Italic, -BoldItalic ("VictorMonoNerdFontMono-Bold.ttf").
 */
export function facesFromFiles(files, family) {
  const stem = String(family).replace(/\s+/g, "").toLowerCase();
  const by = new Map();
  for (const file of files) {
    const base = String(file).split(/[\\/]/).pop().replace(FONT_FILE, ""); // either separator: a Windows path anywhere
    const cut = base.lastIndexOf("-");
    if (cut < 0 || base.slice(0, cut).replace(/\s+/g, "").toLowerCase() !== stem || !FONT_FILE.test(file)) continue;
    const style = base.slice(cut + 1).toLowerCase();
    if (!by.has(style)) by.set(style, file);
  }
  return [["regular", 400, "normal"], ["bold", 700, "normal"], ["italic", 400, "italic"], ["bolditalic", 700, "italic"]]
    .filter(([k]) => by.has(k)).map(([k, weight, style]) => ({ file: by.get(k), weight, style }));
}

/** The @font-face rules for the faces, each served at url(i). */
export function fontFaceCss(family, faces, url) {
  const name = String(family).replace(/["\\\n]/g, "");
  return faces.map((f, i) => `@font-face { font-family: "${name}"; src: url("${url(i)}"); font-weight: ${f.weight}; font-style: ${f.style}; font-display: block; }`).join("\n");
}

// ---- finding them on this machine ------------------------------------------------------

async function listDir(dir) {
  try { return (await readdir(dir, { recursive: true })).map((f) => path.join(dir, f)).filter((f) => FONT_FILE.test(f)); } catch { return []; }
}

const FOLDERS = {
  darwin: () => [path.join(os.homedir(), "Library", "Fonts"), "/Library/Fonts", "/System/Library/Fonts"],
  win32: () => [path.join(process.env.WINDIR ?? "C:\\Windows", "Fonts"), path.join(process.env.LOCALAPPDATA ?? "", "Microsoft", "Windows", "Fonts")],
  linux: () => [path.join(os.homedir(), ".local", "share", "fonts"), "/usr/share/fonts", "/usr/local/share/fonts"],
};

/** The faces of `family` installed here: fontconfig when it answers, else the font folders by name. */
export async function findFaces(family, run) {
  if (!family) return [];
  if (process.platform !== "win32") {
    const r = await run("fc-list", ["--format", "%{file}|%{family}|%{style}|%{weight}|%{slant}\n", family]).catch(() => null);
    const faces = r?.code === 0 ? facesFromFontconfig(r.stdout, family) : [];
    if (faces.length) return faces;
  }
  const dirs = (FOLDERS[process.platform] ?? FOLDERS.linux)();
  return facesFromFiles((await Promise.all(dirs.map(listDir))).flat(), family);
}
