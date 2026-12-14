// Market data for the Trade pages. It comes from Montra's public, read-only API (no key, docs at
// montramarkets.xyz/docs/api), always through our own /api/market route: the visitor's browser never
// calls Montra directly, answers are cached for a few seconds, and only a short list of routes passes.
// Everything here is shown as Montra's data; trades themselves are quoted and sent on chain.

export const MONTRA_SITE = "https://montramarkets.xyz";

/** Native HYPE as a quote asset (Uniswap v4's native currency). */
export const NATIVE = "0x0000000000000000000000000000000000000000";

export interface QuoteAsset {
  address: string;
  symbol: string;
  decimals: number;
  native: boolean;
  usd: number | null;
}

export interface MarketToken {
  address: string;
  name: string;
  symbol: string;
  imageUrl: string | null;
  creator: string;
  poolId: string;
  quote: QuoteAsset;
  supply: string;
  price: string;
  priceUsd: number | null;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  /** the last hour: what Trending ranks on (with how many wallets traded) */
  volume1hUsd?: number | null;
  traders1h?: number | null;
  change24hPct: number | null;
  holders: number;
  swaps: number;
  launchedAt: number;
  lastTradeAt: number | null;
  totalFeePips: number;
  liquiditySealed: boolean;
  graduation: { stage: "new" | "graduating" | "graduated"; progressBps: number; graduatedAt: number | null };
}

export interface TokenDetail extends MarketToken {
  description?: string | null;
  metadata?: { twitter?: string | null; website?: string | null } | null;
  pool?: {
    hook: string;
    earlyBuyFeeUntil: number | null;
    earlyBuyFeeStartPips: number | null;
    feeLocked: boolean;
  } | null;
  live?: { effectiveTotalFee: string; buyEffectiveTotalFee: string } | null;
}

export interface Trade {
  id: number;
  txHash: string;
  t: number;
  sender: string;
  isBuy: boolean;
  quoteAmount: string;
  tokenAmount: string;
  price: string;
}

export interface Candle {
  t: number;
  open: string;
  high: string;
  low: string;
  close: string;
  quoteUsd: number | null;
}

export interface Holders {
  count: number;
  top10Pct: number;
  inPoolPct: number;
  creatorPct: number;
}

export type MarketTab = "trending" | "new" | "graduating" | "graduated";

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`/api/market/${path}`);
  if (!res.ok) throw new Error(res.status === 429 || res.status === 503 ? "busy" : `http ${res.status}`);
  return (await res.json()) as T;
}

/** One page of the market, HYPE-quoted pools only (the pools QORVA trades in this version). */
export function marketPage(tab: MarketTab, page: number, search?: string) {
  const q = new URLSearchParams({ quote: NATIVE, limit: "24", page: String(page) });
  if (tab === "trending") q.set("sort", "trending");
  if (tab === "new") q.set("sort", "new");
  if (tab === "graduating") {
    q.set("stage", "graduating");
    q.set("sort", "progress");
  }
  if (tab === "graduated") {
    q.set("stage", "graduated");
    q.set("sort", "volume");
  }
  if (search) q.set("search", search);
  return get<{ tokens: MarketToken[]; page: number; pages: number }>(`tokens?${q}`);
}

export const tokenDetail = (token: string) => get<TokenDetail>(`tokens/${token}`);
export const tokenTrades = (token: string) => get<{ trades: Trade[] }>(`tokens/${token}/trades?limit=30`);
export const tokenHolders = (token: string) => get<Holders>(`tokens/${token}/holders?limit=10`);
export const tokenCandles = (token: string, interval: "5m" | "1h" | "4h" | "1d") =>
  get<{ candles: Candle[] }>(`tokens/${token}/candles?interval=${interval}&limit=200`);

// ---------------------------------------------------------------- formatting

/** Images are creator-supplied: only Montra's own metadata host is loaded, anything else shows initials. */
export function safeImage(url: string | null | undefined) {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname === "api.montramarkets.xyz" ? u.toString() : null;
  } catch {
    return null;
  }
}

export function usd(n: number | null | undefined, digits = 2) {
  if (n == null || !Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  if (abs >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  if (abs >= 1) return `$${n.toFixed(digits)}`;
  return `$${smallNumber(n)}`;
}

/** A tiny price as 0.0₄5221: the count of zeros after the point, then the first digits. */
export function smallNumber(n: number, keep = 4) {
  if (!Number.isFinite(n) || n === 0) return "0";
  if (Math.abs(n) >= 0.01) return n.toPrecision(keep).replace(/\.?0+$/, "");
  const s = n.toExponential(keep - 1); // e.g. 5.221e-6
  const [mant, exp] = s.split("e");
  const zeros = -Number(exp) - 1;
  const digits = mant.replace(".", "").replace(/0+$/, "");
  const sub = String(zeros)
    .split("")
    .map((d) => "₀₁₂₃₄₅₆₇₈₉"[Number(d)])
    .join("");
  return `0.0${sub}${digits}`;
}

export function pct(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return "—";
  return `${n > 0 ? "+" : ""}${n.toFixed(Math.abs(n) >= 10 ? 0 : 1)}%`;
}

/** Fees arrive in pips: 1,000,000 = 100%. */
export const pipsToPct = (pips: number | string | bigint | null | undefined) =>
  pips == null ? null : Number(pips) / 10_000;

export function ago(ms: number) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

// ---------------------------------------------------------------- sparklines

// The market list draws a small 24-hour chart per visible row. Those reads wait in a short queue (two
// at a time) and are kept for a minute, so scrolling a page of tokens stays gentle on Montra's API.
const sparks = new Map<string, { at: number; p: Promise<Candle[]> }>();
let running = 0;
const waiting: (() => void)[] = [];

function slot() {
  return new Promise<void>((go) => {
    if (running < 2) {
      running++;
      go();
    } else
      waiting.push(() => {
        running++;
        go();
      });
  });
}

function release() {
  running--;
  waiting.shift()?.();
}

export function sparkline(token: string) {
  const hit = sparks.get(token);
  if (hit && Date.now() - hit.at < 60_000) return hit.p;
  const p = slot()
    .then(() => get<{ candles: Candle[] }>(`tokens/${token}/candles?interval=1h&limit=24`))
    .then((d) => d.candles)
    .finally(release);
  p.catch(() => sparks.delete(token));
  sparks.set(token, { at: Date.now(), p });
  return p;
}
