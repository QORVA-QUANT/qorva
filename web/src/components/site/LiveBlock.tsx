"use client";

import { useEffect, useState } from "react";
import { publicClient } from "@/lib/rpc";

export type LiveBlockState = { kind: "wait" | "live" | "down"; block?: bigint };

/** The latest Elysium block, polled every 4 s while the tab is in front. */
export function useLiveBlock() {
  const [state, setState] = useState<LiveBlockState>({ kind: "wait" });
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      if (document.visibilityState === "visible") {
        try {
          const block = await publicClient.getBlockNumber({ cacheTime: 0 });
          if (!stop) setState({ kind: "live", block });
        } catch {
          if (!stop) setState((s) => ({ kind: "down", block: s.block }));
        }
      }
      if (!stop) timer = setTimeout(poll, 4000);
    };
    poll();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, []);
  return state;
}

/** "block 22,390,020", or what the RPC is doing instead. */
export function blockLabel(live: LiveBlockState) {
  return live.kind === "live"
    ? `block ${live.block!.toLocaleString("en-US")}`
    : live.kind === "down"
      ? "RPC busy"
      : "connecting";
}

/** The live network chip: a dot, "Elysium" and the block number. `className` picks the look. */
export function LiveBlock({ className = "chain" }: { className?: string }) {
  const live = useLiveBlock();
  return (
    <span className={className} data-state={live.kind} title="Latest Elysium block, read live">
      <span className="dot" aria-hidden="true" />
      <span className="chain-name">Elysium</span>
      <span className="chain-block">{blockLabel(live)}</span>
    </span>
  );
}
