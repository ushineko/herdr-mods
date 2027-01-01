// Web host (spec 049 R3): the `buffer` module's Buffer, the part mods use: bytes from
// and to utf8, base64, hex and latin1 text, concat, alloc.

const enc = (e) => String(e ?? "utf8").toLowerCase().replace("-", "");

function fromBase64(s) {
  const b = atob(String(s).replace(/-/g, "+").replace(/_/g, "/").replace(/[^A-Za-z0-9+/]/g, ""));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}
function toBase64(u8) {
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
}

export class Buffer extends Uint8Array {
  static from(value, encoding) {
    if (typeof value === "string") {
      const e = enc(encoding);
      if (e === "base64" || e === "base64url") return Buffer.wrap(fromBase64(value));
      if (e === "hex") {
        const clean = value.length % 2 ? value.slice(0, -1) : value;
        const out = new Buffer(clean.length / 2);
        for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.substr(i * 2, 2), 16);
        return out;
      }
      if (e === "latin1" || e === "binary" || e === "ascii") {
        const out = new Buffer(value.length);
        for (let i = 0; i < value.length; i++) out[i] = value.charCodeAt(i) & 255;
        return out;
      }
      return Buffer.wrap(new TextEncoder().encode(value));
    }
    if (value instanceof ArrayBuffer) return new Buffer(value.slice(0));
    if (ArrayBuffer.isView(value)) return Buffer.wrap(new Uint8Array(value.buffer, value.byteOffset, value.byteLength).slice());
    if (Array.isArray(value)) return Buffer.wrap(Uint8Array.from(value));
    throw new TypeError("Buffer.from takes a string, an array or bytes");
  }
  static wrap(u8) { return new Buffer(u8.buffer, u8.byteOffset, u8.byteLength); }
  static alloc(n, fill = 0) { const b = new Buffer(n); if (fill) b.fill(fill); return b; }
  static isBuffer(x) { return x instanceof Buffer; }
  static byteLength(s, encoding) { return typeof s === "string" ? Buffer.from(s, encoding).length : s.byteLength; }
  static concat(list, total) {
    const n = total ?? list.reduce((a, b) => a + b.length, 0);
    const out = new Buffer(n);
    let at = 0;
    for (const b of list) { if (at >= n) break; out.set(b.subarray(0, n - at), at); at += b.length; }
    return out;
  }
  toString(encoding, start = 0, end = this.length) {
    const u8 = this.subarray(start, end);
    const e = enc(encoding);
    if (e === "base64") return toBase64(u8);
    if (e === "base64url") return toBase64(u8).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    if (e === "hex") return Array.from(u8, (x) => x.toString(16).padStart(2, "0")).join("");
    if (e === "latin1" || e === "binary" || e === "ascii") { let s = ""; for (const x of u8) s += String.fromCharCode(x); return s; }
    return new TextDecoder().decode(u8);
  }
  subarray(a, b) { const u = super.subarray(a, b); return new Buffer(u.buffer, u.byteOffset, u.byteLength); }
  slice(a, b) { return this.subarray(a, b); }
  equals(other) { return this.length === other.length && this.every((x, i) => x === other[i]); }
  toJSON() { return { type: "Buffer", data: Array.from(this) }; }
}

export default { Buffer };
