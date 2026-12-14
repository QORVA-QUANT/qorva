import Link from "next/link";
import { SocialLinks } from "@/components/site/SocialLinks";
import { LEGAL } from "@/lib/site";

/** The app's own last line: status, the docs and the legal pages, and where QORVA can be found. */
export function AppFooter() {
  return (
    <footer className="app-foot">
      <p className="fine">
        <span className="status-dot" aria-hidden="true" />
        Non-custodial. Built and self-audited; live on Elysium mainnet.
      </p>
      <nav aria-label="Footer">
        <Link href="/docs">Docs</Link>
        <Link href="/docs#fees">Fees</Link>
        {LEGAL.map((l) => (
          <Link key={l.href} href={l.href}>
            {l.label}
          </Link>
        ))}
      </nav>
      <SocialLinks />
    </footer>
  );
}
