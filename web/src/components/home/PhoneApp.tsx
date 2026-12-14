import { IconDown, IconGauge, IconKey, IconLock, IconScan, IconSnow, IconTiles, IconUp } from "@/components/site/icons";
import { LogoMark } from "@/components/site/LogoMark";
import { EXAMPLE_USED, KEY_COUNT } from "@/lib/keys";

const LINE = "M0,60 C18,57 30,62 48,54 S82,42 102,46 S132,31 152,35 S186,22 206,27 S242,11 264,15 S290,8 300,6";

const STRIP = Array.from({ length: 32 }, (_, i) => (i < EXAMPLE_USED ? "used" : i === EXAMPLE_USED ? "next" : "ready"));

/** Token badge: the real HYPE mark on its dark disc. */
export function HypeIcon({ className = "hype" }: { className?: string }) {
  return (
    <span className={className} aria-hidden="true">
      <img src="/logos/hype.svg" alt="" width={144} height={144} />
    </span>
  );
}

/**
 * The QORVA vault app as it would look on a phone. A drawing for the landing page: every figure in
 * it is sample data and the screen says so (Example).
 */
export function PhoneApp() {
  return (
    <div className="phone" role="img" aria-label="Example of the QORVA vault app: a master vault of 12,480 HYPE, a Fuel Tank capped at 150 HYPE a day, and 231 of 256 one-time keys left.">
      <div className="phone-frame" aria-hidden="true">
        <div className="phone-screen">
          <span className="phone-island" />
          <div className="app-status">
            <span>9:41</span>
            <span className="app-sys">
              <i className="sys-bars" />
              <i className="sys-batt" />
            </span>
          </div>

          <div className="app-top">
            <span className="app-logo">
              <LogoMark size={18} />
            </span>
            <span className="app-name">Vault</span>
            <span className="example">Example</span>
          </div>

          <div className="app-bal">
            <p className="app-label">Master vault</p>
            <p className="app-num">
              <HypeIcon />
              12,480.00
            </p>
            <p className="app-sub">
              <IconLock size={14} />
              HYPE · locked by {KEY_COUNT - EXAMPLE_USED} one-time keys
            </p>
          </div>

          <svg className="app-chart" viewBox="0 0 300 70" preserveAspectRatio="none">
            <defs>
              <linearGradient id="app-area" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#06d6a0" stopOpacity="0.34" />
                <stop offset="1" stopColor="#06d6a0" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d={`${LINE} L300,70 L0,70 Z`} fill="url(#app-area)" />
            <path d={LINE} fill="none" stroke="#06b98b" strokeWidth="2.4" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </svg>

          <div className="app-actions">
            <span className="app-act" data-tone="bright">
              <b>
                <IconDown size={20} />
              </b>
              Deposit
            </span>
            <span className="app-act" data-tone="dark">
              <b>
                <IconUp size={20} />
              </b>
              Withdraw
            </span>
            <span className="app-act">
              <b>
                <IconSnow size={20} />
              </b>
              Freeze
            </span>
          </div>

          <div className="app-fuel">
            <div className="app-row">
              <span className="app-card-title">
                <IconGauge size={15} />
                Fuel Tank
              </span>
              <span className="app-chip">Hot wallet</span>
            </div>
            <p className="app-fuel-num">
              62.40 <small>/ 150 HYPE today</small>
            </p>
            <span className="app-bar">
              <i />
            </span>
          </div>

          <div className="app-keys">
            <div className="app-row">
              <span className="app-card-title">
                <IconKey size={15} />
                One-time keys
              </span>
              <span className="app-keys-num">
                {KEY_COUNT - EXAMPLE_USED}
                <small> / {KEY_COUNT}</small>
              </span>
            </div>
            <span className="app-strip">
              {STRIP.map((s, i) => (
                <i key={i} data-s={s} />
              ))}
            </span>
          </div>

          <div className="app-tabs">
            <span data-on="">
              <IconLock size={19} />
            </span>
            <span>
              <IconGauge size={19} />
            </span>
            <span>
              <IconTiles size={19} />
            </span>
            <span>
              <IconScan size={19} />
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
