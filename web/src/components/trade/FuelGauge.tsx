"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { formatUnits, type Address } from "viem";
import { ObjFuel } from "@/components/site/objects";
import { useFuel } from "@/lib/useFuel";
import { connectNote, connectWallet, useWallet } from "@/lib/wallet";

const SEGMENTS = 20;
const CX = 110;
const CY = 112;
const R = 88;

function hype(v: bigint) {
  const n = Number(formatUnits(v, 18));
  return n.toLocaleString("en-US", { maximumFractionDigits: n >= 100 ? 0 : 2 });
}

function until(at: number, now: number) {
  const s = Math.max(0, at - now);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}

/** One gauge tooth: a triangle on the arc, pointing outward, at segment `i` of SEGMENTS (left to right). */
function tooth(i: number) {
  const a = Math.PI - ((i + 0.5) / SEGMENTS) * Math.PI;
  const ux = Math.cos(a);
  const uy = -Math.sin(a);
  const w = 6.4;
  const p = (r: number, s: number) => `${(CX + r * ux + s * -uy).toFixed(2)} ${(CY + r * uy + s * ux).toFixed(2)}`;
  return `M${p(R + 10, 0)}L${p(R - 6, w)}L${p(R - 6, -w)}Z`;
}

const TEETH = Array.from({ length: SEGMENTS }, (_, i) => tooth(i));

/**
 * The Fuel Tank beside Trending. On the left the tank itself, large, inside a fuel gauge drawn in our
 * triangles (E to F, lit amber, coral when it runs low; a faint emerald sweep while there is nothing
 * to read). On the right what it is for and what to do next: connect, open a vault, or, once a tank
 * can be read, what is left today, when it fills again and the most one buy can take.
 */
export function FuelGauge() {
  const { account, busy } = useWallet();
  const fuel = useFuel(account as Address | null);
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 30_000);
    return () => clearInterval(t);
  }, []);

  const ok = fuel?.status === "ok";
  const share = ok && fuel.capPerDay > 0n ? Number((fuel.available * 1000n) / fuel.capPerDay) / 1000 : 0;
  const lit = Math.round(share * SEGMENTS);

  let action: ReactNode = null;
  if (!account)
    action = (
      <button
        type="button"
        className="btn btn-sm"
        disabled={busy}
        onClick={async () => setNote(connectNote(await connectWallet()))}
      >
        Connect wallet
      </button>
    );
  else if (!fuel) action = <p className="fg-status">Reading your Fuel Tank…</p>;
  else if (fuel.status === "not-live")
    action = <p className="fg-status">Opens when QORVA is live on mainnet. Until then, buys pay from this wallet.</p>;
  else if (fuel.status === "none")
    action = (
      <Link href="/vault" className="btn btn-sm">
        Open a vault
      </Link>
    );
  else if (fuel.frozen) action = <p className="fg-status">Frozen. Only your one-time keys can open it again.</p>;

  return (
    <section className="fg" data-state={ok ? (fuel.frozen ? "frozen" : "ok") : "off"} aria-label="Fuel Tank">
      <div className="fg-in">
        <div className="fg-meter" aria-hidden="true">
          <div className="fg-dial">
            <svg viewBox="0 0 220 124">
              <path
                d={`M${CX - R + 14} ${CY}A${R - 14} ${R - 14} 0 0 1 ${CX + R - 14} ${CY}`}
                fill="none"
                stroke="rgba(12, 65, 55, 0.12)"
                strokeWidth="1.5"
                strokeDasharray="2 5"
              />
              {TEETH.map((d, i) => (
                <path
                  key={i}
                  d={d}
                  className="fg-tooth"
                  data-on={i < lit ? "" : undefined}
                  data-low={i < 3 ? "" : undefined}
                  style={{ transitionDelay: `${i * 35}ms`, ["--i" as string]: i }}
                />
              ))}
              <text x={CX - R - 2} y={CY + 11} className="fg-end">
                E
              </text>
              <text x={CX + R + 2} y={CY + 11} className="fg-end" textAnchor="end">
                F
              </text>
            </svg>
            <span className="fg-obj">
              <ObjFuel size={96} />
            </span>
          </div>
          <p className="fg-read">
            {ok ? (
              <>
                <b>{hype(fuel.available)}</b> of {hype(fuel.capPerDay)} HYPE
              </>
            ) : (
              "daily allowance"
            )}
          </p>
        </div>

        <div className="fg-copy">
          <h2 className="fg-title">Fuel Tank</h2>
          <p className="fg-pitch">Trade from the tank. Keep the vault shut.</p>
          {ok ? (
            <dl className="fg-facts">
              <div>
                <dt>Left today</dt>
                <dd>{hype(fuel.available)} HYPE</dd>
              </div>
              <div>
                <dt>Fills again in</dt>
                <dd>{until(fuel.resetsAt, now)}</dd>
              </div>
              <div>
                <dt>Most per buy</dt>
                <dd>{hype(fuel.capPerTx)} HYPE</dd>
              </div>
            </dl>
          ) : (
            <p className="fg-about">
              Your vault fills a small tank every day. Buys pay from the tank, so a hot wallet can only ever reach the
              daily allowance, never the vault.
            </p>
          )}
          {action}
          {note ? <p className="fg-status">{note}</p> : null}
        </div>
      </div>
    </section>
  );
}
