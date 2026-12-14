// The vault page's reads (src/components/app/VaultApp.tsx): one QORVA vault's state, the listed tokens
// it holds, and what happened to it, all read from the chain. Plus the hot wallet's one emergency move:
// freezing the vault. Nothing here signs a master action; that needs the backup file.

import { deployments, elysium } from "@qorva/config";
import { qorvaVaultAbi } from "@qorva/pqc-sdk";
import { erc20Abi, parseEventLogs, type Address, type Hash, type Hex } from "viem";
import { KEY_COUNT, LAST_REGULAR } from "./keys";
import { publicClient } from "./rpc";
import { OFFICIAL, STOCKS, type SwapToken } from "./swapTokens";
import { roomy, wallet } from "./trade";

export interface VaultView {
  address: Address;
  /** root of the current key set (what a backup file must rebuild) */
  root: Hex;
  epoch: number;
  /** one bit per key: set once that key has signed */
  usedLeaves: bigint;
  keysUsed: number;
  keysLeft: number;
  /** the lowest regular key not used yet, or null when the regular keys are gone */
  nextKey: number | null;
  hotWallet: Address;
  backupAddress: Address;
  /** the backup address is a contract (another QORVA vault, or a multisig) rather than a plain wallet */
  backupIsContract: boolean;
  frozen: boolean;
  capPerTx: bigint;
  capPerDay: bigint;
  spent: bigint;
  available: bigint;
  /** unix seconds when the Fuel Tank fills again */
  resetsAt: number;
  hype: bigint;
}

export const keyUsed = (used: bigint, k: number) => ((used >> BigInt(k)) & 1n) === 1n;

export async function readVault(address: Address): Promise<VaultView> {
  const s = await publicClient.readContract({ address, abi: qorvaVaultAbi, functionName: "getState" });
  let keysUsed = 0;
  let nextKey: number | null = null;
  for (let k = 0; k < KEY_COUNT; k++) {
    if (keyUsed(s.usedLeaves, k)) keysUsed++;
    else if (nextKey == null && k <= LAST_REGULAR) nextKey = k;
  }
  const code = await publicClient.getCode({ address: s.backupAddress }).catch(() => undefined);
  return {
    address,
    root: s.merkleRoot,
    epoch: Number(s.epoch),
    usedLeaves: s.usedLeaves,
    keysUsed,
    keysLeft: KEY_COUNT - keysUsed,
    nextKey,
    hotWallet: s.hotWallet,
    backupAddress: s.backupAddress,
    backupIsContract: !!code && code !== "0x",
    frozen: s.frozen,
    capPerTx: s.fuelCapPerTx,
    capPerDay: s.fuelCapPerDay,
    spent: s.fuelSpent,
    available: s.fuelAvailable,
    resetsAt: Number(s.fuelPeriodStart) + 86_400,
    hype: s.hypeBalance,
  };
}

/** The listed assets (official and tokenized stocks) the vault holds, in one multicall. */
export async function vaultTokens(address: Address): Promise<{ token: SwapToken; amount: bigint }[]> {
  const list = [...OFFICIAL, ...STOCKS].filter((t) => t.address !== "0x0000000000000000000000000000000000000000");
  const got = await publicClient.multicall({
    contracts: list.map((t) => ({
      address: t.address,
      abi: erc20Abi,
      functionName: "balanceOf" as const,
      args: [address] as const,
    })),
    allowFailure: true,
  });
  return list
    .map((token, i) => ({ token, amount: got[i].status === "success" ? (got[i].result as bigint) : 0n }))
    .filter((x) => x.amount > 0n);
}

export interface Activity {
  kind: "fuel" | "deposit" | "key" | "freeze" | "created";
  title: string;
  detail: string;
  amount: string | null;
  key: number | null;
  at: number | null;
  tx: Hash;
}

const fmt = (v: bigint, decimals = 18) => {
  const s = (Number(v) / 10 ** decimals).toLocaleString("en-US", { maximumFractionDigits: 4 });
  return s;
};
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/**
 * The vault's own events, newest first. Elysium's public RPC answers log queries of a bounded range,
 * so this walks back from the latest block in windows until it has enough or reaches the deployment.
 */
export async function vaultActivity(address: Address, want = 12): Promise<Activity[]> {
  const dep = deployments[elysium.id];
  const floor = BigInt(dep?.deployBlock ?? 0);
  const WINDOW = 150_000n;
  let to = await publicClient.getBlockNumber();
  const logs: Awaited<ReturnType<typeof publicClient.getLogs>> = [];
  for (let i = 0; i < 8 && logs.length < want && to > floor; i++) {
    const from = to - WINDOW > floor ? to - WINDOW : floor;
    logs.push(...(await publicClient.getLogs({ address, fromBlock: from, toBlock: to })));
    to = from - 1n;
  }
  const events = parseEventLogs({ abi: qorvaVaultAbi, logs }).sort((a, b) =>
    a.blockNumber === b.blockNumber ? b.logIndex - a.logIndex : Number(b.blockNumber - a.blockNumber),
  );
  const rows: Activity[] = [];
  for (const e of events) {
    const base = { tx: e.transactionHash, at: null as number | null };
    const a = e.args as Record<string, unknown>;
    const key = typeof a.leafIndex === "bigint" ? Number(a.leafIndex) : null;
    switch (e.eventName) {
      case "FuelWithdrawn":
        rows.push({
          ...base,
          kind: "fuel",
          title: "Fuel taken",
          detail: `To ${short(a.to as string)}`,
          amount: `${fmt(a.amount as bigint)} HYPE`,
          key: null,
        });
        break;
      case "HypeDeposited":
        rows.push({
          ...base,
          kind: "deposit",
          title: "Deposit",
          detail: `From ${short(a.from as string)}`,
          amount: `+${fmt(a.amount as bigint)} HYPE`,
          key: null,
        });
        break;
      case "MasterHypeWithdrawn":
        rows.push({
          ...base,
          kind: "key",
          title: "HYPE withdrawn",
          detail: `To ${short(a.to as string)}`,
          amount: `${fmt(a.amount as bigint)} HYPE`,
          key,
        });
        break;
      case "MasterERC20Withdrawn":
        rows.push({
          ...base,
          kind: "key",
          title: "Token withdrawn",
          detail: `${short(a.token as string)} to ${short(a.to as string)}`,
          amount: null,
          key,
        });
        break;
      case "FuelPolicyUpdated":
        rows.push({
          ...base,
          kind: "key",
          title: "Fuel Tank limits changed",
          detail: `Per payment ${fmt(a.capPerTx as bigint)}, per day ${fmt(a.capPerDay as bigint)} HYPE`,
          amount: null,
          key,
        });
        break;
      case "HotWalletUpdated":
        rows.push({
          ...base,
          kind: "key",
          title: "Hot wallet changed",
          detail: `Now ${short(a.current as string)}`,
          amount: null,
          key,
        });
        break;
      case "BackupAddressUpdated":
        rows.push({
          ...base,
          kind: "key",
          title: "Backup address changed",
          detail: `Now ${short(a.current as string)}`,
          amount: null,
          key,
        });
        break;
      case "MerkleRootRotated":
        rows.push({
          ...base,
          kind: "key",
          title: "Keys rotated",
          detail: `Key set ${String(a.newEpoch)}`,
          amount: null,
          key,
        });
        break;
      case "PanicSweepExecuted":
        rows.push({
          ...base,
          kind: "freeze",
          title: "Panic sweep",
          detail: `To ${short(a.backup as string)}`,
          amount: `${fmt(a.hypeAmount as bigint)} HYPE`,
          key,
        });
        break;
      case "VaultFrozen":
        rows.push({
          ...base,
          kind: "freeze",
          title: "Vault frozen",
          detail: `By ${short(a.by as string)}`,
          amount: null,
          key: null,
        });
        break;
      case "VaultUnfrozen":
        rows.push({ ...base, kind: "key", title: "Vault unfrozen", detail: "With a one-time key", amount: null, key });
        break;
    }
    if (rows.length >= want) break;
  }
  // a timestamp per row, from its block (one read per distinct block)
  const blocks = new Map<string, number>();
  for (const r of rows) {
    const ev = events.find((e) => e.transactionHash === r.tx);
    if (!ev) continue;
    const k = String(ev.blockNumber);
    if (!blocks.has(k)) {
      const b = await publicClient.getBlock({ blockNumber: ev.blockNumber }).catch(() => null);
      blocks.set(k, b ? Number(b.timestamp) * 1000 : 0);
    }
    r.at = blocks.get(k) || null;
  }
  return rows;
}

/** The hot wallet's emergency stop. Only one-time keys can unfreeze. */
export async function freezeVault(account: Address, address: Address) {
  const { request } = await publicClient.simulateContract({
    account,
    address,
    abi: qorvaVaultAbi,
    functionName: "freeze",
  });
  return wallet(account).writeContract({ ...request, gas: roomy(await publicClient.estimateContractGas(request)) });
}
