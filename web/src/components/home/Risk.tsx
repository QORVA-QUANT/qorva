import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { IconArrow, IconAtom } from "@/components/site/icons";
import {
  ObjCalendar,
  ObjChain,
  ObjHarvest,
  ObjKey,
  ObjQuantum,
  ObjScan,
  ObjSign,
  ObjUnlock,
} from "@/components/site/objects";
import { APP_HOME } from "@/lib/appTabs";
import { RiskScene } from "./RiskScene";

type Step = { n: number; tilt: number; obj: ReactNode; title: string; line: string };

const STEPS: Step[] = [
  {
    n: 1,
    tilt: -6,
    obj: <ObjSign size={64} />,
    title: "You sign once",
    line: "Your public key goes on-chain, for good.",
  },
  {
    n: 2,
    tilt: 5,
    obj: <ObjQuantum size={64} />,
    title: "A quantum computer",
    line: "Could work that key backward.",
  },
  {
    n: 3,
    tilt: -5,
    obj: <ObjUnlock size={64} />,
    title: "Private key rebuilt",
    line: "Your wallet is no longer only yours.",
  },
  {
    n: 4,
    tilt: 6,
    obj: <ObjScan size={64} />,
    title: "Is yours already public?",
    line: "Check any Elysium address. Free and read‑only.",
  },
];

/** The ticker over the stage: true lines about the threat, each led by its own object. */
const TICKER: { line: string; obj: ReactNode }[] = [
  { line: "Harvest now, decrypt later", obj: <ObjHarvest size={52} /> },
  { line: "Every signature reveals your public key", obj: <ObjKey size={52} /> },
  { line: "Q-Day has no date", obj: <ObjCalendar size={52} /> },
  { line: "On-chain means forever", obj: <ObjChain size={52} /> },
];

/** Headline words, each with the landing share (--land) at which it starts to appear. */
const TITLE: [string, number][] = [
  ["Signed", 0.38],
  ["once.", 0.48],
  ["Public", 0.58],
  ["forever.", 0.68],
];

const at = (n: number) => ({ "--at": n }) as CSSProperties;

function Ticker() {
  const run = TICKER.map((t) => (
    <span key={t.line} className="risk-tick">
      {t.obj}
      {t.line}
    </span>
  ));
  return (
    <div className="risk-band" aria-hidden="true">
      <div className="risk-band-run">
        <p>{run}</p>
        <p>{run}</p>
      </div>
    </div>
  );
}

/** A small card beside the picture, one per step. */
const CHIPS: { n: number; obj: ReactNode; title: string; sub: string }[] = [
  { n: 1, obj: <ObjSign size={44} />, title: "Signed", sub: "Public key on-chain" },
  { n: 2, obj: <ObjQuantum size={44} />, title: "Quantum computer", sub: "None this large exists yet" },
  { n: 3, obj: <ObjUnlock size={44} />, title: "Private key", sub: "Rebuilt from the public one" },
  { n: 4, obj: <ObjScan size={44} />, title: "Read-only scan", sub: "Just paste an address" },
];

/**
 * Act 1, the risk. A tall track scrolls past a pinned stage: copy and steps on the left, the triangle
 * picture on the right (RiskScene). The track's data-step picks the step and the card on show.
 * As the track rises into view the copy builds up (--land on the stage) while the picture's opening
 * patch grows, then the ticker fades in over it (--band). Without JS the track is not pinned and everything is shown.
 */
export function Risk() {
  return (
    <section className="risk" id="quantum" aria-labelledby="risk-title">
      <div className="risk-track" id="risk-track" data-step="1">
        <div className="risk-stage">
          <Ticker />
          <header className="risk-head">
            <p className="pill" style={at(0.26)}>
              <IconAtom size={16} />
              The risk
            </p>
            <h2 id="risk-title" className="display h2">
              {TITLE.map(([word, from], i) => (
                <span key={word}>
                  {i ? " " : null}
                  <span className="risk-word" style={at(from)}>
                    {word}
                  </span>
                </span>
              ))}
            </h2>
            <p className="lede" style={at(0.82)}>
              Every transaction publishes your public key. One day, a quantum computer could turn it back.
            </p>
          </header>

          <div className="risk-art">
            <RiskScene track="#risk-track" className="risk-canvas" />
            <ul className="risk-chips" aria-hidden="true">
              {CHIPS.map((c) => (
                <li key={c.n} className="risk-chip" data-n={c.n}>
                  <p className="fcard">
                    {c.obj}
                    <span>
                      <b>{c.title}</b>
                      <small>{c.sub}</small>
                    </span>
                  </p>
                </li>
              ))}
            </ul>
          </div>

          <div className="risk-flow">
            <ol className="risk-rail" aria-hidden="true" style={at(0.92)}>
              {STEPS.map((s) => (
                <li key={s.n}>
                  <i data-rail="" />
                </li>
              ))}
            </ol>
            <ol className="risk-steps">
              {STEPS.map((s) => (
                <li key={s.n} className="risk-step" data-n={s.n}>
                  <span className="risk-ic" style={{ "--tilt": `${s.tilt}deg` } as CSSProperties}>
                    {s.obj}
                  </span>
                  <div className="risk-text">
                    <h3>{s.title}</h3>
                    <p>{s.line}</p>
                    {s.n === 4 ? (
                      <div className="risk-cta">
                        <Link href={APP_HOME} className="btn">
                          Check your wallet
                          <IconArrow size={18} />
                        </Link>
                        <p className="fine">Nothing found means unknown, not safe.</p>
                      </div>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </section>
  );
}
