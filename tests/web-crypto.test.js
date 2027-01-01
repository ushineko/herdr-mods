// The web host's synchronous SHA-256 (spec 047 R5): hayami's WebSocket proof needs it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash as nodeHash, randomBytes } from "node:crypto";
import { createHash } from "../web/shim/crypto.js";

test("matches node's sha256 at block edges and for random input", () => {
  for (const n of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000]) {
    const b = randomBytes(n);
    assert.equal(createHash("sha256").update(b).digest("hex"), nodeHash("sha256").update(b).digest("hex"), `length ${n}`);
  }
});

test("takes strings, ArrayBuffers and views, in parts", () => {
  const b = new Uint8Array([1, 2, 3, 4, 5, 6]);
  const want = nodeHash("sha256").update("abc").update(b).digest();
  const got = createHash("sha256").update("abc").update(b.buffer.slice(0, 2)).update(b.subarray(2)).digest();
  assert.deepEqual(Buffer.from(got), want);
});

test("sha1 matches node's too (the chat keys caches with it)", () => {
  for (const n of [0, 3, 55, 56, 64, 200]) {
    const b = randomBytes(n);
    assert.equal(createHash("sha1").update(b).digest("hex"), nodeHash("sha1").update(b).digest("hex"), `length ${n}`);
  }
});

test("other algorithms are refused", () => {
  assert.throws(() => createHash("md5"), /sha256/);
});
