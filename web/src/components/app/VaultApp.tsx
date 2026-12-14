"use client";

import { elysium } from "@qorva/config";
import { IndexedDbJournal, MemoryJournal, type JournalStore } from "@qorva/pqc-sdk";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { formatUnits, getAddress, isAddress, parseUnits, type Address } from "viem";
import { Scanner, type ScanRequest } from "@/components/scanner/Scanner";
import { ObjFuel, ObjKey, ObjScan, ObjSign, ObjVault } from "@/components/site/objects";
import { BannerField } from "@/components/trade/BannerField";
import { CopyAddress } from "@/components/trade/TokenFacts";
import { amountText } from "@/components/trade/TradePanel";
import { KEY_COUNT, keyKind, keyLabel } from "@/lib/keys";
import type { SwapToken } from "@/lib/swapTokens";
import { ensureElysium, explain, settle, withdrawFuel } from "@/lib/trade";
import { refreshFuel, useFuel } from "@/lib/useFuel";
import {
  freezeVault,
  keyUsed,
  readVault,
  vaultActivity,
  vaultTokens,
  type Activity,
  type VaultView,
} from "@/lib/vault";
import { candidateVaults, isQorvaVault, qorvaDeployment, rememberVault } from "@/lib/vaultFind";
import type { MasterKind, VaultNow } from "@/lib/vaultKeys";
import { connectWallet, shortAddress, useWallet } from "@/lib/wallet";
import { PREVIEW_VAULT, VaultCreate } from "./VaultCreate";
import { MASTER_ACTIONS, VaultMaster, type OpenedVault } from "./VaultMaster";

const EXPLORER = elysium.blockExplorers.default.url;

/** The vault this wallet created, holds as hot wallet, or opened here before (lib/vaultFind). */
function useMyVault(account: Address | null, n: number) {
  const [found, setFound] = useState<{ for: string; vault: Address | null } | null>(null);
  useEffect(() => {
    if (!account || !qorvaDeployment()) return;
    let live = true;
    candidateVaults(account)
      .then((list) => live && setFound({ for: account.toLowerCase(), vault: list[0] ?? null }))
      .catch(() => live && setFound({ for: account.toLowerCase(), vault: null }));
    return () => {
      live = false;
    };
  }, [account, n]);
  if (!account || !qorvaDeployment()) return { ready: true, vault: null };
  const mine = found?.for === account.toLowerCase() ? found : null;
  return { ready: !!mine, vault: mine?.vault ?? null };
}

/**
 * The vault page. Without a vault (and until QORVA is live, for everyone) it explains how one is made,
 * starts making one, and offers the free scanner. With one, it shows the vault as the chain holds it:
 * the balance, the Fuel Tank, the 256 keys, the master actions, a security check and the activity.
 * Nothing here is made up; a number the chain has not given shows as a dash.
 */
export function VaultApp() {
  const { account } = useWallet();
  const acct = account as Address | null;
  const fuel = useFuel(acct);
  const [request, setRequest] = useState<ScanRequest | null>(null);
  const [preview, setPreview] = useState<"vault" | "create" | null>(null);
  const [creating, setCreating] = useState(false);
  const [n, setN] = useState(0);
  const mine = useMyVault(acct, n);
  const dep = qorvaDeployment();
  const [byAddress, setByAddress] = useState<string | null>(null);
  const [byNote, setByNote] = useState<string | null>(null);

  // A connected wallet is scanned right away; the wallet menu can ask for the scan again.
  useEffect(() => {
    if (account) setRequest((r) => ({ address: account, n: (r?.n ?? 0) + 1 }));
  }, [account]);

  useEffect(() => {
    const again = (e: Event) => {
      const address = (e as CustomEvent<{ address?: string | null }>).detail?.address;
      if (address) setRequest((r) => ({ address, n: (r?.n ?? 0) + 1 }));
    };
    window.addEventListener("qorva:scan", again);
    return () => window.removeEventListener("qorva:scan", again);
  }, []);

  // Development only: ?preview=vault shows the dashboard with example numbers, ?preview=create the
  // five steps for a made-up vault (nothing is sent), to check them before mainnet.
  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return;
    const p = new URLSearchParams(window.location.search).get("preview");
    if (p === "vault" || p === "create") setPreview(p);
    if (p === "create") setCreating(true);
  }, []);

  const vaultAddress = mine.vault ?? (fuel?.status === "ok" ? fuel.vault : null);
  const scanner = (
    <section className="vp-card vp-scan" aria-labelledby="vp-scan-title">
      <header className="vp-card-head">
        <h2 id="vp-scan-title">
          <ObjScan size={34} />
          Check a wallet
        </h2>
        <span className="vp-free">Free</span>
      </header>
      <Scanner request={request} />
    </section>
  );

  if (creating)
    return (
      <VaultCreate
        account={acct}
        factory={dep?.factory ?? null}
        preview={preview === "create" || !dep}
        onCancel={() => setCreating(false)}
        onCreated={() => {
          setCreating(false);
          setN((x) => x + 1);
          refreshFuel();
        }}
      />
    );

  if (preview === "vault" || vaultAddress)
    return (
      <Dashboard
        address={vaultAddress ?? PREVIEW_VAULT}
        account={acct}
        example={preview === "vault" && !vaultAddress}
        scanner={scanner}
      />
    );

  async function openByAddress() {
    const a = byAddress?.trim() ?? "";
    if (!isAddress(a)) return setByNote("That is not an address.");
    setByNote(null);
    if (!(await isQorvaVault(getAddress(a)))) return setByNote("That address is not a QORVA vault.");
    rememberVault(getAddress(a));
    setByAddress(null);
    setN((x) => x + 1);
  }

  return (
    <div className="vp">
      <section className="tr-banner vp-banner" aria-labelledby="vp-title">
        <BannerField className="tr-banner-field" />
        <div className="tr-banner-copy">
          <h1 id="vp-title" className="display tr-title">
            Your HYPE, behind one-time keys.
          </h1>
          <p className="lede">
            A vault only you can open, with keys built from hashes instead of the ones a quantum computer is expected to
            break. Your bot spends from a small daily Fuel Tank; everything else stays shut.
          </p>
          <p className="vp-status" data-state="wait">
            <span aria-hidden="true" />
            {!dep
              ? "Mainnet deployment pending"
              : !acct
                ? "Connect a wallet to see your vault"
                : mine.ready
                  ? "No vault for this wallet yet"
                  : "Looking for your vault…"}
          </p>
        </div>
        <div className="vp-hero-cta">
          <ObjVault size={72} />
          {dep && !acct ? (
            <button type="button" className="btn btn-bright" onClick={() => connectWallet()}>
              Connect wallet
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-bright"
              disabled={!dep || !mine.ready}
              onClick={() => setCreating(true)}
            >
              Create vault
            </button>
          )}
          <small>
            {dep ? "The one-time fee is shown before anything is sent." : "Opens when QORVA is live on mainnet."}{" "}
            <Link href="/docs#vault">How it works</Link>
          </small>
          {dep && acct ? (
            byAddress == null ? (
              <button type="button" className="vf-link vp-by-link" onClick={() => setByAddress("")}>
                Have a vault already? Open it by address
              </button>
            ) : (
              <span className="vp-by">
                <span className="vf-input">
                  <input
                    aria-label="Vault address"
                    placeholder="0x… vault address"
                    spellCheck={false}
                    value={byAddress}
                    onChange={(e) => setByAddress(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && openByAddress()}
                  />
                  <button type="button" className="vf-mini" onClick={openByAddress}>
                    Open
                  </button>
                </span>
                {byNote ? <small className="vf-error">{byNote}</small> : null}
              </span>
            )
          ) : null}
        </div>
      </section>

      <ol className="vp-steps" aria-label="Making a vault">
        <li>
          <span className="vp-step-n">1</span>
          <ObjKey size={56} />
          <b>Make your keys</b>
          <p>256 one-time keys are made on this device. Nothing leaves it.</p>
          <span className="vp-tag">About a minute</span>
        </li>
        <li>
          <span className="vp-step-n">2</span>
          <ObjSign size={56} />
          <b>Save your backup file</b>
          <p>A .qorva file, locked with your passphrase. It is opened once with you before going on.</p>
          <span className="vp-tag">Keep two copies</span>
        </li>
        <li>
          <span className="vp-step-n">3</span>
          <ObjFuel size={56} />
          <b>Set the Fuel Tank</b>
          <p>Choose the hot wallet or bot, and how much it may spend per payment and per day.</p>
          <span className="vp-tag">Change it later with one key</span>
        </li>
        <li>
          <span className="vp-step-n">4</span>
          <ObjVault size={56} />
          <b>Fill it</b>
          <p>Send HYPE in from this wallet, or straight from HyperEVM through the Bridge.</p>
          <span className="vp-tag">One-time fee, shown first</span>
        </li>
      </ol>

      <div className="vp-grid">
        <section className="vp-card vp-lanes" aria-labelledby="vp-lanes-title">
          <header className="vp-card-head">
            <h2 id="vp-lanes-title">Two lanes, one vault</h2>
            <small>How it works</small>
          </header>
          <div className="vp-lane-list">
            <div className="vp-lane">
              <ObjFuel size={48} />
              <div>
                <b>Fast lane: the Fuel Tank</b>
                <p>Your hot wallet or bot signs as it always does, but can only reach a small daily allowance.</p>
                <ul>
                  <li>A cap per payment and per day</li>
                  <li>HYPE only</li>
                  <li>It can freeze the vault, never empty it</li>
                </ul>
              </div>
            </div>
            <div className="vp-lane">
              <ObjKey size={48} />
              <div>
                <b>Master lane: one-time keys</b>
                <p>Everything else needs a one-time key from your backup file. Each key works once.</p>
                <ul>
                  <li>Withdraw anything, change any setting</li>
                  <li>Panic sweep to your backup address</li>
                  <li>No owner, no admin, no upgrade path</li>
                </ul>
              </div>
            </div>
          </div>
        </section>
        {scanner}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- with a vault

const EXAMPLE: VaultView = {
  address: PREVIEW_VAULT,
  root: "0x0000000000000000000000000000000000000000000000000000000000000000",
  epoch: 0,
  usedLeaves: (1n << 25n) - 1n,
  keysUsed: 25,
  keysLeft: 231,
  nextKey: 25,
  hotWallet: "0x9A3C8f1B2D47e05a6c9b3e81F0A2D74C5B1e41F2",
  backupAddress: "0x6b21d0c3e87F4a19B6A0e3f2c5D8b7a49E0F7c0E",
  backupIsContract: true,
  frozen: false,
  capPerTx: 25n * 10n ** 18n,
  capPerDay: 150n * 10n ** 18n,
  spent: 876n * 10n ** 17n,
  available: 624n * 10n ** 17n,
  resetsAt: Math.floor(Date.now() / 1000) + 33_120,
  hype: 12_480n * 10n ** 18n,
};

function Dashboard({
  address,
  account,
  example,
  scanner,
}: {
  address: Address;
  account: Address | null;
  example: boolean;
  scanner: React.ReactNode;
}) {
  const [v, setV] = useState<VaultView | null>(example ? EXAMPLE : null);
  const [held, setHeld] = useState<{ token: SwapToken; amount: bigint }[] | null>(example ? [] : null);
  const tokens = held?.map((x) => ({
    symbol: x.token.symbol,
    name: x.token.name,
    amount: amountText(x.amount, x.token.decimals),
  }));
  const [activity, setActivity] = useState<Activity[] | null>(example ? [] : null);
  const [hypeUsd, setHypeUsd] = useState<number | null>(null);
  const [take, setTake] = useState("");
  const [busy, setBusy] = useState<"fuel" | "freeze" | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [sheet, setSheet] = useState<MasterKind | null>(null);
  const [opened, setOpened] = useState<OpenedVault | null>(null);
  const store = useMemo<JournalStore>(() => (example ? new MemoryJournal() : new IndexedDbJournal()), [example]);

  const load = useCallback(() => {
    if (example) return;
    readVault(address)
      .then(setV)
      .catch(() => setNote("The vault could not be read right now."));
    vaultTokens(address)
      .then(setHeld)
      .catch(() => setHeld([]));
    vaultActivity(address)
      .then(setActivity)
      .catch(() => setActivity([]));
  }, [address, example]);

  useEffect(load, [load]);

  useEffect(() => {
    fetch("/api/hl?m=@107")
      .then((r) => r.json())
      .then((j: { mids?: Record<string, number> }) => setHypeUsd(j.mids?.["@107"] ?? null))
      .catch(() => {});
  }, []);

  const isHot = !!account && !!v && account.toLowerCase() === v.hotWallet.toLowerCase();
  const takeAmount = (() => {
    try {
      return take.trim() ? parseUnits(take.trim(), 18) : null;
    } catch {
      return null;
    }
  })();

  async function takeFuel() {
    if (!account || !v || !takeAmount) return;
    setBusy("fuel");
    setNote(null);
    try {
      await ensureElysium();
      await settle(await withdrawFuel(account, address, takeAmount));
      setTake("");
      refreshFuel();
      load();
    } catch (e) {
      setNote(explain(e));
    } finally {
      setBusy(null);
    }
  }

  async function freeze() {
    if (!account || !v) return;
    setBusy("freeze");
    setNote(null);
    try {
      await ensureElysium();
      await settle(await freezeVault(account, address));
      refreshFuel();
      load();
    } catch (e) {
      setNote(explain(e));
    } finally {
      setBusy(null);
    }
  }

  const now: VaultNow | null = v
    ? {
        address: v.address,
        root: v.root,
        epoch: v.epoch,
        usedLeaves: v.usedLeaves,
        hotWallet: v.hotWallet,
        backupAddress: v.backupAddress,
        frozen: v.frozen,
        capPerTx: v.capPerTx,
        capPerDay: v.capPerDay,
        hype: v.hype,
        tokens: new Map((held ?? []).map((h) => [h.token.address.toLowerCase(), h.amount])),
      }
    : null;

  const resetsIn = v ? Math.max(0, v.resetsAt - Math.floor(Date.now() / 1000)) : 0;
  const lit = v && v.capPerDay > 0n ? Math.round((Number(v.available) / Number(v.capPerDay)) * 20) : 0;

  return (
    <div className="vp">
      <section className="tr-banner vp-banner" aria-labelledby="vp-title">
        <BannerField className="tr-banner-field" />
        <div className="tr-banner-copy">
          <h1 id="vp-title" className="display tr-title">
            Your vault
          </h1>
          <p className="vp-status" data-state={v?.frozen ? "bad" : "ok"}>
            <span aria-hidden="true" />
            {v
              ? `${v.frozen ? "Frozen" : "Active"} · ${v.keysLeft} keys left · Fuel Tank ${v.capPerDay > 0n ? "on" : "off"}`
              : "Reading the vault…"}
          </p>
          {example ? <p className="vp-example">Example numbers: development preview, not a real vault.</p> : null}
        </div>
        <div className="vp-hero-actions">
          <Link href="/bridge" className="btn btn-light btn-sm">
            Add HYPE
          </Link>
          <button type="button" className="btn btn-sm" disabled={!v} onClick={() => setSheet("withdrawHype")}>
            {opened ? "Backup file open" : "Open backup file"}
          </button>
        </div>
      </section>

      <div className="vp-dash">
        <section className="vp-card vp-master" aria-labelledby="vp-master-title">
          <header className="vp-card-head">
            <h2 id="vp-master-title">
              <ObjVault size={36} />
              Master vault
            </h2>
            <small>Behind one-time keys</small>
          </header>
          <p className="vp-bal">
            <b>{v ? amountText(v.hype, 18, 2) : "–"}</b>
            <span>HYPE</span>
          </p>
          <p className="vp-bal-usd">
            {v && hypeUsd ? `≈ $${Math.round(Number(formatUnits(v.hype, 18)) * hypeUsd).toLocaleString("en-US")}` : " "}
            {tokens?.length ? ` · and ${tokens.length} token${tokens.length === 1 ? "" : "s"}` : ""}
          </p>
          {tokens?.length ? (
            <ul className="vp-holds">
              {tokens.map((t) => (
                <li key={t.symbol}>
                  <span className="vp-hold-av">{t.symbol.slice(0, 2)}</span>
                  <span>
                    <b>{t.symbol}</b> <small>{t.name}</small>
                  </span>
                  <em>{t.amount}</em>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="vp-addr">
            <CopyAddress address={address} />
            <a className="mk-chip" href={`${EXPLORER}/address/${address}`} target="_blank" rel="noreferrer">
              Explorer ↗
            </a>
          </div>
        </section>

        <section className="vp-card vp-fuel" aria-labelledby="vp-fuel-title">
          <header className="vp-card-head">
            <h2 id="vp-fuel-title">
              <ObjFuel size={34} />
              Fuel Tank
            </h2>
            <small>{v ? `Hot wallet ${shortAddress(v.hotWallet)}` : " "}</small>
          </header>
          <div className="vp-fuel-in">
            <span className="vp-dial-wrap">
              <svg className="vp-dial" viewBox="0 0 180 104" aria-hidden="true">
                {Array.from({ length: 20 }, (_, i) => {
                  const a = Math.PI - (i + 0.5) * (Math.PI / 20);
                  const x = 90 + 78 * Math.cos(a);
                  const y = 96 - 78 * Math.sin(a);
                  const rot = (-a * 180) / Math.PI + 90;
                  const on = i < lit;
                  return (
                    <polygon
                      key={i}
                      points="-7,7 0,-7 7,7"
                      transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${rot.toFixed(1)})`}
                      data-on={on ? (i < 3 ? "low" : "") : undefined}
                    />
                  );
                })}
              </svg>
              <ObjFuel size={64} />
            </span>
            <div>
              <p className="vp-left">
                {v ? amountText(v.available, 18, 2) : "–"}{" "}
                <small>of {v ? amountText(v.capPerDay, 18, 2) : "–"} HYPE left today</small>
              </p>
              <dl className="vp-facts">
                <div>
                  <dt>Most per payment</dt>
                  <dd>{v ? `${amountText(v.capPerTx, 18, 2)} HYPE` : "–"}</dd>
                </div>
                <div>
                  <dt>Fills again in</dt>
                  <dd>{v ? `${Math.floor(resetsIn / 3600)}h ${Math.floor((resetsIn % 3600) / 60)}m` : "–"}</dd>
                </div>
                <div>
                  <dt>Taken this period</dt>
                  <dd>{v ? `${amountText(v.spent, 18, 2)} HYPE` : "–"}</dd>
                </div>
              </dl>
            </div>
          </div>
          {isHot && !example ? (
            <div className="vp-fuel-act">
              <span className="tp-input">
                <input
                  inputMode="decimal"
                  placeholder="0"
                  value={take}
                  onChange={(e) => setTake(e.target.value.replace(",", "."))}
                  aria-label="HYPE to take from the Fuel Tank"
                />
                <b>HYPE</b>
              </span>
              <button type="button" className="btn btn-sm" disabled={!takeAmount || busy != null} onClick={takeFuel}>
                {busy === "fuel" ? "Check your wallet…" : "Take fuel"}
              </button>
              <button
                type="button"
                className="btn btn-sm vp-danger"
                disabled={busy != null || v?.frozen}
                onClick={freeze}
              >
                {busy === "freeze" ? "Check your wallet…" : "Freeze vault"}
              </button>
            </div>
          ) : (
            <p className="vp-muted vp-fuel-note">
              {example
                ? "The hot wallet takes fuel and can freeze the vault from here."
                : "Connect the hot wallet to take fuel or freeze the vault."}
            </p>
          )}
          {note ? <p className="tp-note">{note}</p> : null}
        </section>

        <section className="vp-card vp-keys" aria-labelledby="vp-keys-title">
          <header className="vp-card-head">
            <h2 id="vp-keys-title">
              <ObjKey size={34} />
              One-time keys
            </h2>
            <small>{v ? `Key set ${v.epoch}` : " "}</small>
          </header>
          <p className="vp-keys-top">
            <b>{v ? v.keysLeft : "–"}</b>
            <small>
              of {KEY_COUNT} left{v?.nextKey != null ? ` · next key ${keyLabel(v.nextKey)}` : ""}
            </small>
          </p>
          <div className="vp-keygrid" aria-hidden="true">
            {Array.from({ length: KEY_COUNT }, (_, k) => (
              <i key={k} data-k={v && keyUsed(v.usedLeaves, k) ? "used" : v?.nextKey === k ? "next" : keyKind(k)} />
            ))}
          </div>
          <p className="vp-keylegend">
            <span data-k="used">Used {v?.keysUsed ?? "–"}</span>
            <span data-k="next">Next</span>
            <span data-k="regular">Regular</span>
            <span data-k="panic">Panic 13</span>
            <span data-k="rotate">Rotation 3</span>
          </p>
        </section>

        <section className="vp-card vp-actions-card" aria-labelledby="vp-actions-title">
          <header className="vp-card-head">
            <h2 id="vp-actions-title">Master actions</h2>
            <small>Each costs one key</small>
          </header>
          <div className="vp-actions">
            {MASTER_ACTIONS.map((a) => (
              <button
                key={a.kind}
                type="button"
                className="vp-act"
                data-danger={a.kind === "panic" ? "" : undefined}
                disabled={!v || (a.kind === "unfreeze" && !v.frozen)}
                onClick={() => setSheet(a.kind)}
              >
                <span>
                  <b>{a.title}</b>
                  <small>{a.line}</small>
                </span>
                <em>1 key</em>
              </button>
            ))}
          </div>
          <p className="vp-act-note">
            Every master action opens your backup file on this device, signs with the next key, and shows exactly what
            will change before anything is sent.
          </p>
        </section>

        <section className="vp-card vp-security" aria-labelledby="vp-sec-title">
          <header className="vp-card-head">
            <h2 id="vp-sec-title">Security check</h2>
            <small>Read on chain</small>
          </header>
          <ul className="vp-checks">
            <li data-state={v ? (v.frozen ? "bad" : "ok") : "wait"}>
              <span>
                <b>Vault</b>
                <small>
                  {v ? (v.frozen ? "Frozen: only a one-time key can unfreeze it." : "Active.") : "Reading…"}
                </small>
              </span>
            </li>
            <li data-state={v ? (v.backupIsContract ? "ok" : "warn") : "wait"}>
              <span>
                <b>Backup address</b>
                <small>
                  {v
                    ? v.backupIsContract
                      ? "A contract, such as another QORVA vault: a sweep stays protected."
                      : "A normal wallet: a panic sweep would leave post-quantum protection."
                    : "Reading…"}
                </small>
              </span>
              <em>{v ? shortAddress(v.backupAddress) : ""}</em>
            </li>
            <li data-state={v ? "ok" : "wait"}>
              <span>
                <b>Hot wallet</b>
                <small>Uses a normal key; the Fuel Tank caps what it can reach. Scan it below.</small>
              </span>
              <em>{v ? shortAddress(v.hotWallet) : ""}</em>
            </li>
            <li data-state={v ? (v.keysLeft < 40 ? "warn" : "ok") : "wait"}>
              <span>
                <b>Keys</b>
                <small>
                  {v
                    ? v.keysLeft < 40
                      ? `${v.keysLeft} left: rotate soon.`
                      : `${v.keysLeft} left. Rotate before 40.`
                    : "Reading…"}
                </small>
              </span>
            </li>
            <li data-state="ok">
              <span>
                <b>Backup file</b>
                <small>Kept only by you. QORVA never sees it or your passphrase.</small>
              </span>
            </li>
          </ul>
        </section>

        <section className="vp-card vp-activity" aria-labelledby="vp-act-title">
          <header className="vp-card-head">
            <h2 id="vp-act-title">Activity</h2>
            <small>This vault, newest first</small>
          </header>
          {activity == null ? (
            <p className="vp-muted">Reading…</p>
          ) : activity.length === 0 ? (
            <p className="vp-muted">
              {example ? "Deposits, fuel, key actions and freezes show here." : "Nothing yet."}
            </p>
          ) : (
            <ul className="vp-feed">
              {activity.map((a, i) => (
                <li key={`${a.tx}-${i}`}>
                  <span className="vp-feed-ico" data-kind={a.kind}>
                    {a.key != null ? keyLabel(a.key) : a.kind === "fuel" ? "F" : a.kind === "deposit" ? "↓" : "◆"}
                  </span>
                  <span>
                    <b>{a.title}</b>
                    <small>{a.detail}</small>
                  </span>
                  <em>{a.amount ?? (a.key != null ? "1 key" : "")}</em>
                  <a href={`${EXPLORER}/tx/${a.tx}`} target="_blank" rel="noreferrer">
                    {a.at ? `${timeAgo(a.at)} ↗` : "↗"}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>

        {scanner}
      </div>

      {sheet && now ? (
        <VaultMaster
          vault={now}
          account={account}
          start={sheet}
          opened={opened}
          onOpened={setOpened}
          store={store}
          held={held ?? []}
          example={example}
          onClose={() => setSheet(null)}
          onChanged={() => {
            refreshFuel();
            load();
          }}
        />
      ) : null}
    </div>
  );
}

function timeAgo(ms: number) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
