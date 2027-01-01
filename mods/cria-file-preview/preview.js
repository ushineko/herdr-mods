// The preview part: one file, shown by the viewer for its kind (viewers/), opened
// by files-extended in a tab or a split. props: { file: absolute path, on: machine or null,
// core: that machine's herdr-core id (herdr-mods; `on` is the opening window's name for it,
// and other windows showing the space name it differently, or call it this computer) }.
// A local file reloads when it changes on disk, keeping the viewer's Raw or zoom.
// The header: Back (after following a link), the name and folder (a click copies
// the name or the full path) and its size, the viewer's own controls, and the ⋯ menu.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, theme, notify, watchFolder, shared, setShared, exec, window, hc } from "herdr";
import { viewerFor, basename } from "./kinds.js";
import { dirname, native, localPath, samePath, changedFile } from "./paths.js";
import { VIEWERS } from "./viewers/index.js";
import { openMenu } from "./menu.js";
import { iconButton } from "./viewers/controls.js";
import { previewId, MOVED } from "./open-file.js";
import { formatSize } from "./size.js";
import { programs } from "./programs.js";
import { systemOf } from "./platform.js";
import { externalRule, openExternal } from "./external-open.js"; // herdr-mods
import { editFile } from "./lib/edit-open.js"; // herdr-mods
import { loadCoreMap, resolveOn } from "./lib/machine-ids.js"; // herdr-mods

// herdr-mods (051): below this width (drawing units) the header takes two rows.
const NARROW = 600;

export class Preview {
  init(_props, cx) {
    const { file, on = null, core = null } = props() ?? {};
    this.history = [];
    this.size = { width: 900, height: 700 };
    // herdr-mods: with a core id, this window's own name for the file's machine.
    if (core) cx.spawn(async (cx) => {
      const here = resolveOn(await loadCoreMap(hc), { on, core });
      if (here === undefined) this.error = `${file} is on another computer, and this window has no machine for it (Settings → Machines)`;
      else this.start(file, here, cx);
      cx.notify();
    });
    else this.start(file, on, cx);
  }

  start(file, on, cx) {
    this.on = on;
    this.system = systemOf(window()?.platform, on);
    this.show(file && localPath(file, this.system), cx);
    // herdr-mods: the external app for this file ("Open in Zettlr"), looked up once.
    if (file) cx.spawn(async (cx) => { this.external = await externalRule(file, on); cx.notify(); });
  }

  env() {
    return { file: this.file, on: this.on, anchor: this.anchor, size: this.size, navigate: (file, cx, anchor) => this.navigate(file, cx, anchor) };
  }

  // reload: the same file changed on disk; the old view stays until the new one is ready.
  show(file, cx, reload = false) {
    const previous = reload ? this.state : null;
    if (!reload) this.release();
    this.file = file; this.error = null;
    if (!file) { this.error = "No file to show"; return; }
    if (!reload) this.watch(cx);
    // herdr-mods: props.diff shows the file's git diff instead of the file.
    const viewer = this.viewer = VIEWERS[props()?.diff && samePath(file, props().file) ? "diff" : viewerFor(file)];
    const env = this.env(), loading = this.loading = {};
    cx.spawn(async (cx) => {
      const r = await exec(...programs(this.system).bytes(file), { on: this.on }).catch(() => null);
      if (this.loading === loading) { this.bytes = r?.code === 0 ? Number(r.stdout.trim()) : null; cx.notify(); }
    });
    cx.spawn(async (cx) => {
      try {
        const state = await viewer.load(file, env, previous);
        if (this.loading !== loading) { viewer.release?.(state); return; }
        this.release();
        this.state = state;
        viewer.start?.(state, env, cx);
      } catch (e) { if (this.loading === loading) { this.release(); this.error = String(e?.message ?? e); } }
      finally { cx.notify(); }
    });
  }

  watch(cx) {
    if (this.on) return;
    const file = this.file, token = this.watching = {};
    cx.spawn(async (cx) => {
      try {
        while (this.watching === token) {
          const changed = await watchFolder(dirname(file));
          if (this.watching === token && changedFile(changed, file)) this.show(file, cx, true);
        }
      } catch {}
    });
  }

  navigate(file, cx, anchor) {
    this.history.push(this.file);
    this.anchor = anchor;
    this.show(file, cx);
    this.moved();
    cx.notify();
  }

  back(cx) {
    const file = this.history.pop();
    if (file) { this.anchor = null; this.show(file, cx); this.moved(); cx.notify(); }
  }

  // Tells files-extended what this preview shows now, so it isn't reused for the file it opened with.
  moved() {
    const opened = props()?.file, id = previewId(opened, this.on);
    setShared(MOVED, { ...(shared(MOVED) ?? {}), [id]: samePath(this.file, opened) ? opened : this.file });
  }

  release() {
    if (this.state) this.viewer?.release?.(this.state);
    this.state = null;
  }

  close() { this.watching = null; this.release(); }

  // The name or the folder, which a click copies: the name, or the file's full path.
  copier(id, label, what, t) {
    const text = what === "name" ? basename(this.file ?? "") : native(this.file ?? "", this.system);
    return div().id(id).min_w(0).truncate().cursor_pointer().hover((s) => s.text_color(t.accent))
      .tooltip(what === "name" ? "Copy the file name" : "Copy the full path")
      .on_click((_e, cx) => {
        cx.write_to_clipboard(text);
        notify({ title: what === "name" ? "File name copied to the clipboard" : "Path copied to the clipboard", body: text, level: "success", timeout: 2500 });
      }).child(label);
  }

  render() {
    const t = theme(), env = this.env(), viewer = this.viewer, state = this.state;
    // herdr-mods (051): narrower than NARROW (a phone, a thin split), the header is the
    // name and ⋯ on one row and the viewer's controls on their own row under it; Edit and
    // the external app move into the ⋯ menu.
    const narrow = this.size.width < NARROW;
    const control = (id, label, tip, action) => div().id(id).h(26).px(9).flex().items_center().rounded(6).cursor_pointer().text_size(12)
      .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip).on_click(action).child(label);
    const edit = Boolean(this.file) && !props()?.diff, external = Boolean(this.external && this.file);
    const tools = Boolean(state && viewer?.toolbar);
    const more = () => openMenu(this.file, this.on, narrow ? { edit, external: external ? this.external.app : null } : null);
    return v_flex().id("cria-file-preview").size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(13)
      .child(h_flex().h(42).flex_none().px(10).gap(8).items_center().border_b(1).border_color(t.border)
        .when(this.history.length > 0, (el) => el.child(control("cria-file-preview-back", "←", `Back to ${basename(this.history.at(-1))}`, (_e, cx) => this.back(cx))))
        .child(h_flex().flex_1().min_w(0).gap(8).items_center().pl(this.history.length ? 0 : 4)
          .child(this.copier("cria-file-preview-name", basename(this.file ?? ""), "name", t).when(!narrow, (el) => el.flex_none().max_w(320)).when(narrow, (el) => el.flex_shrink(1)).font_semibold())
          .when(!narrow, (el) => el.child(this.copier("cria-file-preview-path", this.file ? native(dirname(this.file), this.system) : "", "path", t).flex_shrink(1).text_size(12).text_color(t.dim)))
          .when(this.bytes != null, (el) => el.child(div().flex_none().text_size(12).text_color(t.dim).child(formatSize(this.bytes))))
          .child(div().flex_1()))
        .when(tools && !narrow, (el) => el.child(viewer.toolbar(state, env)))
        // herdr-mods: the person's editor ($VISUAL/$EDITOR, else nvim) in a new tab, on the file's machine.
        .when(edit && !narrow, (el) => el.child(control("cria-file-preview-edit", "Edit ↗",
          this.on ? `Edit in a new tab on ${this.on}` : "Edit in a new tab", () => editFile({ path: this.file, on: this.on }))))
        .when(external && !narrow, (el) => el.child(control("cria-file-preview-external", `Open in ${this.external.app} ↗`,
          this.on ? `Opens on ${this.on}'s desktop` : `Open in ${this.external.app}`, () => openExternal(this.file, this.on))))
        .when(Boolean(this.file), (el) => el.child(iconButton("more", "more", "Open in editor, reveal, copy the path…", false, more))))
      .when(tools && narrow, (el) => el.child(div().id("cria-file-preview-tools").h(38).flex_none().px(10).flex().items_center()
        .border_b(1).border_color(t.border).overflow_x_scrollbar().child(viewer.toolbar(state, env))))
      .child(v_flex().id("cria-file-preview-body").flex_1().min_h(0).on_size_change((size, cx) => { this.size = size; cx.notify(); })
        .child(state ? viewer.render(state, env) : div().p(14).text_color(this.error ? t.ansi1 : t.dim).child(this.error ?? "Loading…")));
  }
}
