// The web host's style mapping (spec 047 R3): gpui-kit style methods as CSS.
import { test } from "node:test";
import assert from "node:assert/strict";
import { styleFor } from "../web/shim/style.js";

test("numbers are pixels, strings pass through", () => {
  assert.deepEqual(styleFor("w", [110]), { width: "110px" });
  assert.deepEqual(styleFor("w", ["42%"]), { width: "42%" });
  assert.deepEqual(styleFor("h", ["auto"]), { height: "auto" });
});

test("one method can set several sides", () => {
  assert.deepEqual(styleFor("px", [10]), { paddingLeft: "10px", paddingRight: "10px" });
  assert.deepEqual(styleFor("size", [16]), { width: "16px", height: "16px" });
});

test("fixed methods take no argument", () => {
  assert.deepEqual(styleFor("flex_none"), { flex: "none" });
  assert.deepEqual(styleFor("truncate"), { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" });
  assert.deepEqual(styleFor("border_2"), { borderWidth: "2px", borderStyle: "solid" });
});

test("colours and type", () => {
  assert.deepEqual(styleFor("bg", ["#21252b"]), { background: "#21252b" });
  assert.deepEqual(styleFor("text_size", [12.8]), { fontSize: "12.8px" });
  assert.equal(styleFor("font_semibold").fontWeight, 600);
  assert.match(styleFor("font_family", ["VictorMono Nerd Font Mono"]).fontFamily, /^"VictorMono Nerd Font Mono", /);
});

test("a font family can't close its quotes", () => {
  assert.doesNotMatch(styleFor("font_family", ['x", evil']).fontFamily, /^"x",/);
});

test("Tailwind-scale presets: 1 is 4 px", () => {
  assert.deepEqual(styleFor("p_2"), { padding: "8px" });
  assert.deepEqual(styleFor("gap_1p5"), { gap: "6px" });
  assert.deepEqual(styleFor("w_full"), { width: "100%" });
  assert.deepEqual(styleFor("text_xs"), { fontSize: "12px" });
});

test("presets with two-part side names (049)", () => {
  assert.deepEqual(styleFor("max_w_full"), { maxWidth: "100%" });
  assert.deepEqual(styleFor("min_w_0"), { minWidth: "0px" });
  assert.deepEqual(styleFor("gap_x_2"), { columnGap: "8px" });
  assert.deepEqual(styleFor("border_l_2"), { borderLeftWidth: "2px", borderLeftStyle: "solid" });
  assert.deepEqual(styleFor("items_baseline"), { alignItems: "baseline" });
  assert.deepEqual(styleFor("flex_shrink_1"), { flexShrink: 1 });
  assert.deepEqual(styleFor("border_0"), { borderWidth: 0 });
});

test("flex_grow and flex_shrink take an optional factor", () => {
  assert.deepEqual(styleFor("flex_grow", [0]), { flexGrow: 0 });
  assert.deepEqual(styleFor("flex_shrink", []), { flexShrink: 1 });
});

test("methods that aren't style are null", () => {
  for (const name of ["child", "children", "id", "on_click", "when", "hover", "tooltip", "track_focus", "no_such_method"]) {
    assert.equal(styleFor(name, []), null, name);
  }
});

test("the desktop bars' methods (052): one side's border and corners, cursors, spin", async () => {
  const { styleFor } = await import("../web/shim/style.js");
  assert.deepEqual(styleFor("border_t_1"), { borderTopWidth: "1px", borderTopStyle: "solid" });
  assert.deepEqual(styleFor("rounded_t", [8]), { borderTopLeftRadius: "8px", borderTopRightRadius: "8px" });
  assert.deepEqual(styleFor("rounded_b", [6]), { borderBottomLeftRadius: "6px", borderBottomRightRadius: "6px" });
  assert.deepEqual(styleFor("content_start"), { alignContent: "flex-start" });
  assert.deepEqual(styleFor("cursor_row_resize"), { cursor: "row-resize" });
  assert.deepEqual(styleFor("spin", [900]), { animation: "herdr-spin 900ms linear infinite" });
});
