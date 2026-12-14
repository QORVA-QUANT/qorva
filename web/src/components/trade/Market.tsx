"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { IconArrow, IconScan } from "@/components/site/icons";
import { MiniCap, MiniHolders, MiniSwaps, MiniVolume } from "@/components/site/minis";
import { prefersReducedMotion } from "@/lib/motion";
import { ago, marketPage, pct, smallNumber, usd, type MarketTab, type MarketToken } from "@/lib/montra";
import { BannerField } from "./BannerField";
import { FuelGauge } from "./FuelGauge";
import { StageIcon } from "./StageIcon";
import { TokenAvatar } from "./TokenAvatar";
import { TokenChips } from "./TokenFacts";
import { TriSpark } from "./TriSpark";

// Each column is one stage of a Montra token, with its own colour and mark (trade.css, [data-stage]) and
// one plain line, so a first visit can tell them apart. `short` names it on the phone switch.
const COLUMNS: { id: MarketTab; label: string; short: string; line: string; hint?: string }[] = [
  { id: "trending", label: "Trending", short: "Trending", line: "Where the money is moving right now." },
  { id: "new", label: "New", short: "New", line: "Just launched. Highest risk, least history.", hint: "Live" },
  {
    id: "graduating",
    label: "About to graduate",
    short: "Graduating",
    line: "Half way or more to the graduation price.",
    hint: "50%+",
  },
  {
    id: "graduated",
    label: "Graduated",
    short: "Graduated",
    line: "Passed the line. Deeper, steadier pools.",
    hint: "16.8×",
  },
];

const STAGE_LABEL: Record<MarketToken["graduation"]["stage"], string> = {
  new: "New",
  graduating: "About to graduate",
  graduated: "Graduated",
};

/** The way a token moves through Montra's stages, for a first visit. Closing it is remembered here. */
function StageFlow() {
  const KEY = "qorva:stage-flow";
  const [open, setOpen] = useState(true);

  useEffect(() => {
    try {
      if (localStorage.getItem(KEY) === "closed") setOpen(false);
    } catch {
      // storage refused: the strip just shows
    }
  }, []);

  if (!open) return null;
  const steps: { id: MarketTab; title: string; line: string }[] = [
    { id: "new", title: "New", line: "Just launched" },
    { id: "graduating", title: "About to graduate", line: "Half way to the graduation price" },
    { id: "graduated", title: "Graduated", line: "Passed it: a deeper pool" },
  ];
  return (
    <section className="tr-flow" aria-label="How a token moves on Montra">
      <b className="tr-flow-title">How a token moves on Montra</b>
      <ol className="tr-flow-steps">
        {steps.map((st) => (
          <li key={st.id} className="tr-step" data-stage={st.id}>
            <StageIcon stage={st.id} size={34} />
            <span>
              <strong>{st.title}</strong>
              <small>{st.line}</small>
            </span>
          </li>
        ))}
        <li className="tr-step" data-stage="trending">
          <StageIcon stage="trending" size={34} />
          <span>
            <strong>Trending</strong>
            <small>Busiest right now, at any stage</small>
          </span>
        </li>
      </ol>
      <button
        type="button"
        className="tr-flow-x"
        aria-label="Hide this guide"
        onClick={() => {
          setOpen(false);
          try {
            localStorage.setItem(KEY, "closed");
          } catch {
            // not remembered: it shows again next visit
          }
        }}
      >
        ×
      </button>
    </section>
  );
}

/**
 * The Elysium market as a board: a banner with the triangle print, then the Fuel Tank and one search
 * for every column beside Trending (one row that slides), and New / About to graduate / Graduated side
 * by side under them (a switch picks one column on phones). Every card opens the token's page, where
 * it is checked and traded.
 */
export function Market() {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [phoneTab, setPhoneTab] = useState<MarketTab>("trending");

  useEffect(() => {
    const t = setTimeout(() => setSearch(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  return (
    <div className="tr">
      <section className="tr-banner" aria-labelledby="tr-title">
        <BannerField className="tr-banner-field" />
        <div className="tr-banner-copy">
          <h1 id="tr-title" className="display tr-title">
            Trade every token on Elysium.
          </h1>
          <p className="lede">
            Every Montra pool paired with HYPE, on one board. Each token is checked before you buy, buys can pay from
            your Fuel Tank instead of your vault, and QORVA adds no fee.
          </p>
        </div>
      </section>

      <StageFlow />

      <div className="tr-board">
        <div className="tr-side">
          <FuelGauge />
          <label className="tr-search">
            <IconScan size={18} />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, symbol or address"
              aria-label="Search tokens in every column"
              spellCheck={false}
              autoComplete="off"
            />
          </label>
          <div className="tr-switch" role="tablist" aria-label="Column">
            {COLUMNS.map((c) => (
              <button
                key={c.id}
                type="button"
                role="tab"
                aria-selected={phoneTab === c.id}
                data-stage={c.id}
                onClick={() => setPhoneTab(c.id)}
              >
                <i className="tr-switch-dot" aria-hidden="true" />
                {c.short}
              </button>
            ))}
          </div>
          <p className="fine tr-src">Market data from Montra&apos;s public API · HYPE-paired pools · not advice</p>
        </div>

        {COLUMNS.map((c) => (
          <MarketColumn
            key={c.id}
            tab={c.id}
            label={c.label}
            line={c.line}
            hint={c.hint}
            search={search}
            shown={phoneTab === c.id}
            rail={c.id === "trending"}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * A row of cards that slides sideways: arrow buttons move it by what is on screen, touch swipes it,
 * a mouse can drag it, and it always rests on a card's edge. `onNearEnd` fires when the last screen of
 * cards comes into view, so the row can fetch the next page before it runs out.
 */
function useRail(onNearEnd: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ start: true, end: true });
  const drag = useRef<{ x: number; left: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  const nearEnd = useRef(onNearEnd);

  useEffect(() => {
    nearEnd.current = onNearEnd;
  });

  // one step = one card plus the gap after it
  const pitch = () => {
    const el = ref.current;
    const card = el?.querySelector<HTMLElement>(".mk-card");
    if (!el || !card) return 0;
    return card.offsetWidth + (parseFloat(getComputedStyle(el).columnGap) || 0);
  };

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    setEdge({ start: el.scrollLeft <= 2, end: el.scrollLeft >= max - 2 });
    if (el.scrollLeft >= max - el.clientWidth) nearEnd.current();
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);

  const glide = (left: number) => ref.current?.scrollTo({ left, behavior: prefersReducedMotion() ? "auto" : "smooth" });

  const step = (dir: 1 | -1) => {
    const el = ref.current;
    const p = pitch();
    if (!el || !p) return;
    const perScreen = Math.max(1, Math.round(el.clientWidth / p));
    glide((Math.round(el.scrollLeft / p) + dir * perScreen) * p);
  };

  const handlers = {
    onScroll: measure,
    onPointerDown(e: PointerEvent<HTMLDivElement>) {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      drag.current = { x: e.clientX, left: e.currentTarget.scrollLeft, moved: false };
    },
    onPointerMove(e: PointerEvent<HTMLDivElement>) {
      const d = drag.current;
      if (!d) return;
      const dx = e.clientX - d.x;
      if (!d.moved) {
        if (Math.abs(dx) < 6) return;
        d.moved = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.dataset.dragging = "";
      }
      e.currentTarget.scrollLeft = d.left - dx;
    },
    onPointerUp(e: PointerEvent<HTMLDivElement>) {
      const d = drag.current;
      drag.current = null;
      if (!d?.moved) return;
      delete e.currentTarget.dataset.dragging;
      // a drag is not a click on the card under the pointer
      dragged.current = true;
      setTimeout(() => (dragged.current = false), 0);
      const p = pitch();
      if (p) glide(Math.round(e.currentTarget.scrollLeft / p) * p);
    },
    onPointerCancel(e: PointerEvent<HTMLDivElement>) {
      drag.current = null;
      delete e.currentTarget.dataset.dragging;
    },
    onClickCapture(e: MouseEvent<HTMLDivElement>) {
      if (!dragged.current) return;
      e.preventDefault();
      e.stopPropagation();
    },
  };

  return { ref, edge, step, measure, handlers };
}

function MarketColumn({
  tab,
  label,
  line,
  hint,
  search,
  shown,
  rail = false,
}: {
  tab: MarketTab;
  label: string;
  line: string;
  hint?: string;
  search: string;
  shown: boolean;
  rail?: boolean;
}) {
  const [rows, setRows] = useState<MarketToken[]>([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [state, setState] = useState<"loading" | "ok" | "error" | "busy">("loading");
  const asked = useRef(0);
  const fetching = useRef(false);

  useEffect(() => {
    const n = ++asked.current;
    setState("loading");
    marketPage(tab, 1, search || undefined)
      .then((d) => {
        if (n !== asked.current) return;
        setRows(d.tokens);
        setPage(1);
        setPages(d.pages);
        setState("ok");
      })
      .catch((e: Error) => n === asked.current && setState(e.message === "busy" ? "busy" : "error"));
  }, [tab, search]);

  // the first page refreshes itself every 20 seconds
  useEffect(() => {
    if (page !== 1) return;
    const t = setInterval(() => {
      const n = asked.current;
      marketPage(tab, 1, search || undefined)
        .then((d) => n === asked.current && setRows(d.tokens))
        .catch(() => {});
    }, 20_000);
    return () => clearInterval(t);
  }, [tab, search, page]);

  function more() {
    if (fetching.current || page >= pages || state !== "ok") return;
    fetching.current = true;
    const n = asked.current;
    marketPage(tab, page + 1, search || undefined)
      .then((d) => {
        if (n !== asked.current) return;
        setRows((r) => [...r, ...d.tokens.filter((t) => !r.some((x) => x.address === t.address))]);
        setPage(page + 1);
        setPages(d.pages);
      })
      .catch(() => {})
      .finally(() => (fetching.current = false));
  }

  const slider = useRail(more);
  const { measure } = slider;
  useEffect(() => {
    if (rail) measure();
  }, [rail, rows, measure]);

  const skeletons =
    state === "loading" && rows.length === 0
      ? Array.from({ length: rail ? 4 : 5 }, (_, i) => <div key={i} className="mk-card mk-skel" aria-hidden="true" />)
      : null;
  const note =
    state === "ok" && rows.length === 0 ? (
      <p className="mk-empty">Nothing here for that search.</p>
    ) : state === "error" || state === "busy" ? (
      <p className="mk-empty">
        {state === "busy" ? "Montra is busy. Trying again shortly." : "Market data is unavailable."}
      </p>
    ) : null;
  const railId = `mk-rail-${tab}`;

  return (
    <section
      className="mk-col"
      data-tab={tab}
      data-stage={tab}
      data-shown={shown ? "" : undefined}
      aria-label={label}
      aria-busy={state === "loading"}
    >
      <header className="mk-head">
        <StageIcon stage={tab} />
        <span className="mk-head-text">
          <h2>{label}</h2>
          <p>{line}</p>
        </span>
        <span className="mk-head-end">
          {hint ? <small className="mk-hint">{hint}</small> : null}
          {rail ? (
            <span className="mk-nav">
              <button
                type="button"
                className="mk-arrow"
                data-dir="prev"
                aria-label={`Previous ${label.toLowerCase()} tokens`}
                aria-controls={railId}
                disabled={slider.edge.start}
                onClick={() => slider.step(-1)}
              >
                <IconArrow size={16} />
              </button>
              <button
                type="button"
                className="mk-arrow"
                aria-label={`More ${label.toLowerCase()} tokens`}
                aria-controls={railId}
                disabled={slider.edge.end && page >= pages}
                onClick={() => slider.step(1)}
              >
                <IconArrow size={16} />
              </button>
            </span>
          ) : null}
        </span>
      </header>
      {rail ? (
        <>
          <div className="mk-rail" id={railId} ref={slider.ref} {...slider.handlers}>
            {skeletons}
            {rows.map((t, i) => (
              <TokenCard key={t.address} t={t} column={tab} rank={i + 1} />
            ))}
          </div>
          {note}
        </>
      ) : (
        <div className="mk-list">
          {skeletons}
          {rows.map((t) => (
            <TokenCard key={t.address} t={t} column={tab} />
          ))}
          {note}
          {page < pages && state === "ok" ? (
            <button type="button" className="btn btn-light btn-sm mk-more" onClick={more}>
              Show more
            </button>
          ) : null}
        </div>
      )}
    </section>
  );
}

/** How old something is, short: 34s, 4m, 2h, 3d. */
function shortAgo(ms: number) {
  const sec = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h`;
  return `${Math.floor(sec / 86400)}d`;
}

/**
 * The one figure that matters most for the column a card sits in, large and in the stage's colour:
 * Trending the money of the last hour, New how young it is, About to graduate how far along it is,
 * Graduated how big it has grown.
 */
function Hero({ t, column }: { t: MarketToken; column: MarketTab }) {
  if (column === "graduating") {
    const p = Math.min(100, t.graduation.progressBps / 100);
    return (
      <span className="mk-hero" data-kind="progress" title={`${p.toFixed(0)}% of the way to graduation`}>
        <b>{p.toFixed(0)}%</b>
        <em>{Math.max(0, 100 - p).toFixed(0)}% to graduate</em>
        <i style={{ ["--p" as string]: `${p}%` }} />
      </span>
    );
  }
  const [label, value, aside] =
    column === "trending"
      ? [
          "Volume, last hour",
          usd(t.volume1hUsd ?? null),
          t.traders1h != null ? `${t.traders1h.toLocaleString("en-US")} traders` : null,
        ]
      : column === "new"
        ? ["Launched", `${shortAgo(t.launchedAt)} ago`, "Brand new: little to judge it by yet"]
        : [
            "Market cap",
            usd(t.marketCapUsd),
            t.graduation.graduatedAt ? `Graduated ${ago(t.graduation.graduatedAt)} ago` : "Graduated",
          ];
  return (
    <span className="mk-hero">
      <span>
        <small>{label}</small>
        <b>{value}</b>
      </span>
      {aside ? <em>{aside}</em> : null}
    </span>
  );
}

/**
 * One token: picture, name, the 24-hour triangle chart and price; a row of chips (on Trending first its
 * stage, then the contract address to copy, age, last trade, pool fee, sealed liquidity); the column's own
 * figure, large; then the other numbers in small tiles. On Trending the card also carries its rank. The
 * whole card opens the token's page through a link laid over it, so the copy button can sit on top.
 */
function TokenCard({ t, column, rank }: { t: MarketToken; column: MarketTab; rank?: number }) {
  const stage = t.graduation.stage;
  const progress = Math.min(100, t.graduation.progressBps / 100);
  const badge =
    column === "trending" ? (
      <span className="mk-chip mk-stage" data-stage={stage}>
        <StageIcon stage={stage} size={20} />
        {STAGE_LABEL[stage]}
        {stage === "graduating" ? ` · ${progress.toFixed(0)}%` : ""}
      </span>
    ) : null;
  return (
    <article className="mk-card" data-rank={rank ?? undefined}>
      <Link
        href={`/trade/${t.address}`}
        className="mk-hit"
        draggable={false}
        aria-label={`${rank ? `Number ${rank}: ` : ""}${t.symbol}, ${t.name}: open the token page`}
      />
      {rank ? (
        <span className="mk-rank" aria-hidden="true">
          #{rank}
        </span>
      ) : null}
      <div className="mk-body">
        <TokenAvatar src={t.imageUrl} symbol={t.symbol} address={t.address} size={48} />
        <span className="mk-id">
          <b>{t.symbol}</b>
          <small>{t.name}</small>
        </span>
        <TriSpark token={t.address} />
        <span className="mk-px">
          <b>{t.priceUsd != null ? `$${smallNumber(t.priceUsd)}` : "—"}</b>
          <small data-dir={t.change24hPct == null ? undefined : t.change24hPct >= 0 ? "up" : "down"}>
            {pct(t.change24hPct)}
          </small>
        </span>

        <TokenChips t={t} lead={badge} omitAge={column === "new" || column === "trending"} />

        <Hero t={t} column={column} />

        <span className="mk-stats">
          {column === "graduated" ? null : (
            <span>
              <MiniCap size={34} />
              <small>MC</small>
              <b>{usd(t.marketCapUsd)}</b>
            </span>
          )}
          <span>
            <MiniVolume size={34} />
            <small>Vol 24h</small>
            <b>{usd(t.volume24hUsd)}</b>
          </span>
          <span>
            <MiniHolders size={34} />
            <small>Holders</small>
            <b>{t.holders.toLocaleString("en-US")}</b>
          </span>
          <span data-extra="">
            <MiniSwaps size={34} />
            <small>Swaps</small>
            <b>{t.swaps.toLocaleString("en-US")}</b>
          </span>
        </span>
      </div>
    </article>
  );
}
