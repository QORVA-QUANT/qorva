// One epoch's WOTS+ keys for one vault, and journal-first signing.
import { bytesToHex, hexToBytes, type Address, type Hex } from "viem";
import { authPath, buildTree, buildTreeAsync, computeRoot, equalBytes, signDigest, type MerkleTree } from "./wots.ts";
import { messageDigest, payload, seedFor, Action, type ActionId, type VaultContext } from "./messages.ts";
import { pickLeaf, type JournalEntry, type JournalStore } from "./journal.ts";

/** Shape expected by the contracts (IQorvaVault.WotsProof). */
export interface WotsProof {
  leafIndex: number;
  signature: Hex[];
  authPath: Hex[];
}

export class QorvaKeyring {
  readonly ctx: VaultContext;
  readonly seed: Uint8Array;
  private readonly secret: Uint8Array;
  private tree: MerkleTree | null = null;

  constructor(secretSeed: Hex | Uint8Array, ctx: VaultContext) {
    this.secret = typeof secretSeed === "string" ? hexToBytes(secretSeed) : new Uint8Array(secretSeed);
    if (this.secret.length !== 32) throw new Error("secret seed must be 32 bytes");
    this.ctx = { ...ctx, vault: ctx.vault.toLowerCase() as Address };
    this.seed = hexToBytes(seedFor(this.ctx));
  }

  /** New random secret (32 bytes from crypto.getRandomValues). */
  static generate(ctx: VaultContext): QorvaKeyring {
    return new QorvaKeyring(globalThis.crypto.getRandomValues(new Uint8Array(32)), ctx);
  }

  secretSeedHex(): Hex {
    return bytesToHex(this.secret);
  }

  /** Builds the full tree once (about one second) and caches it. */
  getTree(): MerkleTree {
    if (!this.tree) this.tree = buildTree(this.secret, this.seed);
    return this.tree;
  }

  /** Builds the tree without freezing a page (see buildTreeAsync), then caches it like getTree. */
  async prepare(onProgress?: (leavesDone: number) => void): Promise<MerkleTree> {
    if (!this.tree) this.tree = await buildTreeAsync(this.secret, this.seed, onProgress);
    return this.tree;
  }

  get root(): Hex {
    return bytesToHex(this.getTree().root);
  }

  /**
   * Raw signature for a digest. Low level: it does NOT write the journal. Use `signAction`,
   * or `resendJournaled` for a digest that is already in the journal.
   */
  proofFor(leafIndex: number, digest: Hex): WotsProof {
    const d = hexToBytes(digest);
    const tree = this.getTree();
    const signature = signDigest(this.secret, this.seed, leafIndex, d);
    const path = authPath(tree, leafIndex);
    // Self-check before anything leaves this function.
    if (!equalBytes(computeRoot(d, this.seed, leafIndex, signature, path), tree.root)) {
      throw new Error("internal error: signature does not verify against this keyring's root");
    }
    return { leafIndex, signature: signature.map((s) => bytesToHex(s)), authPath: path.map((p) => bytesToHex(p)) };
  }
}

export interface SignRequest {
  action: ActionId;
  payloadHash: Hex;
  deadline: bigint;
  /** Current `usedLeaves` bitmap from the vault (0n before the vault exists). */
  usedLeaves: bigint;
}

export interface SignedAction {
  proof: WotsProof;
  digest: Hex;
  leafIndex: number;
  otherDeviceSuspected: boolean;
  entry: JournalEntry;
}

/**
 * Picks a leaf, writes it to the journal, and only then signs. If writing the journal fails,
 * no signature is produced.
 */
export async function signAction(
  keyring: QorvaKeyring,
  journal: JournalStore,
  req: SignRequest,
): Promise<SignedAction> {
  const { ctx } = keyring;
  const entries = await journal.list(ctx.vault, Number(ctx.epoch));
  const choice = pickLeaf(req.action, req.usedLeaves, entries);
  const digest = messageDigest(ctx, choice.leafIndex, req.action, req.payloadHash, req.deadline);
  const entry: JournalEntry = {
    vault: ctx.vault,
    epoch: Number(ctx.epoch),
    leafIndex: choice.leafIndex,
    action: req.action,
    digest,
    deadline: req.deadline.toString(),
    signedAt: new Date().toISOString(),
  };
  await journal.add(entry);
  const proof = keyring.proofFor(choice.leafIndex, digest);
  return { proof, digest, leafIndex: choice.leafIndex, otherDeviceSuspected: choice.otherDeviceSuspected, entry };
}

/**
 * Re-creates the signature for a digest that is already in the journal (for example to resend a
 * transaction that was dropped before its deadline). WOTS+ signing is deterministic, so this
 * reveals nothing new.
 */
export async function resendJournaled(keyring: QorvaKeyring, journal: JournalStore, digest: Hex): Promise<WotsProof> {
  const entries = await journal.list(keyring.ctx.vault, Number(keyring.ctx.epoch));
  const entry = entries.find((e) => e.digest.toLowerCase() === digest.toLowerCase());
  if (!entry) throw new Error("This digest is not in the journal; sign it as a new action instead");
  return keyring.proofFor(entry.leafIndex, entry.digest);
}

export interface RotationSignature {
  proof: WotsProof;
  newTreeProof: WotsProof;
  digest: Hex;
  newDigest: Hex;
}

/**
 * Rotation needs two signatures on the same message: one from the current tree (epoch e) and one
 * from the new tree (epoch e + 1). Both leaves are journaled first.
 */
export async function signRotation(
  current: QorvaKeyring,
  next: QorvaKeyring,
  journal: JournalStore,
  deadline: bigint,
  usedLeaves: bigint,
): Promise<RotationSignature> {
  if (next.ctx.epoch !== current.ctx.epoch + 1n || next.ctx.vault !== current.ctx.vault) {
    throw new Error("next keyring must be the same vault at epoch + 1");
  }
  if (next.ctx.chainId !== current.ctx.chainId) throw new Error("chain mismatch");
  const payloadHash = payload.rotateRoot(next.root);
  const old = await signAction(current, journal, { action: Action.RotateRoot, payloadHash, deadline, usedLeaves });
  const fresh = await signAction(next, journal, { action: Action.RotateRoot, payloadHash, deadline, usedLeaves: 0n });
  return { proof: old.proof, newTreeProof: fresh.proof, digest: old.digest, newDigest: fresh.digest };
}
