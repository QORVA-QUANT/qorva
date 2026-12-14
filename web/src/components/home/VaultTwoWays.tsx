import type { CSSProperties } from "react";
import { IconBot, IconLock, IconSend } from "@/components/site/icons";
import { ObjFuel, ObjKey, ObjVault } from "@/components/site/objects";
import { KEY_COUNT, keyLabel } from "@/lib/keys";
import { ScrollScrub } from "./ScrollScrub";

// The home page's vault section (direction A, approved 2026-12-14): the vault in the middle and its two
// ways out drawn as two lanes, so "One vault. Two ways out." is seen, not read. Example numbers only.

const USED = 26; // keys #000–#025 spent in this example
const NEXT = USED;
const KEYS = [USED - 3, USED - 2, USED - 1, USED, USED + 1];

const d = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

function Wire({ side, label }: { side: "fuel" | "key"; label: string }) {
  return (
    <div className="va-wire" data-side={side} aria-hidden="true">
      <span className="va-wire-label">{label}</span>
      <span className="va-wire-line">
        <b />
        <b />
        <b />
      </span>
    </div>
  );
}

export function VaultTwoWays() {
  return (
    <section className="panel on-dark vault va" id="vault" aria-labelledby="vault-title" data-k>
      <div className="wrap">
        <header className="sec-head" data-reveal>
          <p className="pill">
            <IconLock size={16} />
            The vault
          </p>
          <h2 id="vault-title" className="display h2">
            One vault. Two ways out.
          </h2>
          <p className="lede">A capped daily lane for your bot. A one-time key for everything else.</p>
        </header>

        <div
          className="va-stage"
          data-reveal
          role="img"
          aria-label="Example: a vault holding 12,480 HYPE has two ways out. Your bot may take up to 150 HYPE a day from the Fuel Tank; a request for 12,000 HYPE is refused. Everything else needs a one-time key, and each key signs once."
        >
          {/* lane 1: the bot */}
          <div className="va-lane" data-side="fuel">
            <p className="va-tag">
              <span>1</span>
              Your bot
            </p>
            <div className="va-card">
              <p className="v-head">
                <ObjFuel size={40} />
                <b>Fuel Tank</b>
                <span className="v-chip">Hot wallet signs</span>
              </p>
              <p className="v-big">
                62.40 <small>/ 150 HYPE today</small>
              </p>
              <p className="v-bar">
                <i />
              </p>
              <ul className="va-log">
                <li style={d(500)}>
                  <span className="va-ico">
                    <IconBot size={16} />
                  </span>
                  <span>
                    Bot pays <b>2 HYPE</b>
                  </span>
                  <em data-ok="">Allowed</em>
                </li>
                <li style={d(900)}>
                  <span className="va-ico">
                    <IconBot size={16} />
                  </span>
                  <span>
                    Bot pays <b>5 HYPE</b>
                  </span>
                  <em data-ok="">Allowed</em>
                </li>
                <li style={d(1300)} data-bad="">
                  <span className="va-ico">
                    <IconBot size={16} />
                  </span>
                  <span>
                    Stolen bot key asks <b>12,000 HYPE</b>
                  </span>
                  <em>Over the cap</em>
                </li>
              </ul>
              <p className="va-foot">The most it can ever take: 150 HYPE a day.</p>
            </div>
          </div>

          <Wire side="fuel" label="Capped" />

          {/* the vault */}
          <div className="va-core">
            <span className="va-core-ring">
              <ObjVault size={118} />
            </span>
            <p className="va-core-label">
              <IconLock size={14} />
              Master vault
            </p>
            <p className="va-core-num">12,480</p>
            <p className="va-core-sub">HYPE</p>
            <p className="va-core-keys">
              <b>{KEY_COUNT - USED}</b> of {KEY_COUNT} keys left
            </p>
          </div>

          <Wire side="key" label="One key" />

          {/* lane 2: you */}
          <div className="va-lane" data-side="key">
            <p className="va-tag">
              <span>2</span>
              You
            </p>
            <div className="va-card">
              <p className="v-head">
                <ObjKey tone="emerald" size={40} />
                <b>Everything else</b>
                <span className="v-chip">One-time key signs</span>
              </p>
              <p className="v-keys">
                {KEYS.map((k) => (
                  <span key={k} data-s={k < NEXT ? "used" : k === NEXT ? "next" : "ready"}>
                    {keyLabel(k)}
                  </span>
                ))}
              </p>
              <ul className="va-log">
                <li style={d(1700)}>
                  <span className="va-ico">
                    <IconSend size={16} />
                  </span>
                  <span>
                    Withdraw <b>2,000 HYPE</b> to any address
                  </span>
                  <em data-key="">{keyLabel(USED - 1)}</em>
                </li>
                <li style={d(2100)}>
                  <span className="va-ico">
                    <IconLock size={16} />
                  </span>
                  <span>Change the Fuel Tank limit</span>
                  <em data-key="">{keyLabel(USED - 2)}</em>
                </li>
                <li style={d(2500)}>
                  <span className="va-ico">
                    <IconLock size={16} />
                  </span>
                  <span>Panic sweep to your backup</span>
                  <em data-key="">13 ready</em>
                </li>
              </ul>
              <p className="va-foot">Each key signs once, then it is spent for good.</p>
            </div>
          </div>
        </div>
      </div>
      <ScrollScrub target="#vault" from={1} to={0.5} />
    </section>
  );
}
