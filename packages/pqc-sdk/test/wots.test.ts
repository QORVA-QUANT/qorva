import { test } from "node:test";
import assert from "node:assert/strict";
import { keccak256, stringToBytes, hexToBytes, bytesToHex } from "viem";
import {
  adrs,
  digits,
  buildTree,
  buildTreeAsync,
  signDigest,
  authPath,
  computeRoot,
  equalBytes,
  LEN,
} from "../src/wots.ts";

const secret = hexToBytes(keccak256(stringToBytes("sdk test secret")));
const seed = hexToBytes(keccak256(stringToBytes("sdk test seed")));

test("adrs layout matches the Solidity word (kind<<96 | a<<64 | b<<32 | c)", () => {
  const word = BigInt(bytesToHex(adrs(2, 7, 9, 11)));
  assert.equal(word, (2n << 96n) | (7n << 64n) | (9n << 32n) | 11n);
});

test("digits and checksum follow the spec vector", () => {
  const d = new Uint8Array(32);
  d[0] = 0x1f;
  const m = digits(d);
  assert.equal(m.length, LEN);
  assert.deepEqual(m.slice(0, 3), [1, 15, 0]);
  // checksum = 14 + 0 + 62 * 15 = 944 = 0x3B0
  assert.deepEqual(m.slice(64), [3, 11, 0]);
});

let treeMs = 0;
const t0 = performance.now();
const tree = buildTree(secret, seed);
treeMs = performance.now() - t0;

test(`full 256-leaf tree builds (took ${Math.round(treeMs)} ms)`, () => {
  assert.equal(tree.levels[0].length, 256);
  assert.equal(tree.levels[8].length, 1);
  assert.ok(treeMs < 20_000, "tree build should stay well under 20 s");
});

test("the step-by-step build gives the same tree and reports its progress", async () => {
  const seen: number[] = [];
  const t = await buildTreeAsync(secret, seed, (n) => seen.push(n), 64);
  assert.ok(equalBytes(t.root, tree.root));
  assert.deepEqual(seen, [64, 128, 192, 256]);
});

test("signatures verify for many leaves and digests", () => {
  for (const leaf of [0, 1, 77, 128, 239, 240, 252, 255]) {
    for (const text of ["a", "b", "pay 1 HYPE"]) {
      const digest = hexToBytes(keccak256(stringToBytes(`${text}-${leaf}`)));
      const sig = signDigest(secret, seed, leaf, digest);
      assert.ok(equalBytes(computeRoot(digest, seed, leaf, sig, authPath(tree, leaf)), tree.root));
    }
  }
});

test("extreme digests verify", () => {
  for (const fill of [0x00, 0xff]) {
    const digest = new Uint8Array(32).fill(fill);
    const sig = signDigest(secret, seed, 5, digest);
    assert.ok(equalBytes(computeRoot(digest, seed, 5, sig, authPath(tree, 5)), tree.root));
  }
});

test("any single bit flip breaks verification", () => {
  const digest = hexToBytes(keccak256(stringToBytes("flip")));
  const sig = signDigest(secret, seed, 9, digest);
  const path = authPath(tree, 9);
  for (let k = 0; k < 40; k++) {
    const w = (k * 13) % 67;
    const bad = sig.map((s) => new Uint8Array(s));
    bad[w][k % 32] ^= 1 << (k % 8);
    assert.ok(!equalBytes(computeRoot(digest, seed, 9, bad, path), tree.root));
  }
  const otherDigest = new Uint8Array(digest);
  otherDigest[31] ^= 1;
  assert.ok(!equalBytes(computeRoot(otherDigest, seed, 9, sig, path), tree.root));
  const badPath = path.map((p) => new Uint8Array(p));
  badPath[3][0] ^= 0x80;
  assert.ok(!equalBytes(computeRoot(digest, seed, 9, sig, badPath), tree.root));
  assert.ok(!equalBytes(computeRoot(digest, seed, 8, sig, path), tree.root), "wrong leaf index");
});

test("computeRoot rejects bad shapes", () => {
  const digest = new Uint8Array(32);
  assert.throws(() => computeRoot(digest, seed, 256, [], []));
  assert.throws(() => computeRoot(digest, seed, 0, [], authPath(tree, 0)));
});
