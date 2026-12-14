"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogoMark } from "@/components/site/LogoMark";

/** The Launch area's own switch: make a token, or see every token launched from QORVA. */
export function LaunchNav() {
  const pathname = usePathname();
  const onList = pathname.startsWith("/launch/launched");
  return (
    <nav className="ql-nav" aria-label="Launch">
      <Link href="/launch" aria-current={onList ? undefined : "page"}>
        Create a token
      </Link>
      <Link href="/launch/launched" aria-current={onList ? "page" : undefined}>
        <span className="ql-nav-mark" aria-hidden="true">
          <LogoMark size={13} />
        </span>
        Launched on QORVA
      </Link>
    </nav>
  );
}
