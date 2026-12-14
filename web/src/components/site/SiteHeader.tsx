"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { APP_HOME } from "@/lib/appTabs";
import { LogoMark } from "./LogoMark";

// The home page only tells the story; every action lives in the app.
const LINKS = [
  { href: "/#quantum", label: "The risk" },
  { href: "/#vault", label: "Vault" },
  { href: "/#features", label: "Features" },
  { href: "/#faq", label: "FAQ" },
  { href: "/docs", label: "Docs" },
];

/**
 * The bar on the marketing pages (home, docs, legal): links down the home page, the docs, and one way into
 * the app. Below 1024px the links fold into a menu button. `wide` lines it up with full-width pages (docs, legal).
 */
export function SiteHeader({ wide = false }: { wide?: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  // Past the first few pixels the bar tightens into a floating pill.
  useEffect(() => {
    const onScroll = () => ref.current?.toggleAttribute("data-compact", window.scrollY > 40);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // The menu closes on Escape and on a press anywhere outside the bar.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  return (
    <header className="site-header" ref={ref} data-menu={open ? "" : undefined} data-wide={wide ? "" : undefined}>
      <div className="header-pill">
        <a href="/" className="brand" aria-label="QORVA home">
          <LogoMark size={28} />
          <span className="brand-word">QORVA</span>
        </a>
        <nav className="site-nav" aria-label="Main">
          {LINKS.map((l) => (
            <a key={l.href} href={l.href} className="nav-item" aria-current={pathname === l.href ? "page" : undefined}>
              {l.label}
            </a>
          ))}
        </nav>
        <div className="header-right">
          <Link href={APP_HOME} className="btn btn-sm">
            Open app
          </Link>
          <button
            type="button"
            className="menu-btn"
            aria-expanded={open}
            aria-controls="site-menu"
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen((o) => !o)}
          >
            <span aria-hidden="true" />
            <span aria-hidden="true" />
          </button>
        </div>
      </div>
      {open ? (
        <nav id="site-menu" className="site-menu" aria-label="Menu">
          {LINKS.map((l) => (
            <a key={l.href} href={l.href} onClick={() => setOpen(false)}>
              {l.label}
            </a>
          ))}
        </nav>
      ) : null}
    </header>
  );
}
