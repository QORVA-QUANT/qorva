"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { getAddress, isAddress } from "viem";
import { IconScan } from "@/components/site/icons";
import { TokenAvatar } from "@/components/trade/TokenAvatar";
import type { MarketToken } from "@/lib/montra";
import { tokenInfo } from "@/lib/swap";
import { OFFICIAL, STOCKS, type SwapGroup, type SwapToken } from "@/lib/swapTokens";

type Tab = "all" | "official" | "stock" | "montra";

const TABS: { id: Tab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "official", label: "Official" },
  { id: "stock", label: "Stocks" },
  { id: "montra", label: "Montra" },
];

export const GROUP_LABEL: Record<SwapGroup, string> = {
  official: "Official",
  stock: "Checked on chain",
  montra: "Montra token",
  other: "Not reviewed",
};

const fromMarket = (t: MarketToken): SwapToken => ({
  address: getAddress(t.address),
  symbol: t.symbol,
  name: t.name,
  decimals: 18,
  group: "montra",
  image: t.imageUrl,
  usd: t.priceUsd,
});

const matches = (t: SwapToken, q: string) => {
  const s = q.toLowerCase();
  return t.symbol.toLowerCase().includes(s) || t.name.toLowerCase().includes(s) || t.address.toLowerCase() === s;
};

/**
 * Choose a token: the official three, the tokenized stocks we checked on chain, Montra's tokens (its
 * trending list, or a search), and any other token by pasting its address, shown as "not reviewed".
 */
export function TokenPicker({
  title,
  onPick,
  onClose,
  other,
}: {
  title: string;
  onPick: (t: SwapToken) => void;
  onClose: () => void;
  /** the token on the other side, which cannot be picked again */
  other: SwapToken;
}) {
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const [montra, setMontra] = useState<SwapToken[] | null>(null);
  const [pasted, setPasted] = useState<SwapToken | "reading" | "none" | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const back = useRef<Element | null>(null);

  // focus the search, close on Escape, give focus back to the button that opened it
  useEffect(() => {
    back.current = document.activeElement;
    input.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      (back.current as HTMLElement | null)?.focus?.();
    };
  }, [onClose]);

  const term = q.trim();
  const isAddr = isAddress(term);

  // Montra's tokens: trending until something is typed, then Montra's own search
  useEffect(() => {
    if (isAddr) return;
    let live = true;
    const t = setTimeout(
      () => {
        const p = new URLSearchParams({ sort: "trending", limit: "30" });
        if (term.length >= 2) p.set("search", term);
        fetch(`/api/market/tokens?${p}`)
          .then((r) => (r.ok ? r.json() : { tokens: [] }))
          .then((d: { tokens: MarketToken[] }) => live && setMontra(d.tokens.map(fromMarket)))
          .catch(() => live && setMontra([]));
      },
      term ? 300 : 0,
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [term, isAddr]);

  // a pasted address: our listing, Montra's directory, or the token contract itself
  useEffect(() => {
    if (!isAddr) {
      setPasted(null);
      return;
    }
    let live = true;
    setPasted("reading");
    tokenInfo(getAddress(term))
      .then((t) => live && setPasted(t ?? "none"))
      .catch(() => live && setPasted("none"));
    return () => {
      live = false;
    };
  }, [term, isAddr]);

  const groups = useMemo(() => {
    const filter = (list: SwapToken[]) => (term && !isAddr ? list.filter((t) => matches(t, term)) : list);
    const out: { id: SwapGroup; title: string; note?: string; list: SwapToken[] }[] = [];
    if (tab === "all" || tab === "official") out.push({ id: "official", title: "Official", list: filter(OFFICIAL) });
    if (tab === "all" || tab === "stock")
      out.push({
        id: "stock",
        title: "Tokenized stocks",
        note: "Addresses checked on chain by QORVA. We are not their issuer.",
        list: filter(STOCKS),
      });
    if (tab === "all" || tab === "montra")
      out.push({
        id: "montra",
        title: term && !isAddr ? "Montra tokens" : "Trending on Montra",
        note: "Launched on Montra's contracts. Every one is checked again before you swap.",
        list: montra ?? [],
      });
    return out;
  }, [tab, term, isAddr, montra]);

  const pick = (t: SwapToken) => {
    if (t.address.toLowerCase() === other.address.toLowerCase()) return;
    onPick(t);
  };

  const row = (t: SwapToken) => {
    const taken = t.address.toLowerCase() === other.address.toLowerCase();
    return (
      <li key={t.address}>
        <button type="button" className="sp-row" disabled={taken} onClick={() => pick(t)}>
          <TokenAvatar src={t.image} symbol={t.symbol} address={t.address} size={36} />
          <span className="sp-row-id">
            <b>{t.symbol}</b>
            <small>{t.name}</small>
          </span>
          <span className="sp-row-tag" data-group={t.group}>
            {taken ? "Already chosen" : GROUP_LABEL[t.group]}
          </span>
          <code>
            {t.address === "0x0000000000000000000000000000000000000000"
              ? "native"
              : `${t.address.slice(0, 6)}…${t.address.slice(-4)}`}
          </code>
        </button>
      </li>
    );
  };

  return (
    <div className="sp-veil" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sp" role="dialog" aria-modal="true" aria-labelledby="sp-title">
        <header className="sp-head">
          <h2 id="sp-title">{title}</h2>
          <button type="button" className="sp-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
        <label className="sp-search">
          <IconScan size={18} />
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search a name, or paste a contract address"
            aria-label="Search tokens or paste an address"
            spellCheck={false}
            autoComplete="off"
          />
        </label>
        {!isAddr ? (
          <div className="sp-tabs" role="tablist" aria-label="Kind">
            {TABS.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>
                {t.label}
              </button>
            ))}
          </div>
        ) : null}

        <div className="sp-list">
          {isAddr ? (
            pasted === "reading" ? (
              <p className="sp-empty">Reading that address on Elysium…</p>
            ) : pasted === "none" ? (
              <p className="sp-empty">That address is not a token on Elysium.</p>
            ) : pasted ? (
              <section>
                {pasted.group === "other" ? (
                  <p className="sp-warn">
                    Not reviewed: not a Montra launch and not on our lists. A pool can hold borrowed liquidity for a
                    moment, so having one vouches for nothing. QORVA checks it can be sold back before you swap.
                  </p>
                ) : null}
                <ul>{row(pasted)}</ul>
              </section>
            ) : null
          ) : (
            groups.map((g) => (
              <section key={g.id}>
                <h3>
                  {g.title} <span>{g.list.length}</span>
                </h3>
                {g.note ? <p className="sp-note">{g.note}</p> : null}
                {g.id === "montra" && montra == null ? (
                  <p className="sp-empty">Reading Montra&apos;s list…</p>
                ) : g.list.length ? (
                  <ul>{g.list.map(row)}</ul>
                ) : (
                  <p className="sp-empty">Nothing here for that search.</p>
                )}
              </section>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
