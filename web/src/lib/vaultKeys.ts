// The vault's key work in the browser: making a vault (keys, backup file, activation, createVault) and
// the eight master actions (open the backup file, sign with the next one-time key, send, save the
// updated file). The crypto is @qorva/pqc-sdk; this file adds the order of steps, the checks made
// before a key is spent, and the transactions. Secrets stay in memory on this device; nothing here
// sends a key, a passphrase or a backup file anywhere.
//
// A signed key is spent even if its transaction never lands (docs/ARCHITECTURE.md D2), so every action
// is checked against the chain BEFORE signing, and a signed action keeps its calldata so a failed send
// can be retried with the same signature instead of a new key.

import { elysium } from "@qorva/config";
import {
  Action,
  BackupError,
  backupFileName,
  calldata,
  decryptBackupSecret,
  MIN_PASSPHRASE_LENGTH,
  encryptBackup,
  parseBackup,
  payload,
  pickLeaf,
  predictVaultAddress,
  QorvaKeyring,
  qorvaFactoryAbi,
  qorvaVaultAbi,
  signAction,
  signRotation,
  type ActionId,
  type BackupFile,
  type JournalEntry,
  type JournalStore,
  type WotsProof,
} from "@qorva/pqc-sdk";
import {
  bytesToHex,
  getAddress,
  isAddress,
  maxUint256,
  parseEventLogs,
  zeroAddress,
  type Address,
  type Hash,
  type Hex,
} from "viem";
import { publicClient } from "./rpc";
import { roomy, wallet } from "./trade";
import { readVault, vaultTokens } from "./vault";

export const CHAIN_ID = BigInt(elysium.id);
/** How long a master action's signature stays valid. */
export const SIGN_WINDOW = 30 * 60;
/** How long the activation signed with the backup file stays valid: enough to finish the steps. */
export const ACTIVATION_WINDOW = 24 * 3600;
export const MAX_CAP = (1n << 128n) - 1n;

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const now = () => BigInt(Math.floor(Date.now() / 1000));

// ---------------------------------------------------------------- making a vault

export interface VaultPlan {
  factory: Address;
  implementation: Address;
  creator: Address;
  userSalt: Hex;
  /** where the vault will be; the keys are made for this address */
  vault: Address;
  fee: bigint;
}

/** Picks a fresh salt and fixes the vault's address before it exists (checked against the factory). */
export async function planVault(factory: Address, creator: Address): Promise<VaultPlan> {
  const userSalt = bytesToHex(globalThis.crypto.getRandomValues(new Uint8Array(32)));
  const [implementation, fee] = await Promise.all([
    publicClient.readContract({ address: factory, abi: qorvaFactoryAbi, functionName: "IMPLEMENTATION" }),
    publicClient.readContract({ address: factory, abi: qorvaFactoryAbi, functionName: "creationFee" }),
  ]);
  const vault = predictVaultAddress(factory, implementation, creator, userSalt);
  const onChain = await publicClient.readContract({
    address: factory,
    abi: qorvaFactoryAbi,
    functionName: "predictVault",
    args: [creator, userSalt],
  });
  if (!same(onChain, vault)) throw new Error("The vault address could not be confirmed. Try again.");
  return { factory, implementation, creator, userSalt, vault: getAddress(vault), fee };
}

/**
 * 256 one-time keys for this vault and key set: a few seconds on a laptop, longer on a phone. Built a few
 * at a time so the page stays responsive; `onProgress` gets the number made so far.
 */
export async function makeKeys(vault: Address, epoch = 0n, onProgress?: (made: number) => void): Promise<QorvaKeyring> {
  const keyring = QorvaKeyring.generate({ chainId: CHAIN_ID, vault, epoch });
  await keyring.prepare(onProgress);
  return keyring;
}

export interface VaultSetup {
  /** zeroAddress = no hot wallet (cold mode) */
  hot: Address;
  backup: Address;
  capPerTx: bigint;
  capPerDay: bigint;
  deposit: bigint;
}

/** The vault refuses these at creation (QorvaVault.initialize); caught here first, in plain words. */
export function setupProblem(s: VaultSetup, vault: Address): string | null {
  if (!isAddress(s.hot)) return "The hot wallet address is not valid.";
  if (!isAddress(s.backup) || same(s.backup, zeroAddress)) return "Enter a backup address.";
  if (same(s.backup, vault) || same(s.hot, vault)) return "The vault cannot point at itself.";
  if (same(s.backup, s.hot))
    return "The backup address must not be the hot wallet: a panic sweep would go to the key it guards against.";
  if (s.capPerTx > s.capPerDay) return "Per payment cannot be more than per day.";
  if (s.capPerDay > MAX_CAP) return "That Fuel Tank limit is too large.";
  return null;
}

export interface Activation {
  proof: WotsProof;
  deadline: bigint;
  /** the setup this activation signs; any change needs a new one */
  payloadHash: Hex;
  entry: JournalEntry;
}

export const activationPayload = (s: VaultSetup) => payload.activate(s.hot, s.backup, s.capPerTx, s.capPerDay);

/**
 * Signs the vault's setup with its first free key (written to the journal first). Done when the backup
 * file is made, so the file already knows that key is spent.
 */
export async function signActivation(keyring: QorvaKeyring, journal: JournalStore, s: VaultSetup): Promise<Activation> {
  const deadline = now() + BigInt(ACTIVATION_WINDOW);
  const payloadHash = activationPayload(s);
  const signed = await signAction(keyring, journal, { action: Action.Activate, payloadHash, deadline, usedLeaves: 0n });
  return { proof: signed.proof, deadline, payloadHash, entry: signed.entry };
}

/** Sends createVault: the fee plus the first deposit, in one transaction from the wallet that planned it. */
export async function sendCreateVault(o: {
  account: Address;
  plan: VaultPlan;
  keyring: QorvaKeyring;
  setup: VaultSetup;
  activation: Activation;
}): Promise<Hash> {
  const { account, plan, keyring, setup, activation } = o;
  if (!same(account, plan.creator))
    throw new Error(
      `Switch back to ${short(plan.creator)}: these keys were made for a vault only that wallet can create.`,
    );
  if (activation.payloadHash !== activationPayload(setup))
    throw new Error("The setup changed after the backup file was made.");
  if (activation.deadline < now() + 300n) throw new Error("The signed setup has expired. Make the backup file again.");
  const fee = await publicClient.readContract({
    address: plan.factory,
    abi: qorvaFactoryAbi,
    functionName: "creationFee",
  });
  const config = {
    merkleRoot: keyring.root,
    hotWallet: setup.hot,
    backupAddress: setup.backup,
    fuelCapPerTx: setup.capPerTx,
    fuelCapPerDay: setup.capPerDay,
    deadline: activation.deadline,
  };
  const data = calldata.createVault(config, plan.userSalt, activation.proof);
  const tx = { account, to: plan.factory, data, value: fee + setup.deposit } as const;
  // run first, so a refusal is read before the wallet is asked to sign
  await publicClient.call(tx);
  const gas = await publicClient.estimateGas(tx);
  return wallet(account).sendTransaction({ ...tx, gas: roomy(gas), chain: elysium });
}

// ---------------------------------------------------------------- the backup file

export interface SavedFile {
  file: BackupFile;
  text: string;
  name: string;
}

/** Locks the keys (and the journal of spent keys) into a .qorva file with the passphrase. */
export async function lockFile(
  keyring: QorvaKeyring,
  passphrase: string,
  journal: JournalEntry[],
  iterations?: number,
): Promise<SavedFile> {
  const meta = {
    chainId: elysium.id,
    vault: getAddress(keyring.ctx.vault),
    epoch: Number(keyring.ctx.epoch),
    merkleRoot: keyring.root,
  };
  const mine = journal.filter((e) => same(e.vault, meta.vault) && e.epoch === meta.epoch);
  const file = await encryptBackup({ secretSeed: keyring.secretSeedHex(), journal: mine }, meta, passphrase, {
    iterations,
  });
  return { file, text: JSON.stringify(file, null, 2), name: backupFileName(meta) };
}

export interface OpenedFile {
  file: BackupFile;
  keyring: QorvaKeyring;
  journal: JournalEntry[];
}

/**
 * Opens a .qorva file with its passphrase and checks it belongs where it is expected: this network, this
 * vault, the key set the vault uses now. Wrong passphrase, edited file or the wrong file all throw a
 * BackupError with a plain message.
 */
export async function openFile(
  text: string,
  passphrase: string,
  expect?: { vault: Address; epoch?: number; root?: Hex },
  onProgress?: (made: number) => void,
): Promise<OpenedFile> {
  const file = parseBackup(text);
  if (file.chainId !== elysium.id) throw new BackupError("This file is for another network.");
  if (expect && !same(file.vault, expect.vault))
    throw new BackupError(`This file opens vault ${short(file.vault)}, not ${short(expect.vault)}.`);
  if (expect?.epoch != null && file.epoch !== expect.epoch)
    throw new BackupError(
      file.epoch < expect.epoch
        ? "This file holds an older key set that the vault no longer accepts. Open the file from your last key rotation."
        : "This file is for a newer key set than the vault uses.",
    );
  if (expect?.root && !same(file.merkleRoot, expect.root))
    throw new BackupError("The keys in this file do not match the vault.");
  const secret = await decryptBackupSecret(file, passphrase);
  const keyring = new QorvaKeyring(secret.secretSeed, {
    chainId: CHAIN_ID,
    vault: getAddress(file.vault),
    epoch: BigInt(file.epoch),
  });
  // the keys inside must rebuild the root the file claims (and the vault holds)
  await keyring.prepare(onProgress);
  if (!same(keyring.root, file.merkleRoot)) throw new BackupError("The key inside this file does not match its vault.");
  return { file, keyring, journal: Array.isArray(secret.journal) ? secret.journal : [] };
}

/** Adds the file's spent keys to this device's journal (skipping ones it already has). */
export async function mergeJournal(store: JournalStore, entries: JournalEntry[], vault: Address, epoch: number) {
  const have = new Set((await store.list(vault, epoch)).map((e) => e.digest.toLowerCase()));
  for (const e of entries) {
    if (!same(e.vault, vault) || e.epoch !== epoch || have.has(e.digest.toLowerCase())) continue;
    await store.add(e);
    have.add(e.digest.toLowerCase());
  }
}

/** Passphrase strength, 0–4, for the meter. Length matters most; the minimum is 12 characters. */
export function passphraseScore(p: string): number {
  if (p.length < MIN_PASSPHRASE_LENGTH) return p.length ? 1 : 0;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(p)).length;
  if (p.length >= 20 || (p.length >= 16 && kinds >= 3)) return 4;
  if (p.length >= 16 || kinds >= 3) return 3;
  return 2;
}

// ---------------------------------------------------------------- master actions

export type Master =
  | { kind: "withdrawHype"; to: Address; amount: bigint }
  | { kind: "withdrawToken"; token: Address; to: Address; amount: bigint }
  | { kind: "fuel"; capPerTx: bigint; capPerDay: bigint }
  | { kind: "hot"; hot: Address }
  | { kind: "backup"; backup: Address }
  | { kind: "unfreeze" }
  | { kind: "panic"; tokens: Address[] }
  | { kind: "rotate"; next: QorvaKeyring };

export type MasterKind = Master["kind"];

export const ACTION_OF: Record<MasterKind, ActionId> = {
  withdrawHype: Action.WithdrawHype,
  withdrawToken: Action.WithdrawERC20,
  fuel: Action.UpdateFuelPolicy,
  hot: Action.UpdateHotWallet,
  backup: Action.UpdateBackup,
  unfreeze: Action.Unfreeze,
  panic: Action.PanicSweep,
  rotate: Action.RotateRoot,
};

/** What the vault holds and is set to, as read just before signing. */
export interface VaultNow {
  address: Address;
  root: Hex;
  epoch: number;
  usedLeaves: bigint;
  hotWallet: Address;
  backupAddress: Address;
  frozen: boolean;
  capPerTx: bigint;
  capPerDay: bigint;
  hype: bigint;
  /** listed tokens the vault holds, by address (lower case) */
  tokens: Map<string, bigint>;
}

/** Reads the vault fresh from the chain, right before an action is checked and signed. */
export async function readVaultNow(address: Address): Promise<VaultNow> {
  const [v, held] = await Promise.all([readVault(address), vaultTokens(address)]);
  return {
    address: getAddress(address),
    root: v.root,
    epoch: v.epoch,
    usedLeaves: v.usedLeaves,
    hotWallet: v.hotWallet,
    backupAddress: v.backupAddress,
    frozen: v.frozen,
    capPerTx: v.capPerTx,
    capPerDay: v.capPerDay,
    hype: v.hype,
    tokens: new Map(held.map((h) => [h.token.address.toLowerCase(), h.amount])),
  };
}

/**
 * Anything the vault would refuse or that would waste a key, in plain words; null when the action is
 * fine. Runs before signing, because a refused action still spends its key.
 */
export function masterProblem(m: Master, v: VaultNow): string | null {
  const zero = (a: string) => same(a, zeroAddress);
  switch (m.kind) {
    case "withdrawHype":
      if (!isAddress(m.to) || zero(m.to)) return "Enter the address to send to.";
      if (m.amount === 0n) return "Enter an amount.";
      if (m.amount === maxUint256 ? v.hype === 0n : m.amount > v.hype) return "The vault does not hold that much HYPE.";
      return null;
    case "withdrawToken": {
      const held = v.tokens.get(m.token.toLowerCase()) ?? 0n;
      if (!isAddress(m.to) || zero(m.to)) return "Enter the address to send to.";
      if (m.amount === 0n) return "Enter an amount.";
      if (m.amount === maxUint256 ? held === 0n : m.amount > held)
        return "The vault does not hold that much of this token.";
      return null;
    }
    case "fuel":
      if (m.capPerTx > m.capPerDay) return "Per payment cannot be more than per day.";
      if (m.capPerTx === v.capPerTx && m.capPerDay === v.capPerDay) return "These are already the limits.";
      if (m.capPerDay > MAX_CAP) return "That limit is too large.";
      return null;
    case "hot":
      if (!isAddress(m.hot)) return "The address is not valid.";
      if (same(m.hot, v.address)) return "The vault cannot be its own hot wallet.";
      if (same(m.hot, v.backupAddress)) return "The hot wallet must not be the backup address.";
      if (same(m.hot, v.hotWallet)) return "That is already the hot wallet.";
      return null;
    case "backup":
      if (!isAddress(m.backup) || zero(m.backup)) return "Enter a backup address.";
      if (same(m.backup, v.address)) return "The vault cannot be its own backup.";
      if (same(m.backup, v.hotWallet)) return "The backup address must not be the hot wallet.";
      if (same(m.backup, v.backupAddress)) return "That is already the backup address.";
      return null;
    case "unfreeze":
      return v.frozen ? null : "The vault is not frozen.";
    case "panic":
      return null;
    case "rotate":
      if (m.next.ctx.epoch !== BigInt(v.epoch) + 1n || !same(m.next.ctx.vault, v.address))
        return "The new keys were made for another vault or key set.";
      return null;
  }
}

/** The key the action would use, without spending it (for the "check" screen). */
export async function previewKey(m: MasterKind, v: VaultNow, store: JournalStore) {
  const entries = await store.list(v.address, v.epoch);
  return pickLeaf(ACTION_OF[m], v.usedLeaves, entries);
}

function payloadOf(m: Master): Hex {
  switch (m.kind) {
    case "withdrawHype":
      return payload.withdrawHype(m.to, m.amount);
    case "withdrawToken":
      return payload.withdrawERC20(m.token, m.to, m.amount);
    case "fuel":
      return payload.updateFuelPolicy(m.capPerTx, m.capPerDay);
    case "hot":
      return payload.updateHotWallet(m.hot);
    case "backup":
      return payload.updateBackup(m.backup);
    case "unfreeze":
      return payload.unfreeze();
    case "panic":
      return payload.panicSweep(m.tokens);
    case "rotate":
      return payload.rotateRoot(m.next.root);
  }
}

export interface SignedMaster {
  vault: Address;
  data: Hex;
  leafIndex: number;
  deadline: bigint;
  otherDeviceSuspected: boolean;
}

/** Writes the journal, signs with the next key and builds the calldata. From here on the key is spent. */
export async function signMaster(
  keyring: QorvaKeyring,
  store: JournalStore,
  m: Master,
  v: VaultNow,
): Promise<SignedMaster> {
  const problem = masterProblem(m, v);
  if (problem) throw new Error(problem);
  if (keyring.ctx.epoch !== BigInt(v.epoch) || !same(keyring.ctx.vault, v.address))
    throw new Error("This backup file is not for the vault's current key set.");
  const deadline = now() + BigInt(SIGN_WINDOW);
  if (m.kind === "rotate") {
    const r = await signRotation(keyring, m.next, store, deadline, v.usedLeaves);
    return {
      vault: v.address,
      data: calldata.rotateMerkleRoot(m.next.root, deadline, r.proof, r.newTreeProof),
      leafIndex: r.proof.leafIndex,
      deadline,
      otherDeviceSuspected: false,
    };
  }
  const s = await signAction(keyring, store, {
    action: ACTION_OF[m.kind],
    payloadHash: payloadOf(m),
    deadline,
    usedLeaves: v.usedLeaves,
  });
  const p = s.proof;
  const data =
    m.kind === "withdrawHype"
      ? calldata.masterWithdrawHype(m.to, m.amount, deadline, p)
      : m.kind === "withdrawToken"
        ? calldata.masterWithdrawERC20(m.token, m.to, m.amount, deadline, p)
        : m.kind === "fuel"
          ? calldata.updateFuelPolicy(m.capPerTx, m.capPerDay, deadline, p)
          : m.kind === "hot"
            ? calldata.updateHotWallet(m.hot, deadline, p)
            : m.kind === "backup"
              ? calldata.updateBackupAddress(m.backup, deadline, p)
              : m.kind === "unfreeze"
                ? calldata.unfreeze(deadline, p)
                : calldata.executePanicSweep(m.tokens, deadline, p);
  return { vault: v.address, data, leafIndex: s.leafIndex, deadline, otherDeviceSuspected: s.otherDeviceSuspected };
}

/**
 * Sends a signed action from any wallet (it only pays the gas; it cannot change what was signed).
 * Sending the same signed action again is safe: it is the same message.
 */
export async function sendSigned(account: Address, signed: SignedMaster): Promise<Hash> {
  if (BigInt(Math.floor(Date.now() / 1000)) > signed.deadline)
    throw new Error("This signature has expired. Its key is spent; sign the action again with the next key.");
  const gas = await publicClient.estimateGas({ account, to: signed.vault, data: signed.data });
  return wallet(account).sendTransaction({ to: signed.vault, data: signed.data, gas: roomy(gas), chain: elysium });
}

const FAILURE = [
  "",
  "the signature expired",
  "the vault refused the details",
  "the vault did not hold enough",
  "the transfer was refused",
];

/** Waits for the transaction; a key that was spent but whose action the vault refused is reported. */
export async function masterOutcome(hash: Hash): Promise<{ ok: true } | { ok: false; reason: string }> {
  const r = await publicClient.waitForTransactionReceipt({ hash });
  if (r.status !== "success")
    return { ok: false, reason: "The transaction reverted, so nothing changed. Send the same signature again." };
  const failed = parseEventLogs({ abi: qorvaVaultAbi, eventName: "ActionFailed", logs: r.logs });
  if (failed.length) {
    const why = FAILURE[Number(failed[0].args.reason)] || "the vault refused it";
    return { ok: false, reason: `The key was spent, but the action did not happen: ${why}.` };
  }
  return { ok: true };
}
