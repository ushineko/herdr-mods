// A chat's terminal address, written by one window, read in another (spec 031).
// The machine lists and core ids are the real ones (shortened), 2026-12-02.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addressHere } from "../lib/chat-entries.js";

const MAC = { core: "f579be47", machines: [{ name: "linux-desktop-default", id: "edf6c9aa" }, { name: "linux-desktop-work", id: "243d0c9f" }] };
const CACHYOS = { core: "edf6c9aa", machines: [{ name: "win-vm", id: "129d283a" }, { name: "mac-laptop", id: "f579be47" }, { name: "win-pc", id: "0d397283" }] };
// Read in linux-desktop's window, a chat in a Mac space (its space machine there: mac-laptop).
const inCachyos = (address, here = []) => addressHere(address, { here, spaceMachine: "mac-laptop", theirs: MAC.machines, ours: CACHYOS.machines, ownCore: CACHYOS.core });

test("AC2: a linux-desktop terminal named from the Mac is a bare id in linux-desktop's window", () => {
  assert.equal(inCachyos("linux-desktop-default/t48"), "t48");
});

test("AC2: a Mac terminal named bare by the Mac is mac-laptop/<id> in linux-desktop's window", () => {
  assert.equal(inCachyos("t5r"), "mac-laptop/t5r");
});

test("AC2: an address already one of this window's terminals is kept", () => {
  assert.equal(inCachyos("t5r", ["t5r"]), "t5r");
});

test("AC2: a machine this window doesn't know gives null", () => {
  // linux-desktop's default window has no machine for its own work core.
  assert.equal(inCachyos("linux-desktop-work/t7"), null);
  assert.equal(inCachyos("nowhere/t1"), null);
});

test("a chat in a space on this computer: its own window's names, mapped as written", () => {
  const mac = (address, here = []) => addressHere(address, { here, spaceMachine: null, theirs: null, ours: MAC.machines, ownCore: MAC.core });
  assert.equal(mac("linux-desktop-default/t48"), "linux-desktop-default/t48");
  assert.equal(mac("t5r"), "t5r");
});

test("a chat in a linux-desktop space read in the Mac window: linux-desktop's names become the Mac's", () => {
  const got = (address) => addressHere(address, { here: [], spaceMachine: "linux-desktop-default", theirs: CACHYOS.machines, ours: MAC.machines, ownCore: MAC.core });
  assert.equal(got("t48"), "linux-desktop-default/t48");
  assert.equal(got("mac-laptop/t5r"), "t5r");
});

test("nothing to go on gives null", () => {
  assert.equal(addressHere(null, { here: [], spaceMachine: null, theirs: null, ours: [], ownCore: null }), null);
  assert.equal(inCachyos("linux-desktop-default/t48".replace("t48", "")), null);
  assert.equal(addressHere("t48", { here: [], spaceMachine: "mac-laptop", theirs: null, ours: CACHYOS.machines, ownCore: CACHYOS.core }), "mac-laptop/t48");
  assert.equal(addressHere("x/t48", { here: [], spaceMachine: "mac-laptop", theirs: null, ours: CACHYOS.machines, ownCore: CACHYOS.core }), null);
});

// Read in linux-desktop's window, without knowing which window wrote the address: every
// machine this window knows is a possible writer (and none: this computer's own).
import { findAddress } from "../lib/chat-entries.js";
const WIN = { core: "129d283a", machines: [] };
const writers = [{ spaceMachine: "mac-laptop", theirs: MAC.machines }, { spaceMachine: "win-vm", theirs: WIN.machines }];

test("findAddress: the one interpretation that is an agent here", () => {
  const got = findAddress("linux-desktop-default/t48", { here: ["t48", "t2h"], agents: ["t48"], writers, ours: CACHYOS.machines, ownCore: CACHYOS.core });
  assert.equal(got, "t48");
});

test("findAddress: a bare id that is an agent on one machine only", () => {
  const got = findAddress("t5r", { here: ["mac-laptop/t5r", "win-vm/t5r"], agents: ["mac-laptop/t5r"], writers, ours: CACHYOS.machines, ownCore: CACHYOS.core });
  assert.equal(got, "mac-laptop/t5r");
});

test("findAddress: agents on two machines under that bare id: unresolved", () => {
  const got = findAddress("t5r", { here: ["mac-laptop/t5r", "win-vm/t5r"], agents: ["mac-laptop/t5r", "win-vm/t5r"], writers, ours: CACHYOS.machines, ownCore: CACHYOS.core });
  assert.equal(got, null);
});

test("findAddress: the address as written wins; nothing alive: null", () => {
  assert.equal(findAddress("t5r", { here: ["t5r"], agents: [], writers, ours: CACHYOS.machines, ownCore: CACHYOS.core }), "t5r");
  assert.equal(findAddress("linux-desktop-default/t48", { here: [], agents: [], writers, ours: CACHYOS.machines, ownCore: CACHYOS.core }), null);
});
