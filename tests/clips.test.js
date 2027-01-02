// Clips' store as plain data (spec 053 R1): records, order, retention, chunks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { clipId, dataExt, kindOf, clipRecord, parseRecord, ordered, expired, chunks, sizeLabel, ageLabel, KEEP_DAYS, MAX_BYTES } from "../lib/clips.js";

const DAY = 86_400_000, NOW = Date.UTC(2027, 0, 1);

test("ids sort by time and differ when made at once", () => {
  const a = clipId(1000, () => 0.1), b = clipId(2000, () => 0.1), c = clipId(2000, () => 0.9);
  assert.ok(a < b);
  assert.notEqual(b, c);
  assert.match(a, /^[0-9a-z]+-[0-9a-z]+$/);
});

test("records: text, a picture, a file; the data file's name", () => {
  assert.deepEqual(clipRecord({ id: "x-1", kind: "text", size: 5, from: "iPhone", at: NOW }),
    { id: "x-1", kind: "text", name: "text.txt", type: "text/plain", size: 5, from: "iPhone", at: NOW, pinned: false, data: "data.txt" });
  const pic = clipRecord({ id: "x-2", kind: "image", name: "/tmp/Shot 1.PNG", size: 9, from: "linux-desktop", at: NOW });
  assert.equal(pic.name, "Shot 1.PNG");
  assert.equal(pic.type, "image/png");
  assert.equal(pic.data, "data.png");
  assert.equal(clipRecord({ id: "x-3", kind: "file", name: "C:\\u\\report.pdf", size: 1, at: NOW }).data, "data.pdf");
  assert.equal(kindOf("a.jpeg"), "image");
  assert.equal(kindOf("a.pdf"), "file");
  assert.equal(dataExt("file", "noext"), "bin");
});

test("a record read back, and what isn't one", () => {
  const r = clipRecord({ id: "x-1", kind: "text", size: 1, at: NOW });
  assert.deepEqual(parseRecord(JSON.stringify(r)), r);
  assert.equal(parseRecord("{"), null);
  assert.equal(parseRecord(JSON.stringify({ ...r, id: "../etc" })), null);
  assert.equal(parseRecord(JSON.stringify({ ...r, kind: "exe" })), null);
});

test("pinned first, then newest first", () => {
  const list = [{ id: "a", at: 1, pinned: false }, { id: "b", at: 3, pinned: false }, { id: "c", at: 2, pinned: true }];
  assert.deepEqual(ordered(list).map((c) => c.id), ["c", "b", "a"]);
});

test("retention: past 7 days goes unless pinned; past 200 MB the oldest unpinned", () => {
  const old = NOW - (KEEP_DAYS + 1) * DAY;
  const list = [
    { id: "old", at: old, size: 10, pinned: false },
    { id: "oldpin", at: old, size: 10, pinned: true },
    { id: "new", at: NOW, size: 10, pinned: false },
  ];
  assert.deepEqual(expired(list, NOW), ["old"]);
  const big = [
    { id: "a", at: NOW - 3000, size: 120, pinned: false },
    { id: "b", at: NOW - 2000, size: 120, pinned: true },
    { id: "c", at: NOW - 1000, size: 120, pinned: false },
  ];
  assert.deepEqual(expired(big, NOW, { maxBytes: 250 }), ["a"]);
  assert.deepEqual(expired(big, NOW, { maxBytes: 100 }).sort(), ["a", "c"], "pins stay even over the limit");
  assert.equal(MAX_BYTES, 200 * 1024 * 1024);
});

test("chunks for exec arguments, and labels", () => {
  assert.deepEqual(chunks("abcdefg", 3), ["abc", "def", "g"]);
  assert.deepEqual(chunks("", 3), [""]);
  assert.equal(sizeLabel(12), "12 B");
  assert.equal(sizeLabel(3500), "3.4 KB");
  assert.equal(sizeLabel(1.5 * 1048576), "1.5 MB");
  assert.equal(ageLabel(NOW - 30_000, NOW), "now");
  assert.equal(ageLabel(NOW - 5 * 60_000, NOW), "5 min");
  assert.equal(ageLabel(NOW - 2 * DAY, NOW), "2 d");
});

test("slices and chunks join and split cleanly (D5)", async () => {
  const { CHUNK_IN, CHUNK_OUT } = await import("../lib/clips.js");
  assert.equal(CHUNK_OUT % 3, 0, "a read slice's base64 has no padding inside the joined stream");
  assert.equal(CHUNK_IN % 4, 0, "each sent chunk decodes on its own");
  assert.ok(CHUNK_IN <= 128 * 1024 - 1024, "under Linux's one-argument limit");
  assert.ok((CHUNK_OUT / 3) * 4 < 8 * 1024 * 1024, "a slice's base64 fits exec's 8 MB answer");
});
