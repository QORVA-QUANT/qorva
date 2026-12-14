// The list behind "Launched on QORVA" (src/app/api/launches). Only imported by route handlers.
//
// A token is listed when a launch sent from this site is reported, and only after the chain confirms
// it: the transaction succeeded, went to Montra's LaunchFactory (as Montra's registry names it), ends
// with QORVA's builder code, and the factory logged TokenLaunched. Nobody can list a token by claiming
// it. Montra's builder API (`/api/builders/qorva/launches`) is merged in once the code is registered, so
// a launch whose page was closed before it reported still shows up.

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { elysium } from "@qorva/config";
import { createPublicClient, http, isHash, parseAbi, parseEventLogs, stringToHex, type Address, type Hash } from "viem";
import { builderSuffix, BUILDER_CODE } from "./launch";
import { montraRegistryAbi } from "./montraAbi";
import { MONTRA_REGISTRY } from "./trade";

export interface LaunchRecord {
  token: Address;
  poolId: string;
  creator: Address | null;
  tx: Hash | null;
  /** unix milliseconds */
  launchedAt: number;
  /** "site": reported here and checked on chain; "montra": from Montra's builder statement */
  source: "site" | "montra";
}

const ely = createPublicClient({ chain: elysium, transport: http(undefined, { retryCount: 3, retryDelay: 700 }) });

const launchedEvent = parseAbi([
  "event TokenLaunched(address indexed token, address indexed creator, bytes32 indexed poolId, uint256 configId, address quote, bool quoteIsCurrency0, uint256 supply, int24 startTick, address feeRecipient, bool feeLocked, uint256 firstBuyIn, uint256 firstBuyOut)",
]);

// One small JSON file. QORVA_DATA_DIR points it somewhere that survives a redeploy (on the VPS).
const FILE = path.join(process.env.QORVA_DATA_DIR || path.join(process.cwd(), ".data"), "qorva-launches.json");

const g = globalThis as unknown as { __qorvaLaunched?: Promise<LaunchRecord[]> };

function load(): Promise<LaunchRecord[]> {
  g.__qorvaLaunched ??= readFile(FILE, "utf8")
    .then((s) => JSON.parse(s) as LaunchRecord[])
    .catch(() => []);
  return g.__qorvaLaunched;
}

async function save(list: LaunchRecord[]) {
  await mkdir(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.tmp`;
  await writeFile(tmp, JSON.stringify(list, null, 1));
  await rename(tmp, FILE);
  g.__qorvaLaunched = Promise.resolve(list);
}

export class NotQorvaLaunch extends Error {}

let factoryAt: Promise<Address> | null = null;
const factory = () =>
  (factoryAt ??= ely
    .readContract({
      address: MONTRA_REGISTRY,
      abi: montraRegistryAbi,
      functionName: "get",
      args: [stringToHex("factory", { size: 32 })],
    })
    .catch((e) => {
      factoryAt = null;
      throw e;
    }));

/** Checks one reported launch on chain and lists its token. Reporting the same launch twice is harmless. */
export async function recordLaunch(tx: string): Promise<LaunchRecord> {
  if (!isHash(tx)) throw new NotQorvaLaunch("not a transaction hash");
  const list = await load();
  const known = list.find((r) => r.tx?.toLowerCase() === tx.toLowerCase());
  if (known) return known;

  const [f, receipt, sent] = await Promise.all([
    factory(),
    ely.getTransactionReceipt({ hash: tx }),
    ely.getTransaction({ hash: tx }),
  ]);
  if (receipt.status !== "success") throw new NotQorvaLaunch("the transaction did not succeed");
  if (sent.to?.toLowerCase() !== f.toLowerCase()) throw new NotQorvaLaunch("not sent to Montra's LaunchFactory");
  if (!sent.input.toLowerCase().endsWith(builderSuffix().slice(2).toLowerCase()))
    throw new NotQorvaLaunch(`not launched with the ${BUILDER_CODE} code`);
  const [ev] = parseEventLogs({
    abi: launchedEvent,
    eventName: "TokenLaunched",
    logs: receipt.logs.filter((l) => l.address.toLowerCase() === f.toLowerCase()),
  });
  if (!ev) throw new NotQorvaLaunch("no launch in this transaction");

  const block = await ely.getBlock({ blockNumber: receipt.blockNumber });
  const rec: LaunchRecord = {
    token: ev.args.token,
    poolId: ev.args.poolId,
    creator: ev.args.creator,
    tx,
    launchedAt: Number(block.timestamp) * 1000,
    source: "site",
  };
  const fresh = (await load()).filter((r) => r.token.toLowerCase() !== rec.token.toLowerCase());
  await save([rec, ...fresh]);
  return rec;
}

// Montra's statement of launches credited to our code: 404 until the code is registered.
let montra: { at: number; list: LaunchRecord[] } | null = null;

async function fromMontra(): Promise<LaunchRecord[]> {
  if (montra && Date.now() - montra.at < 60_000) return montra.list;
  try {
    const res = await fetch(`https://api.montramarkets.xyz/api/builders/${BUILDER_CODE}/launches?limit=100`, {
      headers: { accept: "application/json", "user-agent": "qorva-web" },
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    const body = res.ok
      ? ((await res.json()) as { launches?: { token: string; poolId: string; launchedAt: number; txHash: string }[] })
      : {};
    const list: LaunchRecord[] = (body.launches ?? []).map((l) => ({
      token: l.token as Address,
      poolId: l.poolId,
      creator: null,
      tx: l.txHash as Hash,
      launchedAt: l.launchedAt,
      source: "montra",
    }));
    montra = { at: Date.now(), list };
    return list;
  } catch {
    return montra?.list ?? [];
  }
}

/** Every token launched from QORVA, newest first. */
export async function listLaunches(): Promise<LaunchRecord[]> {
  const [mine, theirs] = await Promise.all([load(), fromMontra()]);
  const byToken = new Map<string, LaunchRecord>();
  for (const r of [...theirs, ...mine])
    byToken.set(r.token.toLowerCase(), { ...byToken.get(r.token.toLowerCase()), ...r });
  return [...byToken.values()].sort((a, b) => b.launchedAt - a.launchedAt);
}
