import { test } from "node:test";
import assert from "node:assert/strict";
import { createPublicClient, http, pad, toHex, type Address, type Hex, type Log } from "viem";
import { scanAddress, SCORE, UNLIMITED_THRESHOLD, type ScanClient } from "../src/index.ts";
import { elysium, KNOWN_TOKENS } from "../../config/src/index.ts";

const ME = "0x00000000000000000000000000000000000000a1" as Address;
const TOKEN_A = "0x00000000000000000000000000000000000000aa" as Address;
const TOKEN_B = "0x00000000000000000000000000000000000000bb" as Address;
const NFT = "0x00000000000000000000000000000000000000cc" as Address;
const SPENDER_1 = "0x0000000000000000000000000000000000000051" as Address;
const SPENDER_2 = "0x0000000000000000000000000000000000000052" as Address;
const MAX = (1n << 256n) - 1n;

const t = (a: Address): Hex => pad(a, { size: 32 });
let logIndex = 0;
function log(event: "Approval" | "ApprovalForAll" | "Transfer", address: Address, topics: Hex[], value: bigint, block: bigint): Log {
  return {
    address,
    topics: [event as unknown as Hex, ...topics] as [Hex, ...Hex[]],
    data: toHex(value, { size: 32 }),
    blockNumber: block,
    logIndex: logIndex++,
  } as unknown as Log;
}

interface FakeChain {
  nonce: number;
  hype: bigint;
  code?: Hex;
  logs: Log[];
  allowance: Record<string, bigint | "throw">;
  balances: Record<string, bigint>;
  operator: Record<string, boolean>;
  failRangesAbove?: bigint;
  getLogsCalls?: number;
}

function fakeClient(c: FakeChain): ScanClient {
  return {
    getTransactionCount: async () => c.nonce,
    getBalance: async () => c.hype,
    getCode: async () => c.code,
    getBlockNumber: async () => 1_000_000n,
    getLogs: async ({ event, fromBlock, toBlock }) => {
      c.getLogsCalls = (c.getLogsCalls ?? 0) + 1;
      if (c.failRangesAbove !== undefined && toBlock - fromBlock > c.failRangesAbove) throw new Error("range too large");
      const name = (event as { name: string }).name;
      return c.logs.filter(
        (l) => (l.topics[0] as unknown as string) === name && l.blockNumber! >= fromBlock && l.blockNumber! <= toBlock,
      );
    },
    readContract: async ({ address, functionName, args }) => {
      const a = address.toLowerCase();
      if (functionName === "allowance") {
        const v = c.allowance[`${a}:${(args![1] as string).toLowerCase()}`];
        if (v === "throw") throw new Error("revert");
        return v ?? 0n;
      }
      if (functionName === "balanceOf") return c.balances[a] ?? 0n;
      if (functionName === "isApprovedForAll") return c.operator[`${a}:${(args![1] as string).toLowerCase()}`] ?? false;
      throw new Error("unknown fn");
    },
  };
}

const empty = (): FakeChain => ({ nonce: 0, hype: 0n, logs: [], allowance: {}, balances: {}, operator: {} });

test("fresh address: NOT_SEEN_ON_ELYSIUM, score 0, and an explicit unknown (never 'safe')", async () => {
  const r = await scanAddress(fakeClient(empty()), ME);
  assert.equal(r.keyStatus, "NOT_SEEN_ON_ELYSIUM");
  assert.equal(r.account, "EOA");
  assert.equal(r.exposureScore, 0);
  assert.ok(r.unknowns.some((u) => u.code === "KEY_MAY_BE_EXPOSED_ELSEWHERE"));
});

test("exposed key with funds and one live unlimited approval", async () => {
  const c = empty();
  c.nonce = 12;
  c.hype = 5n;
  c.logs.push(log("Approval", TOKEN_A, [t(ME), t(SPENDER_1)], MAX, 10n));
  c.allowance[`${TOKEN_A}:${SPENDER_1}`] = MAX;
  c.balances[TOKEN_A] = 7n;
  const r = await scanAddress(fakeClient(c), ME);
  assert.equal(r.keyStatus, "PUBLIC_KEY_EXPOSED");
  assert.equal(r.approvals.length, 1);
  assert.equal(r.approvals[0].unlimited, true);
  assert.deepEqual(r.tokens, [{ token: TOKEN_A, balance: 7n }]);
  assert.equal(r.exposureScore, SCORE.keyExposed + SCORE.exposedWithFunds + SCORE.perUnlimitedApproval);
  assert.ok(!r.unknowns.some((u) => u.code === "KEY_MAY_BE_EXPOSED_ELSEWHERE"));
});

test("a later Approval of 0 (revoke) wins over an older unlimited one", async () => {
  const c = empty();
  c.nonce = 3;
  c.logs.push(log("Approval", TOKEN_A, [t(ME), t(SPENDER_1)], MAX, 10n));
  c.logs.push(log("Approval", TOKEN_A, [t(ME), t(SPENDER_1)], 0n, 20n));
  c.allowance[`${TOKEN_A}:${SPENDER_1}`] = MAX; // would be wrong to look; the revoke is newer
  const r = await scanAddress(fakeClient(c), ME);
  assert.equal(r.approvals.length, 0);
});

test("the live allowance decides: used-up approvals are dropped, small ones are not 'unlimited'", async () => {
  const c = empty();
  c.nonce = 3;
  c.logs.push(log("Approval", TOKEN_A, [t(ME), t(SPENDER_1)], MAX, 10n));
  c.logs.push(log("Approval", TOKEN_B, [t(ME), t(SPENDER_2)], MAX, 11n));
  c.allowance[`${TOKEN_A}:${SPENDER_1}`] = 0n;
  c.allowance[`${TOKEN_B}:${SPENDER_2}`] = UNLIMITED_THRESHOLD - 1n;
  const r = await scanAddress(fakeClient(c), ME);
  assert.equal(r.approvals.length, 1);
  assert.equal(r.approvals[0].token, TOKEN_B);
  assert.equal(r.approvals[0].unlimited, false);
});

test("an allowance that cannot be read stays listed as unknown amount", async () => {
  const c = empty();
  c.nonce = 1;
  c.logs.push(log("Approval", TOKEN_A, [t(ME), t(SPENDER_1)], MAX, 10n));
  c.allowance[`${TOKEN_A}:${SPENDER_1}`] = "throw";
  const r = await scanAddress(fakeClient(c), ME);
  assert.equal(r.approvals.length, 1);
  assert.equal(r.approvals[0].allowance, null);
  assert.equal(r.approvals[0].unlimited, false);
});

test("ERC-721 Approval events (4 topics) are ignored; live ApprovalForAll counts", async () => {
  const c = empty();
  c.nonce = 1;
  c.logs.push(log("Approval", NFT, [t(ME), t(SPENDER_1), pad("0x05", { size: 32 })], 0n, 10n));
  c.logs.push(log("ApprovalForAll", NFT, [t(ME), t(SPENDER_2)], 1n, 11n));
  c.operator[`${NFT}:${SPENDER_2}`] = true;
  const r = await scanAddress(fakeClient(c), ME);
  assert.equal(r.approvals.length, 0);
  assert.equal(r.operators.length, 1);
  assert.equal(r.exposureScore, SCORE.keyExposed + SCORE.perOperatorApproval);
});

test("contract accounts have no key; EIP-7702 delegated accounts still do", async () => {
  const c = empty();
  c.code = "0x6080604052";
  assert.equal((await scanAddress(fakeClient(c), ME)).keyStatus, "NO_KEY_CONTRACT");
  c.code = "0xef0100000000000000000000000000000000000000ff";
  c.nonce = 2;
  const r = await scanAddress(fakeClient(c), ME);
  assert.equal(r.account, "EOA_DELEGATED");
  assert.equal(r.keyStatus, "PUBLIC_KEY_EXPOSED");
});

test("a refused log search is split into smaller ranges", async () => {
  const c = empty();
  c.nonce = 1;
  c.failRangesAbove = 300_000n;
  c.logs.push(log("Approval", TOKEN_A, [t(ME), t(SPENDER_1)], MAX, 900_000n));
  c.allowance[`${TOKEN_A}:${SPENDER_1}`] = MAX;
  const r = await scanAddress(fakeClient(c), ME);
  assert.equal(r.approvals.length, 1);
  assert.ok(!r.unknowns.some((u) => u.code === "APPROVAL_LOGS_INCOMPLETE"));
});

test("when the RPC refuses even small ranges, approvals are reported as unknown, not absent", async () => {
  const c = empty();
  c.nonce = 1;
  c.failRangesAbove = 10n;
  const r = await scanAddress(fakeClient(c), ME, { maxLogRequests: 8 });
  assert.ok(r.unknowns.some((u) => u.code === "APPROVAL_LOGS_INCOMPLETE"));
});

test("reads go through multicall when the client has it (one call instead of many)", async () => {
  const c = empty();
  c.nonce = 2;
  c.hype = 1n;
  c.logs.push(log("Approval", TOKEN_A, [t(ME), t(SPENDER_1)], MAX, 10n));
  c.logs.push(log("Approval", TOKEN_B, [t(ME), t(SPENDER_2)], MAX, 11n));
  c.allowance[`${TOKEN_A}:${SPENDER_1}`] = MAX;
  c.allowance[`${TOKEN_B}:${SPENDER_2}`] = "throw";
  c.balances[TOKEN_A] = 3n;
  const base = fakeClient(c);
  let singleReads = 0;
  let multicalls = 0;
  const client: ScanClient = {
    ...base,
    readContract: async (args) => {
      singleReads++;
      return base.readContract(args);
    },
    multicall: async ({ contracts }) => {
      multicalls++;
      return Promise.all(
        contracts.map(async (call) => {
          try {
            return { status: "success" as const, result: await base.readContract(call) };
          } catch {
            return { status: "failure" as const };
          }
        }),
      );
    },
  };
  const r = await scanAddress(client, ME);
  assert.equal(singleReads, 0);
  assert.ok(multicalls >= 2 && multicalls <= 3, `multicalls ${multicalls}`);
  assert.equal(r.approvals.length, 2);
  assert.equal(r.approvals.find((a) => a.token === TOKEN_B)?.allowance, null);
  assert.deepEqual(r.tokens, [{ token: TOKEN_A, balance: 3n }]);
  assert.equal(r.exposureScore, SCORE.keyExposed + SCORE.exposedWithFunds + SCORE.perUnlimitedApproval);
});

test("score is capped at 100", async () => {
  const c = empty();
  c.nonce = 1;
  c.hype = 1n;
  for (let i = 0; i < 9; i++) {
    const spender = pad(toHex(0x60 + i), { size: 20 }) as Address;
    c.logs.push(log("Approval", TOKEN_A, [t(ME), t(spender)], MAX, BigInt(100 + i)));
    c.allowance[`${TOKEN_A}:${spender}`] = MAX;
  }
  const r = await scanAddress(fakeClient(c), ME);
  assert.equal(r.exposureScore, 100);
});

// Opt-in live check against the public Elysium RPC (read-only): QORVA_LIVE=1
test("live: Elysium RPC scan of a public active address", { skip: process.env.QORVA_LIVE !== "1" }, async () => {
  const client = createPublicClient({ chain: elysium, transport: http(undefined, { batch: false }) });
  const sample = "0xe2331dbca6d3b168322be7526741a3ea68022cc7" as Address;
  const t0 = performance.now();
  const r = await scanAddress(client as unknown as ScanClient, sample, { knownTokens: [KNOWN_TOKENS.WHYPE] });
  console.log(
    `  live scan ${Math.round(performance.now() - t0)} ms: nonce ${r.nonce}, key ${r.keyStatus}, ` +
      `${r.approvals.length} live approvals (${r.approvals.filter((a) => a.unlimited).length} unlimited), ` +
      `${r.tokens.length} tokens, score ${r.exposureScore}, unknowns [${r.unknowns.map((u) => u.code).join(", ")}]`,
  );
  assert.equal(r.keyStatus, "PUBLIC_KEY_EXPOSED");
});
