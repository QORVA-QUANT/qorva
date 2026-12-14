// The browser side of "Launched on QORVA" (src/app/api/launches): the list, and reporting a launch.

import type { Address, Hash } from "viem";

export interface LaunchedToken {
  token: Address;
  creator: Address | null;
  tx: Hash | null;
  launchedAt: number;
}

let cached: { at: number; p: Promise<LaunchedToken[]> } | null = null;

export function launchedList(force = false): Promise<LaunchedToken[]> {
  if (!force && cached && Date.now() - cached.at < 15_000) return cached.p;
  const p = fetch("/api/launches")
    .then((r) => (r.ok ? r.json() : { launches: [] }))
    .then((d: { launches: LaunchedToken[] }) => d.launches);
  p.catch(() => (cached = null));
  cached = { at: Date.now(), p };
  return p;
}

/** Whether a token was launched from QORVA (its page shows the badge). */
export const isQorvaLaunch = (token: string) =>
  launchedList().then((l) => l.some((x) => x.token.toLowerCase() === token.toLowerCase()));

/** Tells the list about a launch just sent from here; the server checks it on chain before listing it. */
export async function reportLaunch(tx: Hash) {
  const res = await fetch("/api/launches", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ tx }),
  });
  cached = null;
  return res.ok;
}
