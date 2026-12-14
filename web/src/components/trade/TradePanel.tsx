"use client";

import { elysium } from "@qorva/config";
import { useCallback, useEffect, useMemo, useState } from "react";
import { formatUnits, parseUnits, type Address, type Hash } from "viem";
import { IconArrow } from "@/components/site/icons";
import { ObjFuel, ObjVault } from "@/components/site/objects";
import type { Holders, TokenDetail } from "@/lib/montra";
import {
  approveExact,
  ensureElysium,
  explain,
  hypeBalance,
  quote,
  roundTrip,
  settle,
  swap,
  tokenBalance,
  withdrawFuel,
  type PoolInfo,
  type RoundTrip,
  type Side,
} from "@/lib/trade";
import { refreshFuel, useFuel } from "@/lib/useFuel";
import { connectNote, connectWallet, useWallet } from "@/lib/wallet";
import { MoneyPath, type LegState, type PathLeg } from "./MoneyPath";
import { PreTradeCheck } from "./PreTradeCheck";

const GAS_RESERVE = 10n ** 15n; // 0.001 HYPE kept back for gas; a trade costs about 0.0001 today
const SLIPPAGES = [50, 100, 200, 500]; // basis points
const TX = (h: string) => `${elysium.blockExplorers.default.url}/tx/${h}`;

export function amountText(v: bigint, decimals = 18, max = 6) {
  const s = formatUnits(v, decimals);
  const [i, f = ""] = s.split(".");
  const intPart = Number(i).toLocaleString("en-US");
  const frac = f.slice(0, Number(i) >= 1000 ? 2 : max).replace(/0+$/, "");
  return frac ? `${intPart}.${frac}` : intPart;
}

function parse(v: string, decimals: number) {
  try {
    const t = v.trim();
    if (!t || !/^\d*\.?\d*$/.test(t)) return null;
    const n = parseUnits(t, decimals);
    return n > 0n ? n : null;
  } catch {
    return null;
  }
}

type Step = { label: string; hash?: Hash; state: "wait" | "sign" | "chain" | "done" };

/** What a finished trade did, shown as a receipt: what was paid, from where, and what is left. */
type Receipt = {
  side: Side;
  paid: bigint;
  got: bigint;
  from: "fuel" | "wallet";
  left: bigint | null;
  hash: Hash;
};

const IDLE: Record<PathLeg, LegState> = { fuel: "idle", swap: "idle" };

/**
 * Buy and sell one Montra token. A buy is paid from the Fuel Tank (protected: the vault sends today's
 * allowance to the hot wallet first) or from this wallet's own HYPE (not protected). Quotes are the
 * router's exact quote; the minimum is the quote less the chosen slippage. Allowances are exactly the
 * size of the sale.
 */
export function TradePanel({
  token,
  detail,
  pool,
  holders,
  decimals,
  onTraded,
}: {
  token: Address;
  detail: TokenDetail;
  pool: PoolInfo | null;
  holders: Holders | null;
  decimals: number;
  onTraded: () => void;
}) {
  const { account, busy } = useWallet();
  const [side, setSide] = useState<Side>("buy");
  const [source, setSource] = useState<"fuel" | "wallet">("fuel");
  const [input, setInput] = useState("");
  const [slip, setSlip] = useState(100);
  const [out, setOut] = useState<bigint | null>(null);
  const [quoteErr, setQuoteErr] = useState<string | null>(null);
  const [trip, setTrip] = useState<RoundTrip | null>(null);
  const [hype, setHype] = useState<bigint | null>(null);
  const [held, setHeld] = useState<bigint | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [legs, setLegs] = useState(IDLE);
  const [receipt, setReceipt] = useState<Receipt | null>(null);

  const acct = account as Address | null;
  const fuel = useFuel(acct);
  const inDecimals = side === "buy" ? 18 : decimals;
  const amountIn = useMemo(() => parse(input, inDecimals), [input, inDecimals]);
  const fuelReady = fuel?.status === "ok" && !fuel.frozen;
  const fromFuel = side === "buy" && source === "fuel";

  const refresh = useCallback(() => {
    if (!acct) {
      setHype(null);
      setHeld(null);
      return;
    }
    hypeBalance(acct)
      .then(setHype)
      .catch(() => {});
    tokenBalance(token, acct)
      .then(setHeld)
      .catch(() => {});
  }, [acct, token]);

  useEffect(refresh, [refresh]);

  // Without a usable Fuel Tank the buy is paid from the wallet; the choice stays visible and honest.
  useEffect(() => {
    if (fuel && !fuelReady) setSource("wallet");
  }, [fuel, fuelReady]);

  // Exact quote, a short pause after typing; a buy also gets its round-trip check at the same size.
  useEffect(() => {
    setOut(null);
    setQuoteErr(null);
    if (!pool || !amountIn) return;
    let live = true;
    const t = setTimeout(() => {
      quote(pool, side, amountIn)
        .then((v) => live && setOut(v))
        .catch((e) => live && setQuoteErr(explain(e)));
    }, 350);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [pool, side, amountIn]);

  useEffect(() => {
    if (!pool) return;
    let live = true;
    const size = side === "buy" && amountIn ? amountIn : 10n ** 17n; // 0.1 HYPE until an amount is typed
    const t = setTimeout(() => {
      roundTrip(pool, token, size).then((r) => live && setTrip(r));
    }, 500);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [pool, token, side, amountIn]);

  const minOut = out != null ? (out * BigInt(10_000 - slip)) / 10_000n : null;

  // What stands in the way, in one sentence, or null when the trade can go.
  const blocker = (() => {
    if (!pool) return "Reading the pool…";
    if (!amountIn) return "Enter an amount.";
    if (quoteErr) return quoteErr;
    if (out == null) return "Getting an exact quote…";
    if (side === "sell") {
      if (held != null && amountIn > held) return `You hold ${amountText(held, decimals)} ${detail.symbol}.`;
      if (hype != null && hype < GAS_RESERVE) return "Keep about 0.001 HYPE in this wallet for gas.";
      return null;
    }
    if (fromFuel) {
      if (fuel?.status !== "ok") return "No Fuel Tank for this wallet.";
      if (fuel.frozen) return "Your Fuel Tank is frozen.";
      if (amountIn > fuel.capPerTx) return `One Fuel Tank payment is at most ${amountText(fuel.capPerTx)} HYPE.`;
      if (amountIn > fuel.available) return `${amountText(fuel.available)} HYPE left in today's Fuel Tank.`;
      if (hype != null && hype < GAS_RESERVE) return "Keep about 0.001 HYPE in this wallet for gas.";
      return null;
    }
    if (hype != null && amountIn + GAS_RESERVE > hype)
      return "Not enough HYPE in this wallet (keep about 0.001 for gas).";
    return null;
  })();

  function max() {
    if (side === "sell") {
      if (held != null) setInput(formatUnits(held, decimals));
      return;
    }
    if (fromFuel && fuel?.status === "ok") {
      const m = fuel.available < fuel.capPerTx ? fuel.available : fuel.capPerTx;
      setInput(formatUnits(m, 18));
    } else if (hype != null && hype > GAS_RESERVE) setInput(formatUnits(hype - GAS_RESERVE, 18));
  }

  async function run() {
    if (!acct || !pool || !amountIn || blocker) return;
    setRunning(true);
    setNote(null);
    setReceipt(null);
    setLegs(IDLE);
    const plan: Step[] = [];
    if (fromFuel) plan.push({ label: `Take ${amountText(amountIn)} HYPE from your Fuel Tank`, state: "wait" });
    if (side === "sell")
      plan.push({ label: `Allow exactly ${amountText(amountIn, decimals)} ${detail.symbol}`, state: "wait" });
    plan.push({ label: side === "buy" ? `Buy ${detail.symbol}` : `Sell ${detail.symbol}`, state: "wait" });
    setSteps(plan);
    const mark = (i: number, patch: Partial<Step>) =>
      setSteps((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));
    let i = 0;
    try {
      await ensureElysium();
      if (fromFuel && fuel?.status === "ok") {
        mark(i, { state: "sign" });
        setLegs((l) => ({ ...l, fuel: "live" }));
        const h = await withdrawFuel(acct, fuel.vault, amountIn);
        mark(i, { state: "chain", hash: h });
        await settle(h);
        mark(i++, { state: "done" });
        setLegs((l) => ({ ...l, fuel: "done" }));
      }
      if (side === "sell") {
        mark(i, { state: "sign" });
        const h = await approveExact(acct, token, amountIn);
        if (h) {
          mark(i, { state: "chain", hash: h });
          await settle(h);
        }
        mark(i++, { state: "done" });
      }
      // a fresh exact quote right before signing, so the minimum matches the pool now
      const fresh = await quote(pool, side, amountIn);
      mark(i, { state: "sign" });
      setLegs((l) => ({ ...l, swap: "live" }));
      const h = await swap({ account: acct, pool, side, amountIn, minOut: (fresh * BigInt(10_000 - slip)) / 10_000n });
      mark(i, { state: "chain", hash: h });
      await settle(h);
      mark(i, { state: "done" });
      setLegs((l) => ({ ...l, swap: "done" }));
      setReceipt({
        side,
        paid: amountIn,
        got: fresh,
        from: fromFuel ? "fuel" : "wallet",
        left: fromFuel && fuel?.status === "ok" ? fuel.available - amountIn : null,
        hash: h,
      });
      setSteps([]);
      setInput("");
      refresh();
      refreshFuel();
      onTraded();
    } catch (e) {
      setNote(explain(e));
      setLegs(IDLE);
      setSteps((s) => s.map((x) => (x.state === "sign" || x.state === "chain" ? { ...x, state: "wait" } : x)));
    } finally {
      setRunning(false);
    }
  }

  const tradable = detail.quote.native;

  return (
    <section className="tp" aria-label={`Trade ${detail.symbol}`}>
      <div className="tp-sides" role="tablist" aria-label="Side">
        {(["buy", "sell"] as const).map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={side === s}
            data-side={s}
            onClick={() => {
              setSide(s);
              setInput("");
              setSteps([]);
              setNote(null);
              setReceipt(null);
              setLegs(IDLE);
            }}
          >
            {s === "buy" ? "Buy" : "Sell"}
          </button>
        ))}
      </div>

      {!tradable ? (
        <p className="tp-off">
          This pool trades against {detail.quote.symbol}. QORVA trades HYPE-paired pools for now; this one is coming
          next.
        </p>
      ) : (
        <>
          {side === "buy" ? (
            <div className="tp-source" role="radiogroup" aria-label="Pay from">
              <button
                type="button"
                role="radio"
                aria-checked={source === "fuel"}
                disabled={!fuelReady}
                onClick={() => setSource("fuel")}
              >
                <ObjFuel size={34} />
                <span>
                  <b>Fuel Tank</b>
                  <small>
                    {fuel?.status === "ok"
                      ? fuel.frozen
                        ? "Frozen"
                        : `${amountText(fuel.available)} HYPE left today`
                      : fuel?.status === "not-live"
                        ? "Opens when QORVA is live"
                        : acct
                          ? "No vault for this wallet"
                          : "Protected"}
                  </small>
                </span>
              </button>
              <button type="button" role="radio" aria-checked={source === "wallet"} onClick={() => setSource("wallet")}>
                <span className="tp-src-dot" aria-hidden="true" />
                <span>
                  <b>This wallet</b>
                  <small>{hype != null ? `${amountText(hype, 18, 4)} HYPE · not protected` : "Not protected"}</small>
                </span>
              </button>
            </div>
          ) : null}

          <label className="tp-field">
            <span className="tp-field-top">
              <span>{side === "buy" ? "You pay" : "You sell"}</span>
              {acct ? (
                <button type="button" className="tp-max" onClick={max}>
                  Max
                </button>
              ) : null}
            </span>
            <span className="tp-input">
              <input
                inputMode="decimal"
                placeholder="0.0"
                value={input}
                onChange={(e) => setInput(e.target.value.replace(",", "."))}
                aria-label={side === "buy" ? "HYPE to pay" : `${detail.symbol} to sell`}
              />
              <b>{side === "buy" ? "HYPE" : detail.symbol}</b>
            </span>
            {side === "sell" && held != null ? (
              <small className="tp-hint">
                You hold {amountText(held, decimals)} {detail.symbol}
              </small>
            ) : null}
          </label>

          <div className="tp-out">
            <span>You get at least</span>
            <b>
              {minOut != null ? amountText(minOut, side === "buy" ? decimals : 18) : "—"}{" "}
              {side === "buy" ? detail.symbol : "HYPE"}
            </b>
            <small>
              Quote {out != null ? amountText(out, side === "buy" ? decimals : 18) : "—"} · slippage{" "}
              <span className="tp-slips">
                {SLIPPAGES.map((s) => (
                  <button key={s} type="button" aria-pressed={slip === s} onClick={() => setSlip(s)}>
                    {s / 100}%
                  </button>
                ))}
              </span>
            </small>
          </div>

          {side === "buy" ? <PreTradeCheck pool={pool} trip={trip} detail={detail} holders={holders} /> : null}

          <MoneyPath
            side={side}
            source={side === "buy" ? source : "wallet"}
            fuel={fuel}
            amountIn={amountIn}
            symbol={detail.symbol}
            image={detail.imageUrl}
            token={token}
            legs={legs}
          />

          {!acct ? (
            <button
              type="button"
              className="btn tp-go"
              disabled={busy}
              onClick={async () => setNote(connectNote(await connectWallet()))}
            >
              Connect wallet
            </button>
          ) : (
            <button
              type="button"
              className={`btn tp-go ${side === "buy" ? "btn-bright" : ""}`}
              disabled={running || blocker != null}
              onClick={run}
            >
              {running
                ? "Check your wallet…"
                : (blocker ?? (side === "buy" ? `Buy ${detail.symbol}` : `Sell ${detail.symbol}`))}
              {!running && !blocker ? <IconArrow size={18} /> : null}
            </button>
          )}

          {steps.length ? (
            <ol className="tp-steps">
              {steps.map((s, i) => (
                <li key={i} data-state={s.state}>
                  <span>{s.label}</span>
                  {s.hash ? (
                    <a href={TX(s.hash)} target="_blank" rel="noreferrer">
                      {s.state === "done" ? "Done" : "Pending"} ↗
                    </a>
                  ) : (
                    <em>{s.state === "sign" ? "Sign in wallet" : s.state === "done" ? "Done" : ""}</em>
                  )}
                </li>
              ))}
            </ol>
          ) : null}
          {receipt ? (
            <div className="rc" role="status">
              <ObjVault size={44} />
              <div>
                <b>
                  {receipt.side === "buy"
                    ? `Bought about ${amountText(receipt.got, decimals)} ${detail.symbol}`
                    : `Sold for about ${amountText(receipt.got)} HYPE`}
                </b>
                <ul>
                  {receipt.side === "buy" ? (
                    <li>
                      Paid {amountText(receipt.paid)} HYPE from{" "}
                      {receipt.from === "fuel" ? "your Fuel Tank" : "this wallet (not protected)"}
                    </li>
                  ) : (
                    <li>
                      Sold {amountText(receipt.paid, decimals)} {detail.symbol}
                    </li>
                  )}
                  {receipt.left != null ? (
                    <li>{amountText(receipt.left)} HYPE left in today&apos;s Fuel Tank</li>
                  ) : null}
                  <li data-ok="">Vault untouched</li>
                </ul>
                <a href={TX(receipt.hash)} target="_blank" rel="noreferrer">
                  View transaction ↗
                </a>
              </div>
            </div>
          ) : null}
          {note ? <p className="tp-note">{note}</p> : null}
        </>
      )}
    </section>
  );
}
