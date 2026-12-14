import { test } from "node:test";
import assert from "node:assert/strict";
import type { Address } from "viem";
import {
  pickLeaf,
  regularLeavesLeft,
  MemoryJournal,
  NoLeafLeftError,
  OTHER_DEVICE_MARGIN,
  type JournalEntry,
  type JournalStore,
} from "../src/journal.ts";
import { Action, payload } from "../src/messages.ts";
import { QorvaKeyring, signAction, resendJournaled, signRotation } from "../src/keyring.ts";

const vault = "0x00000000000000000000000000000000000a11ce" as Address;
const bits = (...leaves: number[]) => leaves.reduce((acc, i) => acc | (1n << BigInt(i)), 0n);
const range = (lo: number, hi: number) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
const entry = (leafIndex: number, epoch = 0): JournalEntry => ({
  vault,
  epoch,
  leafIndex,
  action: 1,
  digest: "0x00",
  deadline: "0",
  signedAt: "",
});

test("fresh vault: regular actions start at leaf 0", () => {
  assert.deepEqual(pickLeaf(Action.WithdrawHype, 0n, []), { leafIndex: 0, otherDeviceSuspected: false });
});

test("activation leaf used on-chain and in journal: next is 1", () => {
  assert.equal(pickLeaf(Action.WithdrawHype, bits(0), [entry(0)]).leafIndex, 1);
});

test("a journaled leaf whose transaction never landed is never reused", () => {
  // Leaf 1 signed, transaction failed: chain shows only leaf 0.
  assert.equal(pickLeaf(Action.UpdateHotWallet, bits(0), [entry(0), entry(1)]).leafIndex, 2);
});

test("gaps below the highest used leaf are skipped", () => {
  assert.equal(pickLeaf(Action.WithdrawHype, bits(0, 5), [entry(0), entry(5)]).leafIndex, 6);
});

test("leaves used on-chain but missing from this journal suggest another device", () => {
  const c = pickLeaf(Action.WithdrawHype, bits(0, 1, 2, 3, 4, 5, 6, 7), [entry(0), entry(1), entry(2)]);
  assert.equal(c.otherDeviceSuspected, true);
  assert.equal(c.leafIndex, 8 + OTHER_DEVICE_MARGIN);
});

test("panic uses the panic group, then falls back to regular leaves", () => {
  assert.equal(pickLeaf(Action.PanicSweep, bits(0), [entry(0)]).leafIndex, 240);
  const panicFull = bits(0, ...range(240, 252));
  assert.equal(pickLeaf(Action.PanicSweep, panicFull, [entry(0), ...range(240, 252).map((i) => entry(i))]).leafIndex, 1);
});

test("rotation uses regular leaves first, then the reserve, then fails", () => {
  const regularFull = range(0, 239);
  const j = regularFull.map((i) => entry(i));
  assert.equal(pickLeaf(Action.RotateRoot, bits(...regularFull), j).leafIndex, 253);
  assert.throws(() => pickLeaf(Action.WithdrawHype, bits(...regularFull), j), NoLeafLeftError);
  const all = range(0, 255);
  assert.throws(() => pickLeaf(Action.RotateRoot, bits(...all), all.map((i) => entry(i))), NoLeafLeftError);
});

test("regular leaves left counter", () => {
  assert.equal(regularLeavesLeft(0n, []), 240);
  assert.equal(regularLeavesLeft(bits(0), [entry(0)]), 239);
  assert.equal(regularLeavesLeft(bits(...range(0, 239)), []), 0);
});

test("memory journal keys by vault (case-insensitive) and epoch", async () => {
  const j = new MemoryJournal();
  await j.add(entry(3));
  assert.equal((await j.list(vault.toUpperCase().replace("0X", "0x") as Address, 0)).length, 1);
  assert.equal((await j.list(vault, 1)).length, 0);
});

// ------------------------------------------------------------------ journal-first signing

const ctx = { chainId: 31337n, vault, epoch: 0n };
const keyring = new QorvaKeyring(`0x${"11".repeat(32)}`, ctx);

test("signAction writes the journal before returning, and never repeats a leaf", async () => {
  const j = new MemoryJournal();
  const ph = payload.withdrawHype(vault, 1n);
  // usedLeaves stays 0n: as if none of these transactions ever landed.
  const a = await signAction(keyring, j, { action: Action.WithdrawHype, payloadHash: ph, deadline: 100n, usedLeaves: 0n });
  const b = await signAction(keyring, j, { action: Action.WithdrawHype, payloadHash: ph, deadline: 101n, usedLeaves: 0n });
  const c = await signAction(keyring, j, { action: Action.PanicSweep, payloadHash: payload.panicSweep([]), deadline: 1n, usedLeaves: 0n });
  assert.deepEqual([a.leafIndex, b.leafIndex, c.leafIndex], [0, 1, 240]);
  assert.deepEqual((await j.list(vault, 0)).map((e) => e.leafIndex), [0, 1, 240]);
  assert.equal(a.proof.signature.length, 67);
  assert.equal(a.proof.authPath.length, 8);
});

test("if the journal cannot be written, no signature is produced", async () => {
  let signed = false;
  const original = keyring.proofFor.bind(keyring);
  keyring.proofFor = (leaf, digest) => {
    signed = true;
    return original(leaf, digest);
  };
  const broken: JournalStore = {
    list: async () => [],
    add: async () => {
      throw new Error("disk full");
    },
  };
  await assert.rejects(
    signAction(keyring, broken, { action: Action.Unfreeze, payloadHash: payload.unfreeze(), deadline: 1n, usedLeaves: 0n }),
    /disk full/,
  );
  assert.equal(signed, false);
  keyring.proofFor = original;
});

test("resending a journaled digest gives the identical signature; unknown digests are refused", async () => {
  const j = new MemoryJournal();
  const s = await signAction(keyring, j, { action: Action.Unfreeze, payloadHash: payload.unfreeze(), deadline: 5n, usedLeaves: 0n });
  const again = await resendJournaled(keyring, j, s.digest);
  assert.deepEqual(again, s.proof);
  await assert.rejects(resendJournaled(keyring, j, `0x${"ab".repeat(32)}`), /not in the journal/);
});

test("rotation signs with the old tree and leaf 0 of the new tree, both journaled", async () => {
  const j = new MemoryJournal([entry(0)]);
  const next = new QorvaKeyring(`0x${"22".repeat(32)}`, { ...ctx, epoch: 1n });
  const r = await signRotation(keyring, next, j, 999n, bits(0));
  assert.equal(r.proof.leafIndex, 1);
  assert.equal(r.newTreeProof.leafIndex, 0);
  assert.equal((await j.list(vault, 1)).length, 1);
  await assert.rejects(signRotation(keyring, keyring, j, 1n, 0n), /epoch \+ 1/);
});
