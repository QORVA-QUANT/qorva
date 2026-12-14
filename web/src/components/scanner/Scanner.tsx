"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { formatEther, isAddress, type Address } from "viem";
import { scanAddress, SCORECARD_DISCLAIMER, type ScanClient, type ScanResult } from "@qorva/scanner";
import { KNOWN_TOKENS } from "@qorva/config";
import { publicClient } from "@/lib/rpc";

interface View {
  sample: boolean;
  keyStatus: ScanResult["keyStatus"];
  nonce: number;
  hype: string;
  approvals: number;
  unlimited: number;
  score: number;
  unknowns: string[];
}

// Illustrative only, clearly labelled: no real address is shown as an example.
const SAMPLE: View = {
  sample: true,
  keyStatus: "PUBLIC_KEY_EXPOSED",
  nonce: 1284,
  hype: "312.40",
  approvals: 7,
  unlimited: 3,
  score: 90,
  unknowns: [],
};

function toView(r: ScanResult): View {
  return {
    sample: false,
    keyStatus: r.keyStatus,
    nonce: r.nonce,
    hype: Number(formatEther(r.hypeBalance)).toLocaleString("en-US", { maximumFractionDigits: 2 }),
    approvals: r.approvals.length + r.operators.length,
    unlimited: r.approvals.filter((a) => a.unlimited).length + r.operators.length,
    score: r.exposureScore,
    // The "key may be exposed elsewhere" unknown is already the status text for NOT_SEEN_ON_ELYSIUM.
    unknowns: r.unknowns.filter((u) => u.code !== "KEY_MAY_BE_EXPOSED_ELSEWHERE").map((u) => u.message),
  };
}

const STATUS: Record<ScanResult["keyStatus"], { label: string; tone: "danger" | "unknown" | "neutral"; text: string }> = {
  PUBLIC_KEY_EXPOSED: {
    label: "Public key exposed",
    tone: "danger",
    text: "This address has signed transactions on Elysium, so its public key is on-chain for good.",
  },
  NOT_SEEN_ON_ELYSIUM: {
    label: "Not seen on Elysium",
    tone: "unknown",
    text: "No transaction from this address on Elysium yet. That is not proof of safety: other chains and signed messages can expose the key too.",
  },
  NO_KEY_CONTRACT: {
    label: "Contract · no private key",
    tone: "neutral",
    text: "This is a smart contract. It has no private key of its own to expose.",
  },
};

/** An address handed over by the page, with a counter so the same one can run twice. */
export interface ScanRequest {
  address: string;
  n: number;
}

/**
 * The live, read-only scanner, set in the vault page. It reads Elysium directly from the browser:
 * nothing to connect, nothing to sign. `request` hands it an address to scan (the connected wallet).
 */
export function Scanner({ request }: { request: ScanRequest | null }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View | null>(null);
  const run = useRef(0);

  async function runScan(raw: string) {
    const address = raw.trim();
    if (!isAddress(address, { strict: false })) {
      setError("That is not a valid 0x address (42 characters).");
      setView(null);
      return;
    }
    const id = ++run.current;
    setBusy(true);
    setError(null);
    setView(null);
    try {
      const result = await scanAddress(publicClient as unknown as ScanClient, address as Address, {
        knownTokens: [KNOWN_TOKENS.WHYPE],
      });
      if (id === run.current) setView(toView(result));
    } catch {
      if (id === run.current) setError("The Elysium RPC did not answer. Try again in a moment.");
    } finally {
      if (id === run.current) setBusy(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    runScan(value);
  }

  // An address typed on the page arrives already filled in, and the scan starts by itself.
  useEffect(() => {
    if (!request) return;
    setValue(request.address);
    runScan(request.address);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);

  function showSample() {
    run.current++;
    setBusy(false);
    setError(null);
    setView(SAMPLE);
  }

  const status = view ? STATUS[view.keyStatus] : null;

  return (
    <>
      <form onSubmit={onSubmit} noValidate>
        <div className="scan-row">
          <input
            id="scan-input"
            aria-label="Elysium address"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="Paste an Elysium address (0x…)"
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
          />
          <button className="btn" type="submit" disabled={busy}>
            {busy ? "Scanning…" : "Scan"}
          </button>
        </div>
      </form>
      <p className="scan-help">
        <span>Free and read-only. Nothing to sign.</span>
        <button type="button" className="link-btn" onClick={showSample}>
          See an example
        </button>
      </p>

      <div aria-live="polite">
        {busy ? <p className="scan-status">Reading nonce, approvals and balances from Elysium…</p> : null}
        {error ? (
          <p className="scan-status" data-kind="error">
            {error}
          </p>
        ) : null}
        {!busy && !error && !view ? (
          <p className="scan-status">
            See whether a wallet has already shown its public key on-chain, and which approvals are still open.
          </p>
        ) : null}
        {view && status ? (
          <div className="scan-result">
            <div className="scan-result-top">
              <span className="tag" data-tone={status.tone}>
                {status.label}
                {view.sample ? " · Example" : ""}
              </span>
              <span className="score" title="Exposure Score: counts only proven findings. Higher means more proven risk.">
                {view.score}
                <small>/100 exposure</small>
              </span>
            </div>
            <dl className="rows">
              <div>
                <dt>Transactions sent</dt>
                <dd>{view.nonce.toLocaleString("en-US")}</dd>
              </div>
              <div>
                <dt>HYPE in this wallet</dt>
                <dd>{view.hype}</dd>
              </div>
              <div>
                <dt>Live approvals</dt>
                <dd>
                  {view.approvals} ({view.unlimited} unlimited)
                </dd>
              </div>
            </dl>
            <p className="scan-note">{status.text}</p>
            {view.unknowns.map((u) => (
              <p className="scan-note" key={u}>
                Unknown: {u}
              </p>
            ))}
            <p className="scan-note">
              {SCORECARD_DISCLAIMER}
              {view.sample ? " Example values are illustrative." : ""}
            </p>
          </div>
        ) : null}
      </div>
    </>
  );
}
