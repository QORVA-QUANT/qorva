import { createPublicClient, http } from "viem";
import { elysium, RPC_BATCH } from "@qorva/config";

/** Read-only Elysium client for the browser. Batching stays off (docs/PHASE0.md). */
export const publicClient = createPublicClient({
  chain: elysium,
  // Public RPC: on HTTP 429 wait 0.6 s, 1.2 s, 2.4 s before giving up. Reads are grouped by Multicall3.
  transport: http(undefined, { batch: RPC_BATCH, retryCount: 3, retryDelay: 600 }),
});
