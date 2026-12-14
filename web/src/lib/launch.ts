// The chain side of Launch: a new token on Montra, sent from this site. QORVA has no launch contract of
// its own: the visitor's wallet calls Montra's LaunchFactory directly (launchWith), with QORVA's builder
// code on the end of the calldata (ERC-8021; the factory never reads it). The menu is read from Montra's
// terms book on chain and checked again right before signing. docs/LAUNCH-PLAN.md.

import {
  BaseError,
  decodeErrorResult,
  isAddress,
  parseAbi,
  parseEventLogs,
  stringToHex,
  toHex,
  zeroAddress,
  zeroHash,
  type Address,
  type Hash,
  type Hex,
  type TransactionReceipt,
} from "viem";
import { montraHookErrorsAbi, montraRegistryAbi } from "./montraAbi";
import { publicClient } from "./rpc";
import { OFFICIAL, STOCKS } from "./swapTokens";
import { explain, MONTRA_REGISTRY, montraAddresses, readPool, roomy, wallet } from "./trade";

// ---------------------------------------------------------------- QORVA's part

/** QORVA's code in Montra's builder programme: it rides on the end of every launch sent from here. */
export const BUILDER_CODE = "qorva";

/** ERC-8021: the code's ASCII, its length in one byte, schema 0, then the 16-byte marker. */
export function builderSuffix(code = BUILDER_CODE): Hex {
  const ascii = stringToHex(code).slice(2);
  const len = code.length.toString(16).padStart(2, "0");
  return `0x${ascii}${len}00${"8021".repeat(8)}`;
}

/**
 * QORVA's own slot in a creator's fee split. Off today (0): QORVA takes nothing from a creator's fees.
 * Turning it on needs both values; Montra's terms allow at most 20%, always shown to the creator.
 */
const SLOT_BPS = Math.min(2000, Math.max(0, Math.floor(Number(process.env.NEXT_PUBLIC_QORVA_LAUNCH_SLOT_BPS) || 0)));
const SLOT_TO = process.env.NEXT_PUBLIC_QORVA_LAUNCH_SLOT_TO ?? "";
export const qorvaSlot = SLOT_BPS > 0 && isAddress(SLOT_TO) ? { bps: SLOT_BPS, to: SLOT_TO as Address } : null;

/** Montra's name for "the token's holders" as a fee recipient. */
export const HOLDERS: Address = "0x0000000000000000000000000000000000000001";

// ---------------------------------------------------------------- Montra's contracts

// Since 12 Dec 2026 every launch is sent as launchWith(params, choice): the terms (fee tier, anti-snipe
// window, shape, opening) are named by the ids of Montra's terms book, the factory's terms().
// montramarkets.xyz/docs/launch-with
const factoryAbi = parseAbi([
  "struct Socials { string telegram; string twitter; string discord; string website; string extra; }",
  "struct Profile { string logo; string description; Socials socials; }",
  "struct Permit { uint256 deadline; uint8 v; bytes32 r; bytes32 s; }",
  "struct LaunchParams { string name; string symbol; string metadataURI; Profile profile; uint256 configId; uint256 supply; bytes32 salt; address[] feeRecipients; uint16[] feeShares; uint256 firstBuyAmount; uint256 firstBuyMinOut; Permit permit; }",
  "struct Choice { address quote; uint8 epoch; uint8 shape; uint8 tier; uint8 window; int24 openTick; uint24 slackTicks; bytes32 ext; }",
  "function launchWith(LaunchParams p, Choice c) payable returns (address token, bytes32 poolId)",
  "function launchFee() view returns (uint256)",
  "function launchEnabled() view returns (bool)",
  "function terms() view returns (address)",
  "event TokenLaunched(address indexed token, address indexed creator, bytes32 indexed poolId, uint256 configId, address quote, bool quoteIsCurrency0, uint256 supply, int24 startTick, address feeRecipient, bool feeLocked, uint256 firstBuyIn, uint256 firstBuyOut)",
  "error ConfigDisabled()",
  "error EmptyString()",
  "error FirstBuySlippage(uint256 received, uint256 minimum)",
  "error IncorrectValue()",
  "error InsufficientBalance(uint256 balance, uint256 needed)",
  "error InvalidConfigId()",
  "error InvalidFeeRecipient()",
  "error InvalidFeeRoute()",
  "error LaunchesPaused()",
  "error QuoteNotEnabled(address quote)",
  "error SupplyNotWholeCoins(uint256 supply)",
  "error SupplyOutOfRange(uint256 supply)",
  "error ChoiceMismatch()",
  "error FailedDeployment()",
]);

const bookAbi = parseAbi([
  "struct Choice { address quote; uint8 epoch; uint8 shape; uint8 tier; uint8 window; int24 openTick; uint24 slackTicks; bytes32 ext; }",
  "struct Line { uint16 menuId; int24 openTick; int24 centreTick; uint40 movedAt; uint8 status; uint8 railId; uint128 pushFloor; }",
  "struct QuoteMenu { uint8 shapeId; uint64 supplyMinCoins; uint64 supplyMaxCoins; uint32 tierMask; uint32 windowMask; bool exists; }",
  "struct Shape { address liquidityPolicy; bool liquiditySealed; uint32 streamDuration; uint16 pushBountyBps; int24 tickSpacing; uint32 moduleSetId; uint24 graduationTicks; uint24 lpLineTicks; bool exists; }",
  "struct Tier { uint24 totalFeePips; uint24 totalFeeMinPips; uint24 protocolFeePips; uint24 lpFeePips; bool exists; }",
  "struct Window { uint24 startPips; uint32 length; bool exists; }",
  "struct Recipe { uint256 moduleSetId; address quote; uint256 baseSupply; int24 tickSpacing; int24 startTick; uint24 graduationTicks; uint24 lpLineTicks; uint24 totalFeePips; uint24 totalFeeMinPips; uint24 protocolFeePips; uint24 lpFeePips; uint24 earlyBuyFeeStartPips; uint32 earlyBuyFeeWindow; address liquidityPolicy; bool liquiditySealed; uint32 streamDuration; uint16 pushBountyBps; uint128 pushFloor; bool enabled; bool exists; }",
  "struct Seed { int24 tickLower; int24 tickUpper; uint128 liquidity; }",
  "function EPOCH() view returns (uint8)",
  "function paused() view returns (bool)",
  "function quote(address asset) view returns (Line)",
  "function menuOf(address asset) view returns (Line q, QuoteMenu m, Shape s, Tier[] offeredTiers, uint8[] tierIds, Window[] offeredWindows, uint8[] windowIds, bool plain)",
  "function preview(Choice c, uint256 supply, address creator, address[] feeRecipients) view returns (Recipe cfg, int24 startTick, Seed seed)",
  "function predictToken(address sender, bytes32 salt, uint8 shapeId) view returns (address)",
  "error BookPaused()",
  "error OpeningMoved(int24 current)",
  "error QuotePaused()",
  "error QuoteRetired()",
  "error NotListed()",
  "error TierNotOffered()",
  "error WindowNotOffered()",
  "error SupplyNotOffered()",
  "error WrongEpoch(uint8 epoch)",
  "error UnknownExtension()",
  "error ShapeMoved()",
  "error Stale()",
]);

const lensAbi = parseAbi(["function creatorClaimable(address hook, bytes32 poolId) view returns (uint256)"]);

const hookAbi = parseAbi([
  "function claim(bytes32 poolId, address to) returns (uint256 amount)",
  "function recipientOf(bytes32 poolId) view returns (address)",
]);

const registryAt = (name: string) =>
  publicClient.readContract({
    address: MONTRA_REGISTRY,
    abi: montraRegistryAbi,
    functionName: "get",
    args: [stringToHex(name, { size: 32 })],
  });

let factoryAt: Promise<Address> | null = null;

/** The factory as Montra's registry names it. */
export function montraFactory() {
  factoryAt ??= registryAt("factory").catch((e) => {
    factoryAt = null;
    throw e;
  });
  return factoryAt;
}

// ---------------------------------------------------------------- the menu

export const FEE_TIERS = [10_000, 20_000, 30_000, 50_000, 100_000] as const; // pips: 1% … 10%
export const WINDOWS = [0, 5, 10, 30, 60, 300, 900, 1800] as const; // anti-snipe seconds

/** One fee tier with one anti-snipe window, as HYPE's menu in the terms book offers it. */
export interface Row {
  /** the book's ids */
  tier: number;
  window: number;
  /** anti-snipe length in seconds (0 = none) */
  seconds: number;
  feePips: number;
  protocolPips: number;
  lpPips: number;
  graduationTicks: number;
  lpLineTicks: number;
  openingUsd: number | null;
}

export interface Menu {
  factory: Address;
  /** the terms book (the factory's terms(), held to the registry's) and its epoch */
  book: Address;
  epoch: number;
  shape: number;
  /** HYPE's opening now: the tick a billion tokens open at */
  openTick: number;
  /** by `${feePips}:${seconds}` */
  rows: Map<string, Row>;
  launchFee: bigint;
  /** why launches cannot be sent from here right now, or null when they can */
  closed: string | null;
}

export const rowKey = (feePips: number, seconds: number) => `${feePips}:${seconds}`;

/** Graduation's distance above the opening price, from its tick count (28,200 ticks ≈ 16.8×). */
export const lineMultiple = (ticks: number) => 1.0001 ** ticks;

/** HYPE in a pool opening at `openTick` with a billion tokens: HYPE is currency 0, so a token is 1/1.0001^tick. */
const openingHype = (openTick: number) => 1e9 / 1.0001 ** openTick;

async function hypeUsd(): Promise<number | null> {
  try {
    const r = await fetch("/api/hl?m=@107");
    const j = (await r.json()) as { mids?: Record<string, number> };
    return j.mids?.["@107"] ?? null;
  } catch {
    return null;
  }
}

/**
 * HYPE's launch menu, read from the chain itself: the factory's terms book (held to the registry's), its
 * epoch, and menuOf(HYPE) for the shape, the opening and the tiers and windows offered. Montra's API is not
 * needed for any of it; Hyperliquid's HYPE price only turns the opening into dollars.
 */
export async function readMenu(): Promise<Menu> {
  const factory = await montraFactory();
  const [book, named, open, launchFee, usd] = await Promise.all([
    publicClient.readContract({ address: factory, abi: factoryAbi, functionName: "terms" }),
    registryAt("terms"),
    publicClient.readContract({ address: factory, abi: factoryAbi, functionName: "launchEnabled" }),
    publicClient.readContract({ address: factory, abi: factoryAbi, functionName: "launchFee" }),
    hypeUsd(),
  ]);
  if (book === zeroAddress || book.toLowerCase() !== named.toLowerCase())
    throw new Error("Montra's factory and registry name different terms books. Launch is paused.");
  const [epoch, paused, menu] = await Promise.all([
    publicClient.readContract({ address: book, abi: bookAbi, functionName: "EPOCH" }),
    publicClient.readContract({ address: book, abi: bookAbi, functionName: "paused" }),
    publicClient.readContract({ address: book, abi: bookAbi, functionName: "menuOf", args: [zeroAddress] }),
  ]);
  const [line, m, shape, tiers, tierIds, windows, windowIds, plain] = menu;
  const offered = [
    ...(plain ? [{ id: 0, seconds: 0 }] : []),
    ...windows.map((w, i) => ({ id: windowIds[i], seconds: w.length })),
  ];
  const openingUsd = usd ? openingHype(line.openTick) * usd : null;
  const rows = new Map<string, Row>();
  tiers.forEach((t, i) => {
    for (const w of offered)
      rows.set(rowKey(t.totalFeePips, w.seconds), {
        tier: tierIds[i],
        window: w.id,
        seconds: w.seconds,
        feePips: t.totalFeePips,
        protocolPips: t.protocolFeePips,
        lpPips: t.lpFeePips,
        graduationTicks: shape.graduationTicks,
        lpLineTicks: shape.lpLineTicks,
        openingUsd,
      });
  });
  const closed =
    !open || paused
      ? "Montra has paused new launches."
      : !m.exists
        ? "Montra offers no HYPE launches right now."
        : null;
  return { factory, book, epoch, shape: m.shapeId, openTick: line.openTick, rows, launchFee, closed };
}

/** The choice a launch names: HYPE, the book's epoch and ids, and the opening shown, allowed to move ~2%. */
export const choiceOf = (menu: Menu, row: Row) => ({
  quote: zeroAddress,
  epoch: menu.epoch,
  shape: menu.shape,
  tier: row.tier,
  window: row.window,
  openTick: menu.openTick,
  slackTicks: 200, // what Montra's own site sends: a pricer's step between the press and the block still lands
  ext: zeroHash,
});

// ---------------------------------------------------------------- the first buy

export interface Seed {
  startTick: number;
  liquidity: bigint;
}

async function preview(menu: Menu, row: Row, creator: Address, recipients: readonly Address[]): Promise<Seed> {
  const [, startTick, seed] = await publicClient.readContract({
    address: menu.book,
    abi: bookAbi,
    functionName: "preview",
    args: [choiceOf(menu, row), 0n, creator, recipients],
  });
  return { startTick, liquidity: seed.liquidity };
}

/** The pool a launch on this row would open on (for the form's estimate; nothing is signed). */
export const readSeed = (menu: Menu, row: Row) => preview(menu, row, zeroAddress, []);

export type Gate =
  | { ok: true; launchFee: bigint; seed: Seed }
  | { ok: false; reason: string; /** the menu changed: read it again before anything else */ stale?: boolean };

/**
 * Right before signing, the terms as the chain holds them: launches open, the same book, HYPE's opening
 * where the form showed it (if it moved, the form shows the new one instead of sending the old), and the
 * book's own preview of this exact launch, which refuses where the launch would.
 */
export async function checkChoice(
  menu: Menu,
  row: Row,
  creator: Address,
  recipients: readonly Address[],
): Promise<Gate> {
  const [book, open, launchFee, line] = await Promise.all([
    publicClient.readContract({ address: menu.factory, abi: factoryAbi, functionName: "terms" }),
    publicClient.readContract({ address: menu.factory, abi: factoryAbi, functionName: "launchEnabled" }),
    publicClient.readContract({ address: menu.factory, abi: factoryAbi, functionName: "launchFee" }),
    publicClient.readContract({ address: menu.book, abi: bookAbi, functionName: "quote", args: [zeroAddress] }),
  ]);
  if (!open) return { ok: false, reason: "Montra has paused new launches." };
  if (book.toLowerCase() !== menu.book.toLowerCase())
    return { ok: false, reason: "Montra changed its launch terms. The form has been refreshed.", stale: true };
  if (line.openTick !== menu.openTick)
    return {
      ok: false,
      reason: "HYPE's opening price moved a little. The numbers are refreshed: check them and press Launch again.",
      stale: true,
    };
  try {
    return { ok: true, launchFee, seed: await preview(menu, row, creator, recipients) };
  } catch (e) {
    return { ok: false, reason: explainLaunch(e), stale: true };
  }
}

/**
 * Tokens a first buy gets. It is the pool's very first trade, inside the launch's own transaction, so
 * nothing can move the price before it: the whole fee comes off the HYPE paid (below the LP line the hook
 * takes all of it), then the HYPE walks down the seed's one position (HYPE is currency 0, so the price
 * falls as tokens leave). Checked against Montra's factory 2026-12-12: within 0.1% of what it delivers.
 */
export function firstBuyOut(seed: Seed, feePips: number, amount: bigint) {
  if (amount <= 0n) return 0n;
  const net = Number(amount) * (1 - feePips / 1_000_000);
  const L = Number(seed.liquidity);
  const s0 = Math.sqrt(1.0001 ** seed.startTick);
  const s1 = (L * s0) / (L + net * s0);
  return BigInt(Math.floor(L * (s0 - s1)));
}

/** The fewest tokens accepted for the first buy: 1% under the estimate. */
export const firstBuyMin = (out: bigint) => (out * 99n) / 100n;

// ---------------------------------------------------------------- the form's rules

/** Symbols our form refuses, so no copy of an asset Elysium lists is launched from this site. */
const RESERVED = new Set(
  [...OFFICIAL, ...STOCKS].map((t) => t.symbol.toUpperCase()).concat(["WHYPE", "MONTRA", "QORVA"]),
);

export const LIMITS = { name: 32, symbol: 12, description: 280, link: 200, imageBytes: 2 * 1024 * 1024 };
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];

export interface Draft {
  name: string;
  symbol: string;
  description: string;
  website: string;
  twitter: string;
  telegram: string;
  discord: string;
}

const CONTROL = /[\u0000-\u001f\u007f]/;

/** What is wrong with a ticker on its own, or null (shown beside the form as soon as it is typed). */
export function tickerProblem(symbol: string): string | null {
  const t = symbol.trim();
  if (!t) return "Give it a ticker";
  if (!/^[A-Za-z0-9]{1,12}$/.test(t)) return "Ticker: 1 to 12 letters or digits";
  if (RESERVED.has(t.toUpperCase())) return `${t.toUpperCase()} is an asset Elysium already lists`;
  return null;
}

/** The first thing wrong with the draft, as a sentence, or null. */
export function draftProblem(d: Draft, image: File | null): string | null {
  const name = d.name.trim();
  const symbol = d.symbol.trim();
  if (!image) return "Add a picture";
  if (!IMAGE_TYPES.includes(image.type)) return "The picture must be PNG, JPEG, WebP or GIF";
  if (image.size > LIMITS.imageBytes) return "The picture must be 2 MB or less";
  if (!name) return "Name the token";
  if (name.length > LIMITS.name || CONTROL.test(name)) return `Keep the name under ${LIMITS.name} characters`;
  const ticker = tickerProblem(symbol);
  if (ticker) return ticker;
  if (d.description.length > LIMITS.description || CONTROL.test(d.description.replace(/\n/g, " ")))
    return `Keep the description under ${LIMITS.description} characters`;
  for (const [label, v] of [
    ["Website", d.website],
    ["X", d.twitter],
    ["Telegram", d.telegram],
    ["Discord", d.discord],
  ] as const) {
    const t = v.trim();
    if (t && !linkOk(t)) return `${label}: a full https:// link`;
  }
  return null;
}

function linkOk(v: string) {
  if (v.length > LIMITS.link) return false;
  try {
    return new URL(v).protocol === "https:";
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- picture and details

export interface Uploaded {
  uri: string;
}

async function posted(res: Response): Promise<Uploaded> {
  const body = (await res.json().catch(() => ({}))) as { uri?: string; error?: string };
  if (!res.ok || !body.uri) {
    if (res.status === 429) throw new Error("Montra's upload is busy for this hour. Try again in a few minutes.");
    throw new Error(body.error ? `Upload refused: ${body.error}` : "The upload did not go through. Try again.");
  }
  return { uri: body.uri };
}

/** The picture goes to Montra's metadata store through our server (Montra's upload allows only its site). */
export const uploadImage = (file: File) =>
  fetch("/api/launch/image", { method: "POST", headers: { "content-type": file.type }, body: file }).then(posted);

export const uploadDetails = (d: Draft, image: string) =>
  fetch("/api/launch/metadata", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: d.name.trim(),
      symbol: d.symbol.trim(),
      description: d.description.trim(),
      image,
      ...links(d),
    }),
  }).then(posted);

function links(d: Draft) {
  const out: Record<string, string> = {};
  for (const k of ["website", "twitter", "telegram", "discord"] as const) if (d[k].trim()) out[k] = d[k].trim();
  return out;
}

// ---------------------------------------------------------------- the launch

export type FeeRoute = "wallet" | "holders";

export function newSalt(): Hex {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return toHex(b);
}

/** Where the token will be: the book's answer for this sender, salt and shape. */
export const predictToken = (menu: Menu, sender: Address, salt: Hex) =>
  publicClient.readContract({
    address: menu.book,
    abi: bookAbi,
    functionName: "predictToken",
    args: [sender, salt, menu.shape],
  });

/** Who the creator side's fee pays, as Montra's factory takes it (QORVA's slot only when it is on). */
export function feeSplit(route: FeeRoute, creator: Address) {
  const main = route === "holders" ? HOLDERS : creator;
  if (!qorvaSlot) return route === "holders" ? { to: [HOLDERS], shares: [10_000] } : { to: [], shares: [] };
  return { to: [main, qorvaSlot.to], shares: [10_000 - qorvaSlot.bps, qorvaSlot.bps] };
}

export interface LaunchInput {
  account: Address;
  menu: Menu;
  row: Row;
  draft: Draft;
  metadataURI: string;
  logo: string;
  salt: Hex;
  route: FeeRoute;
  firstBuy: bigint;
  firstBuyMinOut: bigint;
  launchFee: bigint;
}

function params(x: LaunchInput) {
  const split = feeSplit(x.route, x.account);
  return {
    name: x.draft.name.trim(),
    symbol: x.draft.symbol.trim(),
    metadataURI: x.metadataURI,
    profile: {
      logo: x.logo,
      description: x.draft.description.trim(),
      socials: {
        telegram: x.draft.telegram.trim(),
        twitter: x.draft.twitter.trim(),
        discord: x.draft.discord.trim(),
        website: x.draft.website.trim(),
        extra: "",
      },
    },
    configId: 0n, // a launch by choice names no row
    supply: 0n, // the shape's own: 1 billion
    salt: x.salt,
    feeRecipients: split.to,
    feeShares: split.shares,
    firstBuyAmount: x.firstBuy,
    firstBuyMinOut: x.firstBuyMinOut,
    permit: { deadline: 0n, v: 0, r: zeroHash, s: zeroHash },
  };
}

/** Simulated first (a refusal is explained before the wallet opens), then signed with the builder code on. */
export async function sendLaunch(x: LaunchInput): Promise<Hash> {
  const { request } = await publicClient.simulateContract({
    account: x.account,
    address: x.menu.factory,
    abi: factoryAbi,
    functionName: "launchWith",
    args: [params(x), choiceOf(x.menu, x.row)],
    value: x.launchFee + x.firstBuy,
    dataSuffix: builderSuffix(),
  });
  return wallet(x.account).writeContract({ ...request, gas: roomy(await publicClient.estimateContractGas(request)) });
}

export interface Launched {
  token: Address;
  poolId: Hex;
  feeRecipient: Address;
  firstBuyIn: bigint;
  firstBuyOut: bigint;
}

export function launchedFrom(receipt: TransactionReceipt): Launched | null {
  const [ev] = parseEventLogs({ abi: factoryAbi, eventName: "TokenLaunched", logs: receipt.logs });
  if (!ev) return null;
  const a = ev.args;
  return {
    token: a.token,
    poolId: a.poolId,
    feeRecipient: a.feeRecipient,
    firstBuyIn: a.firstBuyIn,
    firstBuyOut: a.firstBuyOut,
  };
}

// ---------------------------------------------------------------- the creator's fees

export interface Lane {
  token: Address;
  poolId: Hex;
  name: string;
  symbol: string;
  imageUrl: string | null;
  launchedAt: number;
  marketCapUsd: number | null;
  hook: Address | null;
  claimable: bigint | null;
}

interface ApiLane {
  address: string;
  poolId: string;
  name: string;
  symbol: string;
  imageUrl: string | null;
  launchedAt: number;
  marketCapUsd: number | null;
  recipient: string;
}

/** What `claim` would pay right now: the pool's tab, its pending fees and the seed's unharvested HYPE. */
export async function creatorClaimable(hook: Address, poolId: Hex) {
  const { lens } = await montraAddresses();
  return publicClient.readContract({
    address: lens,
    abi: lensAbi,
    functionName: "creatorClaimable",
    args: [hook, poolId],
  });
}

/** The pools whose creator fees this wallet is paid, with what each would pay out now (read on chain). */
export async function lanesOf(account: Address): Promise<Lane[]> {
  const res = await fetch(`/api/market/wallets/${account.toLowerCase()}/lanes?limit=50`);
  if (!res.ok) throw new Error("busy");
  const { tokens } = (await res.json()) as { tokens: ApiLane[] };
  const mine = tokens.filter((t) => t.recipient?.toLowerCase() === account.toLowerCase());
  return Promise.all(
    mine.map(async (t): Promise<Lane> => {
      const lane: Lane = {
        token: t.address as Address,
        poolId: t.poolId as Hex,
        name: t.name,
        symbol: t.symbol,
        imageUrl: t.imageUrl,
        launchedAt: t.launchedAt,
        marketCapUsd: t.marketCapUsd,
        hook: null,
        claimable: null,
      };
      try {
        lane.hook = (await readPool(t.address as Address)).key.hooks;
        lane.claimable = await creatorClaimable(lane.hook, lane.poolId);
      } catch {
        // read again on the next refresh
      }
      return lane;
    }),
  );
}

/** Pays the pool's whole creator tab to `to`: this wallet, or the visitor's QORVA vault. */
export async function claimFees(account: Address, hook: Address, poolId: Hex, to: Address) {
  const { request } = await publicClient.simulateContract({
    account,
    address: hook,
    abi: hookAbi,
    functionName: "claim",
    args: [poolId, to],
  });
  return wallet(account).writeContract({ ...request, gas: roomy(await publicClient.estimateContractGas(request)) });
}

// ---------------------------------------------------------------- reading a refusal

const PLAIN: Record<string, string> = {
  LaunchesPaused: "Montra has paused new launches. Nothing was sent.",
  BookPaused: "Montra has paused new launches. Nothing was sent.",
  QuotePaused: "Montra has paused launches paired with HYPE. Nothing was sent.",
  QuoteRetired: "Montra no longer offers launches paired with HYPE.",
  NotListed: "Montra no longer offers launches paired with HYPE.",
  OpeningMoved: "HYPE's opening price moved while you signed. Nothing was launched: check the numbers and try again.",
  ChoiceMismatch: "The launch did not match the terms shown. Nothing was launched.",
  WrongEpoch: "Montra updated its launch terms. Reload the page and try again.",
  ShapeMoved: "Montra updated its launch terms. Reload the page and try again.",
  Stale: "Montra's launch terms are being updated. Try again in a minute.",
  TierNotOffered: "This trading fee is not offered right now. Pick another.",
  WindowNotOffered: "This anti-snipe choice is not offered right now. Pick another.",
  SupplyNotOffered: "This supply is not offered.",
  UnknownExtension: "Montra refused the launch terms. Nothing was launched.",
  ConfigDisabled: "This fee and anti-snipe pair was switched off. Pick another.",
  InvalidConfigId: "This fee and anti-snipe pair is not on Montra's menu.",
  FirstBuySlippage: "The first buy came out under its minimum. Nothing was launched.",
  IncorrectValue: "The HYPE sent did not match the launch. Nothing was launched.",
  InsufficientBalance: "Not enough HYPE for this launch.",
  EmptyString: "The name, ticker and picture are all needed.",
  InvalidFeeRecipient: "That fee recipient is refused by Montra.",
  InvalidFeeRoute: "That fee split is refused by Montra.",
  QuoteNotEnabled: "Montra stopped launches paired with HYPE for now.",
  FailedDeployment: "This token address is taken. Try again (a new one is picked).",
  NotRecipient: "Only the wallet this pool pays can claim its fees.",
};

const launchErrors = [
  ...factoryAbi.filter((x) => x.type === "error"),
  ...bookAbi.filter((x) => x.type === "error"),
  ...montraHookErrorsAbi,
];

export function explainLaunch(e: unknown): string {
  if (e instanceof BaseError) {
    const found = e.walk((x) => typeof (x as { data?: unknown }).data === "string");
    const data = (found as { data?: string } | null)?.data;
    if (data?.startsWith("0x") && data.length >= 10) {
      try {
        const d = decodeErrorResult({ abi: launchErrors, data: data as Hex });
        if (PLAIN[d.errorName]) return PLAIN[d.errorName];
      } catch {
        // not one of the factory's or the hook's: the trade layer reads the rest
      }
    }
  }
  // our own refusals (an upload, a check before signing) are already a sentence
  if (!(e instanceof BaseError) && e instanceof Error && e.message) return e.message;
  return explain(e);
}
