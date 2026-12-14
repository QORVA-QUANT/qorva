// HYPE withdrawals from Elysium that pay an address on HyperEVM, with their status (src/lib/bridgeServer.ts).
// Answers are kept 30 seconds per address (fresh=1 skips that, after a claim) so a busy page does not
// multiply requests to the public RPCs.

import { isAddress } from "viem";
import { listWithdrawals } from "@/lib/bridgeServer";

type Hit = { at: number; body: unknown };
const g = globalThis as unknown as { __qorvaWithdrawals?: Map<string, Hit> };
const cache = (g.__qorvaWithdrawals ??= new Map());

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const address = q.get("address") ?? "";
  if (!isAddress(address)) return Response.json({ error: "give an address" }, { status: 400 });
  const key = address.toLowerCase();
  const hit = cache.get(key);
  if (hit && q.get("fresh") !== "1" && Date.now() - hit.at < 30_000) return Response.json(hit.body);
  try {
    const body = await listWithdrawals(address);
    if (cache.size > 300) cache.delete(cache.keys().next().value as string);
    cache.set(key, { at: Date.now(), body });
    return Response.json(body);
  } catch {
    if (hit) return Response.json(hit.body);
    return Response.json({ error: "The bridge could not be read right now. Try again shortly." }, { status: 503 });
  }
}
