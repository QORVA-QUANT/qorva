// Read-only pass-through to Montra's public API for Trade, Swap and Launch (src/lib/montra.ts, swap.ts, launch.ts). Only the
// routes and parameters listed here go through, each value checked, so this is never an open proxy;
// answers are kept a few seconds so a busy page does not multiply requests to Montra.

const UPSTREAM = "https://api.montramarkets.xyz/api";
const ADDRESS = /^0x[0-9a-f]{40}$/;

type Rule = { ttl: number; params: Record<string, (v: string) => boolean> };

const int = (lo: number, hi: number) => (v: string) => /^\d{1,6}$/.test(v) && +v >= lo && +v <= hi;
const oneOf =
  (...xs: string[]) =>
  (v: string) =>
    xs.includes(v);

const LIST: Rule = {
  ttl: 8_000,
  params: {
    sort: oneOf("trending", "new", "old", "mcap", "volume", "holders", "progress", "graduated"),
    stage: oneOf("new", "graduating", "graduated"),
    quote: (v) => ADDRESS.test(v),
    search: (v) => v.length >= 1 && v.length <= 64 && !/[\u0000-\u001f]/.test(v),
    page: int(1, 500),
    limit: int(1, 100),
  },
};

const PER_TOKEN: Record<string, Rule> = {
  "": { ttl: 8_000, params: {} },
  trades: { ttl: 5_000, params: { limit: int(1, 200), before: int(1, 999_999_999) } },
  candles: {
    ttl: 30_000,
    params: { interval: oneOf("1m", "5m", "15m", "1h", "4h", "1d"), limit: int(1, 2000) },
  },
  holders: { ttl: 30_000, params: { limit: int(1, 200) } },
};

type Hit = { at: number; ttl: number; status: number; body: string };
const g = globalThis as unknown as { __qorvaMarket?: Map<string, Hit> };
const cache = (g.__qorvaMarket ??= new Map());

// Swap: Montra's settings (quote assets and their Hyperliquid markets), a token's pools with their full
// keys (how routes are found), and the directory search for a pasted name or address.
const CONFIG: Rule = { ttl: 60_000, params: {} };
const POOLS: Rule = { ttl: 30_000, params: {} };
const DIRECTORY_SEARCH: Rule = {
  ttl: 15_000,
  params: { q: (v) => v.length >= 1 && v.length <= 64 && !/[\u0000-\u001f]/.test(v) },
};

// Launch: the pools whose creator fees a wallet is paid ("Your launches").
const LANES: Rule = { ttl: 10_000, params: { page: int(1, 100), limit: int(1, 100) } };

function rule(path: string[]): Rule | null {
  if (path.length === 1 && path[0] === "tokens") return LIST;
  if (path.length === 3 && path[0] === "wallets" && ADDRESS.test(path[1]) && path[2] === "lanes") return LANES;
  if (path.length === 1 && path[0] === "config") return CONFIG;
  if (path.length === 2 && path[0] === "directory" && path[1] === "search") return DIRECTORY_SEARCH;
  if (path.length === 3 && path[0] === "directory" && path[1] === "tokens" && ADDRESS.test(path[2])) return POOLS;
  if (path[0] === "tokens" && ADDRESS.test(path[1] ?? "") && path.length <= 3) return PER_TOKEN[path[2] ?? ""] ?? null;
  return null;
}

export async function GET(request: Request, ctx: RouteContext<"/api/market/[...path]">) {
  const path = (await ctx.params).path.map((p) => p.toLowerCase());
  const r = rule(path);
  if (!r) return Response.json({ error: "not allowed" }, { status: 404 });

  const incoming = new URL(request.url).searchParams;
  const out = new URLSearchParams();
  for (const [k, v] of incoming) {
    const ok = r.params[k];
    if (!ok || !ok(v)) return Response.json({ error: `bad parameter: ${k}` }, { status: 400 });
    out.set(k, k === "quote" ? v.toLowerCase() : v);
  }
  const url = `${UPSTREAM}/${path.join("/")}${out.size ? `?${out}` : ""}`;

  const now = Date.now();
  const hit = cache.get(url);
  if (hit && now - hit.at < hit.ttl) return reply(hit);

  try {
    const res = await fetch(url, {
      headers: { accept: "application/json", "user-agent": "qorva-web" },
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    const body = await res.text();
    const fresh: Hit = { at: now, ttl: res.ok ? r.ttl : 2_000, status: res.status, body };
    if (cache.size > 500) cache.delete(cache.keys().next().value as string);
    cache.set(url, fresh);
    return reply(fresh);
  } catch {
    // Montra is slow or down: an old answer is better than none.
    if (hit) return reply(hit);
    return Response.json({ error: "market data unavailable" }, { status: 503 });
  }
}

function reply(hit: Hit) {
  return new Response(hit.body, {
    status: hit.status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=5" },
  });
}
