// Web host (spec 047 R5): `fs/promises` for mods, on the bridge's machine.
import { call, toBase64, fromBase64 } from "./bridge.js";

export async function readFile(path, encoding) {
  const utf8 = encoding === "utf8" || encoding?.encoding === "utf8";
  const r = await call("fs.readFile", { path, encoding: utf8 ? "utf8" : null });
  return utf8 ? r.text : fromBase64(r.base64);
}
export const writeFile = (path, contents) => call("fs.writeFile", typeof contents === "string"
  ? { path, text: contents } : { path, base64: toBase64(new Uint8Array(contents.buffer ?? contents, contents.byteOffset ?? 0, contents.byteLength)) });
export async function readdir(path, options) {
  const r = await call("fs.readdir", { path, withFileTypes: Boolean(options?.withFileTypes) });
  return options?.withFileTypes ? r.map((d) => ({ name: d.name, isDirectory: () => d.dir })) : r;
}
export const exists = (path) => call("fs.exists", { path });
export const unlink = (path) => call("fs.unlink", { path });
export const rmdir = async () => { throw new Error("rmdir is not in the web host"); };
export const mkdir = (path, options) => call("fs.mkdir", { path, recursive: Boolean(options?.recursive) });
