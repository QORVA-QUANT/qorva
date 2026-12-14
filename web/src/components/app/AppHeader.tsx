"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { ConnectButton } from "@/components/site/ConnectButton";
import { IconBridge, IconLaunch, IconLock, IconSwap, IconTrade } from "@/components/site/icons";
import { LiveBlock } from "@/components/site/LiveBlock";
import { LogoMark } from "@/components/site/LogoMark";
import { APP_HOME, APP_TABS, appHref, type AppTabId } from "@/lib/appTabs";

const ICONS: Record<AppTabId, ReactNode> = {
  trade: <IconTrade size={20} />,
  swap: <IconSwap size={20} />,
  bridge: <IconBridge size={20} />,
  launch: <IconLaunch size={20} />,
};

const TABS = [
  { href: APP_HOME, label: "Vault", icon: <IconLock size={20} /> },
  ...APP_TABS.map((t) => ({ href: appHref(t.id), label: t.label, icon: ICONS[t.id] })),
];

/**
 * The app's own bar: the five areas as tabs, the live network and the wallet. On a phone the tabs
 * move to a bar at the bottom of the screen, like a phone app.
 */
export function AppHeader() {
  const pathname = usePathname();
  const ref = useRef<HTMLElement>(null);

  // A thin line under the bar once the page moves under it.
  useEffect(() => {
    const onScroll = () => ref.current?.toggleAttribute("data-scrolled", window.scrollY > 4);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className="shell-head"
      ref={ref}
      data-wide={
        ["/vault", "/trade", "/swap", "/bridge", "/launch"].some((p) => pathname.startsWith(p)) ? "" : undefined
      }
    >
      <div className="shell-bar">
        <Link href="/" className="brand" aria-label="QORVA home">
          <LogoMark size={28} />
          <span className="brand-word">QORVA</span>
        </Link>
        <nav className="shell-tabs" aria-label="App">
          {TABS.map((t) => (
            <Link
              key={t.href}
              href={t.href}
              className="shell-tab"
              aria-current={pathname === t.href || pathname.startsWith(`${t.href}/`) ? "page" : undefined}
            >
              {t.icon}
              <span>{t.label}</span>
            </Link>
          ))}
        </nav>
        <div className="header-right">
          <LiveBlock />
          <ConnectButton />
        </div>
      </div>
    </header>
  );
}
