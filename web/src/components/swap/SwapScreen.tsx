"use client";

import { elysium } from "@qorva/config";
import { useCallback, useEffect, useMemo, useState } from "react";
import { formatUnits, parseUnits, type Address, type Hash } from "viem";
import { IconArrow, IconSwap } from "@/components/site/icons";
import { ObjFuel, ObjVault } from "@/components/site/objects";
import { BannerField } from "@/components/trade/BannerField";
import { TokenAvatar } from "@/components/trade/TokenAvatar";
import { amountText } from "@/components/trade/TradePanel";
import {
  DYNAMIC_FEE,
  explainSwap,
  findRoute,
  marketPrices,
  priceImpact,
  quoteRoute,
  sellBack,
  sendSwap,
  swapAllowances,
  type Found,
  type SellBack,
  type SwapAllowance,
  type SwapStep,
} from "@/lib/swap";
import { HYPE, KNTQ, isNative, type SwapToken } from "@/lib/swapTokens";
import {
  ensureElysium,
  hypeBalance,
  sendHypeToVault,
  sendTokenToVault,
  settle,
  tokenBalance,
  tokenDecimals,
  withdrawFuel,
} from "@/lib/trade";
import { refreshFuel, useFuel } from "@/lib/useFuel";
import { connectNote, connectWallet, useWallet } from "@/lib/wallet";
import { RouteMap } from "./RouteMap";
import { GROUP_LABEL, TokenPicker } from "./TokenPicker";

const GAS_RESERVE = 10n ** 15n; // 0.001 HYPE kept back for gas
const MAX_IMPACT = 15; // percent: a swap that moves the price more than this is stopped
const MAX_UNDER_MARKET = 15; // percent under Hyperliquid's price that stops a swap
const SLIPPAGES = [50, 100, 300, 500]; // basis points
const TX = (h: string) => `${elysium.blockExplorers.default.url}/tx/${h}`;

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

const usdText = (v: number) =>
  `$${v.toLocaleString("en-US", { maximumFractionDigits: v >= 100 ? 0 : v >= 1 ? 2 : 4 })}`;

type Step = { key: "fuel" | SwapStep; label: string; hash?: Hash; state: "wait" | "sign" | "chain" | "done" };

type Receipt = {
  paid: bigint;
  got: bigint;
  tokenIn: SwapToken;
  tokenOut: SwapToken;
  from: "fuel" | "wallet";
  hash: Hash;
};

/**
 * Swap any asset on Elysium for another: the banner, the swap itself (pay, receive, the route's
 * numbers and the slippage), the route as a path, the checks made before you sign, and what this
 * wallet still allows on the Swap path.
 */
export function SwapScreen() {
  const { account, busy } = useWallet();
  const acct = account as Address | null;
  const fuel = useFuel(acct);

  const [tokenIn, setTokenIn] = useState<SwapToken>(HYPE);
  const [tokenOut, setTokenOut] = useState<SwapToken>(KNTQ);
  const [input, setInput] = useState("");
  const [picker, setPicker] = useState<"in" | "out" | null>(null);
  const [source, setSource] = useState<"fuel" | "wallet">("fuel");
  const [slip, setSlip] = useState(100);
  const [slipChosen, setSlipChosen] = useState(false);

  const [found, setFound] = useState<Found | null>(null);
  const [finding, setFinding] = useState(false);
  const [findErr, setFindErr] = useState<string | null>(null);
  const [impact, setImpact] = useState<number | null>(null);
  const [check, setCheck] = useState<SellBack | null>(null);
  const [prices, setPrices] = useState<Map<string, number>>(new Map());

  const [hype, setHype] = useState<bigint | null>(null);
  const [balIn, setBalIn] = useState<bigint | null>(null);
  const [allowances, setAllowances] = useState<SwapAllowance[] | null>(null);

  const [steps, setSteps] = useState<Step[]>([]);
  const [running, setRunning] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [kept, setKept] = useState<"no" | "sending" | "done">("no");

  const nativeIn = isNative(tokenIn.address);
  const amountIn = useMemo(() => parse(input, tokenIn.decimals), [input, tokenIn.decimals]);
  const fuelReady = fuel?.status === "ok" && !fuel.frozen;
  const fromFuel = nativeIn && source === "fuel";
  const best = found?.best ?? null;
  const viaMontra = !!best?.hops.some((h) => h.key.fee & DYNAMIC_FEE);

  // ---------------------------------------------------------------- reads

  const refresh = useCallback(() => {
    if (!acct) {
      setHype(null);
      setBalIn(null);
      setAllowances(null);
      return;
    }
    hypeBalance(acct)
      .then(setHype)
      .catch(() => {});
    if (isNative(tokenIn.address)) setBalIn(null);
    else
      tokenBalance(tokenIn.address, acct)
        .then(setBalIn)
        .catch(() => setBalIn(null));
    if (isNative(tokenIn.address)) setAllowances(null);
    else
      swapAllowances(acct, tokenIn.address)
        .then(setAllowances)
        .catch(() => setAllowances(null));
  }, [acct, tokenIn.address]);

  useEffect(refresh, [refresh]);

  useEffect(() => {
    if (fuel && !fuelReady) setSource("wallet");
  }, [fuel, fuelReady]);

  // the best route, a short pause after typing
  useEffect(() => {
    setFound(null);
    setFindErr(null);
    setImpact(null);
    setCheck(null);
    if (!amountIn) return;
    let live = true;
    setFinding(true);
    const t = setTimeout(() => {
      findRoute(tokenIn.address, tokenOut.address, amountIn)
        .then((f) => live && setFound(f))
        .catch((e) => live && setFindErr(explainSwap(e)))
        .finally(() => live && setFinding(false));
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
      setFinding(false);
    };
  }, [tokenIn.address, tokenOut.address, amountIn]);

  // a route through a Montra pool starts at 5% slippage (its fee moves with each trade), others at 1%
  useEffect(() => {
    if (!slipChosen && best) setSlip(viaMontra ? 500 : 100);
  }, [best, viaMontra, slipChosen]);

  // the price impact, and for anything but the official three, buy-then-sell-back through the route
  useEffect(() => {
    if (!best) return;
    let live = true;
    priceImpact(best).then((v) => live && setImpact(v));
    if (tokenOut.group !== "official") sellBack(best).then((v) => live && setCheck(v));
    return () => {
      live = false;
    };
  }, [best, tokenOut.group]);

  // Hyperliquid's prices for the pair, every 30 seconds
  useEffect(() => {
    let live = true;
    const load = () => marketPrices([tokenIn, tokenOut]).then((m) => live && setPrices(m));
    load();
    const t = setInterval(load, 30_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [tokenIn, tokenOut]);

  // ---------------------------------------------------------------- numbers

  const minOut = best ? (best.amountOut * BigInt(10_000 - slip)) / 10_000n : null;
  const inUnits = amountIn ? Number(formatUnits(amountIn, tokenIn.decimals)) : null;
  const outUnits = best ? Number(formatUnits(best.amountOut, tokenOut.decimals)) : null;
  const pIn = prices.get(tokenIn.address.toLowerCase()) ?? tokenIn.usd ?? null;
  const pOut = prices.get(tokenOut.address.toLowerCase()) ?? tokenOut.usd ?? null;
  const hlIn = prices.get(tokenIn.address.toLowerCase());
  const hlOut = prices.get(tokenOut.address.toLowerCase());
  const vsMarket = inUnits && outUnits && hlIn && hlOut ? (outUnits / ((inUnits * hlIn) / hlOut) - 1) * 100 : null;

  const blocker = (() => {
    if (!amountIn) return "Enter an amount";
    if (finding) return "Finding the best route…";
    if (findErr) return findErr;
    if (!found) return "Finding the best route…";
    if (!best) return "No route right now";
    if (impact != null && impact >= MAX_IMPACT) return `Price impact too high (${impact.toFixed(1)}%)`;
    if (vsMarket != null && vsMarket <= -MAX_UNDER_MARKET)
      return `${Math.abs(vsMarket).toFixed(1)}% under Hyperliquid's price`;
    if (fromFuel) {
      if (fuel?.status !== "ok") return "No Fuel Tank for this wallet";
      if (fuel.frozen) return "Your Fuel Tank is frozen";
      if (amountIn > fuel.capPerTx) return `One Fuel Tank payment is at most ${amountText(fuel.capPerTx)} HYPE`;
      if (amountIn > fuel.available) return `${amountText(fuel.available)} HYPE left in today's Fuel Tank`;
    } else if (nativeIn) {
      if (hype != null && amountIn + GAS_RESERVE > hype) return "Not enough HYPE (keep about 0.001 for gas)";
    } else if (balIn != null && amountIn > balIn) {
      return `You hold ${amountText(balIn, tokenIn.decimals)} ${tokenIn.symbol}`;
    }
    if (hype != null && hype < GAS_RESERVE) return "Keep about 0.001 HYPE for gas";
    return null;
  })();

  // ---------------------------------------------------------------- actions

  async function pickToken(side: "in" | "out", t: SwapToken) {
    setPicker(null);
    setReceipt(null);
    setSteps([]);
    setNote(null);
    setSlipChosen(false);
    if (side === "in") {
      setTokenIn(t);
      setInput("");
    } else setTokenOut(t);
    // tokens from Montra's list are taken as 18 decimals; confirm on chain before any amount is read
    if (t.group === "montra" || t.group === "other") {
      try {
        const d = await tokenDecimals(t.address);
        if (d !== t.decimals) (side === "in" ? setTokenIn : setTokenOut)({ ...t, decimals: d });
      } catch {
        // the token answers no decimals: its routes will fail and say so
      }
    }
  }

  function flip() {
    setTokenIn(tokenOut);
    setTokenOut(tokenIn);
    setInput(outUnits != null ? String(Number(outUnits.toPrecision(8))) : "");
    setReceipt(null);
    setSlipChosen(false);
  }

  function max() {
    if (fromFuel && fuel?.status === "ok") {
      const m = fuel.available < fuel.capPerTx ? fuel.available : fuel.capPerTx;
      setInput(formatUnits(m, 18));
    } else if (nativeIn) {
      if (hype != null && hype > GAS_RESERVE) setInput(formatUnits(hype - GAS_RESERVE, 18));
    } else if (balIn != null) setInput(formatUnits(balIn, tokenIn.decimals));
  }

  async function run() {
    if (!acct || !amountIn || !best || blocker) return;
    setRunning(true);
    setNote(null);
    setReceipt(null);
    setKept("no");
    const amt = `${amountText(amountIn, tokenIn.decimals)} ${tokenIn.symbol}`;
    const plan: Step[] = [];
    if (fromFuel) plan.push({ key: "fuel", label: `Take ${amt} from your Fuel Tank`, state: "wait" });
    if (!nativeIn) {
      plan.push({ key: "approve", label: `Let Permit2 move exactly ${amt}`, state: "wait" });
      plan.push({ key: "sign", label: `Sign a permit for exactly ${amt}`, state: "wait" });
    }
    plan.push({ key: "swap", label: `Swap to ${tokenOut.symbol}`, state: "wait" });
    setSteps(plan);
    const set = (key: Step["key"], patch: Partial<Step>) =>
      setSteps((s) => s.map((x) => (x.key === key ? { ...x, ...patch } : x)));
    const reach = (key: Step["key"]) =>
      setSteps((s) => {
        const at = s.findIndex((x) => x.key === key);
        return s.map((x, i) => (i < at ? { ...x, state: "done" } : i === at ? { ...x, state: "sign" } : x));
      });
    try {
      await ensureElysium();
      if (fromFuel && fuel?.status === "ok") {
        set("fuel", { state: "sign" });
        const h = await withdrawFuel(acct, fuel.vault, amountIn);
        set("fuel", { state: "chain", hash: h });
        await settle(h);
        set("fuel", { state: "done" });
      }
      // a fresh exact quote of the whole route right before signing, so the minimum matches the pools now
      const fresh = await quoteRoute(best.hops, amountIn);
      const h = await sendSwap({
        account: acct,
        route: { ...best, amountIn, amountOut: fresh },
        minOut: (fresh * BigInt(10_000 - slip)) / 10_000n,
        onStep: reach,
      });
      set("swap", { state: "chain", hash: h });
      await settle(h);
      set("swap", { state: "done" });
      setReceipt({ paid: amountIn, got: fresh, tokenIn, tokenOut, from: fromFuel ? "fuel" : "wallet", hash: h });
      setSteps([]);
      setInput("");
      refresh();
      refreshFuel();
    } catch (e) {
      setNote(explainSwap(e));
      setSteps((s) => s.map((x) => (x.state === "sign" || x.state === "chain" ? { ...x, state: "wait" } : x)));
    } finally {
      setRunning(false);
    }
  }

  async function keepInVault() {
    if (!acct || !receipt || fuel?.status !== "ok") return;
    setKept("sending");
    try {
      await ensureElysium();
      const t = receipt.tokenOut;
      const h = isNative(t.address)
        ? await sendHypeToVault(acct, fuel.vault, receipt.got)
        : await sendTokenToVault(
            acct,
            fuel.vault,
            t.address,
            await tokenBalance(t.address, acct).then((b) => (b < receipt.got ? b : receipt.got)),
          );
      await settle(h);
      setKept("done");
      refresh();
    } catch (e) {
      setKept("no");
      setNote(explainSwap(e));
    }
  }

  async function revoke(a: SwapAllowance) {
    try {
      await ensureElysium();
      await settle(await a.revoke());
      refresh();
    } catch (e) {
      setNote(explainSwap(e));
    }
  }

  // ---------------------------------------------------------------- view

  const tokenButton = (side: "in" | "out", t: SwapToken) => (
    <button
      type="button"
      className="sw-token"
      onClick={() => setPicker(side)}
      aria-label={`${side === "in" ? "Pay with" : "Receive"}: ${t.symbol}. Change`}
    >
      <TokenAvatar src={t.image} symbol={t.symbol} address={t.address} size={30} />
      <b>{t.symbol}</b>
      <span aria-hidden="true">▾</span>
    </button>
  );

  return (
    <div className="tr sw">
      <section className="tr-banner" aria-labelledby="sw-title">
        <BannerField className="tr-banner-field" />
        <div className="tr-banner-copy">
          <h1 id="sw-title" className="display tr-title">
            Swap anything on Elysium.
          </h1>
          <p className="lede">
            HYPE, KNTQ, USDC, tokenized stocks and every Montra token, in one swap through at most two pools. Checked
            before you sign, held against Hyperliquid&apos;s price, and QORVA adds no fee.
          </p>
        </div>
      </section>

      <div className="sw-grid">
        <section className="sw-card sw-panel" aria-label="Swap">
          {nativeIn ? (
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
          ) : (
            <p className="sw-src-note">
              Paid from this wallet&apos;s {tokenIn.symbol}, not protected. The Fuel Tank holds HYPE only.
            </p>
          )}

          <div className="sw-box">
            <div className="sw-box-top">
              <span>You pay</span>
              {acct ? (
                <span className="sw-bal">
                  {nativeIn
                    ? hype != null
                      ? `${amountText(hype, 18, 4)} HYPE`
                      : ""
                    : balIn != null
                      ? `${amountText(balIn, tokenIn.decimals, 4)} ${tokenIn.symbol}`
                      : ""}
                  <button type="button" className="tp-max" onClick={max}>
                    Max
                  </button>
                </span>
              ) : null}
            </div>
            <div className="sw-box-row">
              <input
                inputMode="decimal"
                placeholder="0"
                value={input}
                onChange={(e) => setInput(e.target.value.replace(",", "."))}
                aria-label={`${tokenIn.symbol} to pay`}
              />
              {tokenButton("in", tokenIn)}
            </div>
            <small className="sw-box-foot">{inUnits && pIn ? usdText(inUnits * pIn) : " "}</small>
          </div>

          <button type="button" className="sw-flip" onClick={flip} aria-label="Swap the two tokens round">
            <IconSwap size={18} />
          </button>

          <div className="sw-box sw-box-out">
            <div className="sw-box-top">
              <span>You receive</span>
              <span className="sw-tag" data-group={tokenOut.group}>
                {GROUP_LABEL[tokenOut.group]}
              </span>
            </div>
            <div className="sw-box-row">
              <output aria-live="polite" data-wait={finding ? "" : undefined}>
                {best ? amountText(best.amountOut, tokenOut.decimals, 6) : "0"}
              </output>
              {tokenButton("out", tokenOut)}
            </div>
            <small className="sw-box-foot">
              {outUnits && pOut ? usdText(outUnits * pOut) : " "}
              {vsMarket != null ? (
                <span data-dir={vsMarket >= 0 ? "up" : "down"}>
                  {" "}
                  · {Math.abs(vsMarket).toFixed(2)}% {vsMarket >= 0 ? "above" : "under"} Hyperliquid
                </span>
              ) : null}
            </small>
          </div>

          <dl className="sw-details">
            <div>
              <dt>Rate</dt>
              <dd>
                {inUnits && outUnits
                  ? `1 ${tokenIn.symbol} = ${(outUnits / inUnits).toLocaleString("en-US", { maximumSignificantDigits: 6 })} ${tokenOut.symbol}`
                  : "—"}
              </dd>
            </div>
            <div>
              <dt>Minimum received</dt>
              <dd>{minOut != null ? `${amountText(minOut, tokenOut.decimals)} ${tokenOut.symbol}` : "—"}</dd>
            </div>
            <div>
              <dt>Price impact</dt>
              <dd data-warn={impact != null && impact >= 3 ? "" : undefined}>
                {impact != null ? `${impact < 0.01 ? "<0.01" : impact.toFixed(2)}%` : "—"}
              </dd>
            </div>
            <div>
              <dt>QORVA takes</dt>
              <dd>Nothing</dd>
            </div>
            <div className="sw-slip">
              <dt>Slippage</dt>
              <dd>
                <span className="tp-slips">
                  {SLIPPAGES.map((s) => (
                    <button
                      key={s}
                      type="button"
                      aria-pressed={slip === s}
                      onClick={() => {
                        setSlip(s);
                        setSlipChosen(true);
                      }}
                    >
                      {s / 100}%
                    </button>
                  ))}
                </span>
              </dd>
            </div>
          </dl>
          {slip >= 300 ? (
            <p className="sw-hint">
              {viaMontra && !slipChosen ? "Montra pools change their fee with each trade, so this starts at 5%. " : ""}A
              looser limit invites sandwiching: a bot can trade around yours and take the difference.
            </p>
          ) : null}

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
            <button type="button" className="btn btn-bright tp-go" disabled={running || blocker != null} onClick={run}>
              {running ? "Check your wallet…" : (blocker ?? `Swap to ${tokenOut.symbol}`)}
              {!running && !blocker ? <IconArrow size={18} /> : null}
            </button>
          )}

          {steps.length ? (
            <ol className="tp-steps">
              {steps.map((s) => (
                <li key={s.key} data-state={s.state}>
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
                  Swapped for about {amountText(receipt.got, receipt.tokenOut.decimals)} {receipt.tokenOut.symbol}
                </b>
                <ul>
                  <li>
                    Paid {amountText(receipt.paid, receipt.tokenIn.decimals)} {receipt.tokenIn.symbol} from{" "}
                    {receipt.from === "fuel" ? "your Fuel Tank" : "this wallet (not protected)"}
                  </li>
                  <li data-ok="">Vault untouched</li>
                </ul>
                {fuel?.status === "ok" ? (
                  <button type="button" className="btn btn-sm" disabled={kept !== "no"} onClick={keepInVault}>
                    {kept === "done" ? "Kept in your vault" : kept === "sending" ? "Sending…" : "Keep it in your vault"}
                  </button>
                ) : null}
                <a href={TX(receipt.hash)} target="_blank" rel="noreferrer">
                  View transaction ↗
                </a>
              </div>
            </div>
          ) : null}
          {note ? <p className="tp-note">{note}</p> : null}
        </section>

        <RouteMap tokenIn={tokenIn} tokenOut={tokenOut} best={best} others={found?.others ?? []} loading={finding} />

        <div className="sw-side">
          <section className="sw-card sw-check" aria-labelledby="sw-check-title">
            <header className="sw-card-head">
              <h2 id="sw-check-title">Before you swap</h2>
              <small>Read on chain</small>
            </header>
            <ul className="sw-checks">
              <li data-state={tokenOut.group === "other" ? "warn" : "ok"}>
                <b>{tokenOut.symbol}</b>
                <span>
                  {tokenOut.group === "official"
                    ? "One of Elysium's official assets."
                    : tokenOut.group === "stock"
                      ? "A tokenized stock; its address checked on chain by QORVA."
                      : tokenOut.group === "montra"
                        ? "Launched on Montra; it trades in its own pool."
                        : "Not reviewed: not a Montra launch and not on our lists."}
                </span>
              </li>
              {tokenOut.group !== "official" ? (
                <li
                  data-state={
                    !best || check == null
                      ? "wait"
                      : !check.ok || check.costPct >= 30
                        ? "bad"
                        : check.costPct >= 10
                          ? "warn"
                          : "ok"
                  }
                >
                  <b>Sell back</b>
                  <span>
                    {!best
                      ? "Checked once there is a route."
                      : check == null
                        ? "Buying, then selling straight back…"
                        : !check.ok
                          ? `Selling back was refused: ${check.reason}`
                          : check.costPct >= 10
                            ? `Selling straight back loses ${check.costPct.toFixed(1)}% at this size.`
                            : `It sells back. A round trip at this size costs ${check.costPct.toFixed(2)}%.`}
                  </span>
                </li>
              ) : null}
              <li
                data-state={
                  vsMarket == null ? "wait" : vsMarket >= -2 ? "ok" : vsMarket > -MAX_UNDER_MARKET ? "warn" : "bad"
                }
              >
                <b>Hyperliquid</b>
                <span>
                  {vsMarket != null
                    ? `${Math.abs(vsMarket).toFixed(2)}% ${vsMarket >= 0 ? "above" : "under"} Hyperliquid's price.`
                    : hlIn && hlOut
                      ? "Compared once there is a route."
                      : "No Hyperliquid market for this pair."}
                </span>
              </li>
              <li data-state={impact == null ? "wait" : impact < 3 ? "ok" : impact < MAX_IMPACT ? "warn" : "bad"}>
                <b>Price impact</b>
                <span>
                  {impact == null
                    ? "Measured once there is a route."
                    : impact >= MAX_IMPACT
                      ? `This swap would move the price ${impact.toFixed(1)}%. The pools are too thin for this size, so it is stopped.`
                      : `This swap moves the price about ${impact < 0.01 ? "under 0.01" : impact.toFixed(2)}%.`}
                </span>
              </li>
              <li data-state="ok">
                <b>QORVA fee</b>
                <span>None. Pools keep their own fee.</span>
              </li>
            </ul>
          </section>

          {acct && !nativeIn ? (
            <section className="sw-card sw-allow" aria-labelledby="sw-allow-title">
              <header className="sw-card-head">
                <h2 id="sw-allow-title">{tokenIn.symbol} allowances</h2>
                <small>Swap path</small>
              </header>
              {allowances == null ? (
                <p className="sw-muted">Reading…</p>
              ) : allowances.length === 0 ? (
                <p className="sw-muted">Nothing allowed. Each swap asks for exactly its own amount.</p>
              ) : (
                <ul>
                  {allowances.map((a) => (
                    <li key={a.label}>
                      <span>
                        {a.label}
                        <small>
                          {amountText(a.amount, tokenIn.decimals)} {tokenIn.symbol}
                        </small>
                      </span>
                      <button type="button" className="btn btn-sm btn-light" onClick={() => revoke(a)}>
                        Revoke
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}
        </div>
      </div>

      {picker ? (
        <TokenPicker
          title={picker === "in" ? "Pay with" : "Receive"}
          other={picker === "in" ? tokenOut : tokenIn}
          onPick={(t) => pickToken(picker, t)}
          onClose={() => setPicker(null)}
        />
      ) : null}
    </div>
  );
}
