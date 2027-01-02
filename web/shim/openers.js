// Web host (spec 050, 051): a mod's "open it with the desktop's app". The desktop's
// apps would show the file on the desktop's screen, not the person's (a picture opened
// Gwenview on linux-desktop), so the page opens the file on the person's device
// instead, when it can tell which file; otherwise it refuses. Pure, for the tests.

const OPENERS = /^(open|xdg-open|gio|gnome-open|kde-open5?|exo-open|wslview|start|explorer)(\.exe)?$/i;
const SHELLS = /^(sh|bash|zsh|dash|powershell|pwsh|cmd)(\.exe)?$/i;
// Programs that start another one detached from the caller: on the web host that is
// an app for the desktop (the Zettlr rule runs `setsid -f zettlr <file>`).
const DETACHERS = /^(setsid|nohup)(\.exe)?$/i;

const base = (command) => String(command).split(/[\\/]/).pop();

/** Whether running `command args` would open something on the desktop's screen. */
export function opensOnDesktop(command, args = []) {
  const name = base(command);
  if (OPENERS.test(name) || DETACHERS.test(name)) return true;
  if (!SHELLS.test(name)) return false;
  // cmd's `start` as its own argument (`cmd /c start "" <file>`, the default-app rule).
  if (/^cmd(\.exe)?$/i.test(name) && args.some((a) => /^start$/i.test(String(a)))) return true;
  // A check that an opener exists (`command -v xdg-open`, the viewer's ⋯ menu) runs none.
  const script = args.map(String).join(" ").replace(/\b(command\s+-v|which|type)\s+\S+/g, "");
  return /\bxdg-open\b|\bgio open\b|(^|[;&|\s])open\s+("|-a\b|\$)|Invoke-Item|Start-Process|\bstart\s+""/.test(script);
}

const absolute = (p) => /^(\/|[A-Za-z]:[\\/]|\\\\)/.test(p);

// PowerShell commands from the viewer carry each value as character codes,
// `(-join [char[]]@(47,116,...))` (cria-file-preview/platform.js): the last one.
function powershellValue(script) {
  const all = [...String(script).matchAll(/\(-join \[char\[\]\]@\(([\d,\s]*)\)\)/g)];
  if (!all.length) return null;
  return String.fromCharCode(...all.at(-1)[1].split(",").map((n) => Number(n.trim())).filter((n) => n >= 0));
}

/**
 * The file an opener command names, or null: its last argument when that is an
 * absolute path (`open -a Zettlr <file>`, `sh -c '…"$1"…' open <file>`,
 * `cmd /c start "" <file>`), or the last value a PowerShell command carries.
 */
export function openedFile(command, args = []) {
  if (!opensOnDesktop(command, args)) return null;
  const list = args.map(String);
  const last = list.at(-1) ?? "";
  if (absolute(last)) return last;
  if (/^(powershell|pwsh)(\.exe)?$/i.test(base(command))) {
    const v = powershellValue(list.join(" "));
    if (v && absolute(v)) return v;
  }
  return null;
}

/**
 * The text a command puts on the desktop's clipboard, or null: a shell script that
 * pipes its first argument into a clipboard tool (`printf "%s" "$1" | wl-copy`, the
 * chat's copyText), whose text is the last argument. From the page it would land on
 * the bridge's machine; the page copies it on the device instead.
 */
export function copiedText(command, args = []) {
  if (!SHELLS.test(base(command)) || String(args[0]) !== "-c" || args.length < 3) return null;
  const script = String(args[1]);
  if (!/\b(pbcopy|wl-copy|xclip|xsel)\b/.test(script) || !/"\$1"\s*\|/.test(script)) return null;
  return String(args.at(-1));
}

/**
 * The file a command saves the desktop's clipboard image into, or null: a shell
 * script that reads the clipboard's picture (`wl-paste --type image/png > "$1"`,
 * osascript's «class PNGf», `xclip … -o`), the chat's pasteImage; the path is the last
 * argument. From the page the picture is the one pasted on the device instead.
 */
export function pastedImageFile(command, args = []) {
  if (!SHELLS.test(base(command)) || String(args[0]) !== "-c" || args.length < 3) return null;
  const script = String(args[1]);
  if (!/\bwl-paste\b|«class PNGf»|\bxclip\b[^\n]*-o\b/.test(script) || !/>\s*"\$1"|POSIX file \\?"\$1/.test(script)) return null;
  if (SETS_PICTURE.test(script)) return null; // a picture put on the clipboard, not read off it
  const file = String(args.at(-1));
  return absolute(file) ? file : null;
}

// A script putting the picture "$1" on the clipboard (lib/clipboard.js pictureOut):
// osascript's "set the clipboard", wl-copy with an image type, xclip -i.
const SETS_PICTURE = /set the clipboard to \(read \(POSIX file|\bwl-copy --type image\/|\bxclip\b[^\n]*-t image\/\S+ -i\b/;

/**
 * The picture file a command puts on the desktop's clipboard, or null (clips' Copy of a
 * picture, spec 053): from the page it would land on the bridge's machine; the page
 * puts it on the device's clipboard instead.
 */
export function copiedPictureFile(command, args = []) {
  if (!SHELLS.test(base(command)) || String(args[0]) !== "-c" || args.length < 3) return null;
  if (!SETS_PICTURE.test(String(args[1]))) return null;
  const file = String(args.at(-1));
  return absolute(file) ? file : null;
}

/**
 * What the page may show a file as when it opens it on the device (a blob in the
 * bridge's origin): pictures, PDFs and text. Anything else (HTML, SVG, scripts) would
 * run in the page's origin if opened, so it is only ever downloaded.
 */
const SHOWN = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", heic: "image/heic",
  pdf: "application/pdf",
  txt: "text/plain", md: "text/plain", markdown: "text/plain", log: "text/plain", csv: "text/plain", json: "text/plain",
  yaml: "text/plain", yml: "text/plain", toml: "text/plain", js: "text/plain", ts: "text/plain", py: "text/plain",
  rs: "text/plain", go: "text/plain", sh: "text/plain", c: "text/plain", h: "text/plain", java: "text/plain",
};
export function deviceType(file) {
  const m = /\.([A-Za-z0-9]+)$/.exec(String(file).split(/[\\/]/).pop());
  return (m && SHOWN[m[1].toLowerCase()]) || "application/octet-stream";
}
