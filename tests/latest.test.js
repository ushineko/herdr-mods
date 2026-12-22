import { test } from "node:test";
import assert from "node:assert/strict";
import { latest } from "../lib/latest.js";

// A run that finishes when the test says so.
function gate() {
  let open;
  const runs = [];
  const run = () => new Promise((r) => { runs.push(r); open = r; });
  return { run, runs, finish: () => open(), settle: () => new Promise((r) => setImmediate(r)) };
}

test("latest: one poke runs once", async () => {
  let n = 0;
  const poke = latest(async () => { n++; });
  poke();
  await new Promise((r) => setImmediate(r));
  assert.equal(n, 1);
});

test("latest: pokes during a run cause exactly one more run, never two at once", async () => {
  const g = gate();
  let inFlight = 0, most = 0;
  const poke = latest(async () => { inFlight++; most = Math.max(most, inFlight); await g.run(); inFlight--; });
  poke();
  await g.settle();
  poke(); poke(); poke();
  await g.settle();
  assert.equal(g.runs.length, 1, "no second run while one is in flight");
  g.finish();
  await g.settle();
  assert.equal(g.runs.length, 2, "the pokes meanwhile make one more run");
  g.finish();
  await g.settle();
  assert.equal(g.runs.length, 2, "and only one");
  assert.equal(most, 1);
});

test("latest: a run that throws still lets the next poke run", async () => {
  let n = 0;
  const poke = latest(async () => { n++; if (n === 1) throw new Error("read failed"); });
  poke();
  await new Promise((r) => setImmediate(r));
  poke();
  await new Promise((r) => setImmediate(r));
  assert.equal(n, 2);
});

test("latest: with a gap, a poke inside it starts one run when the gap ends", async () => {
  let clock = 0;
  const timers = [];
  let n = 0;
  const poke = latest(async () => { n++; }, { gap: 1500, after: (ms, fn) => timers.push({ at: clock + ms, fn }), now: () => clock });
  poke();
  await new Promise((r) => setImmediate(r));
  assert.equal(n, 1);
  clock = 400;
  poke(); poke();
  await new Promise((r) => setImmediate(r));
  assert.equal(n, 1, "inside the gap: nothing yet");
  assert.equal(timers.length, 1, "one timer, however many pokes");
  assert.equal(timers[0].at, 1500);
  clock = 1500;
  timers[0].fn();
  await new Promise((r) => setImmediate(r));
  assert.equal(n, 2);
  // Nothing pokes: nothing runs.
  assert.equal(timers.length, 1);
});
