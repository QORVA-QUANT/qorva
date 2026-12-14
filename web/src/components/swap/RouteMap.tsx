"use client";

import { Fragment } from "react";
import type { Address } from "viem";
import { TokenAvatar } from "@/components/trade/TokenAvatar";
import { amountText } from "@/components/trade/TradePanel";
import { poolLabel, type Route } from "@/lib/swap";
import { HUBS, type SwapToken } from "@/lib/swapTokens";

/** The symbol for a token on a route: one of the two chosen, or a hub. */
function symbolOf(a: Address, tokenIn: SwapToken, tokenOut: SwapToken) {
  const all = [tokenIn, tokenOut, ...HUBS];
  return all.find((t) => t.address.toLowerCase() === a.toLowerCase()) ?? null;
}

/**
 * The route as a path you can read: each token a stop, each pool a step between them with its fee,
 * and the routes it was compared with, each against the one chosen.
 */
export function RouteMap({
  tokenIn,
  tokenOut,
  best,
  others,
  loading,
}: {
  tokenIn: SwapToken;
  tokenOut: SwapToken;
  best: Route | null;
  others: Route[];
  loading: boolean;
}) {
  const stops = best
    ? [best.hops[0].tokenIn, ...best.hops.map((h) => h.tokenOut)]
    : [tokenIn.address, tokenOut.address];

  return (
    <section className="sw-card sw-route" aria-labelledby="sw-route-title" data-loading={loading ? "" : undefined}>
      <header className="sw-card-head">
        <h2 id="sw-route-title">Route</h2>
        <small>{best ? (best.hops.length === 1 ? "One pool" : "Two pools, one transaction") : "—"}</small>
      </header>

      <ol className="rm">
        {stops.map((a, i) => {
          const t = symbolOf(a, tokenIn, tokenOut);
          const hop = best?.hops[i];
          return (
            <Fragment key={`${a}-${i}`}>
              <li className="rm-stop">
                <TokenAvatar src={t?.image} symbol={t?.symbol ?? "?"} address={a} size={42} />
                <b>{t?.symbol ?? `${a.slice(0, 6)}…`}</b>
                <small>
                  {i === 0
                    ? best
                      ? `${amountText(best.amountIn, tokenIn.decimals, 4)} in`
                      : "you pay"
                    : i === stops.length - 1
                      ? best
                        ? `${amountText(best.amountOut, tokenOut.decimals, 4)} out`
                        : "you receive"
                      : "passes through"}
                </small>
              </li>
              {i < stops.length - 1 ? (
                <li className="rm-pool" aria-label={hop ? poolLabel(hop.key) : "pool"}>
                  <i aria-hidden="true" />
                  <span>{hop ? poolLabel(hop.key) : loading ? "finding…" : "no pool"}</span>
                  <i aria-hidden="true" />
                </li>
              ) : null}
            </Fragment>
          );
        })}
      </ol>

      {best && others.length ? (
        <div className="rm-others">
          <p>
            Compared with {others.length} other route{others.length > 1 ? "s" : ""}; this one pays the most.
          </p>
          <ul>
            {others.map((r, i) => {
              const via = r.hops.length > 1 ? symbolOf(r.hops[0].tokenOut, tokenIn, tokenOut)?.symbol : null;
              const less = Number(((best.amountOut - r.amountOut) * 10_000n) / (best.amountOut || 1n)) / 100;
              return (
                <li key={i}>
                  <span>
                    {via ? `Through ${via}: ` : ""}
                    {r.hops.map((h) => poolLabel(h.key)).join(" + ")}
                  </span>
                  <b>{amountText(r.amountOut, tokenOut.decimals, 4)}</b>
                  <small>−{less.toFixed(2)}%</small>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
