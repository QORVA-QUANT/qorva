// Leaf journal: a leaf is burned the moment it signs, not when the transaction lands.
// Rules: docs/ARCHITECTURE.md section 5 and blueprint section 7.3.
import type { Address, Hex } from "viem";
import { Action, type ActionId } from "./messages.ts";

export interface JournalEntry {
  vault: Address;
  epoch: number;
  leafIndex: number;
  action: number;
  digest: Hex;
  /** bigint as a decimal string, so the entry is plain JSON. */
  deadline: string;
  signedAt: string;
}

/** Holds only public data (leaf numbers, digests). Never put secrets here. */
export interface JournalStore {
  list(vault: Address, epoch: number): Promise<JournalEntry[]>;
  add(entry: JournalEntry): Promise<void>;
}

const key = (vault: Address, epoch: number) => `${vault.toLowerCase()}:${epoch}`;

export class MemoryJournal implements JournalStore {
  private readonly entries = new Map<string, JournalEntry[]>();

  constructor(initial: JournalEntry[] = []) {
    for (const e of initial) this.push(e);
  }

  async list(vault: Address, epoch: number): Promise<JournalEntry[]> {
    return [...(this.entries.get(key(vault, epoch)) ?? [])];
  }

  async add(entry: JournalEntry): Promise<void> {
    this.push(entry);
  }

  all(): JournalEntry[] {
    return [...this.entries.values()].flat();
  }

  private push(entry: JournalEntry) {
    const k = key(entry.vault, entry.epoch);
    const list = this.entries.get(k) ?? [];
    list.push({ ...entry, vault: entry.vault.toLowerCase() as Address });
    this.entries.set(k, list);
  }
}

/** Browser store. Database "qorva", object store "journal". */
export class IndexedDbJournal implements JournalStore {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private db(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open("qorva", 1);
        req.onupgradeneeded = () => {
          const store = req.result.createObjectStore("journal", { autoIncrement: true });
          store.createIndex("byVaultEpoch", "vaultEpoch");
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return this.dbPromise;
  }

  async list(vault: Address, epoch: number): Promise<JournalEntry[]> {
    const db = await this.db();
    return new Promise((resolve, reject) => {
      const req = db
        .transaction("journal", "readonly")
        .objectStore("journal")
        .index("byVaultEpoch")
        .getAll(key(vault, epoch));
      req.onsuccess = () => resolve((req.result as Array<JournalEntry & { vaultEpoch: string }>).map(strip));
      req.onerror = () => reject(req.error);
    });
  }

  async add(entry: JournalEntry): Promise<void> {
    const db = await this.db();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("journal", "readwrite");
      tx.objectStore("journal").add({ ...entry, vault: entry.vault.toLowerCase(), vaultEpoch: key(entry.vault, entry.epoch) });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }
}

function strip(e: JournalEntry & { vaultEpoch?: string }): JournalEntry {
  const { vaultEpoch: _ignored, ...rest } = e;
  return rest;
}

// ------------------------------------------------------------------ leaf choice

export const LEAF_GROUPS = {
  regular: [0, 239],
  panic: [240, 252],
  reserve: [253, 255],
} as const;
type Group = keyof typeof LEAF_GROUPS;

/** Extra leaves skipped when another device seems to be signing. */
export const OTHER_DEVICE_MARGIN = 3;

export interface LeafChoice {
  leafIndex: number;
  /** True when the contract shows used leaves this journal does not know about. */
  otherDeviceSuspected: boolean;
}

export class NoLeafLeftError extends Error {
  constructor(action: number) {
    super(`No unused one-time key left for action ${action}. Rotate the Merkle root first.`);
    this.name = "NoLeafLeftError";
  }
}

function groupsFor(action: ActionId): Group[] {
  if (action === Action.PanicSweep) return ["panic", "regular"];
  if (action === Action.RotateRoot) return ["regular", "reserve"];
  return ["regular"];
}

/**
 * Picks the next leaf for `action`: one above the highest leaf that is used on-chain or written in
 * the journal, inside the action's group. Gaps below are never reused.
 * @param usedLeaves the vault's `usedLeaves` bitmap (current epoch)
 * @param journal journal entries for the same vault and epoch
 */
export function pickLeaf(action: ActionId, usedLeaves: bigint, journal: readonly JournalEntry[]): LeafChoice {
  const journaled = new Set(journal.map((e) => e.leafIndex));
  for (const g of groupsFor(action)) {
    const [lo, hi] = LEAF_GROUPS[g];
    let highest = lo - 1;
    let highestJournaled = lo - 1;
    for (let i = lo; i <= hi; i++) {
      const onChain = ((usedLeaves >> BigInt(i)) & 1n) === 1n;
      if (onChain || journaled.has(i)) highest = i;
      if (journaled.has(i)) highestJournaled = i;
    }
    let foreign = false;
    for (let i = highestJournaled + 1; i <= hi; i++) {
      if (((usedLeaves >> BigInt(i)) & 1n) === 1n && !journaled.has(i)) foreign = true;
    }
    const candidate = highest + 1 + (foreign ? OTHER_DEVICE_MARGIN : 0);
    if (candidate <= hi) return { leafIndex: candidate, otherDeviceSuspected: foreign };
  }
  throw new NoLeafLeftError(action);
}

/** Regular leaves still available (for the "low leaves" warning, blueprint 11.4). */
export function regularLeavesLeft(usedLeaves: bigint, journal: readonly JournalEntry[]): number {
  try {
    const { leafIndex } = pickLeaf(Action.WithdrawHype, usedLeaves, journal);
    return LEAF_GROUPS.regular[1] - leafIndex + 1;
  } catch {
    return 0;
  }
}
