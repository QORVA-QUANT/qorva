// Which QORVA vaults belong to a wallet: the ones it created (the factory's vaultsOf list), the ones
// this browser has opened before, and recent VaultCreated logs that name it as hot wallet. Elysium's
// public RPC answers log queries of a bounded range only (about 150k blocks, a few hours), so older
// hot-wallet vaults are found through the first two, or opened once by address.

import { deployments, elysium, type QorvaDeployment } from "@qorva/config";
import { qorvaFactoryAbi } from "@qorva/pqc-sdk";
import { getAddress, isAddress, parseAbiItem, type Address } from "viem";
import { publicClient } from "./rpc";

/** The live deployment, or null until the owner deploys to mainnet. */
export const qorvaDeployment = (): QorvaDeployment | null => deployments[elysium.id] ?? null;

const vaultCreated = parseAbiItem(
  "event VaultCreated(address indexed vault, address indexed creator, address indexed hotWallet, address backupAddress, bytes32 merkleRoot, bytes32 userSalt, uint256 feePaid, uint256 initialDeposit)",
);

const STORE = "qorva:vaults";
const WINDOW = 150_000n;
const RECENT_WINDOWS = 4;

function remembered(): Address[] {
  try {
    const list = JSON.parse(localStorage.getItem(STORE) ?? "[]") as string[];
    return list.filter((a) => isAddress(a)).map((a) => getAddress(a));
  } catch {
    return [];
  }
}

/** Keeps a vault address in this browser (public data only), so it is found again later. */
export function rememberVault(vault: Address) {
  try {
    const list = remembered().filter((a) => a.toLowerCase() !== vault.toLowerCase());
    localStorage.setItem(STORE, JSON.stringify([getAddress(vault), ...list].slice(0, 12)));
  } catch {
    // storage refused (private window): the vault is still found through the chain
  }
}

async function recentHotLogs(dep: QorvaDeployment, account: Address): Promise<Address[]> {
  const floor = BigInt(dep.deployBlock);
  let to = await publicClient.getBlockNumber();
  const found: Address[] = [];
  for (let i = 0; i < RECENT_WINDOWS && to >= floor; i++) {
    const from = to - WINDOW > floor ? to - WINDOW : floor;
    const logs = await publicClient.getLogs({
      address: dep.factory,
      event: vaultCreated,
      args: { hotWallet: account },
      fromBlock: from,
      toBlock: to,
    });
    found.push(...logs.map((l) => l.args.vault as Address));
    to = from - 1n;
  }
  return found;
}

/** Vault addresses worth checking for this wallet, newest guesses first. Each one is a real QORVA vault. */
export async function candidateVaults(account: Address): Promise<Address[]> {
  const dep = qorvaDeployment();
  if (!dep) return [];
  const [created, recent] = await Promise.all([
    publicClient
      .readContract({ address: dep.factory, abi: qorvaFactoryAbi, functionName: "vaultsOf", args: [account] })
      .catch(() => [] as readonly Address[]),
    recentHotLogs(dep, account).catch(() => [] as Address[]),
  ]);
  const seen = new Set<string>();
  const out: Address[] = [];
  for (const a of [...[...created].reverse(), ...recent, ...remembered()]) {
    if (seen.has(a.toLowerCase())) continue;
    seen.add(a.toLowerCase());
    out.push(a);
  }
  // a remembered address is only trusted once the factory confirms it made it
  const real = await Promise.all(
    out.map((a) =>
      publicClient
        .readContract({ address: dep.factory, abi: qorvaFactoryAbi, functionName: "isVault", args: [a] })
        .catch(() => false),
    ),
  );
  return out.filter((_, i) => real[i]);
}

/** True when the factory made this address (used before opening a vault someone typed in). */
export async function isQorvaVault(address: Address): Promise<boolean> {
  const dep = qorvaDeployment();
  if (!dep) return false;
  return publicClient
    .readContract({ address: dep.factory, abi: qorvaFactoryAbi, functionName: "isVault", args: [address] })
    .catch(() => false);
}
