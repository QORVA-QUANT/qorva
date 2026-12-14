import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeFunctionData, keccak256, stringToBytes, type Address, type Hex } from "viem";
import { payload, SEED_TAG, MESSAGE_TAG } from "../src/messages.ts";
import { calldata, toAbiProof } from "../src/calldata.ts";
import { qorvaVaultAbi } from "../src/abi.ts";

test("tags are keccak256 of their names", () => {
  assert.equal(SEED_TAG, keccak256(stringToBytes("QORVA_WOTS_SEED_V1")));
  assert.equal(MESSAGE_TAG, keccak256(stringToBytes("QORVA_WOTS_MESSAGE_V1")));
});

test("unfreeze payload is keccak256 of empty bytes", () => {
  assert.equal(payload.unfreeze(), "0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470");
});

const fakeProof = {
  leafIndex: 7,
  signature: Array.from({ length: 67 }, (_, i) => `0x${i.toString(16).padStart(64, "0")}` as Hex),
  authPath: Array.from({ length: 8 }, (_, i) => `0x${(100 + i).toString(16).padStart(64, "0")}` as Hex),
};

test("calldata round-trips through the ABI", () => {
  const to = "0x0000000000000000000000000000000000000abc" as Address;
  const data = calldata.masterWithdrawHype(to, 5n, 99n, fakeProof);
  const decoded = decodeFunctionData({ abi: qorvaVaultAbi, data });
  assert.equal(decoded.functionName, "masterWithdrawHype");
  const args = decoded.args as unknown as [Address, bigint, bigint, { leafIndex: number; signature: Hex[]; authPath: Hex[] }];
  assert.equal(args[0].toLowerCase(), to);
  assert.equal(args[1], 5n);
  assert.equal(args[3].leafIndex, 7);
  assert.deepEqual([...args[3].signature], fakeProof.signature);
  assert.deepEqual([...args[3].authPath], fakeProof.authPath);
});

test("calldata size of one heavy-lane action is about 2.5 KB", () => {
  const bytes = (calldata.unfreeze(1n, fakeProof).length - 2) / 2;
  assert.ok(bytes > 2_400 && bytes < 2_700, `size ${bytes}`);
});

test("bad proof shapes are refused", () => {
  assert.throws(() => toAbiProof({ ...fakeProof, signature: fakeProof.signature.slice(1) }), /shape/);
  assert.throws(() => toAbiProof({ ...fakeProof, leafIndex: 256 }), /leaf/);
});
