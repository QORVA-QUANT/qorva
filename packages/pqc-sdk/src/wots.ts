// WOTS+ (w = 16, n = 32, keccak256) and the depth-8 Merkle tree.
// Bit-level spec: docs/ARCHITECTURE.md section 3. Must match contracts/src/WotsVerifier.sol exactly.
import { keccak_256 } from "@noble/hashes/sha3";

export const LEN = 67;
export const LEN1 = 64;
export const W_MAX = 15;
export const HEIGHT = 8;
export const LEAVES = 256;

const KIND_CHAIN = 0;
const KIND_LEAF = 1;
const KIND_NODE = 2;
const KIND_SECRET = 3;

/** adrs(kind, a, b, c) = (kind << 96) | (a << 64) | (b << 32) | c, as one big-endian 32-byte word. */
export function adrs(kind: number, a: number, b: number, c: number): Uint8Array {
  const out = new Uint8Array(32);
  const view = new DataView(out.buffer);
  view.setUint32(16, kind);
  view.setUint32(20, a);
  view.setUint32(24, b);
  view.setUint32(28, c);
  return out;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  let size = 0;
  for (const p of parts) size += p.length;
  const out = new Uint8Array(size);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

/** sk = keccak256(secretSeed || seed || adrs(3, leaf, chain, 0)). */
export function secretKey(secretSeed: Uint8Array, seed: Uint8Array, leaf: number, chainIndex: number): Uint8Array {
  return keccak_256(concat(secretSeed, seed, adrs(KIND_SECRET, leaf, chainIndex, 0)));
}

/** Applies F(seed, adrs(0, leaf, chain, s), x) for s = start .. start + steps - 1. */
export function chain(
  seed: Uint8Array,
  leaf: number,
  chainIndex: number,
  x: Uint8Array,
  start: number,
  steps: number,
): Uint8Array {
  const buf = new Uint8Array(96);
  buf.set(seed, 0);
  const view = new DataView(buf.buffer);
  view.setUint32(48, KIND_CHAIN);
  view.setUint32(52, leaf);
  view.setUint32(56, chainIndex);
  let cur = x;
  for (let s = start; s < start + steps; s++) {
    view.setUint32(60, s);
    buf.set(cur, 64);
    cur = keccak_256(buf);
  }
  return cur;
}

/** 64 digits of the digest (most significant first) followed by 3 checksum digits. */
export function digits(digest: Uint8Array): number[] {
  if (digest.length !== 32) throw new Error("digest must be 32 bytes");
  const m: number[] = [];
  for (let i = 0; i < 32; i++) {
    m.push(digest[i] >> 4, digest[i] & 0x0f);
  }
  let checksum = 0;
  for (let i = 0; i < LEN1; i++) checksum += W_MAX - m[i];
  m.push((checksum >> 8) & 0x0f, (checksum >> 4) & 0x0f, checksum & 0x0f);
  return m;
}

export function leafHashFromPk(seed: Uint8Array, leaf: number, pk: Uint8Array[]): Uint8Array {
  return keccak_256(concat(seed, adrs(KIND_LEAF, leaf, 0, 0), ...pk));
}

export function leafHash(secretSeed: Uint8Array, seed: Uint8Array, leaf: number): Uint8Array {
  const pk: Uint8Array[] = [];
  for (let i = 0; i < LEN; i++) {
    pk.push(chain(seed, leaf, i, secretKey(secretSeed, seed, leaf, i), 0, W_MAX));
  }
  return leafHashFromPk(seed, leaf, pk);
}

export function hashNode(
  seed: Uint8Array,
  level: number,
  index: number,
  left: Uint8Array,
  right: Uint8Array,
): Uint8Array {
  return keccak_256(concat(seed, adrs(KIND_NODE, level, index, 0), left, right));
}

export interface MerkleTree {
  /** levels[0] = 256 leaf hashes, levels[8] = [root]. */
  levels: Uint8Array[][];
  root: Uint8Array;
}

export function buildTreeFromLeaves(seed: Uint8Array, leaves: Uint8Array[]): MerkleTree {
  if (leaves.length !== LEAVES) throw new Error("need 256 leaves");
  const levels: Uint8Array[][] = [leaves];
  for (let h = 1; h <= HEIGHT; h++) {
    const below = levels[h - 1];
    const up: Uint8Array[] = [];
    for (let j = 0; j < below.length / 2; j++) {
      up.push(hashNode(seed, h, j, below[2 * j], below[2 * j + 1]));
    }
    levels.push(up);
  }
  return { levels, root: levels[HEIGHT][0] };
}

/** Builds all 256 one-time keys (about 275,000 keccak256 calls, roughly one second). */
export function buildTree(secretSeed: Uint8Array, seed: Uint8Array): MerkleTree {
  const leaves: Uint8Array[] = [];
  for (let leaf = 0; leaf < LEAVES; leaf++) leaves.push(leafHash(secretSeed, seed, leaf));
  return buildTreeFromLeaves(seed, leaves);
}

/** Gives the event loop a turn. A message channel, unlike a timer, is not slowed down in a hidden tab. */
const yieldNow = () =>
  new Promise<void>((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(0);
  });

/**
 * Same tree as buildTree, built a few leaves at a time so a page stays responsive (a slow phone can take
 * tens of seconds). `onProgress` gets the number of leaves done so far.
 */
export async function buildTreeAsync(
  secretSeed: Uint8Array,
  seed: Uint8Array,
  onProgress?: (leavesDone: number) => void,
  every = 4,
): Promise<MerkleTree> {
  const leaves: Uint8Array[] = [];
  for (let leaf = 0; leaf < LEAVES; leaf++) {
    leaves.push(leafHash(secretSeed, seed, leaf));
    if ((leaf + 1) % every === 0) {
      onProgress?.(leaf + 1);
      await yieldNow();
    }
  }
  return buildTreeFromLeaves(seed, leaves);
}

export function authPath(tree: MerkleTree, leaf: number): Uint8Array[] {
  const path: Uint8Array[] = [];
  for (let h = 1; h <= HEIGHT; h++) {
    path.push(tree.levels[h - 1][(leaf >> (h - 1)) ^ 1]);
  }
  return path;
}

export function signDigest(secretSeed: Uint8Array, seed: Uint8Array, leaf: number, digest: Uint8Array): Uint8Array[] {
  const m = digits(digest);
  const sig: Uint8Array[] = [];
  for (let i = 0; i < LEN; i++) {
    sig.push(chain(seed, leaf, i, secretKey(secretSeed, seed, leaf, i), 0, m[i]));
  }
  return sig;
}

/** Mirror of WotsVerifier.computeRoot: the root implied by a signature. */
export function computeRoot(
  digest: Uint8Array,
  seed: Uint8Array,
  leaf: number,
  signature: Uint8Array[],
  path: Uint8Array[],
): Uint8Array {
  if (leaf < 0 || leaf >= LEAVES) throw new Error("leaf out of range");
  if (signature.length !== LEN || path.length !== HEIGHT) throw new Error("bad proof shape");
  const m = digits(digest);
  const pk: Uint8Array[] = [];
  for (let i = 0; i < LEN; i++) pk.push(chain(seed, leaf, i, signature[i], m[i], W_MAX - m[i]));
  let node = leafHashFromPk(seed, leaf, pk);
  let index = leaf;
  for (let h = 1; h <= HEIGHT; h++) {
    const sibling = path[h - 1];
    const isRight = (index & 1) === 1;
    index >>= 1;
    node = isRight ? hashNode(seed, h, index, sibling, node) : hashNode(seed, h, index, node, sibling);
  }
  return node;
}

export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
