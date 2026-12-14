"use client";

import { elysium } from "@qorva/config";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { parseUnits, type Address } from "viem";
import { ObjKey, ObjVault } from "@/components/site/objects";
import {
  allowancesFor,
  ensureElysium,
  explain,
  hypeBalance,
  revoke,
  sendHypeToVault,
  sendTokenToVault,
  settle,
  tokenBalance,
  type Allowance,
} from "@/lib/trade";
import { refreshFuel, useFuel } from "@/lib/useFuel";
import { useWallet } from "@/lib/wallet";
import { amountText } from "./TradePanel";

const GAS_RESERVE = 2n * 10n ** 15n;
const TX = (h: string) => `${elysium.blockExplorers.default.url}/tx/${h}`;

/**
 * Two small tools under the trade panel: send what the hot wallet made back into the post-quantum
 * vault, and see (and close) what this wallet still lets the routers take of this token.
 */
export function WalletTools({
  token,
  symbol,
  decimals,
  tick,
}: {
  token: Address;
  symbol: string;
  decimals: number;
  tick: number;
}) {
  const { account } = useWallet();
  const acct = account as Address | null;
  const fuel = useFuel(acct);
  const [hype, setHype] = useState<bigint | null>(null);
  const [held, setHeld] = useState<bigint | null>(null);
  const [allow, setAllow] = useState<Allowance[] | null>(null);
  const [send, setSend] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; hash?: string } | null>(null);

  const load = useCallback(() => {
    if (!acct) return;
    hypeBalance(acct)
      .then(setHype)
      .catch(() => {});
    tokenBalance(token, acct)
      .then(setHeld)
      .catch(() => {});
    allowancesFor(token, acct)
      .then(setAllow)
      .catch(() => setAllow([]));
  }, [acct, token]);

  useEffect(load, [load, tick]);

  if (!acct) return null;

  const vault = fuel?.status === "ok" ? fuel.vault : null;

  async function act(label: string, fn: () => Promise<`0x${string}`>, done: string) {
    setBusy(label);
    setNote(null);
    try {
      await ensureElysium();
      const h = await fn();
      await settle(h);
      setNote({ text: done, hash: h });
      setSend("");
      load();
      refreshFuel();
    } catch (e) {
      setNote({ text: explain(e) });
    } finally {
      setBusy(null);
    }
  }

  let hypeToSend: bigint | null = null;
  try {
    hypeToSend = send.trim() ? parseUnits(send.trim(), 18) : null;
  } catch {
    hypeToSend = null;
  }
  const hypeRoom = hype != null && hype > GAS_RESERVE ? hype - GAS_RESERVE : 0n;

  return (
    <div className="wt">
      <section className="wt-card">
        <p className="wt-head">
          <ObjVault size={36} />
          <span>
            <b>Keep your profit in the vault</b>
            <small>
              {vault
                ? "Sent from this wallet to your post-quantum vault."
                : "Needs a QORVA vault with this wallet as its hot wallet."}
            </small>
          </span>
        </p>
        {vault ? (
          <>
            <div className="wt-row">
              <input
                inputMode="decimal"
                placeholder={`HYPE, up to ${amountText(hypeRoom, 18, 4)}`}
                value={send}
                onChange={(e) => setSend(e.target.value.replace(",", "."))}
                aria-label="HYPE to send to the vault"
              />
              <button
                type="button"
                className="btn btn-sm"
                disabled={!!busy || !hypeToSend || hypeToSend > hypeRoom}
                onClick={() => act("hype", () => sendHypeToVault(acct, vault, hypeToSend!), "HYPE is in your vault.")}
              >
                Send HYPE
              </button>
            </div>
            {held && held > 0n ? (
              <button
                type="button"
                className="btn btn-light btn-sm wt-all"
                disabled={!!busy}
                onClick={() =>
                  act("token", () => sendTokenToVault(acct, vault, token, held), `${symbol} is in your vault.`)
                }
              >
                Send all {amountText(held, decimals)} {symbol}
              </button>
            ) : null}
          </>
        ) : (
          <p className="wt-muted">
            {fuel?.status === "not-live"
              ? "Opens when QORVA is live on mainnet."
              : "No QORVA vault uses this wallet yet."}
          </p>
        )}
      </section>

      <section className="wt-card">
        <p className="wt-head">
          <ObjKey tone="emerald" size={36} />
          <span>
            <b>Open allowances for {symbol}</b>
            <small>QORVA asks only for the size of each sale.</small>
          </span>
        </p>
        {allow == null ? (
          <p className="wt-muted">Reading…</p>
        ) : allow.length === 0 ? (
          <p className="wt-muted">None. Nothing can take {symbol} from this wallet.</p>
        ) : (
          <ul className="wt-list">
            {allow.map((a) => (
              <li key={a.spender}>
                <span>
                  <b>{a.label}</b>
                  <small>{a.amount > 10n ** 60n ? "Unlimited" : `${amountText(a.amount, decimals)} ${symbol}`}</small>
                </span>
                <button
                  type="button"
                  className="btn btn-light btn-sm"
                  disabled={!!busy}
                  onClick={() => act(a.spender, () => revoke(acct, token, a.spender), "Allowance closed.")}
                >
                  Revoke
                </button>
              </li>
            ))}
          </ul>
        )}
        <Link href="/vault" className="wt-link">
          Check every approval this wallet has given →
        </Link>
      </section>

      {note ? (
        <p className="tp-note">
          {note.text}{" "}
          {note.hash ? (
            <a href={TX(note.hash)} target="_blank" rel="noreferrer">
              View ↗
            </a>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
