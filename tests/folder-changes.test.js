import { test } from "node:test";
import assert from "node:assert/strict";
import { changes, changed, nextChange } from "../lib/folder-changes.js";

const settled = async (p) => {
  let done = false;
  p.then(() => { done = true; });
  await new Promise((r) => setImmediate(r));
  return done;
};

test("folder-changes: a change seen by one watcher wakes another one waiting", async () => {
  const dir = "/a";
  const since = changes(dir);
  const b = nextChange(dir, since);
  assert.equal(await settled(b), false);
  changed(dir);
  assert.equal(await settled(b), true);
});

test("folder-changes: a change counted while a watcher was busy is seen when it asks", async () => {
  const dir = "/b";
  const since = changes(dir); // the watcher starts reading
  changed(dir); // another watcher is told of a change meanwhile
  assert.equal(await settled(nextChange(dir, since)), true);
});

test("folder-changes: nothing new since: waits; other folders do not wake it", async () => {
  const since = changes("/c");
  const w = nextChange("/c", since);
  changed("/d");
  assert.equal(await settled(w), false);
  changed("/c");
  assert.equal(await settled(w), true);
  assert.equal(await settled(nextChange("/c", changes("/c"))), false);
});
