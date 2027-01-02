// Web terminals (spec 048 R1, D3): herdr-core's framed protocol, and the terminal
// list as the page groups it. Pure: bytes and plain data in, the same out.
//
// After `hello` with framed: true, each message is a 9-byte header (channel u32 LE,
// kind u8, length u32 LE) and its payload. RPC travels as DATA on channel 0.

export const KIND = { DATA: 0, CREDIT: 1, CLOSE: 2, RESIZE: 3, FOCUS: 4, FACTS: 5, AUTOMATIC_INPUT: 6, SIZE_CONTROL: 7 };
const HEADER = 9;
export const MAX_FRAME = 16 * 1024 * 1024;

/** One frame's bytes. */
export function encode(channel, kind, payload = Buffer.alloc(0)) {
  const p = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  const h = Buffer.alloc(HEADER);
  h.writeUInt32LE(channel >>> 0, 0);
  h[4] = kind;
  h.writeUInt32LE(p.length, 5);
  return Buffer.concat([h, p]);
}

export const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
export const size = (cols, rows) => { const b = Buffer.alloc(4); b.writeUInt16LE(cols); b.writeUInt16LE(rows, 2); return b; };
export const readSize = (p) => (p.length >= 4 ? { cols: p.readUInt16LE(0), rows: p.readUInt16LE(2) } : null);

/**
 * Splits a byte stream into frames, whatever the chunks: push() returns the frames
 * completed so far. A frame over MAX_FRAME throws (the stream is broken).
 */
export class FrameReader {
  constructor() { this.buf = Buffer.alloc(0); }
  push(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    const out = [];
    while (this.buf.length >= HEADER) {
      const len = this.buf.readUInt32LE(5);
      if (len > MAX_FRAME) throw new Error("oversized frame");
      if (this.buf.length < HEADER + len) break;
      out.push({ channel: this.buf.readUInt32LE(0), kind: this.buf[4], payload: this.buf.subarray(HEADER, HEADER + len) });
      this.buf = this.buf.subarray(HEADER + len);
    }
    return out;
  }
}

// ---- the list (D3) -------------------------------------------------------------------

const machineOf = (address) => (String(address).includes("/") ? String(address).split("/")[0] : null);

/**
 * The live terminals grouped as the page lists them: by machine (null is the bridge's
 * own), then by the desktop's space (its `where` label, "space / tab"). Each entry
 * keeps what the list shows.
 */
export function groupTerminals(terminals) {
  const machines = new Map();
  for (const t of terminals ?? []) {
    if (t?.state && t.state !== "live") continue;
    const machine = machineOf(t.address);
    const where = String(t.labels?.where ?? "");
    const cut = where.indexOf(" / ");
    const space = cut >= 0 ? where.slice(0, cut) : where || "other";
    const tab = cut >= 0 ? where.slice(cut + 3) : "";
    const entry = {
      address: t.address, space, tab,
      title: t.title || "", cwd: t.foreground?.cwd || t.cwd || "",
      app: t.status?.app ?? null, status: t.status?.state ?? null,
      chat: Boolean(t.labels?.["chat.tab"]), cols: t.cols, rows: t.rows,
      // The desktop's name for it as a nested tab (nested-tabs' rename), and its program.
      tabTitle: t.labels?.["nt.title"] || null, program: t.foreground?.name || null,
      // The desktop's ids for its space and tab (050 D3: the page reports them as focus).
      spaceId: t.labels?.["herdr.space"] ?? null, tabId: t.labels?.["herdr.tab"] ?? null, machine,
    };
    if (!machines.has(machine)) machines.set(machine, new Map());
    const spaces = machines.get(machine);
    if (!spaces.has(space)) spaces.set(space, []);
    spaces.get(space).push(entry);
  }
  const byName = (a, b) => String(a).localeCompare(String(b));
  return [...machines.entries()]
    .sort(([a], [b]) => (a === null ? -1 : b === null ? 1 : byName(a, b)))
    .map(([machine, spaces]) => ({
      machine,
      spaces: [...spaces.entries()].sort(([a], [b]) => byName(a, b))
        .map(([name, terms]) => ({ name, terminals: terms.sort((x, y) => byName(x.tab, y.tab) || byName(x.address, y.address)) })),
    }));
}
