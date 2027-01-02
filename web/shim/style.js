// Web host (spec 047 R3): gpui-kit style methods as CSS. Pure: a method name and its
// arguments in, the CSS properties it sets out (camelCase, as element.style takes
// them), or null for a method this table doesn't know. gpui lays out with Taffy, a
// flexbox engine, so the mapping is mostly one to one. Numbers are pixels, as in
// gpui-kit's Length types; strings ("50%", "2rem", "auto") pass through.

const len = (v) => (typeof v === "number" ? `${v}px` : String(v));

// Tailwind-scale suffixes of the preset methods (p_2, gap_1p5, w_full): 1 = 4 px.
function scale(s) {
  if (s === "full") return "100%";
  if (s === "auto") return "auto";
  if (s === "px") return "1px";
  if (/^\d+(p5)?$/.test(s)) return `${parseFloat(s.replace("p5", ".5")) * 4}px`;
  return null;
}

const SIDES = {
  p: ["padding"], px: ["paddingLeft", "paddingRight"], py: ["paddingTop", "paddingBottom"],
  pt: ["paddingTop"], pb: ["paddingBottom"], pl: ["paddingLeft"], pr: ["paddingRight"],
  m: ["margin"], mx: ["marginLeft", "marginRight"], my: ["marginTop", "marginBottom"],
  mt: ["marginTop"], mb: ["marginBottom"], ml: ["marginLeft"], mr: ["marginRight"],
  w: ["width"], h: ["height"], size: ["width", "height"],
  min_w: ["minWidth"], min_h: ["minHeight"], max_w: ["maxWidth"], max_h: ["maxHeight"],
  gap: ["gap"], gap_x: ["columnGap"], gap_y: ["rowGap"],
  top: ["top"], right: ["right"], bottom: ["bottom"], left: ["left"],
  inset: ["top", "right", "bottom", "left"], flex_basis: ["flexBasis"],
};

const SIDE_NAMES = Object.keys(SIDES).sort((a, b) => b.length - a.length);
const spread = (props, value) => Object.fromEntries(props.map((p) => [p, value]));

const FIXED = {
  flex: { display: "flex" },
  flex_row: { display: "flex", flexDirection: "row" },
  flex_col: { display: "flex", flexDirection: "column" },
  flex_1: { flex: "1 1 0%" },
  flex_none: { flex: "none" },
  flex_auto: { flex: "1 1 auto" },
  flex_shrink_0: { flexShrink: 0 },
  flex_shrink_1: { flexShrink: 1 },
  flex_grow_0: { flexGrow: 0 },
  flex_wrap: { flexWrap: "wrap" },
  items_center: { alignItems: "center" },
  items_start: { alignItems: "flex-start" },
  items_end: { alignItems: "flex-end" },
  items_stretch: { alignItems: "stretch" },
  items_baseline: { alignItems: "baseline" },
  justify_center: { justifyContent: "center" },
  justify_start: { justifyContent: "flex-start" },
  justify_end: { justifyContent: "flex-end" },
  justify_between: { justifyContent: "space-between" },
  justify_around: { justifyContent: "space-around" },
  w_full: { width: "100%" },
  h_full: { height: "100%" },
  size_full: { width: "100%", height: "100%" },
  relative: { position: "relative" },
  absolute: { position: "absolute" },
  inset_0: { top: 0, right: 0, bottom: 0, left: 0 },
  overflow_hidden: { overflow: "hidden" },
  overflow_x_hidden: { overflowX: "hidden" },
  overflow_y_hidden: { overflowY: "hidden" },
  overflow_scroll: { overflow: "auto" },
  overflow_x_scroll: { overflowX: "auto" },
  overflow_y_scroll: { overflowY: "auto" },
  overflow_x_scrollbar: { overflowX: "auto" },
  overflow_y_scrollbar: { overflowY: "auto" },
  truncate: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  whitespace_nowrap: { whiteSpace: "nowrap" },
  text_left: { textAlign: "left" },
  text_center: { textAlign: "center" },
  text_right: { textAlign: "right" },
  font_normal: { fontWeight: 400 },
  font_medium: { fontWeight: 500 },
  font_semibold: { fontWeight: 600 },
  font_bold: { fontWeight: 700 },
  italic: { fontStyle: "italic" },
  underline: { textDecoration: "underline" },
  line_through: { textDecoration: "line-through" },
  cursor_pointer: { cursor: "pointer" },
  cursor_default: { cursor: "default" },
  cursor_text: { cursor: "text" },
  border_1: { borderWidth: "1px", borderStyle: "solid" },
  border_2: { borderWidth: "2px", borderStyle: "solid" },
  border_t: { borderTopWidth: "1px", borderTopStyle: "solid" },
  border_b: { borderBottomWidth: "1px", borderBottomStyle: "solid" },
  border_l: { borderLeftWidth: "1px", borderLeftStyle: "solid" },
  border_r: { borderRightWidth: "1px", borderRightStyle: "solid" },
  border_0: { borderWidth: 0 },
  border_t_2: { borderTopWidth: "2px", borderTopStyle: "solid" },
  border_b_2: { borderBottomWidth: "2px", borderBottomStyle: "solid" },
  border_l_2: { borderLeftWidth: "2px", borderLeftStyle: "solid" },
  border_r_2: { borderRightWidth: "2px", borderRightStyle: "solid" },
  border_t_1: { borderTopWidth: "1px", borderTopStyle: "solid" },
  border_b_1: { borderBottomWidth: "1px", borderBottomStyle: "solid" },
  border_l_1: { borderLeftWidth: "1px", borderLeftStyle: "solid" },
  border_r_1: { borderRightWidth: "1px", borderRightStyle: "solid" },
  content_start: { alignContent: "flex-start" },
  content_center: { alignContent: "center" },
  content_end: { alignContent: "flex-end" },
  content_between: { alignContent: "space-between" },
  cursor_grab: { cursor: "grab" },
  cursor_grabbing: { cursor: "grabbing" },
  cursor_move: { cursor: "move" },
  cursor_not_allowed: { cursor: "not-allowed" },
  cursor_row_resize: { cursor: "row-resize" },
  cursor_col_resize: { cursor: "col-resize" },
  cursor_ew_resize: { cursor: "ew-resize" },
  cursor_ns_resize: { cursor: "ns-resize" },
  rounded_none: { borderRadius: 0 },
  rounded_sm: { borderRadius: "2px" },
  rounded_md: { borderRadius: "6px" },
  rounded_lg: { borderRadius: "8px" },
  rounded_full: { borderRadius: "9999px" },
  shadow_sm: { boxShadow: "0 1px 2px rgba(0,0,0,.25)" },
  shadow_md: { boxShadow: "0 4px 6px rgba(0,0,0,.3)" },
  shadow_lg: { boxShadow: "0 10px 15px rgba(0,0,0,.35)" },
  selectable: { userSelect: "text" },
  invisible: { visibility: "hidden" },
  hidden: { display: "none" },
};

/** The CSS a style method sets, or null if it isn't one this table knows. */
export function styleFor(name, args = []) {
  const [a] = args;
  if (FIXED[name]) return { ...FIXED[name] };
  if (SIDES[name] && a !== undefined) return spread(SIDES[name], len(a));
  switch (name) {
    case "bg": return { background: String(a) };
    case "text_color": return { color: String(a) };
    case "border_color": return { borderColor: String(a) };
    case "text_size": return { fontSize: len(a) };
    case "font_family": return { fontFamily: `"${String(a).replace(/"/g, "")}", ui-monospace, monospace` };
    case "font_weight": return { fontWeight: Number(a) };
    case "line_height": return { lineHeight: len(a) };
    case "rounded": return { borderRadius: len(a) };
    // One side's or one corner's radius (052: the desktop's tabs and chips).
    case "rounded_t": return { borderTopLeftRadius: len(a), borderTopRightRadius: len(a) };
    case "rounded_b": return { borderBottomLeftRadius: len(a), borderBottomRightRadius: len(a) };
    case "rounded_l": return { borderTopLeftRadius: len(a), borderBottomLeftRadius: len(a) };
    case "rounded_r": return { borderTopRightRadius: len(a), borderBottomRightRadius: len(a) };
    case "rounded_tl": return { borderTopLeftRadius: len(a) };
    case "rounded_tr": return { borderTopRightRadius: len(a) };
    case "rounded_bl": return { borderBottomLeftRadius: len(a) };
    case "rounded_br": return { borderBottomRightRadius: len(a) };
    // A turning glyph (spaces-bar's working spinner): one turn per `a` ms.
    case "spin": return { animation: `herdr-spin ${Number(a) || 1000}ms linear infinite` };
    case "border": return { borderWidth: len(a), borderStyle: "solid" };
    case "opacity": return { opacity: Number(a) };
    case "flex_grow": return { flexGrow: a === undefined ? 1 : Number(a) };
    case "flex_shrink": return { flexShrink: a === undefined ? 1 : Number(a) };
    case "z_index": return { zIndex: Number(a) };
  }
  // Preset forms: p_2, gap_1p5, w_full, h_8, max_w_full, min_w_0: the longest
  // side name the method starts with, then a Tailwind-scale suffix.
  for (const side of SIDE_NAMES) {
    if (!name.startsWith(`${side}_`)) continue;
    const v = scale(name.slice(side.length + 1));
    if (v !== null) return spread(SIDES[side], v);
  }
  const TEXT = { xs: 12, sm: 14, base: 16, lg: 18, xl: 20, "2xl": 24 };
  const t = /^text_(xs|sm|base|lg|xl|2xl)$/.exec(name);
  if (t) return { fontSize: `${TEXT[t[1]]}px` };
  return null;
}

/** Whether `name` is a style method (so the builder knows to record it as style). */
export const isStyle = (name, args) => styleFor(name, args) !== null;
