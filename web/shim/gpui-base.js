// Web host (spec 047 R3): gpui-base's layout helpers.
import { div } from "./gpui-kit.js";

/** A row. */
export const h_flex = () => div().flex().flex_row().items_center();
/** A column. */
export const v_flex = () => div().flex().flex_col();
