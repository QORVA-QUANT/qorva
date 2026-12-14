// Server side of Bridge: HYPE withdrawals from Elysium to HyperEVM, their status, and the claim
// transaction. Adapted from CAISSON's Bridge Companion (apps/caisson/src/lib/bridge.ts, the owner's own
// project, checked on chain 2026-11-27) for HYPE only (docs/BRIDGE-PLAN.md).
//
// Elysium is an Arbitrum Orbit chain with a BoLD rollup on HyperEVM. A withdrawal emits ArbSys.L2ToL1Tx on
// Elysium, becomes claimable once the rollup confirms an assertion covering it (86,400 HyperEVM blocks,
// about a day), and is then executed on HyperEVM's Outbox with a Merkle proof. Anyone may execute it; the
// money always goes to the withdrawal's destination. Only imported by route handlers.

import { elysium } from "@qorva/config";
import {
  createPublicClient,
  decodeAbiParameters,
  encodeFunctionData,
  getAddress,
  http,
  keccak256,
  pad,
  parseAbi,
  toHex,
  type Address,
  type Hex,
} from "viem";
import { BRIDGE } from "./bridgeAddresses";
import { hyperEvm } from "./chains";

type RawLog = { address: Address; topics: Hex[]; data: Hex; blockNumber: Hex; transactionHash?: Hex };

// Both public RPCs refuse bursts (-32005); viem retries those with a growing pause.
const ely = createPublicClient({ chain: elysium, transport: http(undefined, { retryCount: 4, retryDelay: 700 }) });
const hyper = createPublicClient({
  chain: hyperEvm,
  batch: { multicall: { wait: 16 } },
  transport: http(undefined, { retryCount: 4, retryDelay: 900 }),
});

const L2_TO_L1 = keccak256(toHex("L2ToL1Tx(address,address,uint256,uint256,uint256,uint256,uint256,uint256,bytes)"));
const ASSERTION_LAG = 3600; // seconds until a new Elysium block is covered by a posted assertion (estimate)

const rollupAbi = parseAbi([
  "function latestConfirmed() view returns (bytes32)",
  "function getAssertion(bytes32) view returns ((uint64 firstChildBlock, uint64 secondChildBlock, uint64 createdAtBlock, bool isFirstChild, uint8 status, bytes32 configHash))",
]);
const outboxAbi = parseAbi([
  "function roots(bytes32) view returns (bytes32)",
  "function isSpent(uint256) view returns (bool)",
  "function executeTransaction(bytes32[] proof, uint256 index, address l2Sender, address to, uint256 l2Block, uint256 l1Block, uint256 l2Timestamp, uint256 value, bytes data)",
]);
const nodeInterfaceAbi = parseAbi([
  "function constructOutboxProof(uint64 size, uint64 leaf) view returns (bytes32 send, bytes32 root, bytes32[] proof)",
]);

/** eth_getLogs over Elysium's whole history, halving the range whenever the RPC says there are too many. */
async function logsAll(
  filter: { address: Address; topics: (Hex | null)[] },
  from = 0n,
  to?: bigint,
): Promise<RawLog[]> {
  const end = to ?? (await ely.getBlockNumber());
  try {
    return (await ely.request({
      method: "eth_getLogs",
      params: [{ ...filter, fromBlock: `0x${from.toString(16)}`, toBlock: `0x${end.toString(16)}` }],
    })) as RawLog[];
  } catch (e) {
    const code =
      (e as { code?: number; cause?: { code?: number } }).code ?? (e as { cause?: { code?: number } }).cause?.code;
    if (code !== -32005 || end <= from) throw e;
    const mid = (from + end) / 2n;
    return [...(await logsAll(filter, from, mid)), ...(await logsAll(filter, mid + 1n, end))];
  }
}

export interface Confirmed {
  sendCount: string;
  sendRoot: Hex;
  confirmPeriodBlocks: number;
}

/**
 * The latest Elysium state confirmed on HyperEVM. BoLD keeps only an assertion hash; its creation block
 * holds the one AssertionCreated log (words 13 and 14: Elysium block hash and send root; word 5: the
 * confirm period), which is checked against the Outbox and against Elysium's own block header.
 */
export async function confirmedState(): Promise<Confirmed> {
  const latest = await hyper.readContract({ address: BRIDGE.rollup, abi: rollupAbi, functionName: "latestConfirmed" });
  const node = await hyper.readContract({
    address: BRIDGE.rollup,
    abi: rollupAbi,
    functionName: "getAssertion",
    args: [latest],
  });
  const block = `0x${node.createdAtBlock.toString(16)}` as Hex;
  const logs = (await hyper.request({
    method: "eth_getLogs",
    params: [{ address: BRIDGE.rollup, fromBlock: block, toBlock: block, topics: [null, latest] }],
  })) as RawLog[];
  const created = logs.find((l) => (l.data.length - 2) / 64 === 25);
  if (!created) throw new Error("The confirmed assertion could not be read.");
  const words = (created.data.slice(2).match(/.{64}/g) ?? []).map((w) => `0x${w}` as Hex);
  const [blockHash, sendRoot, period] = [words[13], words[14], Number(BigInt(words[5]))];

  const recorded = await hyper.readContract({
    address: BRIDGE.outbox,
    abi: outboxAbi,
    functionName: "roots",
    args: [sendRoot],
  });
  if (recorded.toLowerCase() !== blockHash.toLowerCase())
    throw new Error("Confirmation data does not match the Outbox.");
  const blk = (await ely.request({ method: "eth_getBlockByHash", params: [blockHash, false] })) as {
    sendCount: Hex;
    sendRoot: Hex;
  } | null;
  if (!blk || blk.sendRoot.toLowerCase() !== sendRoot.toLowerCase())
    throw new Error("The confirmed Elysium block does not match.");
  return { sendCount: BigInt(blk.sendCount).toString(), sendRoot, confirmPeriodBlocks: period };
}

export interface Withdrawal {
  position: string;
  txHash: Hex;
  timestamp: number;
  amount: string;
  status: "pending" | "claimable" | "claimed";
  /** unix seconds, an estimate, only while pending */
  claimableAt: number | null;
}

function decode(l: RawLog) {
  const [caller, arbBlockNum, ethBlockNum, timestamp, callvalue, data] = decodeAbiParameters(
    [
      { type: "address" },
      { type: "uint256" },
      { type: "uint256" },
      { type: "uint256" },
      { type: "uint256" },
      { type: "bytes" },
    ],
    l.data,
  );
  return {
    position: BigInt(l.topics[3]),
    destination: getAddress(`0x${l.topics[1].slice(26)}`),
    caller: getAddress(caller),
    arbBlockNum,
    ethBlockNum,
    timestamp,
    callvalue,
    data,
    txHash: (l.transactionHash ?? "0x") as Hex,
  };
}

/** HYPE withdrawals that pay `owner` on HyperEVM, newest first, with their status. */
export async function listWithdrawals(ownerInput: string): Promise<{ owner: Address; items: Withdrawal[] }> {
  const owner = getAddress(ownerInput);
  const [logs, confirmed] = await Promise.all([
    logsAll({ address: BRIDGE.arbSys, topics: [L2_TO_L1, pad(owner.toLowerCase() as Hex, { size: 32 })] }),
    confirmedState(),
  ]);
  const rows = logs
    .map(decode)
    .filter((d) => d.data === "0x" && d.callvalue > 0n)
    .sort((a, b) => Number(b.position - a.position));
  const spent = rows.length
    ? await hyper.multicall({
        allowFailure: false,
        contracts: rows.map(
          (r) => ({ address: BRIDGE.outbox, abi: outboxAbi, functionName: "isSpent", args: [r.position] }) as const,
        ),
      })
    : [];
  const sendCount = BigInt(confirmed.sendCount);
  const wait = confirmed.confirmPeriodBlocks + ASSERTION_LAG; // HyperEVM makes about one small block a second
  return {
    owner,
    items: rows.map((r, i) => {
      const status: Withdrawal["status"] = spent[i] ? "claimed" : r.position < sendCount ? "claimable" : "pending";
      return {
        position: r.position.toString(),
        txHash: r.txHash,
        timestamp: Number(r.timestamp),
        amount: r.callvalue.toString(),
        status,
        claimableAt: status === "pending" ? Number(r.timestamp) + wait : null,
      };
    }),
  };
}

export class NotClaimable extends Error {}

/**
 * The Outbox call that pays a withdrawal out on HyperEVM, with its Merkle proof against the latest
 * confirmed root, simulated before it is returned so a stale or already-claimed one never reaches a wallet.
 */
export async function claimTransaction(positionInput: string) {
  if (!/^\d{1,20}$/.test(positionInput)) throw new NotClaimable("That is not a withdrawal number.");
  const position = BigInt(positionInput);
  const [log] = (await ely.request({
    method: "eth_getLogs",
    params: [
      {
        address: BRIDGE.arbSys,
        fromBlock: "0x0",
        toBlock: "latest",
        topics: [L2_TO_L1, null, null, pad(toHex(position), { size: 32 })],
      },
    ],
  })) as RawLog[];
  if (!log) throw new NotClaimable("No withdrawal with this number on Elysium.");
  const d = decode(log);
  const confirmed = await confirmedState();
  const size = BigInt(confirmed.sendCount);
  if (position >= size) throw new NotClaimable("Not confirmed on HyperEVM yet. The bridge waits about a day.");

  // NodeInterface is virtual: it answers a direct call only, never one through Multicall3
  const [, root, proof] = await ely.readContract({
    address: BRIDGE.nodeInterface,
    abi: nodeInterfaceAbi,
    functionName: "constructOutboxProof",
    args: [size, position],
  });
  if (root.toLowerCase() !== confirmed.sendRoot.toLowerCase())
    throw new NotClaimable("The proof is not ready yet. Try again shortly.");
  if (await hyper.readContract({ address: BRIDGE.outbox, abi: outboxAbi, functionName: "isSpent", args: [position] }))
    throw new NotClaimable("This withdrawal has already been claimed.");

  const args = [
    proof,
    position,
    d.caller,
    d.destination,
    d.arbBlockNum,
    d.ethBlockNum,
    d.timestamp,
    d.callvalue,
    d.data,
  ] as const;
  await hyper.simulateContract({
    account: "0x000000000000000000000000000000000000bEEF",
    address: BRIDGE.outbox,
    abi: outboxAbi,
    functionName: "executeTransaction",
    args,
  });
  return {
    to: BRIDGE.outbox,
    data: encodeFunctionData({ abi: outboxAbi, functionName: "executeTransaction", args }),
    destination: d.destination,
    amount: d.callvalue.toString(),
  };
}
