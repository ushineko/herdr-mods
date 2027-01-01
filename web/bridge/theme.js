// Web host (spec 047 R6): the colours theme() returns in the browser. The bridge
// can't ask the desktop app for its theme, so it starts from this dark palette;
// --theme <file.json> overrides any of these names.
export const DEFAULT_THEME = {
  background: "#1e2127", surface: "#21252b", chrome: "#1b1e23", popover: "#2a2f37",
  raised: "#2f343d", hover: "#323844", selected: "#3a4150", border: "#3a3f4b",
  input: "#262a31", foreground: "#c8ccd4", muted: "#9aa1ad", dim: "#6b7280",
  accent: "#61afef", accent_foreground: "#10141a", solid: "#c8ccd4", solid_foreground: "#1e2127",
  selection: "#3e4451", working: "#e5c07b", blocked: "#e06c75", done: "#98c379",
  idle: "#6b7280", unknown: "#9aa1ad",
  ansi0: "#454c59", ansi1: "#e06c75", ansi2: "#98c379", ansi3: "#e5c07b",
  ansi4: "#61afef", ansi5: "#c678dd", ansi6: "#56b6c2", ansi7: "#abb2bf",
  ansi8: "#767676", ansi9: "#e06c75", ansi10: "#98c379", ansi11: "#e5c07b",
  ansi12: "#61afef", ansi13: "#c678dd", ansi14: "#56b6c2", ansi15: "#abb2bf",
};
