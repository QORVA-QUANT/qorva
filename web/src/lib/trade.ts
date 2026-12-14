// The chain side of Trade: Montra's contracts (read from its registry, never hard-coded beyond the
// registry itself), exact quotes, the round-trip check, the swap, the Fuel Tank, sending profit back
// to the vault and the token allowances. Every value-moving call is a transaction the visitor's own
// wallet signs; nothing here holds a key.

import { deployments, elysium } from "@qorva/config";
import { qorvaFactoryAbi, qorvaVaultAbi } from "@qorva/pqc-sdk";
import {
  BaseError,
  createWalletClient,
  custom,
  decodeErrorResult,
  erc20Abi,
  parseAbi,
  parseAbiItem,
  stringToHex,
  type Address,
  type Hash,
  type Hex,
} from "viem";
import { montraHookErrorsAbi, montraLensAbi, montraRegistryAbi, montraRouterAbi } from "./montraAbi";
import { publicClient } from "./rpc";
import { candidateVaults } from "./vaultFind";

/** Montra's address book on Elysium (checked on chain 2026-12-11, docs/TRADE-PLAN.md). */
export const MONTRA_REGISTRY: Address = "0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7";

const v4QuoterAbi = parseAbi([
  "function quoteExactInput((address exactCurrency, (address intermediateCurrency, uint24 fee, int24 tickSpacing, address hooks, bytes hookData)[] path, uint128 exactAmount) params) returns (uint256 amountOut, uint256 gasEstimate)",
  "error UnexpectedRevertBytes(bytes revertData)",
]);

// ---------------------------------------------------------------- addresses

export interface MontraAddresses {
  router: Address;
  lens: Address;
  quoter: Address;
  permit2: Address;
  universalRouter: Address;
}

let addresses: Promise<MontraAddresses> | null = null;

/** Read once per visit from the registry, as Montra asks apps to do (the lens can be replaced). */
export function montraAddresses() {
  addresses ??= (async () => {
    const names = ["router", "lens", "quoter", "permit2", "universalRouter"] as const;
    const got = await Promise.all(
      names.map((n) =>
        publicClient.readContract({
          address: MONTRA_REGISTRY,
          abi: montraRegistryAbi,
          functionName: "get",
          args: [stringToHex(n, { size: 32 })],
        }),
      ),
    );
    return Object.fromEntries(names.map((n, i) => [n, got[i]])) as unknown as MontraAddresses;
  })().catch((e) => {
    addresses = null;
    throw e;
  });
  return addresses;
}

// ---------------------------------------------------------------- the pool

export interface PoolKey {
  currency0: Address;
  currency1: Address;
  fee: number;
  tickSpacing: number;
  hooks: Address;
}

export interface PoolInfo {
  key: PoolKey;
  quoteIsCurrency0: boolean;
  /** the quote asset's address (native HYPE = zero address) */
  quote: Address;
  /** the hook is one Montra's factory announced */
  knownHook: boolean;
  /** what a buy and a sale pay now, all fees in, as a percent */
  buyFeePct: number;
  sellFeePct: number;
  /** end of the anti-snipe window, unix seconds (0 = none) */
  earlyBuyUntil: number;
  graduationBps: number;
  liquiditySealed: boolean;
}

export async function readPool(token: Address): Promise<PoolInfo> {
  const { lens } = await montraAddresses();
  const v = await publicClient.readContract({
    address: lens,
    abi: montraLensAbi,
    functionName: "tokenView",
    args: [token],
  });
  const knownHook = await publicClient.readContract({
    address: MONTRA_REGISTRY,
    abi: montraRegistryAbi,
    functionName: "isKnownHook",
    args: [v.key.hooks],
  });
  const quoteIsCurrency0 = v.config.quoteIsCurrency0;
  return {
    key: { ...v.key },
    quoteIsCurrency0,
    quote: quoteIsCurrency0 ? v.key.currency0 : v.key.currency1,
    knownHook,
    buyFeePct: Number(v.buyEffectiveTotalFee) / 10_000,
    sellFeePct: Number(v.effectiveTotalFee) / 10_000,
    earlyBuyUntil: Number(v.config.earlyBuyFeeUntil),
    graduationBps: Number(v.graduationProgressBps),
    liquiditySealed: v.config.liquiditySealed,
  };
}

export type Side = "buy" | "sell";

const zeroForOne = (pool: PoolInfo, side: Side) => (side === "buy" ? pool.quoteIsCurrency0 : !pool.quoteIsCurrency0);

/** Montra's router quote: it runs the swap and undoes it, so it is exactly what the trade pays out. */
export async function quote(pool: PoolInfo, side: Side, amountIn: bigint) {
  const { router } = await montraAddresses();
  const { result } = await publicClient.simulateContract({
    address: router,
    abi: montraRouterAbi,
    functionName: "quoteExactIn",
    args: [pool.key, zeroForOne(pool, side), amountIn],
  });
  return result;
}

export type RoundTrip = { ok: true; back: bigint; costPct: number } | { ok: false; reason: string };

/**
 * Buy then sell straight back, in one quote: the V4Quoter routes quote → token → quote through the
 * same pool, so the sale sees the pool as the buy left it. Nothing is sent; it only answers whether the
 * token can be sold back and what the round trip costs at this size.
 */
export async function roundTrip(pool: PoolInfo, token: Address, amountIn: bigint): Promise<RoundTrip> {
  const { quoter } = await montraAddresses();
  const hop = (to: Address) => ({
    intermediateCurrency: to,
    fee: pool.key.fee,
    tickSpacing: pool.key.tickSpacing,
    hooks: pool.key.hooks,
    hookData: "0x" as Hex,
  });
  try {
    const { result } = await publicClient.simulateContract({
      address: quoter,
      abi: v4QuoterAbi,
      functionName: "quoteExactInput",
      args: [{ exactCurrency: pool.quote, path: [hop(token), hop(pool.quote)], exactAmount: amountIn }],
    });
    const back = result[0];
    return { ok: true, back, costPct: 100 - Number((back * 1_000_000n) / amountIn) / 10_000 };
  } catch (e) {
    return { ok: false, reason: explain(e) };
  }
}

// ---------------------------------------------------------------- reading a refusal

const errorAbi = [
  ...montraRouterAbi,
  ...montraHookErrorsAbi,
  ...v4QuoterAbi,
  ...qorvaVaultAbi.filter((x) => x.type === "error"),
  ...qorvaFactoryAbi.filter((x) => x.type === "error"),
];

const QORVA_ERRORS = new Set(
  [...qorvaVaultAbi, ...qorvaFactoryAbi].filter((x) => x.type === "error").map((x) => (x as { name: string }).name),
);

const PLAIN: Record<string, string> = {
  TooLittleReceived: "The price moved past your slippage limit. Nothing was traded.",
  Expired: "The trade took too long and expired. Nothing was traded.",
  PartialFillRejected: "The pool cannot fill this size in one go.",
  IncorrectValue: "The amount sent did not match the trade.",
  InsufficientBalance: "Not enough balance for this trade.",
  // the QORVA vault's own refusals (Fuel Tank)
  NotHotWallet: "Only this vault's hot wallet can take fuel from it.",
  VaultIsFrozen: "Your vault is frozen. Only your one-time keys can open it again.",
  FuelCapPerTxExceeded: "That is more than one Fuel Tank payment may be.",
  FuelCapPerDayExceeded: "That is more than is left in today's Fuel Tank.",
  InvalidAmount: "The amount must be more than zero.",
  // master actions and vault creation
  LeafAlreadyUsed: "That one-time key is already used on chain, so this signature can no longer act.",
  LeafNotAllowed: "That key cannot sign this kind of action.",
  InvalidSignature: "The vault did not accept the signature. Open the backup file for this vault's current key set.",
  InsufficientGas: "The transaction had too little gas for the vault to finish. Send it again.",
  InvalidConfig: "The vault refused this setup (check the backup address, the hot wallet and the limits).",
  InsufficientFee: "Not enough HYPE was sent to cover the creation fee.",
};

function revertData(e: unknown): Hex | null {
  if (!(e instanceof BaseError)) return null;
  const found = e.walk((x) => typeof (x as { data?: unknown }).data === "string");
  const data = (found as { data?: string } | null)?.data;
  return data && data.startsWith("0x") ? (data as Hex) : null;
}

/** A refusal in a sentence: the router, quoter and hook layers unwrapped as Montra's docs describe. */
export function explain(e: unknown): string {
  if (e instanceof BaseError && e.walk((x) => (x as { code?: number }).code === 4001))
    return "You declined in your wallet.";
  let data = revertData(e);
  for (let depth = 0; data && depth < 3; depth++) {
    try {
      const d = decodeErrorResult({ abi: errorAbi, data });
      if (d.errorName === "UnexpectedRevert" || d.errorName === "UnexpectedRevertBytes") {
        data = (d.args as readonly [Hex])[0];
        continue;
      }
      return (
        PLAIN[d.errorName] ??
        (QORVA_ERRORS.has(d.errorName) ? `The vault refused: ${d.errorName}.` : `The pool refused: ${d.errorName}.`)
      );
    } catch {
      // WrappedError(address,bytes4,bytes,bytes) from a hook: take its reason (third word onwards)
      if (data.startsWith("0x90bfb865")) {
        try {
          const w = decodeErrorResult({
            abi: [parseAbiItem("error WrappedError(address target, bytes4 selector, bytes reason, bytes details)")],
            data,
          });
          data = (w.args as readonly [Address, Hex, Hex, Hex])[2];
          continue;
        } catch {
          break;
        }
      }
      break;
    }
  }
  if (e instanceof BaseError) return e.shortMessage;
  return "Something went wrong. Nothing was traded.";
}

// ---------------------------------------------------------------- the wallet

interface Eip1193 {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
}

const eth = () => (window as unknown as { ethereum?: Eip1193 }).ethereum;

/** Puts the wallet on Elysium, adding the network first if the wallet does not know it. */
export async function ensureElysium() {
  const p = eth();
  if (!p) throw new Error("No wallet found in this browser.");
  const hex = `0x${elysium.id.toString(16)}`;
  try {
    await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] });
  } catch (e) {
    if ((e as { code?: number }).code !== 4902) throw e;
    await p.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: hex,
          chainName: elysium.name,
          nativeCurrency: elysium.nativeCurrency,
          rpcUrls: elysium.rpcUrls.default.http,
          blockExplorerUrls: [elysium.blockExplorers.default.url],
        },
      ],
    });
  }
}

export function wallet(account: Address) {
  const p = eth();
  if (!p) throw new Error("No wallet found in this browser.");
  return createWalletClient({ account, chain: elysium, transport: custom(p) });
}

/** Waits for a transaction and throws if it reverted. */
export async function settle(hash: Hash) {
  const r = await publicClient.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error("The transaction reverted on chain.");
  return r;
}

const deadline = () => BigInt(Math.floor(Date.now() / 1000) + 300);

/**
 * A gas limit with room to spare. A Montra token's transfer does bookkeeping that changes second by second
 * (the anti-snipe window, holder rewards), so an estimate made just before the block can fall short: on a
 * local fork a buy inside the anti-snipe window ran out of gas exactly so. Unused gas is not charged.
 */
export const roomy = (estimate: bigint) => (estimate * 3n) / 2n + 50_000n;

export async function swap(opts: { account: Address; pool: PoolInfo; side: Side; amountIn: bigint; minOut: bigint }) {
  const { router } = await montraAddresses();
  const { account, pool, side, amountIn, minOut } = opts;
  const nativeIn = side === "buy" && pool.quote === "0x0000000000000000000000000000000000000000";
  // simulated first, so a refusal is read and explained before the wallet is asked to sign
  const { request } = await publicClient.simulateContract({
    account,
    address: router,
    abi: montraRouterAbi,
    functionName: "swapExactIn",
    args: [
      {
        key: pool.key,
        zeroForOne: zeroForOne(pool, side),
        amountIn,
        minAmountOut: minOut,
        recipient: account,
        deadline: deadline(),
      },
    ],
    value: nativeIn ? amountIn : 0n,
  });
  return wallet(account).writeContract({ ...request, gas: roomy(await publicClient.estimateContractGas(request)) });
}

// ---------------------------------------------------------------- balances and allowances

export const hypeBalance = (account: Address) => publicClient.getBalance({ address: account });

export const tokenBalance = (token: Address, account: Address) =>
  publicClient.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [account] });

export const tokenDecimals = (token: Address) =>
  publicClient.readContract({ address: token, abi: erc20Abi, functionName: "decimals" });

/** QORVA only ever asks for an allowance the size of the sale, never an unlimited one. */
export async function approveExact(account: Address, token: Address, amount: bigint) {
  const { router } = await montraAddresses();
  const have = await publicClient.readContract({
    address: token,
    abi: erc20Abi,
    functionName: "allowance",
    args: [account, router],
  });
  if (have >= amount) return null;
  return wallet(account).writeContract({
    address: token,
    abi: erc20Abi,
    functionName: "approve",
    args: [router, amount],
  });
}

export interface Allowance {
  spender: Address;
  label: string;
  amount: bigint;
}

/** What this wallet still lets Montra's router, Permit2 and the Universal Router take of a token. */
export async function allowancesFor(token: Address, account: Address): Promise<Allowance[]> {
  const a = await montraAddresses();
  const spenders: [Address, string][] = [
    [a.router, "Montra router"],
    [a.permit2, "Permit2"],
    [a.universalRouter, "Uniswap Universal Router"],
  ];
  const got = await Promise.all(
    spenders.map(([s]) =>
      publicClient.readContract({ address: token, abi: erc20Abi, functionName: "allowance", args: [account, s] }),
    ),
  );
  return spenders.map(([spender, label], i) => ({ spender, label, amount: got[i] })).filter((x) => x.amount > 0n);
}

export const revoke = (account: Address, token: Address, spender: Address) =>
  wallet(account).writeContract({ address: token, abi: erc20Abi, functionName: "approve", args: [spender, 0n] });

// ---------------------------------------------------------------- the Fuel Tank

export type Fuel =
  | { status: "not-live" }
  | { status: "none" }
  | {
      status: "ok";
      vault: Address;
      available: bigint;
      capPerTx: bigint;
      capPerDay: bigint;
      resetsAt: number;
      frozen: boolean;
    };

/**
 * The QORVA vault whose hot wallet is this account, if any. Candidates come from lib/vaultFind (vaults
 * this account created, ones this browser opened, recent VaultCreated logs); the vault's own state
 * decides, since a hot wallet can be changed later.
 */
export async function fuelFor(account: Address): Promise<Fuel> {
  if (!deployments[elysium.id]) return { status: "not-live" };
  for (const vault of await candidateVaults(account)) {
    const s = await publicClient.readContract({ address: vault, abi: qorvaVaultAbi, functionName: "getState" });
    if (s.hotWallet.toLowerCase() !== account.toLowerCase()) continue;
    return {
      status: "ok",
      vault,
      available: s.fuelAvailable,
      capPerTx: s.fuelCapPerTx,
      capPerDay: s.fuelCapPerDay,
      resetsAt: Number(s.fuelPeriodStart) + 86_400,
      frozen: s.frozen,
    };
  }
  return { status: "none" };
}

/** Step one of a protected buy: the vault sends this much HYPE from the Fuel Tank to the hot wallet. */
export async function withdrawFuel(account: Address, vault: Address, amount: bigint) {
  // simulated first: a refusal (over the cap, not the hot wallet, frozen) is read before anything is signed
  const { request } = await publicClient.simulateContract({
    account,
    address: vault,
    abi: qorvaVaultAbi,
    functionName: "withdrawFuel",
    args: [amount, account],
  });
  return wallet(account).writeContract({ ...request, gas: roomy(await publicClient.estimateContractGas(request)) });
}

// ---------------------------------------------------------------- profit back to the vault

export const sendHypeToVault = (account: Address, vault: Address, amount: bigint) =>
  wallet(account).sendTransaction({ to: vault, value: amount });

export async function sendTokenToVault(account: Address, vault: Address, token: Address, amount: bigint) {
  const { request } = await publicClient.simulateContract({
    account,
    address: token,
    abi: erc20Abi,
    functionName: "transfer",
    args: [vault, amount],
  });
  return wallet(account).writeContract({ ...request, gas: roomy(await publicClient.estimateContractGas(request)) });
}
