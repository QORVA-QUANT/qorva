import { test } from "node:test";
import assert from "node:assert/strict";
import type { Address } from "viem";
import { encryptBackup, decryptBackup, parseBackup, BackupError, PBKDF2_ITERATIONS } from "../src/backup.ts";
import { QorvaKeyring } from "../src/keyring.ts";

const vault = "0x00000000000000000000000000000000000b0b0b" as Address;
const keyring = new QorvaKeyring(`0x${"42".repeat(32)}`, { chainId: 99901n, vault, epoch: 0n });
const meta = { chainId: 99901, vault, epoch: 0, merkleRoot: keyring.root };
const secret = {
  secretSeed: keyring.secretSeedHex(),
  journal: [{ vault, epoch: 0, leafIndex: 0, action: 9, digest: "0x01" as const, deadline: "1", signedAt: "x" }],
};
const pass = "correct horse battery staple";
const fast = { iterations: 1_000 };

test("round trip restores the secret and the journal", async () => {
  const file = await encryptBackup(secret, meta, pass, fast);
  const back = await decryptBackup(parseBackup(JSON.stringify(file)), pass);
  assert.deepEqual(back, secret);
  assert.equal(file.format, "qorva-backup");
  assert.ok(!JSON.stringify(file).includes(secret.secretSeed.slice(2)), "secret never appears in clear");
});

test("wrong passphrase fails", async () => {
  const file = await encryptBackup(secret, meta, pass, fast);
  await assert.rejects(decryptBackup(file, "another long passphrase"), BackupError);
});

test("editing the header (vault, epoch, root) fails", async () => {
  const file = await encryptBackup(secret, meta, pass, fast);
  await assert.rejects(decryptBackup({ ...file, vault: "0x00000000000000000000000000000000000c0c0c" }, pass), /changed/);
  await assert.rejects(decryptBackup({ ...file, epoch: 1 }, pass), /changed/);
  await assert.rejects(decryptBackup({ ...file, merkleRoot: `0x${"00".repeat(32)}` }, pass), /changed/);
});

test("editing the ciphertext fails", async () => {
  const file = await encryptBackup(secret, meta, pass, fast);
  const c = file.ciphertext;
  const flipped = (c[5] === "A" ? "B" : "A") + "";
  await assert.rejects(decryptBackup({ ...file, ciphertext: c.slice(0, 5) + flipped + c.slice(6) }, pass), BackupError);
});

test("a file whose secret does not rebuild its root is refused", async () => {
  const wrongMeta = { ...meta, merkleRoot: `0x${"99".repeat(32)}` as const };
  const file = await encryptBackup(secret, wrongMeta, pass, fast);
  await assert.rejects(decryptBackup(file, pass), /does not match/);
});

test("short passphrases are refused", async () => {
  await assert.rejects(encryptBackup(secret, meta, "short", fast), /at least 12/);
});

test("parseBackup rejects junk", () => {
  assert.throws(() => parseBackup("not json"), /not a .qorva/);
  assert.throws(() => parseBackup(JSON.stringify({ format: "x" })), /Unknown/);
  assert.throws(() => parseBackup(JSON.stringify({ format: "qorva-backup", version: 1 })), /incomplete/);
});

test(`default KDF (${PBKDF2_ITERATIONS} PBKDF2 iterations) round trip`, async () => {
  const t0 = performance.now();
  const file = await encryptBackup(secret, meta, pass);
  assert.equal(file.kdf.iterations, PBKDF2_ITERATIONS);
  assert.deepEqual(await decryptBackup(file, pass), secret);
  console.log(`  default KDF encrypt+decrypt: ${Math.round(performance.now() - t0)} ms`);
});
