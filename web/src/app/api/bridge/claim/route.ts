// The HyperEVM transaction that claims one Elysium withdrawal: Outbox.executeTransaction with its proof,
// simulated first (src/lib/bridgeServer.ts). The visitor's wallet sends it; anyone may, and it pays only
// the withdrawal's destination.

import { claimTransaction, NotClaimable } from "@/lib/bridgeServer";

export async function GET(request: Request) {
  const position = new URL(request.url).searchParams.get("position") ?? "";
  try {
    return Response.json(await claimTransaction(position));
  } catch (e) {
    if (e instanceof NotClaimable) return Response.json({ error: e.message }, { status: 409 });
    return Response.json({ error: "The claim could not be prepared right now. Try again shortly." }, { status: 503 });
  }
}
