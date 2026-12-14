"use client";

import { useEffect, useState } from "react";
import type { Holders, TokenDetail } from "@/lib/montra";
import type { PoolInfo, RoundTrip } from "@/lib/trade";

type Tone = "ok" | "note" | "warn" | "wait";

function Row({ tone, label, value }: { tone: Tone; label: string; value: string }) {
  return (
    <li data-tone={tone}>
      <i aria-hidden="true" />
      <span>{label}</span>
      <b>{value}</b>
    </li>
  );
}

/**
 * What the chain says about this token before a buy. Plain facts with neutral words: it never calls a
 * token good or bad, and it never stops a buy. The round trip is a real quote of buying and selling
 * straight back at the size typed (0.1 HYPE until one is typed).
 */
export function PreTradeCheck({
  pool,
  trip,
  detail,
  holders,
}: {
  pool: PoolInfo | null;
  trip: RoundTrip | null;
  detail: TokenDetail;
  holders: Holders | null;
}) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);

  const snipeLeft = pool && pool.earlyBuyUntil > now ? pool.earlyBuyUntil - now : 0;

  return (
    <div className="ck">
      <p className="ck-title">Before you buy</p>
      <ul>
        <Row
          tone={!pool ? "wait" : pool.knownHook ? "ok" : "warn"}
          label="Pool"
          value={!pool ? "Reading…" : pool.knownHook ? "Montra's own hook" : "Hook Montra did not announce"}
        />
        <Row
          tone={!trip ? "wait" : trip.ok ? (trip.costPct > 10 ? "note" : "ok") : "warn"}
          label="Sells back"
          value={!trip ? "Testing…" : trip.ok ? `Yes · round trip costs ${trip.costPct.toFixed(2)}%` : trip.reason}
        />
        <Row
          tone={!pool ? "wait" : snipeLeft ? "note" : "ok"}
          label="Fee now"
          value={
            !pool
              ? "Reading…"
              : snipeLeft
                ? `${pool.buyFeePct.toFixed(2)}% on buys for ${Math.ceil(snipeLeft / 60)} more min (anti-snipe)`
                : `${pool.buyFeePct.toFixed(2)}% buy · ${pool.sellFeePct.toFixed(2)}% sell`
          }
        />
        <Row
          tone={!holders ? "wait" : holders.top10Pct > 50 ? "note" : "ok"}
          label="Top 10 holders"
          value={
            !holders
              ? "Reading…"
              : `${holders.top10Pct.toFixed(1)}% of supply${holders.creatorPct ? ` · creator ${holders.creatorPct.toFixed(1)}%` : ""}`
          }
        />
        <Row
          tone="ok"
          label="Graduation"
          value={
            detail.graduation.stage === "graduated"
              ? "Graduated"
              : `${(detail.graduation.progressBps / 100).toFixed(0)}% of the way`
          }
        />
      </ul>
      <p className="ck-foot">Facts read now, not advice. You can still buy whatever the check shows.</p>
    </div>
  );
}
