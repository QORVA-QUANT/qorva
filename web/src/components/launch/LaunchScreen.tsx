"use client";

import { elysium } from "@qorva/config";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatUnits, parseUnits, type Address, type Hash, type Hex } from "viem";
import { IconArrow } from "@/components/site/icons";
import { ObjFuel, ObjLaunch } from "@/components/site/objects";
import { BannerField } from "@/components/trade/BannerField";
import { TokenAvatar } from "@/components/trade/TokenAvatar";
import { amountText } from "@/components/trade/TradePanel";
import { TriMark } from "@/components/trade/TriMark";
import {
  checkChoice,
  claimFees,
  draftProblem,
  feeSplit,
  explainLaunch,
  FEE_TIERS,
  firstBuyMin,
  firstBuyOut,
  IMAGE_TYPES,
  launchedFrom,
  lanesOf,
  LIMITS,
  lineMultiple,
  newSalt,
  predictToken,
  qorvaSlot,
  readMenu,
  readSeed,
  rowKey,
  sendLaunch,
  tickerProblem,
  uploadDetails,
  uploadImage,
  WINDOWS,
  type Draft,
  type FeeRoute,
  type Lane,
  type Launched,
  type Menu,
  type Seed,
} from "@/lib/launch";
import { reportLaunch } from "@/lib/launched";
import { MONTRA_SITE, usd } from "@/lib/montra";
import { ensureElysium, hypeBalance, settle, withdrawFuel } from "@/lib/trade";
import { refreshFuel, useFuel } from "@/lib/useFuel";
import { connectNote, connectWallet, shortAddress, useWallet } from "@/lib/wallet";
import { LaunchNav } from "./LaunchNav";

const GAS_RESERVE = 2n * 10n ** 15n; // 0.002 HYPE kept back: a launch costs about 0.0005 today
const SUPPLY = 10n ** 27n; // every row's supply: 1 billion with 18 decimals
const TX = (h: string) => `${elysium.blockExplorers.default.url}/tx/${h}`;
const EMPTY: Draft = { name: "", symbol: "", description: "", website: "", twitter: "", telegram: "", discord: "" };

const windowText = (s: number) => (s === 0 ? "Off" : s < 60 ? `${s}s` : `${s / 60}m`);
const windowLong = (s: number) => (s < 60 ? `${s} seconds` : s === 60 ? "1 minute" : `${s / 60} minutes`);
const tokens = (v: bigint) => Math.floor(Number(formatUnits(v, 18))).toLocaleString("en-US");
const pctText = (pips: number) => `${(pips / 10_000).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;

function parseHype(v: string) {
  try {
    const t = v.trim();
    if (!t) return 0n;
    if (!/^\d*\.?\d*$/.test(t)) return null;
    return parseUnits(t, 18);
  } catch {
    return null;
  }
}

type StepKey = "image" | "details" | "fuel" | "launch";
type Step = { key: StepKey; label: string; hash?: Hash; state: "wait" | "sign" | "chain" | "done" };
type Receipt = Launched & { symbol: string; from: "fuel" | "wallet"; hash: Hash };

/**
 * Launch a token on Montra from QORVA: the details, the fee and anti-snipe row, where the creator's fees
 * go, an optional first buy (from the Fuel Tank or this wallet), a live preview and the checks made before
 * signing. Below the checks, the pools this wallet is paid by, with their fees to claim.
 */
export function LaunchScreen() {
  const { account, busy } = useWallet();
  const acct = account as Address | null;
  const fuel = useFuel(acct);
  const fuelReady = fuel?.status === "ok" && !fuel.frozen;

  const [menu, setMenu] = useState<Menu | null>(null);
  const [menuErr, setMenuErr] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [image, setImage] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [feePips, setFeePips] = useState<number>(FEE_TIERS[0]);
  const [window_, setWindow] = useState(60);
  const [route, setRoute] = useState<FeeRoute>("wallet");
  const [source, setSource] = useState<"fuel" | "wallet">("wallet");
  const [buyInput, setBuyInput] = useState("");
  const [salt, setSalt] = useState<Hex>(() => newSalt());
  const [seed, setSeed] = useState<Seed | null>(null);
  const [predicted, setPredicted] = useState<Address | null>(null);
  const [hype, setHype] = useState<bigint | null>(null);
  const [lanes, setLanes] = useState<Lane[] | null>(null);

  const [steps, setSteps] = useState<Step[]>([]);
  const [running, setRunning] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [claiming, setClaiming] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const row = menu?.rows.get(rowKey(feePips, window_)) ?? null;
  const firstBuy = useMemo(() => parseHype(buyInput), [buyInput]);
  const fromFuel = source === "fuel" && !!firstBuy;
  const estimate = seed && row && firstBuy ? firstBuyOut(seed, row.feePips, firstBuy) : 0n;
  const problem = draftProblem(draft, image);
  const tickerIssue = draft.symbol.trim() ? tickerProblem(draft.symbol) : null;
  const symbol = draft.symbol.trim() || "TICKER";

  // ---------------------------------------------------------------- reads

  // The menu is read from the chain, and again every minute: HYPE's opening in Montra's terms book moves
  // in steps through the day, and a launch must name the opening it was shown.
  const loadMenu = useCallback(
    () =>
      readMenu()
        .then((m) => {
          setMenu(m);
          setMenuErr(null);
        })
        .catch((e) => setMenuErr(e instanceof Error ? e.message : "Montra's launch menu is not answering.")),
    [],
  );

  useEffect(() => {
    loadMenu();
    const t = setInterval(loadMenu, 60_000);
    return () => clearInterval(t);
  }, [loadMenu]);

  useEffect(() => {
    if (!menu || !row) return;
    let live = true;
    readSeed(menu, row)
      .then((s) => live && setSeed(s))
      .catch(() => live && setSeed(null));
    return () => {
      live = false;
    };
  }, [menu, row]);

  useEffect(() => {
    setPredicted(null);
    if (!menu || !row || !acct) return;
    let live = true;
    predictToken(menu, acct, salt)
      .then((a) => live && setPredicted(a))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [menu, row, acct, salt]);

  const refresh = useCallback(() => {
    if (!acct) {
      setHype(null);
      setLanes(null);
      return;
    }
    hypeBalance(acct)
      .then(setHype)
      .catch(() => {});
    lanesOf(acct)
      .then(setLanes)
      .catch(() => setLanes((l) => l ?? []));
  }, [acct]);

  useEffect(refresh, [refresh]);

  useEffect(() => {
    if (fuel && !fuelReady) setSource("wallet");
  }, [fuel, fuelReady]);

  // the picture's preview is a local copy; nothing leaves the browser until Launch is pressed
  useEffect(() => {
    if (!image) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(image);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);

  // ---------------------------------------------------------------- numbers

  const launchFee = menu?.launchFee ?? 0n;
  const creatorPips = row ? row.feePips - row.protocolPips : feePips - 4_000;
  const slotNote = qorvaSlot ? ` QORVA takes ${qorvaSlot.bps / 100}% of it.` : "";
  const opening = row?.openingUsd ?? null;
  const graduation = row && opening ? opening * lineMultiple(row.graduationTicks) : null;

  const blocker = (() => {
    if (menuErr) return menuErr;
    if (!menu) return "Reading Montra's menu…";
    if (menu.closed) return "Launches are paused on Montra";
    if (!row) return "This fee and anti-snipe pair is not offered";
    if (problem) return problem;
    if (firstBuy == null) return "First buy: enter an amount of HYPE";
    if (fromFuel) {
      if (fuel?.status !== "ok") return "No Fuel Tank for this wallet";
      if (fuel.frozen) return "Your Fuel Tank is frozen";
      const need = firstBuy + launchFee;
      if (need > fuel.capPerTx) return `One Fuel Tank payment is at most ${amountText(fuel.capPerTx)} HYPE`;
      if (need > fuel.available) return `${amountText(fuel.available)} HYPE left in today's Fuel Tank`;
      if (hype != null && hype < GAS_RESERVE) return "Keep about 0.002 HYPE in this wallet for gas";
    } else if (hype != null && firstBuy + launchFee + GAS_RESERVE > hype) {
      return "Not enough HYPE (keep about 0.002 for gas)";
    }
    return null;
  })();

  // ---------------------------------------------------------------- actions

  const edit = (k: keyof Draft) => (e: { target: { value: string } }) =>
    setDraft((d) => ({ ...d, [k]: e.target.value }));

  function pickImage(f: File | null | undefined) {
    setNote(null);
    if (!f) return;
    if (!IMAGE_TYPES.includes(f.type)) return setNote("The picture must be PNG, JPEG, WebP or GIF.");
    if (f.size > LIMITS.imageBytes) return setNote("The picture must be 2 MB or less.");
    setImage(f);
  }

  async function run() {
    if (!acct || !menu || !row || !image || blocker || firstBuy == null) return;
    setRunning(true);
    setNote(null);
    setReceipt(null);
    const buy = firstBuy;
    const plan: Step[] = [
      { key: "image", label: "Upload the picture", state: "wait" },
      { key: "details", label: "Save the token's details", state: "wait" },
    ];
    if (fromFuel)
      plan.push({ key: "fuel", label: `Take ${amountText(buy + launchFee)} HYPE from your Fuel Tank`, state: "wait" });
    plan.push({ key: "launch", label: `Launch ${symbol}`, state: "wait" });
    setSteps(plan);
    const set = (key: StepKey, patch: Partial<Step>) =>
      setSteps((s) => s.map((x) => (x.key === key ? { ...x, ...patch } : x)));
    try {
      // the terms as the chain holds them now, before anything is uploaded or signed
      const gate = await checkChoice(menu, row, acct, feeSplit(route, acct).to);
      if (!gate.ok) {
        if (gate.stale) loadMenu();
        throw new Error(gate.reason);
      }
      const minOut = buy > 0n ? firstBuyMin(firstBuyOut(gate.seed, row.feePips, buy)) : 0n;

      // the picture and details are stored just before the launch, as Montra asks (unused ones are cleared)
      set("image", { state: "chain" });
      const pic = await uploadImage(image);
      set("image", { state: "done" });
      set("details", { state: "chain" });
      const doc = await uploadDetails(draft, pic.uri);
      set("details", { state: "done" });

      await ensureElysium();

      if (fromFuel && fuel?.status === "ok") {
        set("fuel", { state: "sign" });
        const h = await withdrawFuel(acct, fuel.vault, buy + gate.launchFee);
        set("fuel", { state: "chain", hash: h });
        await settle(h);
        set("fuel", { state: "done" });
      }

      set("launch", { state: "sign" });
      const h = await sendLaunch({
        account: acct,
        menu,
        row,
        draft,
        metadataURI: doc.uri,
        logo: pic.uri,
        salt,
        route,
        firstBuy: buy,
        firstBuyMinOut: minOut,
        launchFee: gate.launchFee,
      });
      set("launch", { state: "chain", hash: h });
      const r = await settle(h);
      set("launch", { state: "done" });
      const got = launchedFrom(r);
      // list it on "Launched on QORVA"; the server checks the launch on chain first
      reportLaunch(h).catch(() => {});
      if (got) setReceipt({ ...got, symbol: draft.symbol.trim(), from: fromFuel ? "fuel" : "wallet", hash: h });
      setSteps([]);
      setDraft(EMPTY);
      setImage(null);
      if (fileRef.current) fileRef.current.value = "";
      setBuyInput("");
      setSalt(newSalt());
      refresh();
      refreshFuel();
    } catch (e) {
      setNote(explainLaunch(e));
      setSteps((s) => s.map((x) => (x.state === "sign" || x.state === "chain" ? { ...x, state: "wait" } : x)));
    } finally {
      setRunning(false);
    }
  }

  async function claim(lane: Lane, to: Address) {
    if (!acct || !lane.hook) return;
    setClaiming(`${lane.poolId}:${to}`);
    setNote(null);
    try {
      await ensureElysium();
      await settle(await claimFees(acct, lane.hook, lane.poolId, to));
      refresh();
    } catch (e) {
      setNote(explainLaunch(e));
    } finally {
      setClaiming(null);
    }
  }

  // ---------------------------------------------------------------- view

  return (
    <div className="tr sw ln">
      <LaunchNav />
      <section className="tr-banner" aria-labelledby="ln-title">
        <BannerField className="tr-banner-field" />
        <div className="tr-banner-copy">
          <h1 id="ln-title" className="display tr-title">
            Launch a token on Elysium.
          </h1>
          <p className="lede">
            One transaction makes the token, its own Uniswap v4 pool on Montra and the locked supply, with your first
            buy before anyone else. Checked before you sign, and QORVA takes nothing from your fees.
          </p>
        </div>
      </section>

      <div className="ln-grid">
        <section className="sw-card ln-form" aria-label="Your token">
          <div className="ln-id">
            <label className="ln-pic" data-has={preview ? "" : undefined}>
              <input
                ref={fileRef}
                type="file"
                accept={IMAGE_TYPES.join(",")}
                onChange={(e) => pickImage(e.target.files?.[0])}
                aria-label="Picture"
              />
              {preview ? (
                // a local preview of the visitor's own file
                <img src={preview} alt="" />
              ) : (
                <span>
                  <b>Add picture</b>
                  <small>PNG, JPG, WebP, GIF up to 2 MB</small>
                </span>
              )}
            </label>
            <div className="ln-names">
              <label className="ln-field">
                <span>Name</span>
                <input value={draft.name} onChange={edit("name")} maxLength={LIMITS.name} placeholder="Token name" />
              </label>
              <label className="ln-field">
                <span>Ticker</span>
                <input
                  value={draft.symbol}
                  onChange={(e) => setDraft((d) => ({ ...d, symbol: e.target.value.replace(/[^A-Za-z0-9]/g, "") }))}
                  maxLength={LIMITS.symbol}
                  placeholder="TICKER"
                />
              </label>
            </div>
          </div>

          <label className="ln-field">
            <span>
              Description{" "}
              <small>
                {draft.description.length}/{LIMITS.description}
              </small>
            </span>
            <textarea
              value={draft.description}
              onChange={edit("description")}
              maxLength={LIMITS.description}
              rows={3}
              placeholder="What it is, in a sentence or two"
            />
          </label>

          <details className="ln-links">
            <summary>Links (optional)</summary>
            <div>
              {(
                [
                  ["website", "Website"],
                  ["twitter", "X"],
                  ["telegram", "Telegram"],
                  ["discord", "Discord"],
                ] as const
              ).map(([k, label]) => (
                <label key={k} className="ln-field">
                  <span>{label}</span>
                  <input value={draft[k]} onChange={edit(k)} maxLength={LIMITS.link} placeholder="https://" />
                </label>
              ))}
            </div>
          </details>

          <div className="ln-group">
            <span className="ln-label">Trading fee</span>
            <div className="ln-seg" role="radiogroup" aria-label="Trading fee">
              {FEE_TIERS.map((f) => (
                <button key={f} type="button" role="radio" aria-checked={feePips === f} onClick={() => setFeePips(f)}>
                  {pctText(f)}
                </button>
              ))}
            </div>
            <small className="ln-hint">
              Every trade pays {pctText(feePips)}: {pctText(creatorPips)} to you, 0.4% to Montra
              {row && row.lpPips > 0
                ? ` (${pctText(creatorPips - row.lpPips)} once the price passes ${Math.round(lineMultiple(row.lpLineTicks))}× its opening)`
                : ""}
              .{slotNote}
            </small>
          </div>

          <div className="ln-group">
            <span className="ln-label">Anti-snipe</span>
            <div className="ln-seg ln-seg-wide" role="radiogroup" aria-label="Anti-snipe">
              {WINDOWS.map((w) => (
                <button key={w} type="button" role="radio" aria-checked={window_ === w} onClick={() => setWindow(w)}>
                  {windowText(w)}
                </button>
              ))}
            </div>
            <small className="ln-hint">
              {window_ === 0
                ? "No anti-snipe: bots can buy in the first second at the normal fee."
                : `Buys pay 99% at launch, falling to ${pctText(feePips)} over ${windowLong(window_)}. Sales and your first buy never pay it.`}
            </small>
          </div>

          <div className="ln-group">
            <span className="ln-label">Your fees go to</span>
            <div className="bg-ways" role="radiogroup" aria-label="Your fees go to">
              <button type="button" role="radio" aria-checked={route === "wallet"} onClick={() => setRoute("wallet")}>
                <b>Your wallet</b>
                <small>Claim any time, here or to your vault</small>
              </button>
              <button type="button" role="radio" aria-checked={route === "holders"} onClick={() => setRoute("holders")}>
                <b>The holders</b>
                <small>Paid to everyone holding; fixed for good</small>
              </button>
            </div>
          </div>

          <div className="ln-group">
            <span className="ln-label">First buy (optional)</span>
            <div className="tp-source" role="radiogroup" aria-label="Pay the first buy from">
              <button type="button" role="radio" aria-checked={source === "wallet"} onClick={() => setSource("wallet")}>
                <span className="tp-src-dot" aria-hidden="true" />
                <span>
                  <b>This wallet</b>
                  <small>{hype != null ? `${amountText(hype, 18, 4)} HYPE · not protected` : "Not protected"}</small>
                </span>
              </button>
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
            </div>
            <span className="tp-input">
              <input
                inputMode="decimal"
                placeholder="0"
                value={buyInput}
                onChange={(e) => setBuyInput(e.target.value.replace(",", "."))}
                aria-label="HYPE for the first buy"
              />
              <b>HYPE</b>
            </span>
            <small className="ln-hint">
              {firstBuy && estimate > 0n
                ? `About ${tokens(estimate)} ${symbol}, ${((Number(estimate) / Number(SUPPLY)) * 100).toFixed(2)}% of the supply, in the launch itself before anyone can trade.`
                : "Bought in the launch itself, at the normal fee, before anyone can trade."}
            </small>
          </div>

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
              {running ? "Check your wallet…" : (blocker ?? `Launch ${symbol}`)}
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
                    <em>
                      {s.state === "sign"
                        ? "Sign in wallet"
                        : s.state === "chain"
                          ? "Working…"
                          : s.state === "done"
                            ? "Done"
                            : ""}
                    </em>
                  )}
                </li>
              ))}
            </ol>
          ) : null}

          {receipt ? (
            <div className="rc" role="status">
              <ObjLaunch size={44} />
              <div>
                <b>{receipt.symbol} is live</b>
                <ul>
                  <li>
                    <code>{shortAddress(receipt.token)}</code>
                  </li>
                  {receipt.firstBuyIn > 0n ? (
                    <li>
                      First buy: {tokens(receipt.firstBuyOut)} {receipt.symbol} for {amountText(receipt.firstBuyIn)}{" "}
                      HYPE from {receipt.from === "fuel" ? "your Fuel Tank" : "this wallet (not protected)"}
                    </li>
                  ) : null}
                  <li data-ok="">Supply locked in its pool for good</li>
                </ul>
                <span className="ln-rc-links">
                  <Link href={`/trade/${receipt.token.toLowerCase()}`}>Open on QORVA Trade</Link>
                  <a href={`${MONTRA_SITE}/token/${receipt.token.toLowerCase()}`} target="_blank" rel="noreferrer">
                    Montra ↗
                  </a>
                  <a href={TX(receipt.hash)} target="_blank" rel="noreferrer">
                    Transaction ↗
                  </a>
                </span>
              </div>
            </div>
          ) : null}
          {note ? <p className="tp-note">{note}</p> : null}
        </section>

        <section className="sw-card ln-preview" aria-labelledby="ln-preview-title">
          <header className="sw-card-head">
            <h2 id="ln-preview-title">Preview</h2>
            <small>As it will trade</small>
          </header>
          <div className="ln-card">
            <span className="tk-av ln-av" aria-hidden="true">
              {preview ? <img src={preview} alt="" /> : <TriMark seed={predicted ?? symbol} size={72} />}
            </span>
            <div className="ln-card-id">
              <b>{draft.name.trim() || "Token name"}</b>
              <span>${symbol}</span>
            </div>
            <div className="mk-chips">
              <span className="mk-chip">{pctText(feePips)} fee</span>
              <span className="mk-chip">{window_ ? `Anti-snipe ${windowText(window_)}` : "No anti-snipe"}</span>
              <span className="mk-chip mk-chip-ok">Supply locked</span>
            </div>
            <dl className="ln-stats">
              <div>
                <dt>Opens at</dt>
                <dd>{usd(opening, 0)}</dd>
              </div>
              <div>
                <dt>Graduates near</dt>
                <dd>{usd(graduation, 0)}</dd>
              </div>
              <div>
                <dt>Supply</dt>
                <dd>1B</dd>
              </div>
            </dl>
            <p className="ln-addr">
              {predicted ? (
                <>
                  Token address <code>{predicted}</code>
                </>
              ) : (
                "Connect a wallet to see the token's address before you launch."
              )}
            </p>
          </div>
          <ol className="ln-tx">
            <li>
              <b>The token</b>
              <span>A plain ERC-20 with no owner, no minting and no tax.</span>
            </li>
            <li>
              <b>Its pool</b>
              <span>Its own Uniswap v4 pool on Montra, paired with HYPE.</span>
            </li>
            <li>
              <b>Locked supply</b>
              <span>All 1 billion tokens go into the pool and can never be taken out.</span>
            </li>
            <li>
              <b>Your first buy</b>
              <span>If you set one, it lands before anyone else can trade.</span>
            </li>
          </ol>
          <small className="ln-foot">All in one transaction: if any part fails, nothing is made.</small>
        </section>

        <div className="sw-side">
          <section className="sw-card sw-check" aria-labelledby="ln-check-title">
            <header className="sw-card-head">
              <h2 id="ln-check-title">Before you launch</h2>
              <small>Read on chain</small>
            </header>
            <ul className="sw-checks">
              <li data-state={menuErr ? "bad" : !menu ? "wait" : menu.closed ? "warn" : row ? "ok" : "bad"}>
                <b>Montra</b>
                <span>
                  {menuErr
                    ? menuErr
                    : !menu
                      ? "Reading the launch menu…"
                      : menu.closed
                        ? menu.closed
                        : row
                          ? `Launches open. Launch fee ${launchFee > 0n ? `${amountText(launchFee)} HYPE` : "none"}, gas about 0.0005 HYPE. Checked again before you sign.`
                          : "This fee and anti-snipe pair is not offered right now."}
                </span>
              </li>
              <li data-state="warn">
                <b>For good</b>
                <span>Name, ticker, picture and links can never be changed after launch.</span>
              </li>
              <li data-state={tickerIssue ? "bad" : draft.symbol.trim() ? "ok" : "wait"}>
                <b>Ticker</b>
                <span>
                  {tickerIssue
                    ? /lists/.test(tickerIssue)
                      ? `${tickerIssue}. QORVA does not launch copies of listed assets.`
                      : `${tickerIssue}.`
                    : draft.symbol.trim()
                      ? "Not one of Elysium's listed assets."
                      : "Checked as you type."}
                </span>
              </li>
              <li data-state="ok">
                <b>Fees</b>
                <span>
                  {route === "holders"
                    ? `Your ${pctText(creatorPips)} of every trade is paid to the holders, and the fee is fixed for good.`
                    : `Your ${pctText(creatorPips)} of every trade waits in Montra's pool until you claim it here.`}
                </span>
              </li>
              <li data-state={firstBuy && firstBuy > 0n ? "ok" : "wait"}>
                <b>First buy</b>
                <span>
                  {firstBuy && estimate > 0n
                    ? `At least ${tokens(firstBuyMin(estimate))} ${symbol}, or the launch is refused and nothing is made.`
                    : "None set."}
                </span>
              </li>
              <li data-state="ok">
                <b>QORVA fee</b>
                <span>
                  {qorvaSlot
                    ? `QORVA takes ${qorvaSlot.bps / 100}% of your creator fee, shown here before you sign.`
                    : "None from you. QORVA may receive a share of Montra's own fee on this token, never from yours."}
                </span>
              </li>
            </ul>
          </section>

          {acct ? (
            <section className="sw-card ln-lanes" aria-labelledby="ln-lanes-title">
              <header className="sw-card-head">
                <h2 id="ln-lanes-title">Your launches</h2>
                <small>Creator fees</small>
              </header>
              {lanes == null ? (
                <p className="sw-muted">Reading…</p>
              ) : lanes.length === 0 ? (
                <p className="sw-muted">Tokens whose fees pay this wallet show here, with what they have earned.</p>
              ) : (
                <ul>
                  {lanes.map((l) => (
                    <li key={l.poolId}>
                      <Link href={`/trade/${l.token.toLowerCase()}`} className="ln-lane-id">
                        <TokenAvatar src={l.imageUrl} symbol={l.symbol} address={l.token} size={34} />
                        <span>
                          <b>{l.symbol}</b>
                          <small>{l.claimable != null ? `${amountText(l.claimable)} HYPE to claim` : "Reading…"}</small>
                        </span>
                      </Link>
                      <span className="ln-lane-act">
                        <button
                          type="button"
                          className="btn btn-sm btn-light"
                          disabled={!l.hook || !l.claimable || claiming != null}
                          onClick={() => acct && claim(l, acct)}
                        >
                          {claiming === `${l.poolId}:${acct}` ? "Claiming…" : "Claim"}
                        </button>
                        {fuel?.status === "ok" ? (
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={!l.hook || !l.claimable || claiming != null}
                            onClick={() => claim(l, fuel.vault)}
                          >
                            {claiming === `${l.poolId}:${fuel.vault}` ? "Claiming…" : "To vault"}
                          </button>
                        ) : null}
                      </span>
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
