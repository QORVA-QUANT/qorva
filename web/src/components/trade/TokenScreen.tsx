"use client";

import { elysium } from "@qorva/config";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { formatUnits, type Address } from "viem";
import {
  ago,
  MONTRA_SITE,
  pct,
  smallNumber,
  tokenDetail,
  tokenHolders,
  tokenTrades,
  usd,
  type Holders,
  type TokenDetail,
  type Trade,
} from "@/lib/montra";
import { isQorvaLaunch } from "@/lib/launched";
import { readPool, tokenDecimals, type PoolInfo } from "@/lib/trade";
import { QorvaBadge } from "@/components/launch/QorvaBadge";
import { ObjTrade } from "@/components/site/objects";
import { MiniCap, MiniHolders, MiniSwaps, MiniVolume } from "@/components/site/minis";
import { BannerField } from "./BannerField";
import { PriceChart } from "./PriceChart";
import { TokenAvatar } from "./TokenAvatar";
import { TokenChips } from "./TokenFacts";
import { TradePanel } from "./TradePanel";
import { WalletTools } from "./WalletTools";

const EXPLORER = elysium.blockExplorers.default.url;

/**
 * One token. A banner like the market's carries who it is (picture, ticker, name, chips with the
 * address to copy) and its numbers; under it the candle chart and trades on the left,
 * trading, the check and the wallet tools on the right. In one column (phones) trading comes last.
 */
export function TokenScreen({ token }: { token: Address }) {
  const [detail, setDetail] = useState<TokenDetail | null>(null);
  const [missing, setMissing] = useState(false);
  const [pool, setPool] = useState<PoolInfo | null>(null);
  const [poolErr, setPoolErr] = useState(false);
  const [holders, setHolders] = useState<Holders | null>(null);
  const [trades, setTrades] = useState<Trade[] | null>(null);
  const [decimals, setDecimals] = useState(18);
  const [tick, setTick] = useState(0);
  const [qorva, setQorva] = useState(false);

  const loadMarket = useCallback(() => {
    tokenDetail(token)
      .then(setDetail)
      .catch((e: Error) => {
        if (e.message === "http 404") setMissing(true);
      });
    tokenTrades(token)
      .then((d) => setTrades(d.trades))
      .catch(() => setTrades((t) => t ?? []));
  }, [token]);

  useEffect(() => {
    loadMarket();
    tokenHolders(token)
      .then(setHolders)
      .catch(() => {});
    tokenDecimals(token)
      .then(setDecimals)
      .catch(() => {});
    readPool(token)
      .then(setPool)
      .catch(() => setPoolErr(true));
    isQorvaLaunch(token)
      .then(setQorva)
      .catch(() => {});
    const t = setInterval(loadMarket, 15_000);
    return () => clearInterval(t);
  }, [token, loadMarket]);

  if (missing) {
    return (
      <div className="ts ts-missing">
        <h1 className="display">Not a Montra token</h1>
        <p className="lede">QORVA trades Montra&apos;s HYPE-paired pools for now. This address is not one of them.</p>
        <Link href="/trade" className="btn">
          Back to the market
        </Link>
      </div>
    );
  }

  return (
    <div className="ts">
      <Link href="/trade" className="ts-back">
        ← Market
      </Link>

      <section className="tr-banner ts-banner" aria-labelledby="ts-title">
        <BannerField className="tr-banner-field" />
        <div className="ts-id">
          <TokenAvatar src={detail?.imageUrl} symbol={detail?.symbol ?? ""} address={token} size={72} />
          <div>
            <h1 id="ts-title" className="display ts-title">
              {detail?.symbol ?? "…"}
            </h1>
            <p className="ts-name">{detail?.name ?? " "}</p>
            {qorva ? (
              <Link href="/launch/launched" className="ts-qorva">
                <QorvaBadge long />
              </Link>
            ) : null}
          </div>
        </div>
        {detail ? (
          <TokenChips t={detail} explorer={`${EXPLORER}/address/${token}`} className="ts-chips" />
        ) : (
          <span className="mk-chips ts-chips" />
        )}
        <dl className="ts-stats">
          <div>
            <ObjTrade size={38} />
            <dt>Price</dt>
            <dd>
              {detail?.priceUsd != null ? `$${smallNumber(detail.priceUsd)}` : "—"}
              <small data-dir={detail?.change24hPct == null ? undefined : detail.change24hPct >= 0 ? "up" : "down"}>
                {pct(detail?.change24hPct)}
              </small>
            </dd>
          </div>
          <div>
            <MiniCap size={38} />
            <dt>Market cap</dt>
            <dd>{usd(detail?.marketCapUsd)}</dd>
          </div>
          <div>
            <MiniVolume size={38} />
            <dt>Volume 24h</dt>
            <dd>{usd(detail?.volume24hUsd)}</dd>
          </div>
          <div>
            <MiniHolders size={38} />
            <dt>Holders</dt>
            <dd>{detail ? detail.holders.toLocaleString("en-US") : "—"}</dd>
          </div>
          <div>
            <MiniSwaps size={38} />
            <dt>Swaps</dt>
            <dd>{detail ? detail.swaps.toLocaleString("en-US") : "—"}</dd>
          </div>
        </dl>
      </section>

      <div className="ts-grid">
        <div className="ts-main">
          <PriceChart token={token} />

          <section className="ts-trades" aria-labelledby="ts-trades-title">
            <h2 id="ts-trades-title">Latest trades</h2>
            {trades == null ? (
              <p className="ts-muted">Reading…</p>
            ) : trades.length === 0 ? (
              <p className="ts-muted">No trades yet.</p>
            ) : (
              <ul>
                {trades.slice(0, 20).map((t) => (
                  <li key={t.id} data-side={t.isBuy ? "buy" : "sell"}>
                    <span className="ts-side">{t.isBuy ? "Buy" : "Sell"}</span>
                    <span>
                      {Number(formatUnits(BigInt(t.quoteAmount), 18)).toLocaleString("en-US", {
                        maximumFractionDigits: 4,
                      })}{" "}
                      HYPE
                    </span>
                    <span className="ts-muted">{ago(t.t)} ago</span>
                    <a
                      href={`${EXPLORER}/tx/${t.txHash}`}
                      target="_blank"
                      rel="noreferrer"
                      aria-label="View on explorer"
                    >
                      ↗
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <p className="fine ts-src">
            Market figures from{" "}
            <a href={`${MONTRA_SITE}/token/${token}`} target="_blank" rel="noreferrer">
              Montra
            </a>
            . Quotes, the check and every trade are read and sent on chain.
          </p>
        </div>

        <aside className="ts-side-col">
          {detail ? (
            <TradePanel
              token={token}
              detail={detail}
              pool={pool}
              holders={holders}
              decimals={decimals}
              onTraded={() => {
                loadMarket();
                setTick((n) => n + 1);
              }}
            />
          ) : (
            <div className="tp tp-skel" aria-hidden="true" />
          )}
          {poolErr ? (
            <p className="tp-note">Could not read this token&apos;s pool on chain. Try again shortly.</p>
          ) : null}
          {detail ? <WalletTools token={token} symbol={detail.symbol} decimals={decimals} tick={tick} /> : null}
        </aside>
      </div>
    </div>
  );
}
