import Link from "next/link";
import { LEGAL } from "@/lib/site";
import { IconArrow } from "./icons";
import { LogoMark } from "./LogoMark";
import { SocialLinks } from "./SocialLinks";

const COLUMNS = [
  {
    title: "App",
    links: [
      { href: "/vault", label: "Vault and scanner" },
      { href: "/trade", label: "Trade" },
      { href: "/swap", label: "Swap" },
      { href: "/bridge", label: "Bridge" },
      { href: "/launch", label: "Launch" },
    ],
  },
  {
    title: "Learn",
    links: [
      { href: "/#vault", label: "How it works" },
      { href: "/#faq", label: "FAQ" },
      { href: "/docs", label: "Docs" },
      { href: "/docs#fees", label: "Fees" },
      { href: "/docs#contracts", label: "Contracts" },
    ],
  },
  {
    title: "Trust",
    links: [
      { href: "/docs#security", label: "Security" },
      { href: "/docs#audit", label: "Self-audit" },
      { href: "/docs#built-on", label: "Built on" },
      ...LEGAL.map((l) => ({ href: l.href, label: l.label })),
    ],
  },
];

/** The last panel on the marketing pages: one way forward, the links, where to find us and the honest status. */
export function SiteFooter() {
  return (
    <footer className="panel on-dark foot" aria-labelledby="foot-title">
      <span className="foot-mark" aria-hidden="true">
        <LogoMark size={560} />
      </span>
      <div className="wrap">
        <div className="foot-top">
          <h2 id="foot-title" className="display h2">
            Start with a free scan.
          </h2>
          <div className="foot-cta">
            <Link href="/vault" className="btn btn-bright">
              Check your wallet
              <IconArrow size={18} />
            </Link>
            <Link href="/docs" className="btn foot-ghost">
              Read the docs
            </Link>
          </div>
        </div>

        <div className="foot-mid">
          <div className="foot-brand">
            <Link href="/" className="brand" aria-label="QORVA home">
              <LogoMark size={26} />
              <span className="brand-word">QORVA</span>
            </Link>
            <p>A post-quantum vault for your HYPE.</p>
            <p className="foot-chain">
              <img src="/logos/elysium-mark.svg" alt="" width={18} height={18} />
              Built on Elysium
            </p>
            <SocialLinks className="social-dark" />
          </div>
          {COLUMNS.map((col) => (
            <nav key={col.title} className="foot-col" aria-label={col.title}>
              <h3>{col.title}</h3>
              <ul>
                {col.links.map((l) => (
                  <li key={l.label}>
                    <Link href={l.href}>{l.label}</Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="foot-base">
          <p className="fine">
            <span className="status-dot" aria-hidden="true" />
            Built and self-audited. Live on Elysium mainnet.
          </p>
          <p className="fine foot-note">
            Non-custodial: QORVA never holds your funds or keys. Not affiliated with Montra, Uniswap or Relay.
          </p>
          <p className="fine">© 2026 QORVA</p>
        </div>
      </div>
    </footer>
  );
}
