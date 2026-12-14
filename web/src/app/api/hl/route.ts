// Hyperliquid's mid prices for Swap's market check (src/lib/swap.ts). The server asks Hyperliquid's
// public info API once every ten seconds and answers only the spot markets requested, so visitors'
// browsers never call a third party and a busy page sends Hyperliquid one request, not hundreds.

const INFO = "https://api.hyperliquid.xyz/info";
const MARKET = /^@\d{1,5}$/;
const TTL = 10_000;

type Mids = { at: number; mids: Record<string, string> };
const g = globalThis as unknown as { __qorvaMids?: Mids; __qorvaMidsAsk?: Promise<Mids> };

async function mids(): Promise<Mids> {
  const now = Date.now();
  if (g.__qorvaMids && now - g.__qorvaMids.at < TTL) return g.__qorvaMids;
  g.__qorvaMidsAsk ??= fetch(INFO, {
    method: "POST",
    headers: { "content-type": "application/json", "user-agent": "qorva-web" },
    body: JSON.stringify({ type: "allMids" }),
    signal: AbortSignal.timeout(6_000),
    cache: "no-store",
  })
    .then(async (r) => {
      if (!r.ok) throw new Error(`hyperliquid ${r.status}`);
      const fresh = { at: Date.now(), mids: (await r.json()) as Record<string, string> };
      g.__qorvaMids = fresh;
      return fresh;
    })
    .finally(() => {
      g.__qorvaMidsAsk = undefined;
    });
  return g.__qorvaMidsAsk;
}

export async function GET(request: Request) {
  const want = (new URL(request.url).searchParams.get("m") ?? "").split(",").filter(Boolean);
  if (!want.length || want.length > 20 || !want.every((m) => MARKET.test(m)))
    return Response.json({ error: "ask for 1 to 20 markets like @107" }, { status: 400 });
  try {
    const { at, mids: all } = await mids();
    const out: Record<string, number> = {};
    for (const m of want) if (all[m] != null) out[m] = Number(all[m]);
    return Response.json({ at, mids: out }, { headers: { "cache-control": "no-store" } });
  } catch {
    // an older answer beats none; without one the page simply shows no market price
    if (g.__qorvaMids) {
      const out: Record<string, number> = {};
      for (const m of want) if (g.__qorvaMids.mids[m] != null) out[m] = Number(g.__qorvaMids.mids[m]);
      return Response.json({ at: g.__qorvaMids.at, mids: out, stale: true });
    }
    return Response.json({ error: "market prices unavailable" }, { status: 503 });
  }
}
