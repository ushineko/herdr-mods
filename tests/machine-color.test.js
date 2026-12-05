import { test } from "node:test";
import assert from "node:assert/strict";
import { machineColor, MACHINE_COLORS } from "../lib/machine-color.js";

const ours = ["linux-desktop-default", "linux-desktop-work", "mac-laptop", "win-vm"];

test("machineColor: this computer has none; a machine has one from the palette", () => {
  assert.equal(machineColor(null, ours), null);
  assert.equal(machineColor("", ours), null);
  assert.ok(MACHINE_COLORS.includes(machineColor("mac-laptop", ours)));
});

test("machineColor: a window's machines never share a colour while there are colours left", () => {
  const colors = ours.map((n) => machineColor(n, ours));
  assert.equal(new Set(colors).size, ours.length);
});

test("machineColor: stable, and the same whatever order the machines are listed in", () => {
  assert.equal(machineColor("linux-desktop-work", ours), machineColor("linux-desktop-work", [...ours].reverse()));
  assert.equal(machineColor("linux-desktop-work", ours), machineColor("linux-desktop-work", ours));
});
