// The web host's Buffer (spec 049 R3), checked against node's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Buffer as WebBuffer } from "../web/shim/buffer.js";

test("text round trips: utf8, base64, base64url, hex, latin1", () => {
  const s = "héllo 世界 ✓";
  for (const e of ["utf8", "base64", "base64url", "hex", "latin1"]) {
    const text = Buffer.from(s).toString(e);
    assert.equal(WebBuffer.from(s).toString(e), text, `to ${e}`);
    assert.deepEqual([...WebBuffer.from(text, e)], [...Buffer.from(text, e)], `from ${e}`);
  }
});

test("concat, alloc, subarray keep being Buffers", () => {
  const b = WebBuffer.concat([WebBuffer.from("ab"), WebBuffer.from([99, 100])]);
  assert.equal(b.toString(), "abcd");
  assert.ok(WebBuffer.isBuffer(b.subarray(1, 3)));
  assert.equal(b.subarray(1, 3).toString(), "bc");
  assert.equal(WebBuffer.alloc(3, 7).toString("hex"), "070707");
  assert.equal(WebBuffer.byteLength("世"), 3);
});

test("from bytes copies them", () => {
  const u = new Uint8Array([1, 2, 3]);
  const b = WebBuffer.from(u);
  u[0] = 9;
  assert.equal(b[0], 1);
});
