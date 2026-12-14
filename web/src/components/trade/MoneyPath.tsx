"use client";

import { formatUnits } from "viem";
import { ObjFuel, ObjVault } from "@/components/site/objects";
import type { Fuel, Side } from "@/lib/trade";
import { TokenAvatar } from "./TokenAvatar";

/** Which leg of the path is moving now, and which are done. */
export type PathLeg = "fuel" | "swap";
export type LegState = "idle" | "live" | "done";

function hype(v: bigint) {
  return Number(formatUnits(v, 18)).toLocaleString("en-US", { maximumFractionDigits: 3 });
}

/**
 * Where the money goes, drawn above the trade button: vault → Fuel Tank → hot wallet → pool for a
 * protected buy (the vault itself never moves), hot wallet → pool for a buy from the wallet's own HYPE,
 * and pool → hot wallet with a way back to the vault for a sale. During a trade a dot runs along the
 * leg being signed.
 */
export function MoneyPath({
  side,
  source,
  fuel,
  amountIn,
  symbol,
  image,
  token,
  legs,
}: {
  side: Side;
  source: "fuel" | "wallet";
  fuel: Fuel | null;
  amountIn: bigint | null;
  symbol: string;
  image: string | null;
  /** the token's address, for its logo or triangle mark */
  token?: string;
  legs: Record<PathLeg, LegState>;
}) {
  const protectedBuy = side === "buy" && source === "fuel";
  const ok = fuel?.status === "ok";
  const after = ok && amountIn != null && amountIn <= fuel.available ? fuel.available - amountIn : null;

  const pool = (
    <div className="mp-node">
      <span className="mp-ic">
        <TokenAvatar src={image} symbol={symbol} address={token} size={34} />
      </span>
      <b>{symbol}</b>
      <small>Montra pool</small>
    </div>
  );
  const wallet = (
    <div className="mp-node">
      <span className="mp-ic mp-wallet" aria-hidden="true">
        <i />
      </span>
      <b>Hot wallet</b>
      <small>signs the trade</small>
    </div>
  );

  return (
    <div
      className="mp"
      data-side={side}
      data-protected={protectedBuy ? "" : undefined}
      aria-label="Where the money goes"
    >
      <div className="mp-row">
        <div className="mp-node" data-dim={!protectedBuy ? "" : undefined}>
          <span className="mp-ic">
            <ObjVault size={34} />
          </span>
          <b>Vault</b>
          <small>{protectedBuy || side === "sell" ? "untouched" : "not used"}</small>
        </div>
        <i className="mp-link mp-lock" data-dim={!protectedBuy ? "" : undefined} aria-hidden="true" />
        <div className="mp-node" data-dim={!protectedBuy ? "" : undefined}>
          <span className="mp-ic">
            <ObjFuel size={34} />
          </span>
          <b>Fuel Tank</b>
          <small>
            {!protectedBuy
              ? "not used"
              : ok
                ? after != null
                  ? `${hype(fuel.available)} → ${hype(after)}`
                  : `${hype(fuel.available)} left`
                : "not live yet"}
          </small>
        </div>
        <i
          className="mp-link"
          data-state={protectedBuy ? legs.fuel : "idle"}
          data-dim={!protectedBuy ? "" : undefined}
          aria-hidden="true"
        />
        {side === "buy" ? wallet : pool}
        <i className="mp-link" data-state={legs.swap} aria-hidden="true" />
        {side === "buy" ? pool : wallet}
      </div>
      {side === "sell" ? (
        <p className="mp-back">
          <span aria-hidden="true">↺</span> Then keep the profit: send it back to your vault below.
        </p>
      ) : !protectedBuy ? (
        <p className="mp-back mp-warn">Paid from this wallet&apos;s own HYPE. The vault and Fuel Tank are not used.</p>
      ) : null}
    </div>
  );
}
