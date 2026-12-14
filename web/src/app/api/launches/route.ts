// "Launched on QORVA": the tokens launched from this site (src/lib/launchedServer.ts). GET lists them;
// POST reports one launch by its transaction, which is checked on chain before the token is listed.

import { listLaunches, NotQorvaLaunch, recordLaunch } from "@/lib/launchedServer";
import { overLimit, refuse } from "@/lib/launchUpload";

export async function GET() {
  try {
    return Response.json({ launches: await listLaunches() }, { headers: { "cache-control": "public, max-age=10" } });
  } catch {
    return refuse("the list could not be read", 503);
  }
}

export async function POST(request: Request) {
  let tx: unknown;
  try {
    tx = ((await request.json()) as { tx?: unknown }).tx;
  } catch {
    return refuse("not JSON");
  }
  if (typeof tx !== "string") return refuse("tx");
  if (overLimit(request, "record")) return refuse("busy", 429);
  try {
    return Response.json({ launch: await recordLaunch(tx) });
  } catch (e) {
    if (e instanceof NotQorvaLaunch) return refuse(e.message, 422);
    return refuse("the chain could not be read right now", 503);
  }
}
