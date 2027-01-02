// Which reply the chat shows live between two reads of the agent's screen (lib/chat-live.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { nextLive } from "../lib/chat-live.js";

const inLog = (...texts) => (t) => texts.includes(t);

test("the flicker from the trace (2027-01-01): the older logged reply read again doesn't replace the new one", () => {
  const older = "6 pass. Next, lib/clipboard.js…", newer = "Checking the app's clipboard…";
  const logged = inLog(older);
  // The screen alternated between the two as its last block; the live reply stays the new one.
  let shown = nextLive(newer, older, logged);
  assert.equal(shown, newer);
  for (const read of [older, newer, older, newer, older]) {
    shown = nextLive(read, shown, logged);
    assert.equal(shown, newer, `after reading "${read}"`);
  }
});

test("a newer read replaces the live reply, logged or not", () => {
  assert.equal(nextLive("b", "a", inLog()), "b");
  assert.equal(nextLive("b", "a", inLog("a")), "b", "the shown one is logged: the read takes over");
  assert.equal(nextLive("b", "a", inLog("a", "b")), "b");
});

test("nothing read: an unlogged reply stays, a logged one goes", () => {
  assert.equal(nextLive(null, "a", inLog()), "a");
  assert.equal(nextLive(null, "a", inLog("a")), null);
  assert.equal(nextLive(null, null, inLog()), null);
});

test("the first read of a turn is shown, whatever the log has", () => {
  assert.equal(nextLive("a", null, inLog()), "a");
  assert.equal(nextLive("a", null, inLog("a")), "a");
});
