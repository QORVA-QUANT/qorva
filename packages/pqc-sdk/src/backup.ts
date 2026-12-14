// Encrypted .qorva backup file, format v1 (docs/ARCHITECTURE.md section 6). Web Crypto only.
import { hexToBytes, type Address, type Hex } from "viem";
import type { JournalEntry } from "./journal.ts";
import { buildTree, equalBytes } from "./wots.ts";
import { seedFor } from "./messages.ts";

export const PBKDF2_ITERATIONS = 600_000;
export const MIN_PASSPHRASE_LENGTH = 12;

export interface BackupHeader {
  format: "qorva-backup";
  version: 1;
  chainId: number;
  vault: Address;
  epoch: number;
  merkleRoot: Hex;
  createdAt: string;
  kdf: { name: "PBKDF2"; hash: "SHA-256"; iterations: number; salt: string };
  cipher: { name: "AES-GCM"; iv: string };
}

export interface BackupFile extends BackupHeader {
  ciphertext: string;
}

export interface BackupSecret {
  secretSeed: Hex;
  journal: JournalEntry[];
}

export interface BackupMeta {
  chainId: number;
  vault: Address;
  epoch: number;
  merkleRoot: Hex;
}

export class BackupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BackupError";
  }
}

function subtle(): SubtleCrypto {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new BackupError("Web Crypto is not available in this environment");
  return s;
}

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Additional authenticated data: changing any of these header fields makes decryption fail. */
export function backupAad(meta: BackupMeta): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(
    `qorva-backup|v1|${meta.chainId}|${meta.vault.toLowerCase()}|${meta.epoch}|${meta.merkleRoot.toLowerCase()}`,
  );
}

async function deriveKey(passphrase: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const material = await subtle().importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, [
    "deriveKey",
  ]);
  return subtle().deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export interface EncryptOptions {
  /** Tests only; real backups always use PBKDF2_ITERATIONS. */
  iterations?: number;
  createdAt?: string;
}

export async function encryptBackup(
  secret: BackupSecret,
  meta: BackupMeta,
  passphrase: string,
  options: EncryptOptions = {},
): Promise<BackupFile> {
  if (passphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new BackupError(`Passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters`);
  }
  const iterations = options.iterations ?? PBKDF2_ITERATIONS;
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt, iterations);
  const plaintext = new TextEncoder().encode(JSON.stringify(secret));
  const ciphertext = new Uint8Array(
    await subtle().encrypt({ name: "AES-GCM", iv, additionalData: backupAad(meta) }, key, plaintext),
  );
  return {
    format: "qorva-backup",
    version: 1,
    chainId: meta.chainId,
    vault: meta.vault,
    epoch: meta.epoch,
    merkleRoot: meta.merkleRoot,
    createdAt: options.createdAt ?? new Date().toISOString(),
    kdf: { name: "PBKDF2", hash: "SHA-256", iterations, salt: toBase64(salt) },
    cipher: { name: "AES-GCM", iv: toBase64(iv) },
    ciphertext: toBase64(ciphertext),
  };
}

export function parseBackup(text: string): BackupFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new BackupError("This is not a .qorva file (not JSON)");
  }
  const f = data as Partial<BackupFile>;
  if (f.format !== "qorva-backup" || f.version !== 1) throw new BackupError("Unknown .qorva format or version");
  if (
    typeof f.chainId !== "number" ||
    typeof f.vault !== "string" ||
    typeof f.epoch !== "number" ||
    typeof f.merkleRoot !== "string" ||
    typeof f.ciphertext !== "string" ||
    f.kdf?.name !== "PBKDF2" ||
    f.cipher?.name !== "AES-GCM"
  ) {
    throw new BackupError("The .qorva file is incomplete");
  }
  return f as BackupFile;
}

/**
 * Decrypts a backup WITHOUT rebuilding its keys. The caller must still check that the secret rebuilds
 * `file.merkleRoot` (decryptBackup does; a page can do it with QorvaKeyring.prepare so it stays
 * responsive). A wrong passphrase or an edited header throws.
 */
export async function decryptBackupSecret(file: BackupFile, passphrase: string): Promise<BackupSecret> {
  const key = await deriveKey(passphrase, fromBase64(file.kdf.salt), file.kdf.iterations);
  let plaintext: ArrayBuffer;
  try {
    plaintext = await subtle().decrypt(
      { name: "AES-GCM", iv: fromBase64(file.cipher.iv), additionalData: backupAad(file) },
      key,
      fromBase64(file.ciphertext),
    );
  } catch {
    throw new BackupError("Wrong passphrase, or the file was changed");
  }
  return JSON.parse(new TextDecoder().decode(plaintext)) as BackupSecret;
}

/**
 * Decrypts a backup and checks that the secret really rebuilds the stored root for the stored
 * vault, chain and epoch. A wrong passphrase, an edited header or a wrong secret all throw.
 */
export async function decryptBackup(file: BackupFile, passphrase: string): Promise<BackupSecret> {
  const secret = await decryptBackupSecret(file, passphrase);
  const seed = hexToBytes(seedFor({ chainId: BigInt(file.chainId), vault: file.vault, epoch: BigInt(file.epoch) }));
  const root = buildTree(hexToBytes(secret.secretSeed), seed).root;
  if (!equalBytes(root, hexToBytes(file.merkleRoot))) {
    throw new BackupError("The key inside this file does not match its vault root");
  }
  return secret;
}

export function backupFileName(meta: BackupMeta): string {
  return `qorva-${meta.vault.slice(0, 10).toLowerCase()}-epoch${meta.epoch}.qorva`;
}
