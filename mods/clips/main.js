// clips (spec 053): a shared clipboard between devices, as a dock tab. Text, pictures
// and files dropped here on one device show on every other within a few seconds: the
// store is on one machine (store.js), the list is read again every few seconds.
//   Add: type or paste into the box (a picture pasted there too), Paste (the
//   clipboard's text or picture; not in a browser, which only pastes into the box),
//   File… (the picker), or drop files on the tab.
//   Each clip: Copy (text, or a picture as a picture), Open (its default app; in the
//   web host the device's Open / Share / Download), Save (to Downloads; not in the web
//   host, where Open has Download), Pin (kept past 7 days), ✕.
import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { theme, exec, notify, appHome, home, pickFiles, checking, window as win } from "herdr";
import { clipId, clipRecord, kindOf, ordered, sizeLabel, ageLabel } from "./lib/clips.js";
import { pictureIn, pictureOut, openFile, downloads, pictureFailure } from "./lib/clipboard.js";
import * as Store from "./store.js";
import * as fs from "fs/promises";

const REFRESH_MS = 4000;
const platform = () => win()?.platform ?? "linux";
const web = () => win()?.web === true;

// Where a clip comes from: this machine's name, or the device in the web host.
async function deviceName() {
  if (web()) {
    const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
    if (/iPhone/.test(ua)) return "iPhone";
    if (/iPad/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 0)) return "iPad";
    return "browser";
  }
  if (platform() === "windows") return "Windows";
  const r = await exec("sh", ["-c", "hostname -s 2>/dev/null || hostname"]).catch(() => null);
  return r?.stdout.trim() || "this computer";
}

export default class Clips extends View {
  init(_props, cx) {
    this.clips = [];
    this.thumbs = new Map(); // id -> data/clips path for image()
    this.on = null;
    this.error = null;
    this.busy = null;
    this.scroll = ScrollHandle.new();
    this.box = InputState.new({ placeholder: "Type or paste here…" });
    this.box.on("submit", (_e, cx) => this.addText(cx));
    // A picture pasted into the box (in a browser, the way in for one).
    this.box.on("paste_other", (_e, cx) => this.pastePicture(cx));
    if (checking()) return;
    cx.spawn(async (cx) => {
      this.on = (await Store.storeConfig()).on;
      this.from = await deviceName();
      for (;;) { await this.refresh(cx); await cx.sleep(REFRESH_MS); }
    });
  }

  async refresh(cx) {
    try {
      const list = ordered(await Store.list(this.on));
      if (JSON.stringify(list) !== JSON.stringify(this.clips)) { this.clips = list; cx.notify(); }
      this.error = null;
    } catch (e) {
      this.error = `The store${this.on ? ` on ${this.on}` : ""} can't be read: ${e.message ?? e}`;
      cx.notify();
    }
    Store.pruneCache(this.clips).catch(() => {});
    for (const c of this.clips) if (c.kind === "image" && !this.thumbs.has(c.id)) {
      this.thumbs.set(c.id, null);
      Store.cached(c, this.on).then((p) => { this.thumbs.set(c.id, `data/clips/${p.split("/").pop()}`); cx.notify(); }).catch(() => {});
    }
  }

  // ---- adding -----------------------------------------------------------------------

  async doing(label, cx, fn) {
    this.busy = label;
    cx.notify();
    try { await fn(); await this.refresh(cx); } catch (e) { notify({ title: `Clips: ${label} failed`, body: String(e?.message ?? e), level: "error" }); }
    finally { this.busy = null; cx.notify(); }
  }

  addText(cx, text = this.box.value()) {
    if (!String(text).trim()) return;
    this.box.set_value("");
    const rec = clipRecord({ id: clipId(), kind: "text", size: unescape(encodeURIComponent(text)).length, from: this.from, at: Date.now() });
    cx.spawn(async (cx) => this.doing("adding", cx, () => Store.add(rec, { text }, this.on)));
  }

  addFile(cx, path, kind = kindOf(path), name = path) {
    cx.spawn(async (cx) => this.doing("adding", cx, async () => {
      const rec = clipRecord({ id: clipId(), kind, name, size: await Store.sizeOf(path), from: this.from, at: Date.now() });
      await Store.add(rec, { path }, this.on);
      // A paste's picture or a browser's upload was only on its way in.
      if (Store.isTemporary(path)) await fs.unlink(path).catch(() => {});
    }));
  }

  // The clipboard's picture: saved here first, then added as a file.
  pastePicture(cx) {
    cx.spawn(async (cx) => {
      const path = `${appHome().replace(/\\/g, "/")}/data/clips/paste-${Date.now()}.png`;
      await exec("sh", ["-c", 'mkdir -p "$(dirname "$1")"', "sh", path]).catch(() => {});
      const r = await exec(...pictureIn(platform(), path)).catch((e) => ({ code: 1, stderr: String(e) }));
      if (r.code !== 0) return notify({ title: "Clips: nothing to paste", body: pictureFailure(r.code, r.stderr), level: "warning", timeout: 3000 });
      this.addFile(cx, path, "image", "Pasted picture.png");
    });
  }

  // Paste: the clipboard's text, else its picture (the desktop; a browser pastes into the box).
  paste(cx) {
    const text = cx.read_from_clipboard?.();
    if (text && text.trim()) return this.addText(cx, text);
    this.pastePicture(cx);
  }

  async pick(cx) {
    const paths = await pickFiles({ prompt: "Add to clips", multiple: true });
    for (const p of paths ?? []) this.addFile(cx, p);
  }

  // ---- using one ----------------------------------------------------------------------

  // The clip's file on this computer: the store's own (here), else the cached copy.
  pathOf(clip) { return this.on ? Store.cached(clip, this.on) : Promise.resolve(Store.storePath(clip)); }

  copy(clip, cx) {
    if (clip.kind === "text") {
      cx.spawn(async () => {
        try { cx.write_to_clipboard(await Store.textOf(clip, this.on)); notify({ title: "Copied", body: "Text", level: "success", timeout: 1500 }); }
        catch (e) { notify({ title: "Clips: copy failed", body: String(e?.message ?? e), level: "error" }); }
      });
      return;
    }
    // A picture: from the store's own file when it's here, so the web host's copy starts
    // inside the tap (Safari's rule for the clipboard).
    const go = async (path) => {
      const r = await exec(...pictureOut(platform(), path)).catch((e) => ({ code: 1, stderr: String(e) }));
      notify(r.code === 0 ? { title: "Copied", body: "Picture", level: "success", timeout: 1500 } : { title: "Clips: copy failed", body: pictureFailure(r.code, r.stderr), level: "error" });
    };
    if (!this.on) go(Store.storePath(clip));
    else cx.spawn(async () => go(await this.pathOf(clip)));
  }

  open(clip, cx) {
    const go = (path) => exec(...openFile(platform(), path)).catch((e) => notify({ title: "Clips: open failed", body: String(e?.message ?? e), level: "error" }));
    if (!this.on) go(Store.storePath(clip));
    else cx.spawn(async () => go(await this.pathOf(clip)));
  }

  save(clip, cx) {
    cx.spawn(async () => {
      const dest = `${downloads(platform(), home())}${platform() === "windows" ? "\\" : "/"}${clip.name}`;
      try { await Store.saveTo(clip, dest, this.on); notify({ title: "Saved to Downloads", body: clip.name, level: "success", timeout: 2500 }); }
      catch (e) { notify({ title: "Clips: save failed", body: String(e?.message ?? e), level: "error" }); }
    });
  }

  pin(clip, cx) { cx.spawn(async (cx) => this.doing("pinning", cx, () => Store.setPinned(clip, !clip.pinned, this.on))); }
  remove(clip, cx) { cx.spawn(async (cx) => this.doing("deleting", cx, () => Store.remove(clip, this.on))); }

  // ---- drawing --------------------------------------------------------------------------

  button(id, label, tip, action) {
    const t = theme();
    return div().id(id).flex_none().h(24).px(8).flex().items_center().rounded(6).cursor_pointer().text_size(12)
      .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip)
      .on_click((_e, cx) => action(cx)).child(label);
  }

  row(clip, i) {
    const t = theme(), now = Date.now();
    const thumb = this.thumbs.get(clip.id);
    const lead = clip.kind === "image" && thumb ? image(thumb).w(56).h(42).flex_none().rounded(5)
      : div().w(56).h(42).flex_none().rounded(5).bg(t.raised).flex().items_center().justify_center().text_size(11).text_color(t.dim)
        .child(clip.kind === "text" ? "Text" : clip.kind === "image" ? "…" : (clip.name.split(".").pop() || "file").slice(0, 5).toUpperCase());
    const what = clip.kind === "text" ? (clip.preview ?? "Text") : clip.name;
    return h_flex().id(`clip-${clip.id}`).w_full().gap(10).px(10).py(8).items_center().border_b(1).border_color(t.border)
      .child(lead)
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().truncate().text_size(13).text_color(t.foreground).child(clip.kind === "text" ? this.textPreview(clip) : what))
        .child(div().truncate().text_size(11).text_color(t.dim)
          .child([clip.pinned ? "📌" : null, clip.from, ageLabel(clip.at, now), sizeLabel(clip.size)].filter(Boolean).join(" · "))))
      .child(h_flex().flex_none().gap(2)
        .child(this.button(`clip-copy-${i}`, "Copy", clip.kind === "file" ? "Copy is for text and pictures" : "Copy to this device's clipboard", (cx) => clip.kind !== "file" && this.copy(clip, cx)))
        .child(this.button(`clip-open-${i}`, "Open", web() ? "Open, share or download on this device" : "Open with its app", (cx) => (clip.kind === "text" ? this.copy(clip, cx) : this.open(clip, cx))))
        .when(!web(), (el) => el.child(this.button(`clip-save-${i}`, "Save", "Save to Downloads", (cx) => this.save(clip, cx))))
        .child(this.button(`clip-pin-${i}`, clip.pinned ? "Unpin" : "Pin", clip.pinned ? "Let it go after 7 days" : "Keep it past 7 days", (cx) => this.pin(clip, cx)))
        .child(this.button(`clip-del-${i}`, "✕", "Delete", (cx) => this.remove(clip, cx))));
  }

  // A text clip's first line, read once.
  textPreview(clip) {
    if (clip._text !== undefined) return clip._text;
    clip._text = "…";
    Store.textOf(clip, this.on).then((text) => { clip._text = String(text).split("\n").find((l) => l.trim())?.slice(0, 200) ?? "(blank)"; this.notifyLater?.(); }).catch(() => {});
    return clip._text;
  }

  render(cx) {
    const t = theme();
    this.notifyLater = () => cx.notify();
    return v_flex().id("clips").size_full().min_h(0).bg(t.background).text_color(t.foreground)
      .on_drop((e, cx) => { for (const p of e.paths ?? []) this.addFile(cx, p); })
      .child(h_flex().flex_none().gap(6).px(10).py(8).items_center().border_b(1).border_color(t.border)
        .child(div().flex_1().min_w(0).h(30).px(8).flex().items_center().rounded(7).border_1().border_color(t.input).bg(t.surface)
          .child(Input.new(this.box).text_size(13)))
        .child(this.button("clips-add", "Add", "Add the box's text (Enter)", (cx) => this.addText(cx)))
        .when(!web(), (el) => el.child(this.button("clips-paste", "Paste", "Add what's on the clipboard: text or a picture", (cx) => this.paste(cx))))
        .child(this.button("clips-file", "File…", "Add files or photos", (cx) => this.pick(cx))))
      .when(Boolean(this.busy || this.error), (el) => el.child(div().flex_none().px(10).py(4).text_size(11)
        .text_color(this.error ? t.ansi1 : t.dim).child(this.error ?? `${this.busy}…`)))
      .child(v_flex().id("clips-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
        .when(!this.clips.length, (el) => el.child(div().p(14).text_size(12).text_color(t.dim)
          .child(this.error ? "" : `Nothing here yet. Add text, a picture or a file, and it shows on your other devices${this.on ? ` (stored on ${this.on})` : ""}.`)))
        .children(this.clips.map((c, i) => this.row(c, i))));
  }
}
