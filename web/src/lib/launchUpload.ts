// Server side of a launch's picture and details (src/app/api/launch/*). Montra's upload answers only its
// own site in a browser, so ours passes them on, server to server: each body checked, nothing stored,
// and nothing about the visitor (address, IP, headers) forwarded. Montra keeps an upload for about an
// hour unless a launch names it, then pins it to IPFS (montramarkets.xyz/docs/build#launch-a-token).

const UPSTREAM = "https://api.montramarkets.xyz/api/metadata";

// Montra allows 20 pictures and 30 documents an hour per connection, and this server is one connection
// for every visitor, so each visitor gets a small share of it.
const PER_VISITOR = { image: 4, metadata: 6, record: 30 };
const WINDOW_MS = 60 * 60 * 1000;

type Kind = keyof typeof PER_VISITOR;
const g = globalThis as unknown as { __qorvaUploads?: Map<string, number[]> };
const seen: Map<string, number[]> = (g.__qorvaUploads ??= new Map());

/** The visitor as the proxy in front of us names them; only ever used as a counter key, never sent on. */
function visitor(request: Request, kind: Kind) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
  return `${kind}:${ip}`;
}

export function overLimit(request: Request, kind: Kind) {
  const key = visitor(request, kind);
  const now = Date.now();
  const times = (seen.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (times.length >= PER_VISITOR[kind]) return true;
  times.push(now);
  seen.set(key, times);
  if (seen.size > 5000) seen.delete(seen.keys().next().value as string);
  return false;
}

export const refuse = (error: string, status = 400) => Response.json({ error }, { status });

/** Passes a checked body to Montra and returns only the stored URI. */
export async function forward(path: "" | "/image", body: BodyInit, contentType: string) {
  try {
    const res = await fetch(`${UPSTREAM}${path}`, {
      method: "POST",
      headers: { "content-type": contentType, accept: "application/json", "user-agent": "qorva-web" },
      body,
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
    const got = (await res.json().catch(() => ({}))) as { uri?: unknown; error?: unknown };
    if (res.status === 429) return refuse("busy", 429);
    if (!res.ok || typeof got.uri !== "string" || !/^(ipfs|https):\/\//.test(got.uri))
      return refuse(typeof got.error === "string" ? got.error.slice(0, 160) : "Montra did not store it", 502);
    return Response.json({ uri: got.uri });
  } catch {
    return refuse("Montra's upload is not answering", 503);
  }
}
