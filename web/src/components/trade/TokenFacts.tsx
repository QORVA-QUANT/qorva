"use client";

import { useEffect, useState, type ReactNode } from "react";
import { IconCheck } from "@/components/site/icons";
import { MiniAge, MiniCopy, MiniFee, MiniPulse, MiniSealed } from "@/components/site/minis";
import { ago, type MarketToken } from "@/lib/montra";

/** Pool fee in pips (1,000,000 = 100%) as a short percentage: 10,000 → "1%", 18,000 → "1.8%". */
export function feeText(pips: number) {
  return `${Number((pips / 10_000).toFixed(2))}%`;
}

/** The contract address, shortened, with a button that copies the whole of it. */
export function CopyAddress({ address }: { address: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1400);
    return () => clearTimeout(t);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      return;
    } catch {
      // the Clipboard API can be refused (no focus, an embedded frame, an older browser): fall back below
    }
    const area = document.createElement("textarea");
    area.value = address;
    area.setAttribute("readonly", "");
    area.style.cssText = "position:fixed;top:0;left:0;opacity:0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    // if both ways fail, the full address is still readable in the button's title
    if (ok) setCopied(true);
  }

  return (
    <button
      type="button"
      className="mk-chip mk-ca"
      data-copied={copied ? "" : undefined}
      onClick={copy}
      title={address}
      aria-label={copied ? "Contract address copied" : `Copy contract address ${address}`}
    >
      <span>{copied ? "Copied" : `${address.slice(0, 6)}…${address.slice(-4)}`}</span>
      {copied ? <IconCheck size={16} /> : <MiniCopy size={18} />}
    </button>
  );
}

/**
 * A token's chips: the contract address to copy, its age, the last trade, the pool fee and, when the
 * liquidity is sealed, a shield. Last trade and fee are marked as extras that narrow cards leave out.
 * `explorer` adds a link to the address on the block explorer (the token page uses it).
 */
export function TokenChips({
  t,
  explorer,
  className,
  lead,
  omitAge = false,
}: {
  t: MarketToken;
  explorer?: string;
  className?: string;
  /** a chip placed first (the market's stage badge) */
  lead?: ReactNode;
  /** leave the age out where the card already says it (New) */
  omitAge?: boolean;
}) {
  return (
    <span className={className ? `mk-chips ${className}` : "mk-chips"}>
      {lead}
      <CopyAddress address={t.address} />
      {omitAge ? null : (
        <span className="mk-chip" title="Launched">
          <MiniAge size={18} />
          {ago(t.launchedAt)}
        </span>
      )}
      {t.lastTradeAt ? (
        <span className="mk-chip" data-extra="" title="Last trade">
          <MiniPulse size={18} />
          {ago(t.lastTradeAt)} ago
        </span>
      ) : null}
      <span className="mk-chip" data-extra="" title="Montra pool fee on each trade">
        <MiniFee size={18} />
        fee {feeText(t.totalFeePips)}
      </span>
      {t.liquiditySealed ? (
        <span className="mk-chip mk-chip-ok" title="Liquidity sealed">
          <MiniSealed size={18} />
          <span className="mk-chip-label">Liquidity sealed</span>
        </span>
      ) : null}
      {explorer ? (
        <a className="mk-chip mk-chip-link" href={explorer} target="_blank" rel="noreferrer">
          Explorer ↗
        </a>
      ) : null}
    </span>
  );
}
