import type { Metadata } from "next";
import Link from "next/link";
import { IconArrow } from "@/components/site/icons";
import { LogoMark } from "@/components/site/LogoMark";
import { SiteHeader } from "@/components/site/SiteHeader";
import { APP_HOME } from "@/lib/appTabs";

export const metadata: Metadata = { title: "Page not found" };

/** Any address QORVA does not have: say so, and offer the two ways back. */
export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main className="soon-page nf">
        <div className="soon-box">
          <span className="soon-icon">
            <LogoMark size={30} />
          </span>
          <p className="pill">404</p>
          <h1 className="display soon-title">Not here.</h1>
          <p className="lede">This page does not exist. Check the address, or go back to a page that does.</p>
          <div className="nf-actions">
            <Link href="/" className="btn btn-light">
              Home
            </Link>
            <Link href={APP_HOME} className="btn">
              Open app
              <IconArrow size={18} />
            </Link>
          </div>
        </div>
      </main>
    </>
  );
}
