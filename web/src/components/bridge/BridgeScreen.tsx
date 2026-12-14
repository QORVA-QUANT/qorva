"use client";

import { elysium } from "@qorva/config";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { formatUnits, parseUnits, zeroAddress, type Address, type Chain, type Hash } from "viem";
import { IconArrow } from "@/components/site/icons";
import { ObjVault } from "@/components/site/objects";
import { BannerField } from "@/components/trade/BannerField";
import {
  checkCanonical,
  checkRelayQuote,
  claim,
  depositToVault,
  depositToWallet,
  hasCodeOnHyperEvm,
  hyperBalance,
  originBalance,
  originChains,
  relayCostPct,
  relayQuote,
  runRelay,
  settleOn,
  units,
  vaultDepositExtra,
  withdrawStandard,
  withdrawalsOf,
  type CanonicalCheck,
  type RelayChain,
  type RelayQuote,
  type Withdrawal,
} from "@/lib/bridge";
import { hyperEvm } from "@/lib/chains";
import { publicClient } from "@/lib/rpc";
import { explain } from "@/lib/trade";
import { useFuel } from "@/lib/useFuel";
import { connectNote, connectWallet, useWallet } from "@/lib/wallet";

const PLACEHOLDER: Address = "0x000000000000000000000000000000000000dEaD"; // quotes before a wallet is connected
const GAS_KEEP = 2n * 10n ** 15n; // 0.002 HYPE kept for the deposit's own gas
const CLAIM_KEEP = 10n ** 16n; // 0.01 HYPE on HyperEVM pays the claim a day later
const ELY_TX = (h: string) => `${elysium.blockExplorers.default.url}/tx/${h}`;
const HYPER_TX = (h: string) => `https://hyperevmscan.io/tx/${h}`;

type Mode = "in" | "out";
type From = "hyperevm" | "chain";
type Way = "standard" | "fast";
type Step = {
  key: string;
  label: string;
  hash?: Hash;
  link?: (h: string) => string;
  state: "wait" | "sign" | "chain" | "done";
};
type Receipt = { title: string; lines: string[]; hash: Hash; link: (h: string) => string };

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

function until(at: number) {
  const s = Math.max(0, at - Math.floor(Date.now() / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}

/** A chain or place on the journey, with its picture. */
function Stop({
  label,
  sub,
  img,
  vault,
  dark,
}: {
  label: string;
  sub: string;
  img?: string | null;
  vault?: boolean;
  /** a light logo made for dark grounds (Elysium's mark) */
  dark?: boolean;
}) {
  return (
    <li className="rm-stop">
      <span
        className="tk-av bg-av"
        data-dark={dark ? "" : undefined}
        style={{ width: 42, height: 42 }}
        aria-hidden="true"
      >
        {vault ? <ObjVault size={42} /> : img ? <img src={img} alt="" width={42} height={42} /> : null}
      </span>
      <b>{label}</b>
      <small>{sub}</small>
    </li>
  );
}

function Leg({ label }: { label: string }) {
  return (
    <li className="rm-pool" aria-label={label}>
      <i aria-hidden="true" />
      <span>{label}</span>
      <i aria-hidden="true" />
    </li>
  );
}

/**
 * Bridge: HYPE onto Elysium (from HyperEVM through Elysium's own bridge, or from another chain through
 * Relay, to this wallet or straight into the vault) and back (the standard way, claimable in about a
 * day, or fast through Relay). The journey drawn as a path, the checks made before signing, and this
 * wallet's withdrawals with their countdown and a claim button.
 */
export function BridgeScreen() {
  const { account, busy } = useWallet();
  const acct = account as Address | null;
  const fuel = useFuel(acct);
  const vault = fuel?.status === "ok" ? fuel.vault : null;

  const [mode, setMode] = useState<Mode>("in");
  const [from, setFrom] = useState<From>("hyperevm");
  const [way, setWay] = useState<Way>("standard");
  const [dest, setDest] = useState<"wallet" | "vault">("wallet");
  const [chains, setChains] = useState<RelayChain[] | null>(null);
  const [originId, setOriginId] = useState(8453);
  const [coin, setCoin] = useState<"native" | "usdc">("native");
  const [input, setInput] = useState("");

  const [canonical, setCanonical] = useState<CanonicalCheck | null>(null);
  const [smart, setSmart] = useState<boolean | null>(null);
  const [hyperBal, setHyperBal] = useState<bigint | null>(null);
  const [elyBal, setElyBal] = useState<bigint | null>(null);
  const [originBal, setOriginBal] = useState<bigint | null>(null);
  const [extra, setExtra] = useState<bigint | null>(null);

  const [quote, setQuote] = useState<RelayQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteErr, setQuoteErr] = useState<string | null>(null);

  const [withdrawals, setWithdrawals] = useState<Withdrawal[] | null>(null);
  const [wdErr, setWdErr] = useState<string | null>(null);
  const [claiming, setClaiming] = useState<string | null>(null);

  const [steps, setSteps] = useState<Step[]>([]);
  const [running, setRunning] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [, setTick] = useState(0);

  const origin = chains?.find((c) => c.id === originId) ?? null;
  const viaRelay = (mode === "in" && from === "chain") || (mode === "out" && way === "fast");
  const sendToken: Address =
    mode === "in" && from === "chain" && coin === "usdc" && origin?.usdc ? origin.usdc.address : zeroAddress;
  const decimals =
    mode === "in" && from === "chain"
      ? coin === "usdc"
        ? (origin?.usdc?.decimals ?? 6)
        : (origin?.native.decimals ?? 18)
      : 18;
  const symbol =
    mode === "in" && from === "chain" ? (coin === "usdc" ? "USDC" : (origin?.native.symbol ?? "")) : "HYPE";
  const amount = useMemo(() => parse(input, decimals), [input, decimals]);
  const toVault = mode === "in" && dest === "vault";
  const recipient = toVault && vault ? vault : (acct ?? PLACEHOLDER);

  // ---------------------------------------------------------------- reads

  useEffect(() => {
    checkCanonical()
      .then(setCanonical)
      .catch(() => setCanonical({ ok: false, why: "Elysium's bridge could not be read on HyperEVM right now." }));
    originChains()
      .then(setChains)
      .catch(() => setChains([]));
    const t = setInterval(() => setTick((n) => n + 1), 30_000); // the countdowns
    return () => clearInterval(t);
  }, []);

  const refresh = useCallback(() => {
    if (!acct) {
      setHyperBal(null);
      setElyBal(null);
      setSmart(null);
      setWithdrawals(null);
      return;
    }
    hyperBalance(acct)
      .then(setHyperBal)
      .catch(() => setHyperBal(null));
    publicClient
      .getBalance({ address: acct })
      .then(setElyBal)
      .catch(() => setElyBal(null));
    hasCodeOnHyperEvm(acct)
      .then(setSmart)
      .catch(() => setSmart(null));
  }, [acct]);

  useEffect(refresh, [refresh]);

  const loadWithdrawals = useCallback(
    (fresh = false) => {
      if (!acct) return;
      setWdErr(null);
      withdrawalsOf(acct, fresh)
        .then(setWithdrawals)
        .catch((e: Error) => setWdErr(e.message));
    },
    [acct],
  );

  useEffect(() => loadWithdrawals(), [loadWithdrawals]);

  useEffect(() => {
    if (!acct || !origin || !(mode === "in" && from === "chain")) {
      setOriginBal(null);
      return;
    }
    originBalance(origin, acct, sendToken).then(setOriginBal);
  }, [acct, origin, mode, from, sendToken]);

  useEffect(() => {
    if (toVault && from === "hyperevm")
      vaultDepositExtra()
        .then((x) => setExtra(x.total))
        .catch(() => setExtra(null));
  }, [toVault, from]);

  // a Relay quote, a short pause after typing, asked of Relay by this browser
  useEffect(() => {
    setQuote(null);
    setQuoteErr(null);
    if (!viaRelay || !amount || (mode === "in" && !origin)) return;
    let live = true;
    setQuoting(true);
    const t = setTimeout(() => {
      relayQuote({
        user: acct ?? PLACEHOLDER,
        recipient,
        originChainId: mode === "in" ? originId : elysium.id,
        originCurrency: sendToken,
        destinationChainId: mode === "in" ? elysium.id : hyperEvm.id,
        amount,
      })
        .then((q) => live && setQuote(q))
        .catch((e: Error) => live && setQuoteErr(e.message))
        .finally(() => live && setQuoting(false));
    }, 500);
    return () => {
      live = false;
      clearTimeout(t);
      setQuoting(false);
    };
  }, [viaRelay, amount, mode, origin, originId, sendToken, acct, recipient]);

  const wantRelay = {
    user: acct ?? PLACEHOLDER,
    recipient,
    originChainId: mode === "in" ? originId : elysium.id,
    originCurrency: sendToken,
    destinationChainId: mode === "in" ? elysium.id : hyperEvm.id,
    amount: amount ?? 0n,
  };
  const problems = quote ? checkRelayQuote(quote, wantRelay) : [];
  const cost = quote ? relayCostPct(quote) : null;
  const outAmount = quote ? BigInt(quote.details.currencyOut.amount) : null;

  // ---------------------------------------------------------------- what stands in the way

  const balance = mode === "out" ? elyBal : from === "hyperevm" ? hyperBal : originBal;
  const blocker = (() => {
    if (!amount) return "Enter an amount";
    if (toVault && !vault) return "Your vault opens when QORVA is live";
    if (mode === "in" && from === "hyperevm") {
      if (canonical && !canonical.ok) return canonical.why ?? "Elysium's bridge failed its check";
      if (smart) return "This wallet is a smart wallet on HyperEVM";
      const need = amount + GAS_KEEP + (toVault ? (extra ?? 0n) : 0n);
      if (hyperBal != null && need > hyperBal) return "Not enough HYPE on HyperEVM";
      return null;
    }
    if (viaRelay) {
      if (quoting) return "Asking Relay for a route…";
      if (quoteErr) return quoteErr;
      if (!quote) return "Asking Relay for a route…";
      if (acct && problems.length) return problems[0];
    }
    if (mode === "out" && way === "standard" && canonical && !canonical.ok)
      return canonical.why ?? "Elysium's bridge failed its check";
    if (balance != null && amount > balance) return `Not enough ${symbol}`;
    return null;
  })();

  // ---------------------------------------------------------------- actions

  function max() {
    if (balance == null) return;
    const keep =
      mode === "in" && from === "hyperevm"
        ? GAS_KEEP + (toVault ? (extra ?? 0n) : 0n)
        : sendToken === zeroAddress
          ? GAS_KEEP
          : 0n;
    if (balance > keep) setInput(formatUnits(balance - keep, decimals));
  }

  async function run() {
    if (!acct || !amount || blocker) return;
    setRunning(true);
    setNote(null);
    setReceipt(null);
    const amt = `${units(amount, decimals)} ${symbol}`;
    const mark = (key: string, patch: Partial<Step>) =>
      setSteps((s) => s.map((x) => (x.key === key ? { ...x, ...patch } : x)));
    try {
      if (mode === "in" && from === "hyperevm") {
        setSteps([
          { key: "deposit", label: `Deposit ${amt} into Elysium's bridge on HyperEVM`, state: "sign", link: HYPER_TX },
        ]);
        const h = toVault && vault ? await depositToVault(acct, vault, amount) : await depositToWallet(acct, amount);
        mark("deposit", { state: "chain", hash: h });
        await settleOn(hyperEvm, h);
        mark("deposit", { state: "done" });
        setReceipt({
          title: `${amt} is on its way to Elysium`,
          lines: [
            toVault ? "It lands straight in your vault" : "It lands in this same wallet on Elysium",
            "Usually within a minute, often seconds",
          ],
          hash: h,
          link: HYPER_TX,
        });
      } else if (mode === "out" && way === "standard") {
        setSteps([{ key: "withdraw", label: `Start a withdrawal of ${amt}`, state: "sign", link: ELY_TX }]);
        const h = await withdrawStandard(acct, amount);
        mark("withdraw", { state: "chain", hash: h });
        await settleOn(elysium, h);
        mark("withdraw", { state: "done" });
        setReceipt({
          title: `${amt} is leaving Elysium`,
          lines: [
            "Claimable on HyperEVM in about a day; it is listed under Your withdrawals",
            "Keep about 0.01 HYPE on HyperEVM for the claim",
          ],
          hash: h,
          link: ELY_TX,
        });
        setTimeout(() => loadWithdrawals(true), 6000);
      } else {
        // Relay: a fresh quote for this wallet, checked again, then each step signed on its chain
        const chain: Chain = mode === "in" ? origin!.chain : elysium;
        const q = await relayQuote({ ...wantRelay, user: acct, amount });
        const bad = checkRelayQuote(q, { ...wantRelay, user: acct });
        if (bad.length) throw new Error(bad[0]);
        setSteps(
          q.steps.map((s) => ({
            key: s.id,
            label: s.id === "approve" ? `Allow Relay exactly ${amt}` : `Send ${amt} through Relay`,
            state: "wait",
            link: mode === "out" ? ELY_TX : undefined,
          })),
        );
        const status = await runRelay(acct, chain, q, (id, hash) =>
          mark(id, hash ? { state: "chain", hash } : { state: "sign" }),
        );
        setSteps((s) => s.map((x) => ({ ...x, state: "done" })));
        const got = `${units(BigInt(q.details.currencyOut.amount), 18)} HYPE`;
        if (status === "failure" || status === "refund")
          throw new Error("Relay could not deliver and is refunding it.");
        setReceipt({
          title: status === "success" ? `${got} delivered` : `${got} on its way`,
          lines: [
            mode === "in"
              ? toVault
                ? "Into your vault on Elysium"
                : "To this same wallet on Elysium"
              : "To this same wallet on HyperEVM",
            status === "success" ? "Relay confirmed it" : "Relay is still delivering; it usually takes under a minute",
          ],
          hash: (q.requestId ?? "0x") as Hash,
          link: (id) => `https://relay.link/transaction/${id}`,
        });
      }
      setSteps([]);
      setInput("");
      refresh();
    } catch (e) {
      setNote(explain(e));
      setSteps((s) => s.map((x) => (x.state === "sign" || x.state === "chain" ? { ...x, state: "wait" } : x)));
    } finally {
      setRunning(false);
    }
  }

  async function claimOne(w: Withdrawal) {
    if (!acct) return;
    setClaiming(w.position);
    setNote(null);
    try {
      const h = await claim(acct, w.position);
      await settleOn(hyperEvm, h);
      loadWithdrawals(true);
      refresh();
    } catch (e) {
      setNote(explain(e));
    } finally {
      setClaiming(null);
    }
  }

  // ---------------------------------------------------------------- the journey

  const elyLogo = "/logos/elysium-mark.svg";
  const hypeLogo = "/logos/hype.svg";
  const journey =
    mode === "in"
      ? [
          from === "hyperevm"
            ? { label: "HyperEVM", sub: "you send", img: hypeLogo }
            : { label: origin?.name ?? "Your chain", sub: "you send", img: origin?.icon },
          {
            leg:
              from === "hyperevm"
                ? "Elysium's bridge · seconds"
                : `Relay · ${quote ? `${quote.details.timeEstimate}s` : "about a minute"}`,
          },
          { label: "Elysium", sub: toVault ? "passes through" : "you receive", img: elyLogo, dark: true },
          ...(toVault ? [{ leg: "straight in" }, { label: "Your vault", sub: "you receive", vault: true }] : []),
        ]
      : [
          { label: "Elysium", sub: "you send", img: elyLogo, dark: true },
          {
            leg:
              way === "standard"
                ? "Elysium's bridge · about a day"
                : `Relay · ${quote ? `${quote.details.timeEstimate}s` : "seconds"}`,
          },
          { label: "HyperEVM", sub: way === "standard" ? "you claim" : "you receive", img: hypeLogo },
        ];

  // ---------------------------------------------------------------- view

  const fromSub =
    mode === "in"
      ? from === "hyperevm"
        ? "Elysium's own bridge · free · seconds"
        : "Relay · one step · its fee shown first"
      : way === "standard"
        ? "Elysium's own bridge · free · about a day"
        : "Relay · seconds · its fee shown first";

  return (
    <div className="tr sw bg">
      <section className="tr-banner" aria-labelledby="bg-title">
        <BannerField className="tr-banner-field" />
        <div className="tr-banner-copy">
          <h1 id="bg-title" className="display tr-title">
            Move HYPE onto Elysium, and back.
          </h1>
          <p className="lede">
            From HyperEVM in seconds, from Ethereum, Base and other chains in one step, straight into your vault if you
            like. The way back is free and takes a day, or seconds through Relay. QORVA adds no fee.
          </p>
        </div>
      </section>

      <div className="sw-grid">
        <section className="sw-card sw-panel" aria-label="Bridge">
          <div className="bg-tabs" role="tablist" aria-label="Direction">
            {(["in", "out"] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                onClick={() => {
                  setMode(m);
                  setInput("");
                  setReceipt(null);
                  setNote(null);
                }}
              >
                {m === "in" ? "Into Elysium" : "Out of Elysium"}
              </button>
            ))}
          </div>

          <div className="bg-ways" role="radiogroup" aria-label={mode === "in" ? "From" : "Way"}>
            {(mode === "in" ? (["hyperevm", "chain"] as const) : (["standard", "fast"] as const)).map((k) => {
              const on = mode === "in" ? from === k : way === k;
              return (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => {
                    if (mode === "in") setFrom(k as From);
                    else setWay(k as Way);
                    setInput("");
                    setReceipt(null);
                  }}
                >
                  <b>
                    {k === "hyperevm"
                      ? "From HyperEVM"
                      : k === "chain"
                        ? "From another chain"
                        : k === "standard"
                          ? "Standard"
                          : "Fast"}
                  </b>
                  <small>
                    {k === "hyperevm"
                      ? "Free, in seconds"
                      : k === "chain"
                        ? "Ethereum, Base, Arbitrum…"
                        : k === "standard"
                          ? "Free, about a day"
                          : "Seconds, about 0.5%"}
                  </small>
                </button>
              );
            })}
          </div>

          {mode === "in" && from === "chain" ? (
            <div className="bg-origin">
              <div className="bg-chains" role="radiogroup" aria-label="Your chain">
                {(chains ?? []).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    role="radio"
                    aria-checked={originId === c.id}
                    onClick={() => {
                      setOriginId(c.id);
                      setInput("");
                    }}
                  >
                    {c.icon ? <img src={c.icon} alt="" width={20} height={20} /> : null}
                    {c.name}
                  </button>
                ))}
                {chains == null ? <span className="sw-muted">Reading Relay&apos;s chains…</span> : null}
              </div>
              <div className="bg-coins" role="radiogroup" aria-label="Send">
                {(["native", "usdc"] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={coin === k}
                    disabled={k === "usdc" && !origin?.usdc}
                    onClick={() => {
                      setCoin(k);
                      setInput("");
                    }}
                  >
                    {k === "native" ? (origin?.native.symbol ?? "Native") : "USDC"}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="sw-box">
            <div className="sw-box-top">
              <span>{mode === "in" ? "You send" : "You take out"}</span>
              {acct && balance != null ? (
                <span className="sw-bal">
                  {units(balance, decimals, 4)} {symbol}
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
                aria-label={`${symbol} to send`}
              />
              <span className="bg-unit">{symbol}</span>
            </div>
            <small className="sw-box-foot">{fromSub}</small>
          </div>

          {mode === "in" ? (
            <div className="bg-dest" role="radiogroup" aria-label="Lands in">
              <span>Lands in</span>
              <button type="button" role="radio" aria-checked={dest === "wallet"} onClick={() => setDest("wallet")}>
                This wallet
              </button>
              <button type="button" role="radio" aria-checked={dest === "vault"} onClick={() => setDest("vault")}>
                <ObjVault size={22} /> My vault
              </button>
            </div>
          ) : null}
          {toVault && !vault ? (
            <p className="sw-src-note">
              Landing straight in your vault opens when QORVA is live on mainnet. The bridge sends it to the vault
              itself, so it never sits in a hot wallet.
            </p>
          ) : null}

          <dl className="sw-details">
            <div>
              <dt>You receive</dt>
              <dd>
                {viaRelay
                  ? outAmount != null
                    ? `${units(outAmount, 18)} HYPE`
                    : "—"
                  : amount
                    ? `${units(amount, 18)} HYPE`
                    : "—"}
              </dd>
            </div>
            <div>
              <dt>{viaRelay ? "Relay's cost" : "Bridge cost"}</dt>
              <dd data-warn={cost != null && cost > 1 ? "" : undefined}>
                {viaRelay
                  ? cost != null
                    ? `${cost.toFixed(2)}%`
                    : "—"
                  : toVault && extra != null
                    ? `${units(extra, 18, 6)} HYPE, mostly refunded`
                    : "Gas only"}
              </dd>
            </div>
            <div>
              <dt>Takes</dt>
              <dd>
                {viaRelay
                  ? quote
                    ? `About ${quote.details.timeEstimate} second${quote.details.timeEstimate === 1 ? "" : "s"}`
                    : "—"
                  : mode === "in"
                    ? "Under a minute"
                    : "About a day, then a claim"}
              </dd>
            </div>
            <div>
              <dt>QORVA takes</dt>
              <dd>Nothing</dd>
            </div>
          </dl>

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
              {running
                ? "Check your wallet…"
                : (blocker ??
                  (mode === "in"
                    ? from === "hyperevm"
                      ? "Deposit from HyperEVM"
                      : `Send from ${origin?.name ?? "your chain"}`
                    : way === "standard"
                      ? "Start the withdrawal"
                      : "Take it out through Relay"))}
              {!running && !blocker ? <IconArrow size={18} /> : null}
            </button>
          )}

          {steps.length ? (
            <ol className="tp-steps">
              {steps.map((s) => (
                <li key={s.key} data-state={s.state}>
                  <span>{s.label}</span>
                  {s.hash && s.link ? (
                    <a href={s.link(s.hash)} target="_blank" rel="noreferrer">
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
                <b>{receipt.title}</b>
                <ul>
                  {receipt.lines.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
                <a href={receipt.link(receipt.hash)} target="_blank" rel="noreferrer">
                  View it ↗
                </a>
              </div>
            </div>
          ) : null}
          {note ? <p className="tp-note">{note}</p> : null}
        </section>

        <section className="sw-card sw-route" aria-labelledby="bg-route-title">
          <header className="sw-card-head">
            <h2 id="bg-route-title">Journey</h2>
            <small>{viaRelay ? "Relay" : "Elysium's own bridge"}</small>
          </header>
          <ol className="rm">
            {journey.map((j, i) => (
              <Fragment key={i}>
                {"leg" in j ? <Leg label={j.leg as string} /> : <Stop {...(j as Parameters<typeof Stop>[0])} />}
              </Fragment>
            ))}
          </ol>
          {mode === "out" && way === "standard" ? (
            <p className="bg-explain">
              Elysium&apos;s state is checkpointed on HyperEVM every hour and becomes final once a challenge window of
              about a day has passed. Then anyone may send the claim, and it pays only you. Nobody can speed it up or
              stop it, QORVA included.
            </p>
          ) : mode === "in" && from === "hyperevm" ? (
            <p className="bg-explain">
              A deposit goes into Elysium&apos;s inbox on HyperEVM and is credited on Elysium seconds later.
              {toVault
                ? " Into a vault it rides a retryable ticket: the vault itself is paid, and anything unused comes back to this wallet on Elysium."
                : ""}
            </p>
          ) : (
            <p className="bg-explain">
              Relay fills the route from its own funds on the other side and takes its fee, shown above. The quote comes
              from Relay to this browser directly, and every step is checked before you sign.
            </p>
          )}
        </section>

        <div className="sw-side">
          <section className="sw-card sw-check" aria-labelledby="bg-check-title">
            <header className="sw-card-head">
              <h2 id="bg-check-title">Before you sign</h2>
              <small>Read on chain</small>
            </header>
            <ul className="sw-checks">
              {!viaRelay ? (
                <li data-state={canonical == null ? "wait" : canonical.ok ? "ok" : "bad"}>
                  <b>The bridge</b>
                  <span>
                    {canonical == null
                      ? "Reading Elysium's bridge on HyperEVM…"
                      : canonical.ok
                        ? "Elysium's own bridge, checked on HyperEVM: it leads to chain 99901 and is open."
                        : canonical.why}
                  </span>
                </li>
              ) : (
                <li data-state={!quote ? "wait" : problems.length && acct ? "bad" : "ok"}>
                  <b>Relay&apos;s route</b>
                  <span>
                    {!quote
                      ? "Checked once Relay answers."
                      : problems.length && acct
                        ? problems.join(" ")
                        : "Pays HYPE to the right address, approves no more than the amount, stays on its chain."}
                  </span>
                </li>
              )}
              {mode === "in" && from === "hyperevm" ? (
                <li data-state={smart == null ? "wait" : smart ? "bad" : "ok"}>
                  <b>Your wallet</b>
                  <span>
                    {smart == null
                      ? "Checked once a wallet is connected."
                      : smart
                        ? "A smart wallet on HyperEVM: the bridge would credit an address no key controls. Use a plain wallet."
                        : "A plain wallet on HyperEVM, so the same address receives it on Elysium."}
                  </span>
                </li>
              ) : null}
              {viaRelay ? (
                <li data-state={cost == null ? "wait" : cost <= 1 ? "ok" : cost <= 3 ? "warn" : "bad"}>
                  <b>Cost</b>
                  <span>
                    {cost == null
                      ? "Shown once Relay answers."
                      : `${cost.toFixed(2)}% of what you send, all Relay's. Over 3% is refused.`}
                  </span>
                </li>
              ) : null}
              {mode === "out" && way === "standard" ? (
                <li data-state={hyperBal == null ? "wait" : hyperBal >= CLAIM_KEEP ? "ok" : "warn"}>
                  <b>Claim gas</b>
                  <span>
                    {hyperBal == null
                      ? "Keep about 0.01 HYPE on HyperEVM to claim it."
                      : hyperBal >= CLAIM_KEEP
                        ? `${units(hyperBal, 18, 4)} HYPE on HyperEVM, enough for the claim.`
                        : "Keep about 0.01 HYPE on HyperEVM to claim it in a day."}
                  </span>
                </li>
              ) : null}
              <li data-state="ok">
                <b>QORVA fee</b>
                <span>None. QORVA never holds your money.</span>
              </li>
            </ul>
          </section>

          {acct ? (
            <section className="sw-card bg-wd" aria-labelledby="bg-wd-title">
              <header className="sw-card-head">
                <h2 id="bg-wd-title">Your withdrawals</h2>
                <button type="button" className="tp-max" onClick={() => loadWithdrawals(true)}>
                  Refresh
                </button>
              </header>
              {wdErr ? (
                <p className="sw-muted">{wdErr}</p>
              ) : withdrawals == null ? (
                <p className="sw-muted">Reading Elysium&apos;s bridge… the first read can take a few seconds.</p>
              ) : withdrawals.length === 0 ? (
                <p className="sw-muted">None yet. A standard withdrawal shows here with its countdown.</p>
              ) : (
                <ul>
                  {withdrawals.slice(0, 8).map((w) => (
                    <li key={w.position} data-status={w.status}>
                      <span>
                        <b>{units(BigInt(w.amount), 18, 4)} HYPE</b>
                        <small>
                          {w.status === "claimed"
                            ? "Claimed"
                            : w.status === "claimable"
                              ? "Ready to claim on HyperEVM"
                              : `Claimable in about ${until(w.claimableAt ?? 0)}`}
                        </small>
                      </span>
                      {w.status === "claimable" ? (
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={claiming != null}
                          onClick={() => claimOne(w)}
                        >
                          {claiming === w.position ? "Claiming…" : "Claim"}
                        </button>
                      ) : (
                        <a href={ELY_TX(w.txHash)} target="_blank" rel="noreferrer">
                          ↗
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
