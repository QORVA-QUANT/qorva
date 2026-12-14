import type { ReactNode } from "react";
import { AppFooter } from "@/components/app/AppFooter";
import { AppHeader } from "@/components/app/AppHeader";

/** Every app page shares the app bar and the slim footer; the home page keeps its own. */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <AppHeader />
      {/* the footer sits inside main, so on a phone it stays above the bottom tab bar */}
      <main className="shell-main">
        {children}
        <AppFooter />
      </main>
    </>
  );
}
