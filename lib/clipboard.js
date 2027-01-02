// Pictures in and out of the system clipboard, a file opened with its default app, and
// the Downloads folder, per platform (spec 053 D6). Text needs none of this: mods read
// and write it with cx.read_from_clipboard / cx.write_to_clipboard. Each command is
// [program, args] for herdr's exec. macOS and Linux run sh scripts that take the path as
// "$1" (the web host recognises these and answers them on the device: 052); Windows runs
// PowerShell (./powershell.js). Pure.

import { powershell, win } from "./powershell.js";

// The clipboard's picture saved to "$1" as PNG; exit 2: no picture there; 3: no tool.
const PICTURE_IN = String.raw`
if [ "$(uname)" = Darwin ]; then
  osascript -e "set f to open for access (POSIX file \"$1\") with write permission" \
    -e "write (the clipboard as «class PNGf») to f" -e "close access f" >/dev/null 2>&1 || exit 2
elif command -v wl-paste >/dev/null 2>&1 && [ -n "$WAYLAND_DISPLAY" ]; then
  wl-paste --list-types 2>/dev/null | grep -q '^image/png' || exit 2
  wl-paste --type image/png > "$1"
elif command -v xclip >/dev/null 2>&1; then
  xclip -selection clipboard -t image/png -o > "$1" 2>/dev/null || exit 2
else exit 3; fi
[ -s "$1" ] || exit 2`;

// The picture "$1" put on the clipboard as a picture; exit 3: no tool.
const PICTURE_OUT = String.raw`
if [ "$(uname)" = Darwin ]; then
  osascript -e "set the clipboard to (read (POSIX file \"$1\") as «class PNGf»)" >/dev/null
elif command -v wl-copy >/dev/null 2>&1 && [ -n "$WAYLAND_DISPLAY" ]; then
  wl-copy --type image/png < "$1"
elif command -v xclip >/dev/null 2>&1; then
  xclip -selection clipboard -t image/png -i "$1"
else exit 3; fi`;

// "$1" with its default app.
const OPEN = String.raw`if [ "$(uname)" = Darwin ]; then open "$1"; else xdg-open "$1" >/dev/null 2>&1 & fi`;

const sh = (script, path) => ["sh", ["-c", script, "sh", path]];

/** The command that saves the clipboard's picture to `path` (PNG). */
export function pictureIn(platform, path) {
  if (platform === "windows") return powershell(`Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$i = [Windows.Forms.Clipboard]::GetImage()
if (-not $i) { exit 2 }
$i.Save($args[0], [Drawing.Imaging.ImageFormat]::Png)`, win(path));
  return sh(PICTURE_IN, path);
}

/** The command that puts the picture at `path` on the clipboard. */
export function pictureOut(platform, path) {
  if (platform === "windows") return powershell(`Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[Windows.Forms.Clipboard]::SetImage([Drawing.Image]::FromFile($args[0]))`, win(path));
  return sh(PICTURE_OUT, path);
}

/** The command that opens `path` with its default app. */
export function openFile(platform, path) {
  if (platform === "windows") return powershell("Invoke-Item -LiteralPath $args[0]", win(path));
  return sh(OPEN, path);
}

/** The person's Downloads folder. */
export const downloads = (platform, home) => (platform === "windows" ? `${home}\\Downloads` : `${home}/Downloads`);

/** What an exit code of the picture commands means, for the person. */
export function pictureFailure(code, stderr = "") {
  if (code === 2) return "The clipboard has no picture.";
  if (code === 3) return "No clipboard tool for pictures (install wl-clipboard or xclip).";
  return String(stderr).trim().split("\n")[0] || `It failed (${code}).`;
}
