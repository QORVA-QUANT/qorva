import Link from "next/link";
import type { CSSProperties } from "react";
import { IconArrow } from "@/components/site/icons";
import { LiveBlock } from "@/components/site/LiveBlock";
import { APP_HOME } from "@/lib/appTabs";
import { TriangleField } from "./TriangleField";

const i = (n: number) => ({ "--i": n }) as CSSProperties;
/** Keeps a hyphenated word on one line. */
const whole: CSSProperties = { whiteSpace: "nowrap" };

/** Hero: the triangle painting around a centred headline, one line naming every product, one button.
 * [data-clear] marks the copy the painting keeps clear of. */
export function Hero() {
  return (
    <section className="hero" aria-labelledby="hero-title">
      <TriangleField className="hero-field" />

      <div className="hero-copy">
        <div className="rise" style={i(0)} data-clear="box">
          <LiveBlock className="hero-chain" />
        </div>
        <h1 id="hero-title" className="display hero-title rise" style={i(1)} data-clear="text">
          <span style={whole}>Quantum-safe</span> DeFi on Elysium.
        </h1>
        <p className="lede hero-lede rise" style={i(2)} data-clear="text">
          Scan your wallet, lock your HYPE in a <span style={whole}>post-quantum</span> vault, then trade, swap, bridge
          and launch without ever opening it.
        </p>
        <div className="rise" style={i(3)} data-clear="box">
          <Link href={APP_HOME} className="btn">
            Open app
            <IconArrow size={18} />
          </Link>
        </div>
      </div>
    </section>
  );
}
