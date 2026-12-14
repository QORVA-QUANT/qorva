"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { IconArrow, IconScan } from "@/components/site/icons";
import { LogoMark } from "@/components/site/LogoMark";
import { TokenAvatar } from "@/components/trade/TokenAvatar";
import { TriSpark } from "@/components/trade/TriSpark";
import { launchedList, type LaunchedToken } from "@/lib/launched";
import { ago, pct, smallNumber, tokenDetail, usd, type TokenDetail } from "@/lib/montra";
import { shortAddress } from "@/lib/wallet";
import { LaunchNav } from "./LaunchNav";
import { QorvaBadge } from "./QorvaBadge";

type Sort = "new" | "trending" | "traded" | "graduated";
const SORTS: { id: Sort; label: string }[] = [
  { id: "new", label: "Newest" },
  { id: "trending", label: "Trending" },
  { id: "traded", label: "Most traded" },
  { id: "graduated", label: "Graduated" },
];
const PAGE = 20;

/**
 * Every token launched from QORVA, on its own page under Launch: a banner with the totals, a sort and
 * a search, and the tokens as cards that open their trade page. The list is checked on chain by the
 * server (src/lib/launchedServer.ts); the market figures are Montra's.
 */
export function LaunchedScreen() {
  const [list, setList] = useState<LaunchedToken[] | null>(null);
  const [details, setDetails] = useState<Map<string, TokenDetail>>(new Map());
  const [sort, setSort] = useState<Sort>("new");
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(PAGE);

  // the list, read again every half minute
  useEffect(() => {
    let live = true;
    const load = (force: boolean) =>
      launchedList(force)
        .then((l) => live && setList(l))
        .catch(() => live && setList((x) => x ?? []));
    load(false);
    const t = setInterval(() => load(true), 30_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);

  // each token's market figures, four at a time
  useEffect(() => {
    if (!list?.length) return;
    let live = true;
    const want = list.slice(0, 200).map((l) => l.token);
    (async () => {
      for (let i = 0; i < want.length && live; i += 4) {
        const got = await Promise.all(want.slice(i, i + 4).map((a) => tokenDetail(a).catch(() => null)));
        if (!live) return;
        setDetails((m) => {
          const next = new Map(m);
          got.forEach((d, j) => d && next.set(want[i + j].toLowerCase(), d));
          return next;
        });
      }
    })();
    return () => {
      live = false;
    };
  }, [list]);

  const rows = useMemo(() => {
    if (!list) return [];
    const words = query.toLowerCase().trim();
    const joined = list.map((l) => ({ l, d: details.get(l.token.toLowerCase()) ?? null }));
    const found = joined.filter(({ l, d }) => {
      if (sort === "graduated" && d?.graduation.stage !== "graduated") return false;
      if (!words) return true;
      return [l.token, d?.symbol, d?.name].some((x) => x?.toLowerCase().includes(words));
    });
    const by = (f: (x: (typeof joined)[number]) => number) => found.sort((a, b) => f(b) - f(a));
    if (sort === "trending") by(({ d }) => d?.volume1hUsd ?? 0);
    else if (sort === "traded") by(({ d }) => d?.volume24hUsd ?? 0);
    else by(({ l }) => l.launchedAt);
    return found;
  }, [list, details, sort, query]);

  const volume = [...details.values()].reduce((s, d) => s + (d.volume24hUsd ?? 0), 0);
  const graduated = [...details.values()].filter((d) => d.graduation.stage === "graduated").length;
  const newest = list?.[0]?.launchedAt ?? null;

  return (
    <div className="tr ql">
      <LaunchNav />

      <section className="ql-hero" aria-labelledby="ql-title">
        <div>
          <span className="ql-hero-mark" aria-hidden="true">
            <LogoMark size={34} />
          </span>
          <h1 id="ql-title" className="display ql-title">
            Launched on QORVA
          </h1>
          <p className="ql-lede">
            Every token launched from this site, checked on chain: the launch went through Montra and carried
            QORVA&apos;s code. Open one to see it and trade it.
          </p>
          <ul className="ql-stats">
            <li>
              <b>{list ? list.length.toLocaleString("en-US") : "…"}</b>
              <span>tokens launched here</span>
            </li>
            <li>
              <b>{list ? usd(volume, 1) : "…"}</b>
              <span>traded in the last 24h</span>
            </li>
            <li>
              <b>{list ? graduated : "…"}</b>
              <span>already graduated</span>
            </li>
            <li>
              <b>{newest ? ago(newest) : "—"}</b>
              <span>since the newest one</span>
            </li>
          </ul>
        </div>
        <div className="ql-hero-cta">
          <Link href="/launch" className="btn btn-bright">
            Launch a token
            <IconArrow size={18} />
          </Link>
          <small>QORVA takes nothing from your fees.</small>
        </div>
      </section>

      {list && list.length === 0 ? (
        <div className="ql-empty">
          <span className="ql-hero-mark" aria-hidden="true">
            <LogoMark size={22} />
          </span>
          <div>
            <b>No token launched here yet.</b>
            <p>The first token launched from QORVA will open this page. Yours could be the first.</p>
          </div>
          <Link href="/launch" className="btn">
            Launch the first one
          </Link>
        </div>
      ) : (
        <>
          <div className="ql-tools">
            <div className="ql-sorts" role="tablist" aria-label="Sort">
              {SORTS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={sort === s.id}
                  onClick={() => {
                    setSort(s.id);
                    setShown(PAGE);
                  }}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <label className="tr-search ql-search">
              <IconScan size={18} />
              <input
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setShown(PAGE);
                }}
                placeholder="Search name, ticker or address"
                aria-label="Search tokens launched on QORVA"
                spellCheck={false}
                autoComplete="off"
              />
            </label>
          </div>

          <div className="ql-grid">
            {list == null
              ? Array.from({ length: 5 }, (_, i) => <div key={i} className="mk-card mk-skel" aria-hidden="true" />)
              : rows.slice(0, shown).map(({ l, d }) => <LaunchedCard key={l.token} l={l} d={d} />)}
          </div>
          {list && rows.length === 0 ? <p className="mk-empty">Nothing here for that search.</p> : null}
          {rows.length > shown ? (
            <div className="ql-more">
              <button type="button" className="btn btn-light btn-sm" onClick={() => setShown((n) => n + PAGE)}>
                Show more
              </button>
            </div>
          ) : null}
        </>
      )}

      <p className="fine tr-src">Market figures from Montra&apos;s public API · not advice</p>
    </div>
  );
}

/** One token launched here: who it is, its badge and stage, its numbers, its chart and who launched it. */
function LaunchedCard({ l, d }: { l: LaunchedToken; d: TokenDetail | null }) {
  const progress = d ? Math.min(100, d.graduation.progressBps / 100) : 0;
  const creator: string | null = l.creator ?? d?.creator ?? null;
  return (
    <article className="mk-card ql-card">
      <Link
        href={`/trade/${l.token.toLowerCase()}`}
        className="mk-hit"
        aria-label={`${d?.symbol ?? shortAddress(l.token)}: open the token page`}
      />
      <div className="ql-card-top">
        <TokenAvatar src={d?.imageUrl} symbol={d?.symbol ?? ""} address={l.token} size={46} />
        <span className="mk-id">
          <b>{d?.symbol ?? shortAddress(l.token)}</b>
          <small>{d?.name ?? "Reading Montra…"}</small>
        </span>
        <span className="mk-px">
          <b>{d?.priceUsd != null ? `$${smallNumber(d.priceUsd)}` : "—"}</b>
          <small data-dir={d?.change24hPct == null ? undefined : d.change24hPct >= 0 ? "up" : "down"}>
            {pct(d?.change24hPct)}
          </small>
        </span>
      </div>
      <span className="ql-chips">
        <QorvaBadge />
        <span className="mk-chip">{ago(l.launchedAt)} old</span>
        {d ? (
          <span className="mk-chip">
            {d.graduation.stage === "graduated" ? "Graduated" : `${progress.toFixed(0)}% to graduate`}
          </span>
        ) : null}
      </span>
      <span className="ql-tiles">
        <span>
          <small>Market cap</small>
          <b>{usd(d?.marketCapUsd)}</b>
        </span>
        <span>
          <small>Vol 24h</small>
          <b>{d?.volume24hUsd ? usd(d.volume24hUsd) : "$0"}</b>
        </span>
        <span>
          <small>Holders</small>
          <b>{d ? d.holders.toLocaleString("en-US") : "—"}</b>
        </span>
      </span>
      <TriSpark token={l.token} />
      <span className="ql-by">
        <span>Launched by</span>
        <code>{creator ? shortAddress(creator) : "—"}</code>
      </span>
    </article>
  );
}
