// The web host's touch and layout helpers (spec 049 D3, D4).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Fling, layoutFor, keystrokeMatches, contextMatches } from "../web/shim/touch.js";

test("layout classes by width: phone, tablet, wide", () => {
  assert.equal(layoutFor(390), "phone");
  assert.equal(layoutFor(759), "phone");
  assert.equal(layoutFor(820), "tablet");
  assert.equal(layoutFor(1099), "tablet");
  assert.equal(layoutFor(1180), "wide");
});

test("a drag gives deltas with the finger: down is positive y (scrolls up)", () => {
  const f = new Fling();
  assert.equal(f.move(0, 100, 0), null);
  assert.deepEqual(f.move(0, 130, 16), { x: 0, y: 30 });
  assert.deepEqual(f.move(0, 120, 32), { x: 0, y: -10 });
});

test("momentum continues in the fling's direction, slows, and stops", () => {
  const f = new Fling();
  for (let i = 0; i <= 5; i++) f.move(0, i * 20, i * 16); // 1.25 px/ms downwards
  f.release();
  const steps = [];
  for (let d; (d = f.step(16)) && steps.length < 1000;) steps.push(d.y);
  assert.ok(steps.length > 10 && steps.length < 1000, `${steps.length} steps`);
  assert.ok(steps.every((y) => y > 0));
  assert.ok(steps[0] > steps[steps.length - 1]);
  assert.equal(f.step(16), null);
});

test("a finger held still before lifting doesn't fling", () => {
  const f = new Fling();
  f.move(0, 0, 0);
  f.move(0, 50, 16);
  f.move(0, 50, 300); // held 284 ms: the old samples fall out of the window
  f.move(0, 50, 310);
  f.release();
  assert.equal(f.step(16), null);
});

test("keystrokes with modifiers", () => {
  assert.ok(keystrokeMatches("up", { key: "up" }));
  assert.ok(!keystrokeMatches("up", { key: "up", shift: true }));
  assert.ok(keystrokeMatches("ctrl-f", { key: "f", ctrl: true }));
  assert.ok(keystrokeMatches("cmd-;", { key: ";", cmd: true }));
  assert.ok(keystrokeMatches("shift-tab", { key: "tab", shift: true }));
  assert.ok(!keystrokeMatches("ctrl-f", { key: "f", cmd: true }));
});

test("key contexts: 'A > B' needs B innermost and A above it", () => {
  const chain = [["ChatRoot"], ["ChatMenu"], ["Input"]];
  assert.ok(contextMatches("ChatMenu > Input", chain));
  assert.ok(contextMatches("ChatRoot", chain));
  assert.ok(!contextMatches("ChatPanel > Input", chain));
  assert.ok(!contextMatches("ChatMenu > Input", [["ChatMenu"], ["Other"]]));
  assert.ok(contextMatches("ChatRoot && !ChatSearch", chain));
  assert.ok(contextMatches("Nope || ChatMenu", chain));
  assert.ok(contextMatches(undefined, chain));
});
