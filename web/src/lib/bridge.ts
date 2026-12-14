// Bridge in the browser (docs/BRIDGE-PLAN.md): HYPE onto Elysium and back. Elysium's own bridge from
// HyperEVM (to this wallet, or straight into the vault as a retryable ticket), Relay from other chains
// and for the fast way out, the standard way out through ArbSys, and the claim on HyperEVM a day later.
// Everything is a transaction the visitor's wallet signs; QORVA takes no fee and holds nothing.

import { elysium } from "@qorva/config";
import {
  defineChain,
  erc20Abi,
  formatUnits,
  parseAbi,
  zeroAddress,
  type Address,
  type Chain,
  type Hash,
  type Hex,
} from "viem";
import { BRIDGE } from "./bridgeAddresses";
import { ensureChain, hyperClient, hyperEvm, readerOn, walletOn } from "./chains";
import { publicClient } from "./rpc";

const rollupAbi = parseAbi([
  "function inbox() view returns (address)",
  "function bridge() view returns (address)",
  "function chainId() view returns (uint256)",
]);
const inboxAbi = parseAbi([
  "function bridge() view returns (address)",
  "function paused() view returns (bool)",
  "function depositEth() payable returns (uint256)",
  "function calculateRetryableSubmissionFee(uint256 dataLength, uint256 baseFee) view returns (uint256)",
  "function createRetryableTicket(address to, uint256 l2CallValue, uint256 maxSubmissionCost, address excessFeeRefundAddress, address callValueRefundAddress, uint256 gasLimit, uint256 maxFeePerGas, bytes data) payable returns (uint256)",
]);
const bridgeAbi = parseAbi(["function rollup() view returns (address)"]);
const arbSysAbi = parseAbi(["function withdrawEth(address destination) payable returns (uint256)"]);

// ---------------------------------------------------------------- the canonical bridge, checked

export interface CanonicalCheck {
  ok: boolean;
  /** what failed, in a sentence, when not ok */
  why: string | null;
}

let canonical: Promise<CanonicalCheck> | null = null;

/** Reads, on HyperEVM, that the inbox we deposit to belongs to the rollup of chain 99901 and is open. */
export function checkCanonical() {
  canonical ??= (async (): Promise<CanonicalCheck> => {
    const r = <T>(p: Promise<T>) => p;
    const [inbox, bridge, chainId] = await Promise.all([
      r(hyperClient.readContract({ address: BRIDGE.rollup, abi: rollupAbi, functionName: "inbox" })),
      r(hyperClient.readContract({ address: BRIDGE.rollup, abi: rollupAbi, functionName: "bridge" })),
      r(hyperClient.readContract({ address: BRIDGE.rollup, abi: rollupAbi, functionName: "chainId" })),
    ]);
    const [inboxBridge, bridgeRollup, paused] = await Promise.all([
      hyperClient.readContract({ address: BRIDGE.inbox, abi: inboxAbi, functionName: "bridge" }),
      hyperClient.readContract({ address: bridge, abi: bridgeAbi, functionName: "rollup" }),
      hyperClient.readContract({ address: BRIDGE.inbox, abi: inboxAbi, functionName: "paused" }),
    ]);
    const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
    if (chainId !== BigInt(elysium.id)) return { ok: false, why: "The rollup is not Elysium's." };
    if (!same(inbox, BRIDGE.inbox) || !same(inboxBridge, bridge) || !same(bridgeRollup, BRIDGE.rollup))
      return { ok: false, why: "The bridge contracts do not point to each other." };
    if (paused) return { ok: false, why: "Elysium's bridge is paused." };
    return { ok: true, why: null };
  })().catch((e) => {
    canonical = null;
    throw e;
  });
  return canonical;
}

/**
 * Whether an address has code on HyperEVM: a smart wallet, a Safe or an EIP-7702 delegated account. The
 * canonical bridge credits such a sender to an aliased address on Elysium that no key controls.
 */
export async function hasCodeOnHyperEvm(address: Address) {
  const code = await hyperClient.getCode({ address });
  return !!code && code !== "0x";
}

export const hyperBalance = (address: Address) => hyperClient.getBalance({ address });

// ---------------------------------------------------------------- in: HyperEVM → Elysium

/** Gas for the vault's receive() on Elysium, generous; whatever is not used comes back to this wallet. */
const VAULT_GAS = 150_000n;

/** What a deposit into a contract on Elysium costs on top of the amount (ticket fee and Elysium gas). */
export async function vaultDepositExtra() {
  const [hyperGas, elyGas] = await Promise.all([hyperClient.getGasPrice(), publicClient.getGasPrice()]);
  const submission = await hyperClient.readContract({
    address: BRIDGE.inbox,
    abi: inboxAbi,
    functionName: "calculateRetryableSubmissionFee",
    args: [0n, hyperGas],
  });
  const maxSubmissionCost = submission * 3n; // the fee follows HyperEVM's gas price; the rest is refunded
  const maxFeePerGas = elyGas * 3n;
  return { maxSubmissionCost, maxFeePerGas, gasLimit: VAULT_GAS, total: maxSubmissionCost + VAULT_GAS * maxFeePerGas };
}

/** HyperEVM → this same address on Elysium, through Elysium's own bridge. */
export async function depositToWallet(account: Address, amount: bigint): Promise<Hash> {
  await ensureChain(hyperEvm);
  return walletOn(account, hyperEvm).writeContract({
    address: BRIDGE.inbox,
    abi: inboxAbi,
    functionName: "depositEth",
    value: amount,
  });
}

/**
 * HyperEVM → straight into a QORVA vault on Elysium: a retryable ticket whose call pays the vault the
 * amount (its receive()). Unused fees and, should the call ever fail, the amount itself are returned to
 * this same address on Elysium.
 */
export async function depositToVault(account: Address, vault: Address, amount: bigint): Promise<Hash> {
  await ensureChain(hyperEvm);
  const x = await vaultDepositExtra();
  const call = {
    address: BRIDGE.inbox,
    abi: inboxAbi,
    functionName: "createRetryableTicket",
    args: [vault, amount, x.maxSubmissionCost, account, account, x.gasLimit, x.maxFeePerGas, "0x"],
    value: amount + x.total,
  } as const;
  // The inbox reaches the bridge through two proxies; a plain estimate leaves the innermost call short of
  // gas (63/64 rule), as a local fork showed: ask for half again plus a margin. Unused gas is not charged.
  const estimate = await hyperClient.estimateContractGas({ ...call, account });
  return walletOn(account, hyperEvm).writeContract({ ...call, gas: (estimate * 3n) / 2n + 30_000n });
}

// ---------------------------------------------------------------- out: Elysium → HyperEVM

/** Elysium → this same address on HyperEVM, the standard way: claimable in about a day. */
export async function withdrawStandard(account: Address, amount: bigint): Promise<Hash> {
  await ensureChain(elysium);
  return walletOn(account, elysium).writeContract({
    address: BRIDGE.arbSys,
    abi: arbSysAbi,
    functionName: "withdrawEth",
    args: [account],
    value: amount,
  });
}

export interface Withdrawal {
  position: string;
  txHash: Hex;
  timestamp: number;
  amount: string;
  status: "pending" | "claimable" | "claimed";
  claimableAt: number | null;
}

/** This address's HYPE withdrawals from Elysium (read by our server: it scans Elysium's whole history). */
export async function withdrawalsOf(address: Address, fresh = false): Promise<Withdrawal[]> {
  const r = await fetch(`/api/bridge/withdrawals?address=${address}${fresh ? "&fresh=1" : ""}`);
  const j = (await r.json()) as { items?: Withdrawal[]; error?: string };
  if (!r.ok || !j.items) throw new Error(j.error ?? "The bridge could not be read right now.");
  return j.items;
}

/** Claims one withdrawal on HyperEVM: our server builds and simulates it, this wallet sends it. */
export async function claim(account: Address, position: string): Promise<Hash> {
  const r = await fetch(`/api/bridge/claim?position=${position}`);
  const j = (await r.json()) as { to?: Address; data?: Hex; error?: string };
  if (!r.ok || !j.to || !j.data) throw new Error(j.error ?? "The claim could not be prepared.");
  if (j.to.toLowerCase() !== BRIDGE.outbox.toLowerCase()) throw new Error("That claim is not for Elysium's bridge.");
  await ensureChain(hyperEvm);
  return walletOn(account, hyperEvm).sendTransaction({ to: j.to, data: j.data });
}

export async function settleOn(chain: Chain, hash: Hash) {
  const reader = chain.id === elysium.id ? publicClient : chain.id === hyperEvm.id ? hyperClient : readerOn(chain);
  const r = await reader.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error("The transaction reverted on chain.");
  return r;
}

// ---------------------------------------------------------------- Relay

const RELAY = "https://api.relay.link";
const MAX_COST_PCT = 3;

/** The chains a Relay route may start from, and what they offer. */
export const ORIGINS = [1, 8453, 42161, 10, 56, 137] as const;

export interface RelayChain {
  id: number;
  name: string;
  icon: string | null;
  native: { symbol: string; decimals: number };
  usdc: { address: Address; decimals: number } | null;
  chain: Chain;
}

let relayChains: Promise<RelayChain[]> | null = null;

/** Relay's own description of the chains we start from (name, RPC, explorer, USDC), read once. */
export function originChains() {
  relayChains ??= fetch(`${RELAY}/chains`)
    .then((r) => r.json())
    .then((d: { chains: RelayRawChain[] }) =>
      ORIGINS.map((id) => d.chains.find((c) => c.id === id))
        .filter((c): c is RelayRawChain => !!c && !c.disabled)
        .map((c) => ({
          id: c.id,
          name: c.displayName,
          icon: /^https:\/\/assets\.relay\.link\//.test(c.iconUrl ?? "") ? (c.iconUrl ?? null) : null,
          native: { symbol: c.currency.symbol, decimals: c.currency.decimals },
          usdc: (() => {
            const u = c.erc20Currencies?.find((x) => x.symbol === "USDC");
            return u ? { address: u.address as Address, decimals: u.decimals } : null;
          })(),
          chain: defineChain({
            id: c.id,
            name: c.displayName,
            nativeCurrency: { name: c.currency.symbol, symbol: c.currency.symbol, decimals: c.currency.decimals },
            rpcUrls: { default: { http: [c.httpRpcUrl] } },
            blockExplorers: c.explorerUrl
              ? { default: { name: c.explorerName ?? "Explorer", url: c.explorerUrl } }
              : undefined,
          }),
        })),
    )
    .catch((e) => {
      relayChains = null;
      throw e;
    });
  return relayChains;
}

interface RelayRawChain {
  id: number;
  displayName: string;
  iconUrl?: string;
  disabled?: boolean;
  httpRpcUrl: string;
  explorerUrl?: string;
  explorerName?: string;
  currency: { symbol: string; decimals: number };
  erc20Currencies?: { symbol: string; address: string; decimals: number }[];
}

type RelayTx = { to: Address; data: Hex; value: string; chainId: number };

export interface RelayQuote {
  requestId: Hex | null;
  steps: { id: string; items: { data: RelayTx; check?: { endpoint: string } }[] }[];
  details: {
    sender: Address;
    recipient: Address;
    currencyIn: {
      amount: string;
      amountUsd: string;
      currency: { chainId: number; address: Address; symbol: string; decimals: number };
    };
    currencyOut: {
      amount: string;
      minimumAmount?: string;
      amountUsd: string;
      currency: { chainId: number; address: Address; symbol: string; decimals: number };
    };
    timeEstimate: number;
    totalImpact?: { percent?: string };
  };
  fees: Record<string, { amountUsd?: string } | undefined>;
}

/** A quote straight from Relay (the browser asks Relay itself, so no server in between can change it). */
export async function relayQuote(q: {
  user: Address;
  recipient: Address;
  originChainId: number;
  originCurrency: Address;
  destinationChainId: number;
  amount: bigint;
}): Promise<RelayQuote> {
  const r = await fetch(`${RELAY}/quote`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      user: q.user,
      recipient: q.recipient,
      originChainId: q.originChainId,
      destinationChainId: q.destinationChainId,
      originCurrency: q.originCurrency,
      destinationCurrency: zeroAddress,
      amount: q.amount.toString(),
      tradeType: "EXACT_INPUT",
    }),
  });
  const j = (await r.json()) as RelayQuote & { message?: string };
  if (!r.ok) throw new Error(j.message ? `Relay: ${j.message}` : "Relay has no route for this right now.");
  return j;
}

/** What it costs: what goes in against what comes out, in dollars, as a percent. */
export const relayCostPct = (q: RelayQuote) => {
  const a = Number(q.details.currencyIn.amountUsd);
  const b = Number(q.details.currencyOut.amountUsd);
  return a > 0 ? Math.max(0, ((a - b) / a) * 100) : null;
};

/**
 * Everything checked in a Relay quote before any of it is signed: the route goes where it was asked to,
 * pays the chosen recipient in HYPE, costs at most 3%, and every transaction stays on the starting
 * chain, approves only the token being sent for no more than the amount, and sends no more than it.
 */
export function checkRelayQuote(
  q: RelayQuote,
  want: {
    user: Address;
    recipient: Address;
    originChainId: number;
    originCurrency: Address;
    destinationChainId: number;
    amount: bigint;
  },
): string[] {
  const problems: string[] = [];
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const d = q.details;
  if (!same(d.recipient, want.recipient)) problems.push("The quote pays someone else.");
  if (!same(d.sender, want.user)) problems.push("The quote is for another wallet.");
  if (d.currencyOut.currency.chainId !== want.destinationChainId || !same(d.currencyOut.currency.address, zeroAddress))
    problems.push("The quote does not pay HYPE where you asked.");
  if (d.currencyIn.currency.chainId !== want.originChainId || !same(d.currencyIn.currency.address, want.originCurrency))
    problems.push("The quote starts somewhere else.");
  if (BigInt(d.currencyIn.amount) !== want.amount) problems.push("The quote is for another amount.");
  const cost = relayCostPct(q);
  if (cost == null || cost > MAX_COST_PCT) problems.push(`Relay's route costs more than ${MAX_COST_PCT}%.`);
  const native = same(want.originCurrency, zeroAddress);
  for (const s of q.steps) {
    for (const it of s.items) {
      const tx = it.data;
      if (tx.chainId !== want.originChainId) problems.push("A step runs on another chain.");
      if (BigInt(tx.value || "0") > (native ? want.amount : 0n)) problems.push("A step sends more than the amount.");
      if (tx.data.startsWith("0x095ea7b3")) {
        const amount = BigInt(`0x${tx.data.slice(74, 138)}`);
        if (native || !same(tx.to, want.originCurrency)) problems.push("A step approves a token you are not sending.");
        if (amount > want.amount) problems.push("A step asks for a larger allowance than the amount.");
      }
    }
  }
  if (!q.steps.some((s) => s.id === "deposit")) problems.push("The quote has no deposit step.");
  return [...new Set(problems)];
}

export type RelayStatus = "waiting" | "pending" | "success" | "failure" | "refund";

/** Signs and sends each step of a checked quote on its chain, then waits for Relay to deliver. */
export async function runRelay(
  account: Address,
  chain: Chain,
  q: RelayQuote,
  onStep: (id: string, hash?: Hash) => void,
): Promise<RelayStatus> {
  await ensureChain(chain);
  const w = walletOn(account, chain);
  for (const s of q.steps) {
    for (const it of s.items) {
      onStep(s.id);
      const hash = await w.sendTransaction({ to: it.data.to, data: it.data.data, value: BigInt(it.data.value || "0") });
      onStep(s.id, hash);
      await settleOn(chain, hash);
    }
  }
  if (!q.requestId) return "pending";
  for (let i = 0; i < 90; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    try {
      const st = (await fetch(`${RELAY}/intents/status?requestId=${q.requestId}`).then((r) => r.json())) as {
        status?: string;
      };
      if (st.status === "success" || st.status === "failure" || st.status === "refund") return st.status;
    } catch {
      // keep waiting; Relay's status page may lag a few seconds
    }
  }
  return "pending";
}

/** The visitor's balance of what they send on a Relay starting chain (through that chain's public RPC). */
export async function originBalance(c: RelayChain, account: Address, token: Address): Promise<bigint | null> {
  try {
    const { createPublicClient, http } = await import("viem");
    const client = createPublicClient({ chain: c.chain, transport: http() });
    return token === zeroAddress
      ? await client.getBalance({ address: account })
      : await client.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [account] });
  } catch {
    return null;
  }
}

export const units = (v: bigint, decimals: number, max = 6) => {
  const s = formatUnits(v, decimals);
  const [i, f = ""] = s.split(".");
  const frac = f.slice(0, max).replace(/0+$/, "");
  return `${Number(i).toLocaleString("en-US")}${frac ? `.${frac}` : ""}`;
};
