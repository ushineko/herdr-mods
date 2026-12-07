import { test } from "node:test";
import assert from "node:assert/strict";
import { sameModel, pickable, findModel, parseSet, switchMark, switchDone } from "../lib/model-pick.js";

const E = ["low", "medium", "high", "xhigh", "max"];
// Two accounts' lists, as Claude Code reports them (spec 035).
const PERSONAL = [
  { id: "default", resolved: "claude-opus-5-5", name: "Default (recommended)", desc: "Opus 5.5 · Best for everyday, complex tasks", efforts: E },
  { id: "opus", resolved: "claude-opus-5-5", name: "Opus 5.5", desc: "For complex work", efforts: E },
  { id: "fable", resolved: "claude-fable-5-2", name: "Fable 5.2", desc: "For your toughest challenges", efforts: E },
  { id: "sonnet", resolved: "claude-sonnet-5-5", name: "Sonnet 5.5", desc: "Most efficient", efforts: E },
  { id: "haiku", resolved: "claude-haiku-5-5", name: "Haiku 5.5", desc: "Fastest", efforts: E },
  { id: "claude-fable-5-1", resolved: "claude-fable-5-1", name: "Fable 5.1", desc: "Older", efforts: E },
  { id: "claude-haiku-4-5-20251001", resolved: "claude-haiku-4-5-20251001", name: "Haiku 4.5", desc: "Older", efforts: [] },
  { id: "claude-opus-5", resolved: "claude-opus-5", name: "Opus 5", desc: "Older", efforts: E },
];
const ORG = [
  { id: "default", resolved: "claude-sonnet-5-5", name: "Default (recommended)", desc: "Sonnet 5.5 · Org default", efforts: E },
  { id: "opus", resolved: "claude-opus-5-5", name: "Opus", desc: "Opus 5.5 · Best for everyday, complex tasks", efforts: E },
  { id: "claude-fable-5-2[1m]", resolved: "claude-fable-5-2", name: "Fable", desc: "Fable 5.2 · Most capable", efforts: E },
  { id: "sonnet", resolved: "claude-sonnet-5-5", name: "Sonnet", desc: "Sonnet 5.5 · Efficient for routine tasks", efforts: E },
];

test("sameModel: equal but for a context tag or a date, never a longer version", () => {
  assert.ok(sameModel("claude-opus-5-5", "claude-opus-5-5"));
  assert.ok(sameModel("claude-fable-5-2[1m]", "claude-fable-5-2"));
  assert.ok(sameModel("claude-haiku-4-5-20251001", "claude-haiku-4-5"));
  assert.ok(!sameModel("claude-opus-5-5", "claude-opus-5"));
  assert.ok(!sameModel("claude-opus-5", "claude-opus-5-5"));
  assert.ok(!sameModel(null, "claude-opus-5-5"));
});

test("pickable: the aliases and tagged ids Claude's picker leads with, one per model", () => {
  assert.deepEqual(pickable(PERSONAL).map((m) => m.id), ["opus", "fable", "sonnet", "haiku"]);
  assert.deepEqual(pickable(ORG).map((m) => m.id), ["opus", "claude-fable-5-2[1m]", "sonnet"]);
});

test("pickable: an older model listed by its full id is offered while it runs", () => {
  assert.deepEqual(pickable(PERSONAL, "claude-fable-5-1").map((m) => m.id), ["opus", "fable", "sonnet", "haiku", "claude-fable-5-1"]);
  assert.deepEqual(pickable(undefined), []);
});

test("findModel: by the log's id, by /model's display name", () => {
  const list = pickable(PERSONAL);
  assert.equal(findModel(list, { id: "claude-sonnet-5-5" }).id, "sonnet");
  assert.equal(findModel(list, { id: "sonnet" }).id, "sonnet");
  assert.equal(findModel(list, { name: "Sonnet 5.5" }).id, "sonnet");
  assert.equal(findModel(list, { id: "claude-opus-5" }), null);
  // An account whose list names models without their version.
  const org = pickable(ORG);
  assert.equal(findModel(org, { name: "Fable 5.2" }).id, "claude-fable-5-2[1m]");
  assert.equal(findModel(org, { name: "Opus" }).id, "opus");
  assert.equal(findModel(org, { name: "Sonnet 5.5" }).id, "sonnet");
  assert.equal(findModel(org, {}), null);
});

test("parseSet: what /model and /effort print when they take", () => {
  assert.deepEqual(parseSet("Set model to Sonnet 5.5 and saved as your default for new sessions"), { what: "model", value: "Sonnet 5.5" });
  assert.deepEqual(parseSet("Set effort level to high (saved as your default for new sessions): Comprehensive implementation"), { what: "effort", value: "high" });
  assert.deepEqual(parseSet("Set effort level to low: Quick"), { what: "effort", value: "low" });
  assert.deepEqual(parseSet("Set model to Opus 5.5"), { what: "model", value: "Opus 5.5" });
  assert.deepEqual(parseSet("Set model to `Opus 5.5` and saved as your default for new sessions"), { what: "model", value: "Opus 5.5" });
  assert.equal(parseSet("Effort is set to high."), null);
  assert.equal(parseSet("Model 'x' not found"), null);
});

test("switchDone: a Set line after the mark, with the value asked for", () => {
  const t = { seq: 10, sets: { effort: { value: "high", seq: 4 } } };
  const mark = switchMark(t);
  assert.equal(switchDone(t, mark, "effort", "high"), false, "the earlier line is no answer");
  t.seq = 12; t.sets.effort = { value: "low", seq: 12 };
  assert.equal(switchDone(t, mark, "effort", "high"), false, "another value");
  assert.equal(switchDone(t, mark, "effort", "low"), true);
  assert.equal(switchDone(t, mark, "model"), false, "nothing for /model yet");
  t.sets.model = { value: "Sonnet 5.5", seq: 11 };
  assert.equal(switchDone(t, mark, "model"), true);
});

test("switchDone: a log read again is checked by the value", () => {
  const before = { seq: 50, sets: {} };
  const mark = switchMark(before);
  const again = { seq: 20, sets: { effort: { value: "max", seq: 18 } } };
  assert.equal(switchDone(again, mark, "effort", "max"), true);
  assert.equal(switchDone(again, mark, "effort", "low"), false);
  assert.equal(switchDone(null, mark, "effort", "max"), false);
});
