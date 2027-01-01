// herdr-core's framed protocol and the web terminal list (spec 048 R1, D3).
import { test } from "node:test";
import assert from "node:assert/strict";
import { encode, FrameReader, KIND, size, readSize, u32, groupTerminals, MAX_FRAME } from "../web/bridge/frames.js";

test("a frame is channel u32 LE, kind u8, length u32 LE, payload", () => {
  const f = encode(5, KIND.RESIZE, size(175, 54));
  assert.deepEqual([...f.subarray(0, 9)], [5, 0, 0, 0, 3, 4, 0, 0, 0]);
  assert.deepEqual(readSize(f.subarray(9)), { cols: 175, rows: 54 });
  assert.deepEqual([...u32(300)], [44, 1, 0, 0]);
});

test("frames come out whole, however the bytes are chunked", () => {
  const a = encode(0, KIND.DATA, Buffer.from('{"id":2}'));
  const b = encode(1, KIND.DATA, Buffer.from("hello"));
  const c = encode(1, KIND.CLOSE);
  const all = Buffer.concat([a, b, c]);
  for (const cut of [1, 4, 9, 10, a.length, a.length + 3, all.length - 1]) {
    const r = new FrameReader();
    const got = [...r.push(all.subarray(0, cut)), ...r.push(all.subarray(cut))];
    assert.deepEqual(got.map((f) => [f.channel, f.kind, f.payload.toString()]),
      [[0, 0, '{"id":2}'], [1, 0, "hello"], [1, 2, ""]], `cut at ${cut}`);
  }
});

test("one byte at a time", () => {
  const bytes = encode(7, KIND.DATA, Buffer.from("xyz"));
  const r = new FrameReader();
  const got = [];
  for (const b of bytes) got.push(...r.push(Buffer.from([b])));
  assert.equal(got.length, 1);
  assert.equal(got[0].payload.toString(), "xyz");
});

test("an oversized frame breaks the stream", () => {
  const h = Buffer.alloc(9);
  h.writeUInt32LE(MAX_FRAME + 1, 5);
  assert.throws(() => new FrameReader().push(h), /oversized/);
});

const T = (address, where, extra = {}) => ({ address, state: "live", labels: { where }, cols: 120, rows: 40, ...extra });

test("grouped by machine (this one first), then space, then tab", () => {
  const g = groupTerminals([
    T("linux-desktop-work/t7", "api / 3"),
    T("t6v", "notes / 2"),
    T("t13", "notes / 1", { labels: { where: "notes / 1", "chat.tab": "tb1" }, status: { app: "claude-code", state: "done" }, title: "Mouse lag" }),
    T("linux-desktop-default/t2f", "projects / clock"),
    T("t75", "mods / 2"),
  ]);
  assert.deepEqual(g.map((m) => m.machine), [null, "linux-desktop-default", "linux-desktop-work"]);
  assert.deepEqual(g[0].spaces.map((s) => s.name), ["mods", "notes"]);
  assert.deepEqual(g[0].spaces[1].terminals.map((t) => t.address), ["t13", "t6v"]);
  const chat = g[0].spaces[1].terminals[0];
  assert.equal(chat.chat, true);
  assert.equal(chat.app, "claude-code");
  assert.equal(chat.status, "done");
  assert.equal(chat.title, "Mouse lag");
  assert.equal(chat.tab, "1");
});

test("finished terminals are left out; no where label is 'other'", () => {
  const g = groupTerminals([T("t1", "a / 1", { state: "finished" }), { address: "t2", state: "live" }]);
  assert.equal(g.length, 1);
  assert.equal(g[0].spaces[0].name, "other");
  assert.deepEqual(g[0].spaces[0].terminals.map((t) => t.address), ["t2"]);
});

test("a tab name with ' / ' in it stays whole", () => {
  const g = groupTerminals([T("t59", "notes / Model A / Model B")]);
  assert.equal(g[0].spaces[0].name, "notes");
  assert.equal(g[0].spaces[0].terminals[0].tab, "Model A / Model B");
});
