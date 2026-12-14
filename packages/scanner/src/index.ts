// QORVA exposure scanner (blueprint section 5). No UI and no wallet connection: read-only RPC.
//
// Inspection rule: a script can prove that something EXISTS, never that it does NOT. Anything we
// could not see is reported as "unknown", never as "safe".
import { parseAbiItem, type Address, type Hex, type Log } from "viem";

// ------------------------------------------------------------------ client (subset of viem PublicClient)

export interface ScanClient {
  getTransactionCount(args: { address: Address }): Promise<number>;
  getBalance(args: { address: Address }): Promise<bigint>;
  getCode(args: { address: Address }): Promise<Hex | undefined>;
  getBlockNumber(): Promise<bigint>;
  getLogs(args: {
    event: ReturnType<typeof parseAbiItem>;
    args?: Record<string, unknown>;
    fromBlock: bigint;
    toBlock: bigint;
    strict?: boolean;
  }): Promise<Log[]>;
  readContract(args: ContractCall): Promise<unknown>;
  /** Optional (viem has it when the chain lists Multicall3): many reads in one eth_call. */
  multicall?(args: { contracts: readonly ContractCall[]; allowFailure: true }): Promise<
    { status: "success" | "failure"; result?: unknown }[]
  >;
}

export interface ContractCall {
  address: Address;
  abi: readonly unknown[];
  functionName: string;
  args?: readonly unknown[];
}

// ------------------------------------------------------------------ result types

export type AccountKind = "EOA" | "EOA_DELEGATED" | "CONTRACT";
export type KeyStatus = "PUBLIC_KEY_EXPOSED" | "NOT_SEEN_ON_ELYSIUM" | "NO_KEY_CONTRACT";

export interface ApprovalFinding {
  token: Address;
  spender: Address;
  /** Current allowance read from the token, or null when the read failed. */
  allowance: bigint | null;
  unlimited: boolean;
  lastApprovalBlock: bigint;
}

export interface OperatorFinding {
  collection: Address;
  operator: Address;
  /** Current isApprovedForAll, or null when the read failed. */
  approved: boolean | null;
  lastEventBlock: bigint;
}

export interface TokenBalance {
  token: Address;
  balance: bigint;
}

export interface UnknownItem {
  code: "KEY_MAY_BE_EXPOSED_ELSEWHERE" | "APPROVAL_LOGS_INCOMPLETE" | "ALLOWANCE_CHECK_LIMIT" | "TOKEN_LIST_INCOMPLETE";
  message: string;
}

export interface ScanResult {
  address: Address;
  chainId: number;
  scannedAt: string;
  latestBlock: bigint;
  account: AccountKind;
  nonce: number;
  keyStatus: KeyStatus;
  hypeBalance: bigint;
  tokens: TokenBalance[];
  approvals: ApprovalFinding[];
  operators: OperatorFinding[];
  /** 0-100: counts ONLY proven findings. Higher = more proven risk. Never means "safe". */
  exposureScore: number;
  scoreParts: { label: string; points: number }[];
  unknowns: UnknownItem[];
}

// ------------------------------------------------------------------ constants

const APPROVAL = parseAbiItem("event Approval(address indexed owner, address indexed spender, uint256 value)");
const APPROVAL_FOR_ALL = parseAbiItem(
  "event ApprovalForAll(address indexed owner, address indexed operator, bool approved)",
);
const TRANSFER = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");
const erc20Abi = [
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "who", type: "address" }],
    outputs: [{ type: "uint256" }],
  },
] as const;
const operatorAbi = [
  {
    type: "function",
    name: "isApprovedForAll",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "operator", type: "address" },
    ],
    outputs: [{ type: "bool" }],
  },
] as const;

/** An allowance this large is "effectively unlimited". */
export const UNLIMITED_THRESHOLD = 1n << 128n;

export const SCORE = {
  keyExposed: 40,
  exposedWithFunds: 20,
  perUnlimitedApproval: 10,
  perOperatorApproval: 10,
  approvalsCap: 40,
} as const;

export interface ScanOptions {
  chainId?: number;
  /** Extra tokens to always check (e.g. WHYPE). */
  knownTokens?: Address[];
  maxAllowanceChecks?: number;
  maxTokenBalances?: number;
  /** Maximum eth_getLogs calls per log search before giving up and reporting "incomplete". */
  maxLogRequests?: number;
  /** Smallest block range to split down to when the RPC refuses a search. */
  minLogRange?: bigint;
  /** Parallel contract reads (allowance, balanceOf). */
  concurrency?: number;
}

// ------------------------------------------------------------------ log search with splitting

interface LogSearch {
  logs: Log[];
  complete: boolean;
}

async function getLogsSplit(
  client: ScanClient,
  event: ReturnType<typeof parseAbiItem>,
  args: Record<string, unknown>,
  from: bigint,
  to: bigint,
  budget: { left: number },
  minRange: bigint,
): Promise<LogSearch> {
  if (budget.left <= 0) return { logs: [], complete: false };
  budget.left--;
  try {
    const logs = await client.getLogs({ event, args, fromBlock: from, toBlock: to, strict: false });
    return { logs, complete: true };
  } catch {
    if (to - from < minRange) return { logs: [], complete: false };
    const mid = from + (to - from) / 2n;
    const a = await getLogsSplit(client, event, args, from, mid, budget, minRange);
    const b = await getLogsSplit(client, event, args, mid + 1n, to, budget, minRange);
    return { logs: [...a.logs, ...b.logs], complete: a.complete && b.complete };
  }
}

function topicAddress(topic: Hex | undefined): Address | null {
  if (!topic || topic.length !== 66) return null;
  return `0x${topic.slice(26)}` as Address;
}

function isLater(a: Log, b: Log): boolean {
  const ab = a.blockNumber ?? 0n;
  const bb = b.blockNumber ?? 0n;
  return ab !== bb ? ab > bb : (a.logIndex ?? 0) > (b.logIndex ?? 0);
}

// ------------------------------------------------------------------ batched reads

const MULTICALL_CHUNK = 150;

/**
 * Reads many view calls. With Multicall3 this is one eth_call per 150 reads, which keeps the public
 * RPC from rate-limiting the scan (it answered 24 of 46 single calls with HTTP 429 on 2026-12-10).
 * Without it, falls back to a few parallel single calls. A failed read is `null`.
 */
async function readMany(client: ScanClient, calls: ContractCall[], concurrency: number): Promise<(unknown | null)[]> {
  if (calls.length === 0) return [];
  if (client.multicall) {
    const out: (unknown | null)[] = [];
    for (let i = 0; i < calls.length; i += MULTICALL_CHUNK) {
      const part = calls.slice(i, i + MULTICALL_CHUNK);
      try {
        const res = await client.multicall({ contracts: part, allowFailure: true });
        for (const r of res) out.push(r.status === "success" ? (r.result ?? null) : null);
      } catch {
        for (let k = 0; k < part.length; k++) out.push(null);
      }
    }
    return out;
  }
  return mapLimit(calls, concurrency, async (c) => {
    try {
      return await client.readContract(c);
    } catch {
      return null;
    }
  });
}

// ------------------------------------------------------------------ scan

/** Runs `fn` over `items` with at most `limit` calls in flight, keeping the input order. */
async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export async function scanAddress(client: ScanClient, address: Address, options: ScanOptions = {}): Promise<ScanResult> {
  const owner = address.toLowerCase() as Address;
  const maxAllowanceChecks = options.maxAllowanceChecks ?? 50;
  const maxTokenBalances = options.maxTokenBalances ?? 30;
  const minRange = options.minLogRange ?? 50_000n;
  const concurrency = options.concurrency ?? 6;
  const unknowns: UnknownItem[] = [];

  const [nonce, hypeBalance, code, latestBlock] = await Promise.all([
    client.getTransactionCount({ address: owner }),
    client.getBalance({ address: owner }),
    client.getCode({ address: owner }),
    client.getBlockNumber(),
  ]);

  // EIP-7702: an EOA with delegated code starts with 0xef0100 and still has a private key.
  const codeHex = (code ?? "0x").toLowerCase();
  const account: AccountKind =
    codeHex === "0x" ? "EOA" : codeHex.startsWith("0xef0100") ? "EOA_DELEGATED" : "CONTRACT";

  let keyStatus: KeyStatus;
  if (account === "CONTRACT") keyStatus = "NO_KEY_CONTRACT";
  else if (nonce > 0) keyStatus = "PUBLIC_KEY_EXPOSED";
  else {
    keyStatus = "NOT_SEEN_ON_ELYSIUM";
    unknowns.push({
      code: "KEY_MAY_BE_EXPOSED_ELSEWHERE",
      message:
        "No transaction from this address on Elysium yet. Its public key may still be exposed by transactions on other chains or by signed messages.",
    });
  }

  // Approvals (ERC-20) and operator approvals (NFT collections), full history.
  const budget = () => ({ left: options.maxLogRequests ?? 32 });
  const [approvalSearch, operatorSearch, transferSearch] = await Promise.all([
    getLogsSplit(client, APPROVAL, { owner }, 0n, latestBlock, budget(), minRange),
    getLogsSplit(client, APPROVAL_FOR_ALL, { owner }, 0n, latestBlock, budget(), minRange),
    getLogsSplit(client, TRANSFER, { to: owner }, 0n, latestBlock, budget(), minRange),
  ]);
  if (!approvalSearch.complete || !operatorSearch.complete) {
    unknowns.push({
      code: "APPROVAL_LOGS_INCOMPLETE",
      message: "The RPC did not return the full approval history. Approvals outside the scanned blocks are unknown.",
    });
  }

  // Latest ERC-20 Approval per (token, spender). ERC-721 Approval has 4 topics: skip it.
  const latestApproval = new Map<string, Log>();
  for (const log of approvalSearch.logs) {
    if (log.topics.length !== 3) continue;
    const spender = topicAddress(log.topics[2]);
    if (!spender) continue;
    const k = `${log.address.toLowerCase()}:${spender}`;
    const prev = latestApproval.get(k);
    if (!prev || isLater(log, prev)) latestApproval.set(k, log);
  }
  const candidates = [...latestApproval.values()].filter((l) => l.data !== "0x" && BigInt(l.data) > 0n);
  if (candidates.length > maxAllowanceChecks) {
    unknowns.push({
      code: "ALLOWANCE_CHECK_LIMIT",
      message: `${candidates.length - maxAllowanceChecks} older approvals were not re-checked on-chain.`,
    });
  }
  candidates.sort((a, b) => (isLater(a, b) ? -1 : 1));
  const toCheck = candidates.slice(0, maxAllowanceChecks).map((log) => ({
    token: log.address.toLowerCase() as Address,
    spender: topicAddress(log.topics[2]) as Address,
    block: log.blockNumber ?? 0n,
  }));
  const allowances = await readMany(
    client,
    toCheck.map((c) => ({ address: c.token, abi: erc20Abi, functionName: "allowance", args: [owner, c.spender] })),
    concurrency,
  );
  const checked = toCheck.map((c, i) => ({ ...c, allowance: allowances[i] as bigint | null }));
  const approvals: ApprovalFinding[] = checked
    .filter((c) => c.allowance !== 0n) // revoked or used up since the event
    .map((c) => ({
      token: c.token,
      spender: c.spender,
      allowance: c.allowance,
      unlimited: c.allowance !== null && c.allowance >= UNLIMITED_THRESHOLD,
      lastApprovalBlock: c.block,
    }));

  const latestOperator = new Map<string, Log>();
  for (const log of operatorSearch.logs) {
    const operator = topicAddress(log.topics[2]);
    if (!operator) continue;
    const k = `${log.address.toLowerCase()}:${operator}`;
    const prev = latestOperator.get(k);
    if (!prev || isLater(log, prev)) latestOperator.set(k, log);
  }
  const opCandidates = [...latestOperator.values()]
    .filter((log) => log.data !== "0x" && BigInt(log.data) !== 0n)
    .map((log) => ({
      collection: log.address.toLowerCase() as Address,
      operator: topicAddress(log.topics[2]) as Address,
      block: log.blockNumber ?? 0n,
    }));
  const opStates = await readMany(
    client,
    opCandidates.map((o) => ({
      address: o.collection,
      abi: operatorAbi,
      functionName: "isApprovedForAll",
      args: [owner, o.operator],
    })),
    concurrency,
  );
  const operators: OperatorFinding[] = opCandidates
    .map((o, i) => ({
      collection: o.collection,
      operator: o.operator,
      approved: opStates[i] as boolean | null,
      lastEventBlock: o.block,
    }))
    .filter((o) => o.approved !== false);

  // Token balances: known tokens, tokens with approvals, tokens ever received.
  const tokenSet = new Set<string>((options.knownTokens ?? []).map((t) => t.toLowerCase()));
  for (const a of approvals) tokenSet.add(a.token);
  for (const log of transferSearch.logs) if (log.topics.length === 3) tokenSet.add(log.address.toLowerCase());
  if (!transferSearch.complete || tokenSet.size > maxTokenBalances) {
    unknowns.push({
      code: "TOKEN_LIST_INCOMPLETE",
      message: "Not every token this address may hold was checked.",
    });
  }
  const tokenList = [...tokenSet].slice(0, maxTokenBalances) as Address[];
  const balances = await readMany(
    client,
    tokenList.map((token) => ({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [owner] })),
    concurrency,
  );
  // A failed read means "not an ERC-20, or unreadable": ignored.
  const tokens: TokenBalance[] = tokenList
    .map((token, i) => ({ token, balance: balances[i] as bigint | null }))
    .filter((b): b is TokenBalance => typeof b.balance === "bigint" && b.balance > 0n);

  // Exposure Score: proven findings only.
  const scoreParts: { label: string; points: number }[] = [];
  if (keyStatus === "PUBLIC_KEY_EXPOSED") {
    scoreParts.push({ label: "Public key exposed on Elysium", points: SCORE.keyExposed });
    if (hypeBalance > 0n || tokens.length > 0) {
      scoreParts.push({ label: "Funds held under an exposed key", points: SCORE.exposedWithFunds });
    }
  }
  const unlimitedCount = approvals.filter((a) => a.unlimited).length;
  const approvalPoints = Math.min(
    SCORE.approvalsCap,
    unlimitedCount * SCORE.perUnlimitedApproval + operators.length * SCORE.perOperatorApproval,
  );
  if (approvalPoints > 0) {
    scoreParts.push({
      label: `${unlimitedCount} unlimited token approval(s), ${operators.length} collection-wide approval(s)`,
      points: approvalPoints,
    });
  }
  const exposureScore = Math.min(100, scoreParts.reduce((s, p) => s + p.points, 0));

  return {
    address: owner,
    chainId: options.chainId ?? 99901,
    scannedAt: new Date().toISOString(),
    latestBlock,
    account,
    nonce,
    keyStatus,
    hypeBalance,
    tokens,
    approvals,
    operators,
    exposureScore,
    scoreParts,
    unknowns,
  };
}

/** Sentence that must appear on every shared scorecard (blueprint section 5). */
export const SCORECARD_DISCLAIMER = "Counts only what we could see. Not found ≠ safe.";
