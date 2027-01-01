// Files on the person's device (spec 050 D5, 051): a picture full screen, and a file a
// mod opened "with the desktop's app" (the viewer's Open in default app, the ⋯ menu's
// Open with default app, the chat's file links), fetched from the bridge and offered as
// Open, Share (the system's share sheet: Save to Files, Photos, Books, AirDrop...),
// Download. Only pictures, PDFs and text open in the page's origin (deviceType); any
// other file is only downloaded or shared.

import { fetchFile } from "/web/shim/bridge.js";
import { setDeviceOpener } from "/web/shim/herdr.js";
import { deviceType } from "/web/shim/openers.js";

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const baseName = (p) => String(p).split(/[\\/]/).pop() || "file";
const size = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);

// The sheet: what it shows (a picture, or the name and size), then its buttons.
function sheet(content, file, url) {
  const back = el("div", "pic-back");
  const bar = el("div", "pic-bar");
  if (url && file && deviceType(file.name) !== "application/octet-stream" && !file.type.startsWith("image/")) {
    const open = el("a", "terms-btn", "Open");
    open.href = url;
    open.target = "_blank";
    open.rel = "noopener";
    bar.append(open);
  }
  if (file && navigator.canShare?.({ files: [file] })) {
    const share = el("button", "terms-btn", "Share");
    share.addEventListener("click", () => navigator.share({ files: [file] }).catch(() => {}));
    bar.append(share);
  }
  if (url) {
    const save = el("a", "terms-btn", "Download");
    save.href = url;
    save.download = file?.name ?? "file";
    bar.append(save);
  }
  const close = el("button", "terms-btn", "Close");
  bar.append(close);
  back.append(content, bar);
  const done = () => {
    back.remove();
    removeEventListener("keydown", onKey, true);
    // A tab opened from the sheet may still be reading it.
    if (url?.startsWith("blob:")) setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };
  const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); done(); } };
  close.addEventListener("click", done);
  back.addEventListener("click", (e) => { if (e.target === back) done(); });
  addEventListener("keydown", onKey, true);
  document.body.append(back);
  return { back, done };
}

function pictureNode(src, name) {
  const img = el("img", "pic-img");
  img.src = src;
  img.alt = name;
  return img;
}

/** A picture the page already serves (the chat's), full screen. */
export async function showPicture(src) {
  const name = decodeURIComponent(String(src).split("/").pop().split("?")[0]) || "picture.png";
  let file = null;
  try {
    const blob = await (await fetch(src, { credentials: "same-origin" })).blob();
    file = new File([blob], name, { type: blob.type || "image/png" });
  } catch { /* sharing needs the file; download still works */ }
  sheet(pictureNode(src, name), file, src);
}

/** A file by path, here or on `on`, offered on this device. Resolves once shown; rejects with why not. */
export async function openOnDevice(path, on) {
  const name = baseName(path);
  const wait = el("div", "dev-card");
  wait.append(el("div", "dev-name", name), el("div", "dev-note", on ? `Fetching from ${on}…` : "Fetching…"));
  const s = sheet(wait, null, null);
  let bytes;
  try { bytes = await fetchFile(path, on); } catch (e) { s.done(); throw e; }
  s.done();
  const type = deviceType(name);
  const blob = new Blob([bytes], { type: type === "text/plain" ? "text/plain;charset=utf-8" : type });
  const file = new File([blob], name, { type: blob.type });
  const url = URL.createObjectURL(blob);
  if (type.startsWith("image/")) { sheet(pictureNode(url, name), file, url); return; }
  const card = el("div", "dev-card");
  card.append(el("div", "dev-name", name), el("div", "dev-note", `${size(bytes.byteLength)}${on ? ` · from ${on}` : ""}`));
  sheet(card, file, url);
}

setDeviceOpener(openOnDevice);
