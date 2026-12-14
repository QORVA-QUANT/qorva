// The chain side of Swap (docs/SWAP-PLAN.md). Finding pools (the standard Uniswap v4 tiers, a Montra
// token's own pool from Montra's lens, and any other pool Montra's directory lists for a token),
// finding the best route (one pool, or two through HYPE, KNTQ or USDC) with the V4Quoter in at most
// three Multicall3 rounds, the checks (price impact, Hyperliquid's price, buy-then-sell-back) and the
// swap itself through Uniswap's Universal Router, paid in HYPE or, for a token, through Permit2 with an
// allowance the size of the swap. Every value-moving call is a transaction or signature the visitor's
// own wallet makes; nothing here holds a key.

import { elysium } from "@qorva/config";
import {
  BaseError,
  decodeErrorResult,
  encodeAbiParameters,
  erc20Abi,
  getAddress,
  parseAbi,
  parseAbiParameters,
  toHex,
  zeroAddress,
  type Address,
  type Hash,
  type Hex,
} from "viem";
import { publicClient } from "./rpc";
import { HUBS, isNative, listed, type SwapToken } from "./swapTokens";
import { montraRegistryAbi } from "./montraAbi";
import {
  explain as explainTrade,
  MONTRA_REGISTRY,
  montraAddresses,
  readPool,
  roomy,
  settle,
  wallet,
  type PoolKey,
} from "./trade";

// ---------------------------------------------------------------- contracts

// The quoter's functions are not marked view (they run the swap and undo it), but they return normally,
// so they are read with eth_call like any view function; marking them view here lets Multicall3 group them.
const quoterAbi = parseAbi([
  "function quoteExactInputSingle(((address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) poolKey, bool zeroForOne, uint128 exactAmount, bytes hookData) params) view returns (uint256 amountOut, uint256 gasEstimate)",
  "function quoteExactInput((address exactCurrency, (address intermediateCurrency, uint24 fee, int24 tickSpacing, address hooks, bytes hookData)[] path, uint128 exactAmount) params) view returns (uint256 amountOut, uint256 gasEstimate)",
]);

const routerAbi = parseAbi(["function execute(bytes commands, bytes[] inputs, uint256 deadline) payable"]);

const permit2Abi = parseAbi([
  "function allowance(address user, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
  "function approve(address token, address spender, uint160 amount, uint48 expiration)",
]);

// Universal Router commands and v4 router actions (Uniswap's published numbering)
const CMD = { PERMIT2_PERMIT: 0x0a, V4_SWAP: 0x10 } as const;
const ACT = { SWAP_EXACT_IN_SINGLE: 0x06, SWAP_EXACT_IN: 0x07, SETTLE_ALL: 0x0c, TAKE_ALL: 0x0f } as const;

/** The plain pools a pair may have: Uniswap's standard fee tiers with their tick spacing, no hook. */
const TIERS = [
  [100, 1],
  [500, 10],
  [3000, 60],
  [10000, 200],
] as const;

// ---------------------------------------------------------------- pools

const lower = (a: string) => a.toLowerCase();
const same = (a: string, b: string) => lower(a) === lower(b);
const sorted = (a: Address, b: Address): [Address, Address] => (BigInt(a) < BigInt(b) ? [a, b] : [b, a]);
const isHub = (a: Address) => HUBS.some((h) => same(h.address, a));

/** A Montra pool's fee field carries the dynamic-fee flag; its real fee is set by the hook per swap. */
export const DYNAMIC_FEE = 0x800000;

type DirectoryPool = { currency0: string; currency1: string; fee: number; tickSpacing: number; hooks: string };
type DirectoryAnswer = {
  token: { address: string; name: string; symbol: string; decimals: number; montra: boolean } | null;
  pools: DirectoryPool[];
};

const directory = new Map<string, { at: number; p: Promise<DirectoryAnswer | null> }>();

/** Montra's directory entry for a token: what it is and every pool it has, with full keys. */
export function tokenDirectory(token: Address): Promise<DirectoryAnswer | null> {
  const k = lower(token);
  const hit = directory.get(k);
  if (hit && Date.now() - hit.at < 60_000) return hit.p;
  const p = fetch(`/api/market/directory/tokens/${k}`)
    .then((r) => (r.ok ? (r.json() as Promise<DirectoryAnswer>) : null))
    .catch(() => null);
  directory.set(k, { at: Date.now(), p });
  return p;
}

const montraPools = new Map<string, Promise<PoolKey | null>>();

/** A Montra token's own pool, straight from Montra's lens (null for any other token). */
function montraPool(token: Address) {
  const k = lower(token);
  if (!montraPools.has(k))
    montraPools.set(
      k,
      readPool(token)
        .then((p) => p.key)
        .catch(() => null),
    );
  return montraPools.get(k)!;
}

/** Above this a plain pool's fee is a trap, not a market (one EQANT pool charges 96%). */
const MAX_PLAIN_FEE = 30_000; // 3%

const hookChecks = new Map<string, Promise<boolean>>();

/** A hook Montra's registry announced; any other hook can behave one way when quoted and another when sent. */
function knownHook(hook: Address) {
  const k = lower(hook);
  if (!hookChecks.has(k))
    hookChecks.set(
      k,
      publicClient
        .readContract({ address: MONTRA_REGISTRY, abi: montraRegistryAbi, functionName: "isKnownHook", args: [hook] })
        .catch(() => false),
    );
  return hookChecks.get(k)!;
}

/** A listed pool a route may use: no hook and a fee of at most 3%, or one of Montra's own hooks. */
async function usable(k: PoolKey) {
  if (k.hooks === zeroAddress) return !(k.fee & DYNAMIC_FEE) && k.fee <= MAX_PLAIN_FEE;
  return knownHook(k.hooks);
}

/** Every pool we know of between a and b: the standard tiers plus any usable ones listed for either token. */
async function poolsBetween(a: Address, b: Address): Promise<PoolKey[]> {
  const [c0, c1] = sorted(a, b);
  const keys: PoolKey[] = TIERS.map(([fee, tickSpacing]) => ({
    currency0: c0,
    currency1: c1,
    fee,
    tickSpacing,
    hooks: zeroAddress,
  }));
  for (const t of [a, b]) {
    if (isHub(t)) continue;
    const [own, dir] = await Promise.all([montraPool(t), tokenDirectory(t)]);
    const listedKeys: PoolKey[] = [
      ...(own ? [own] : []),
      ...(dir?.pools ?? []).map((p) => ({
        currency0: getAddress(p.currency0),
        currency1: getAddress(p.currency1),
        fee: p.fee,
        tickSpacing: p.tickSpacing,
        hooks: getAddress(p.hooks),
      })),
    ];
    for (const k of listedKeys) if (same(k.currency0, c0) && same(k.currency1, c1) && (await usable(k))) keys.push(k);
  }
  const seen = new Set<string>();
  return keys.filter((k) => {
    const id = `${k.fee}:${k.tickSpacing}:${lower(k.hooks)}`;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

// ---------------------------------------------------------------- quotes and routes

export interface Hop {
  key: PoolKey;
  tokenIn: Address;
  tokenOut: Address;
}

export interface Route {
  hops: Hop[];
  amountIn: bigint;
  amountOut: bigint;
}

const zeroForOne = (h: Hop) => same(h.tokenIn, h.key.currency0);

/** A pool in words: "0.3% pool", "its Montra pool" (dynamic fee with a hook). */
export function poolLabel(k: PoolKey) {
  if (k.fee & DYNAMIC_FEE) return "Montra pool";
  const pct = k.fee / 10_000;
  return `${pct}% pool${k.hooks !== zeroAddress ? " with a hook" : ""}`;
}

/** Quotes many single-pool legs at once; a failed leg (no pool, no liquidity) comes back null. */
async function quoteLegs(legs: Hop[], amounts: bigint[]): Promise<(bigint | null)[]> {
  if (!legs.length) return [];
  const { quoter } = await montraAddresses();
  const res = await publicClient.multicall({
    allowFailure: true,
    contracts: legs.map((h, i) => ({
      address: quoter,
      abi: quoterAbi,
      functionName: "quoteExactInputSingle" as const,
      args: [{ poolKey: h.key, zeroForOne: zeroForOne(h), exactAmount: amounts[i], hookData: "0x" as Hex }] as const,
    })),
  });
  return res.map((r) => (r.status === "success" && r.result[0] > 0n ? r.result[0] : null));
}

const pathOf = (hops: Hop[]) =>
  hops.map((h) => ({
    intermediateCurrency: h.tokenOut,
    fee: h.key.fee,
    tickSpacing: h.key.tickSpacing,
    hooks: h.key.hooks,
    hookData: "0x" as Hex,
  }));

/** The exact output of a whole route, as one quote (the second pool sees what the first left). */
export async function quoteRoute(hops: Hop[], amountIn: bigint): Promise<bigint> {
  const { quoter } = await montraAddresses();
  const { result } = await publicClient.simulateContract({
    address: quoter,
    abi: quoterAbi,
    functionName: "quoteExactInput",
    args: [{ exactCurrency: hops[0].tokenIn, path: pathOf(hops), exactAmount: amountIn }],
  });
  return result[0];
}

export interface Found {
  best: Route | null;
  /** the other routes compared, best first, for "see the routes" */
  others: Route[];
}

/**
 * The route that pays the most for `amountIn`: every direct pool, and every two-pool route through
 * HYPE, KNTQ or USDC (best first pool per hub, then the best second pool for what it gave), all quoted
 * by the V4Quoter in at most three Multicall3 rounds; the best two-pool route is then quoted whole.
 */
export async function findRoute(tokenIn: Address, tokenOut: Address, amountIn: bigint): Promise<Found> {
  if (same(tokenIn, tokenOut) || amountIn <= 0n) return { best: null, others: [] };
  const hubs = HUBS.map((h) => h.address).filter((h) => !same(h, tokenIn) && !same(h, tokenOut));

  const [direct, ...firsts] = await Promise.all([
    poolsBetween(tokenIn, tokenOut),
    ...hubs.map((h) => poolsBetween(tokenIn, h)),
  ]);
  const directLegs = direct.map((key) => ({ key, tokenIn, tokenOut }));
  const firstLegs = firsts.flatMap((keys, i) => keys.map((key) => ({ key, tokenIn, tokenOut: hubs[i] })));

  // round 1: every direct pool and every first pool towards a hub, for the whole amount
  const r1 = await quoteLegs(
    [...directLegs, ...firstLegs],
    [...directLegs, ...firstLegs].map(() => amountIn),
  );
  const routes: Route[] = [];
  directLegs.forEach((h, i) => {
    const out = r1[i];
    if (out) routes.push({ hops: [h], amountIn, amountOut: out });
  });

  // the best first pool per hub
  const bestFirst = new Map<string, { hop: Hop; out: bigint }>();
  firstLegs.forEach((h, i) => {
    const out = r1[directLegs.length + i];
    const k = lower(h.tokenOut);
    if (out && (!bestFirst.has(k) || out > bestFirst.get(k)!.out)) bestFirst.set(k, { hop: h, out });
  });

  // round 2: from each reachable hub to the token, for what the first pool gave
  const seconds = await Promise.all([...bestFirst.values()].map(({ hop }) => poolsBetween(hop.tokenOut, tokenOut)));
  const secondLegs: { first: Hop; hop: Hop; amount: bigint }[] = [];
  [...bestFirst.values()].forEach(({ hop, out }, i) =>
    seconds[i].forEach((key) =>
      secondLegs.push({ first: hop, hop: { key, tokenIn: hop.tokenOut, tokenOut }, amount: out }),
    ),
  );
  const r2 = await quoteLegs(
    secondLegs.map((s) => s.hop),
    secondLegs.map((s) => s.amount),
  );
  const bestPerHub = new Map<string, { hops: Hop[]; out: bigint }>();
  secondLegs.forEach((s, i) => {
    const out = r2[i];
    const k = lower(s.hop.tokenIn);
    if (out && (!bestPerHub.has(k) || out > bestPerHub.get(k)!.out)) bestPerHub.set(k, { hops: [s.first, s.hop], out });
  });

  // round 3: the best two-pool route quoted whole, so its number is exactly what the swap pays
  const twoPool = [...bestPerHub.values()].sort((a, b) => (b.out > a.out ? 1 : -1))[0];
  if (twoPool) {
    try {
      routes.push({ hops: twoPool.hops, amountIn, amountOut: await quoteRoute(twoPool.hops, amountIn) });
    } catch {
      // the pair of pools does not hold together at this size; the direct routes stand
    }
  }
  for (const { hops, out } of bestPerHub.values())
    if (hops !== twoPool?.hops) routes.push({ hops, amountIn, amountOut: out });

  routes.sort((a, b) =>
    b.amountOut > a.amountOut ? 1 : b.amountOut < a.amountOut ? -1 : a.hops.length - b.hops.length,
  );
  return { best: routes[0] ?? null, others: routes.slice(1, 6) };
}

/**
 * How far this size moves the price: the route's rate for the whole amount against its rate for a
 * thousandth of it (fees are in both, so they cancel). Null when the small quote cannot be made.
 */
export async function priceImpact(route: Route): Promise<number | null> {
  const small = route.amountIn / 1000n;
  if (small === 0n) return null;
  try {
    const smallOut = await quoteRoute(route.hops, small);
    if (smallOut === 0n) return null;
    const spot = Number(smallOut) * 1000;
    return Math.max(0, (1 - Number(route.amountOut) / spot) * 100);
  } catch {
    return null;
  }
}

export type SellBack = { ok: true; costPct: number } | { ok: false; reason: string };

/**
 * Buy then sell straight back through the same pools, in one quote (the sale sees the pools as the buy
 * left them): proves the token can be sold back at this size and what the round trip costs. A refusal
 * is reported as it is; failing to prove it is "unknown", never "unsafe".
 */
export async function sellBack(route: Route): Promise<SellBack> {
  const back = [...route.hops].reverse().map((h) => ({ key: h.key, tokenIn: h.tokenOut, tokenOut: h.tokenIn }));
  try {
    const out = await quoteRoute([...route.hops, ...back], route.amountIn);
    return { ok: true, costPct: 100 - Number((out * 1_000_000n) / route.amountIn) / 10_000 };
  } catch (e) {
    return { ok: false, reason: explainSwap(e) };
  }
}

// ---------------------------------------------------------------- the market check

/** Hyperliquid's mid price for each token that has a market there (USDC counts as one dollar). */
export async function marketPrices(tokens: SwapToken[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const markets = tokens.map((t) => t.market).filter((m): m is string => !!m && m.startsWith("@"));
  for (const t of tokens) if (t.market === "usd") out.set(lower(t.address), 1);
  if (!markets.length) return out;
  try {
    const r = await fetch(`/api/hl?m=${[...new Set(markets)].join(",")}`);
    if (!r.ok) return out;
    const { mids } = (await r.json()) as { mids: Record<string, number> };
    for (const t of tokens) if (t.market && mids[t.market]) out.set(lower(t.address), mids[t.market]);
  } catch {
    // no market price: the check simply is not shown
  }
  return out;
}

// ---------------------------------------------------------------- the swap

const v4Swap = (route: Route, minOut: bigint): Hex => {
  const first = route.hops[0];
  const last = route.hops[route.hops.length - 1];
  const pay = encodeAbiParameters(parseAbiParameters("address, uint256"), [first.tokenIn, route.amountIn]);
  const take = encodeAbiParameters(parseAbiParameters("address, uint256"), [last.tokenOut, minOut]);
  let swap: Hex;
  let action: number;
  if (route.hops.length === 1) {
    action = ACT.SWAP_EXACT_IN_SINGLE;
    swap = encodeAbiParameters(
      parseAbiParameters(
        "((address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) poolKey, bool zeroForOne, uint128 amountIn, uint128 amountOutMinimum, bytes hookData)",
      ),
      [
        {
          poolKey: first.key,
          zeroForOne: zeroForOne(first),
          amountIn: route.amountIn,
          amountOutMinimum: minOut,
          hookData: "0x",
        },
      ],
    );
  } else {
    // Elysium's router takes the newer shape with per-hop limits (left empty: the overall minimum guards it)
    action = ACT.SWAP_EXACT_IN;
    swap = encodeAbiParameters(
      parseAbiParameters(
        "(address currencyIn, (address intermediateCurrency, uint24 fee, int24 tickSpacing, address hooks, bytes hookData)[] path, uint256[] maxHopSlippage, uint128 amountIn, uint128 amountOutMinimum)",
      ),
      [
        {
          currencyIn: first.tokenIn,
          path: pathOf(route.hops),
          maxHopSlippage: [],
          amountIn: route.amountIn,
          amountOutMinimum: minOut,
        },
      ],
    );
  }
  return encodeAbiParameters(parseAbiParameters("bytes, bytes[]"), [
    toHex(Uint8Array.from([action, ACT.SETTLE_ALL, ACT.TAKE_ALL])),
    [swap, pay, take],
  ]);
};

export type SwapStep = "approve" | "sign" | "swap";

/**
 * Sends the swap. HYPE is paid with the transaction. A token goes through Permit2: an allowance to
 * Permit2 the size of this swap (only if the current one is short), then a signed permit for exactly
 * this amount that lapses in 30 minutes, carried in the same transaction as the swap.
 */
export async function sendSwap(opts: {
  account: Address;
  route: Route;
  minOut: bigint;
  onStep?: (s: SwapStep) => void;
}): Promise<Hash> {
  const { account, route, minOut, onStep } = opts;
  const { universalRouter, permit2 } = await montraAddresses();
  const w = wallet(account);
  const tokenIn = route.hops[0].tokenIn;
  const now = Math.floor(Date.now() / 1000);
  const commands: number[] = [];
  const inputs: Hex[] = [];

  if (!isNative(tokenIn)) {
    const allowed = await publicClient.readContract({
      address: tokenIn,
      abi: erc20Abi,
      functionName: "allowance",
      args: [account, permit2],
    });
    if (allowed < route.amountIn) {
      onStep?.("approve");
      await settle(
        await w.writeContract({
          address: tokenIn,
          abi: erc20Abi,
          functionName: "approve",
          args: [permit2, route.amountIn],
        }),
      );
    }
    const [, , nonce] = await publicClient.readContract({
      address: permit2,
      abi: permit2Abi,
      functionName: "allowance",
      args: [account, tokenIn, universalRouter],
    });
    const details = { token: tokenIn, amount: route.amountIn, expiration: now + 1800, nonce };
    const sigDeadline = BigInt(now + 1800);
    onStep?.("sign");
    const signature = await w.signTypedData({
      domain: { name: "Permit2", chainId: elysium.id, verifyingContract: permit2 },
      types: {
        PermitDetails: [
          { name: "token", type: "address" },
          { name: "amount", type: "uint160" },
          { name: "expiration", type: "uint48" },
          { name: "nonce", type: "uint48" },
        ],
        PermitSingle: [
          { name: "details", type: "PermitDetails" },
          { name: "spender", type: "address" },
          { name: "sigDeadline", type: "uint256" },
        ],
      },
      primaryType: "PermitSingle",
      message: { details, spender: universalRouter, sigDeadline },
    });
    commands.push(CMD.PERMIT2_PERMIT);
    inputs.push(
      encodeAbiParameters(
        parseAbiParameters(
          "((address token, uint160 amount, uint48 expiration, uint48 nonce) details, address spender, uint256 sigDeadline), bytes",
        ),
        [{ details, spender: universalRouter, sigDeadline }, signature],
      ),
    );
  }

  commands.push(CMD.V4_SWAP);
  inputs.push(v4Swap(route, minOut));
  onStep?.("swap");
  // simulated first (permit included), so a refusal is read and explained before the wallet is asked to sign
  const { request } = await publicClient.simulateContract({
    account,
    address: universalRouter,
    abi: routerAbi,
    functionName: "execute",
    args: [toHex(Uint8Array.from(commands)), inputs, BigInt(now + 300)],
    value: isNative(tokenIn) ? route.amountIn : 0n,
  });
  return w.writeContract({ ...request, gas: roomy(await publicClient.estimateContractGas(request)) });
}

// ---------------------------------------------------------------- allowances

export interface SwapAllowance {
  label: string;
  amount: bigint;
  revoke: () => Promise<Hash>;
}

/** What this wallet still allows for a token on the Swap path: the token to Permit2, Permit2 to the router. */
export async function swapAllowances(account: Address, token: Address): Promise<SwapAllowance[]> {
  if (isNative(token)) return [];
  const { universalRouter, permit2 } = await montraAddresses();
  const [toPermit2, [viaPermit2, expiration]] = await Promise.all([
    publicClient.readContract({ address: token, abi: erc20Abi, functionName: "allowance", args: [account, permit2] }),
    publicClient.readContract({
      address: permit2,
      abi: permit2Abi,
      functionName: "allowance",
      args: [account, token, universalRouter],
    }),
  ]);
  const out: SwapAllowance[] = [];
  if (toPermit2 > 0n)
    out.push({
      label: "Permit2",
      amount: toPermit2,
      revoke: () =>
        wallet(account).writeContract({ address: token, abi: erc20Abi, functionName: "approve", args: [permit2, 0n] }),
    });
  if (viaPermit2 > 0n && expiration > Math.floor(Date.now() / 1000))
    out.push({
      label: "Universal Router (through Permit2)",
      amount: viaPermit2,
      revoke: () =>
        wallet(account).writeContract({
          address: permit2,
          abi: permit2Abi,
          functionName: "approve",
          args: [token, universalRouter, 0n, 0],
        }),
    });
  return out;
}

// ---------------------------------------------------------------- tokens by address

/** A pasted address: our own listing if we have one, else Montra's directory, else the token itself. */
export async function tokenInfo(address: Address): Promise<SwapToken | null> {
  const mine = listed(address);
  if (mine) return mine;
  const dir = await tokenDirectory(address);
  if (dir?.token)
    return {
      address: getAddress(dir.token.address),
      symbol: dir.token.symbol,
      name: dir.token.name,
      decimals: dir.token.decimals,
      group: dir.token.montra ? "montra" : "other",
    };
  try {
    const [symbol, name, decimals] = await Promise.all([
      publicClient.readContract({ address, abi: erc20Abi, functionName: "symbol" }),
      publicClient.readContract({ address, abi: erc20Abi, functionName: "name" }),
      publicClient.readContract({ address, abi: erc20Abi, functionName: "decimals" }),
    ]);
    return { address, symbol, name, decimals, group: "other" };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- reading a refusal

const swapErrors = parseAbi([
  "error V4TooLittleReceived(uint256 minAmountOutReceived, uint256 amountReceived)",
  "error TransactionDeadlinePassed()",
  "error ExecutionFailed(uint256 commandIndex, bytes message)",
  "error AllowanceExpired(uint256 deadline)",
  "error InsufficientAllowance(uint256 amount)",
  "error InvalidNonce()",
  "error SignatureExpired(uint256 signatureDeadline)",
  "error InvalidSigner()",
  "error DeltaNotNegative(address currency)",
  "error DeltaNotPositive(address currency)",
]);

const SWAP_PLAIN: Record<string, string> = {
  V4TooLittleReceived: "The price moved past your slippage limit. Nothing was swapped.",
  TransactionDeadlinePassed: "The swap took too long and expired. Nothing was swapped.",
  AllowanceExpired: "The permit ran out of time. Sign again.",
  SignatureExpired: "The permit ran out of time. Sign again.",
  InsufficientAllowance: "The permit is smaller than the swap. Sign again.",
  InvalidNonce: "That permit was already used. Sign again.",
  InvalidSigner: "The permit was signed by another wallet.",
};

/** A refusal in a sentence: the router and Permit2 first, then Montra's pool and hook errors. */
export function explainSwap(e: unknown): string {
  if (e instanceof BaseError) {
    const found = e.walk((x) => typeof (x as { data?: unknown }).data === "string");
    let data = (found as { data?: string } | null)?.data as Hex | undefined;
    for (let depth = 0; data && data.startsWith("0x") && depth < 3; depth++) {
      try {
        const d = decodeErrorResult({ abi: swapErrors, data });
        if (d.errorName === "ExecutionFailed") {
          data = (d.args as readonly [bigint, Hex])[1];
          continue;
        }
        if (SWAP_PLAIN[d.errorName]) return SWAP_PLAIN[d.errorName];
      } catch {
        break;
      }
      break;
    }
  }
  return explainTrade(e);
}
