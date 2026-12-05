import { test } from "node:test";
import assert from "node:assert/strict";
import { coreMap, coreIdFor, machineFor, resolveOn } from "../lib/machine-ids.js";

// The same two cores as two windows see them: Herdr on the Mac, and Herdr on
// linux-desktop's work home (whose own core is the Mac window's linux-desktop-work).
const MAC = "f579be4736d99f81edb62e2dbd1c40d6", WORK = "243d0c9fae12597a00d945e691a638ae", DEFAULT = "edf6c9aa389657cc366086c83121ce51";
const status = (id) => JSON.stringify({ core: { id, name: "x" }, live: 3 });
const machines = (list) => JSON.stringify({ machines: list.map(([name, id]) => ({ name, id, state: "connected" })) });
const onMac = coreMap(status(MAC), machines([["linux-desktop-default", DEFAULT], ["linux-desktop-work", WORK]]));
const onWork = coreMap(status(WORK), machines([["mac", MAC]]));

test("coreMap: this window's core and its machines by name", () => {
  assert.deepEqual(onMac, { local: MAC, names: { "linux-desktop-default": DEFAULT, "linux-desktop-work": WORK } });
});

test("coreMap: failed or garbled hc output gives an empty map, not a throw", () => {
  assert.deepEqual(coreMap("", "not json"), { local: null, names: {} });
});

test("a file a window opened on another machine is that window's machine in every other window", () => {
  const core = coreIdFor(onMac, "linux-desktop-work");
  assert.equal(core, WORK);
  assert.equal(resolveOn(onWork, { on: "linux-desktop-work", core }), null, "linux-desktop's work window reads its own disk");
  assert.equal(resolveOn(onMac, { on: "linux-desktop-work", core }), "linux-desktop-work");
});

test("a file on the opening window's own computer is read from that computer elsewhere", () => {
  const core = coreIdFor(onMac, null);
  assert.equal(core, MAC);
  assert.equal(resolveOn(onWork, { on: null, core }), "mac");
});

test("a file on the opener's own computer, in a window without that machine, is nowhere rather than here", () => {
  const bare = coreMap(status(WORK), machines([]));
  assert.equal(resolveOn(bare, { on: null, core: MAC }), undefined);
  assert.equal(resolveOn(bare, { on: null }), null, "old tabs keep their meaning");
});

test("without a core id, or with one this window doesn't know, the opener's name stands", () => {
  assert.equal(resolveOn(onWork, { on: "linux-desktop-work" }), "linux-desktop-work");
  assert.equal(resolveOn(onWork, { on: "linux-desktop-default", core: DEFAULT }), "linux-desktop-default");
  assert.equal(machineFor(onWork, DEFAULT), undefined);
  assert.equal(coreIdFor(onWork, "nowhere"), null);
});
