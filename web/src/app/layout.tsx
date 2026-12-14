import type { Metadata, Viewport } from "next";
import { Gloock, JetBrains_Mono } from "next/font/google";
import Script from "next/script";
import type { ReactNode } from "react";
import "./globals.css";
import "./styles/hero.css";
import "./styles/float.css";
import "./styles/phone.css";
import "./styles/risk.css";
import "./styles/vault.css";
import "./styles/vault-two-ways.css";
import "./styles/scanner.css";
import "./styles/features.css";
import "./styles/soon.css";
import "./styles/shell.css";
import "./styles/vaultapp.css";
import "./styles/vaultflow.css";
import "./styles/trade.css";
import "./styles/swap.css";
import "./styles/bridge.css";
import "./styles/launch.css";
import "./styles/launched.css";
import "./styles/faq.css";
import "./styles/footer.css";
import "./styles/docs.css";

// next/font downloads these two at build time and serves them from this site: no request goes to Google.
const serif = Gloock({ subsets: ["latin"], weight: "400", variable: "--font-serif", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });

// General Sans is not on Google Fonts. Until the owner approves keeping the font files in this
// project, it is loaded from Fontshare, the foundry's own free service.
const GENERAL_SANS = "https://api.fontshare.com/v2/css?f[]=general-sans@400,500,600&display=swap";

const DESCRIPTION =
  "A personal vault on Elysium: your trading bot spends from a capped daily Fuel Tank, everything else moves only with hash-based signatures.";

export const metadata: Metadata = {
  // where shared links point; set NEXT_PUBLIC_SITE_URL to the real domain when the site goes live
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:4400"),
  title: { default: "QORVA — Post-quantum vault on Elysium", template: "%s · QORVA" },
  description: DESCRIPTION,
  openGraph: { type: "website", siteName: "QORVA", description: DESCRIPTION },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = { themeColor: "#F5FBF8" };

// Runs before the first paint: marks that scripts are on, so entrance states never flash.
const BOOT = `try{var d=document.documentElement;d.classList.add("js");var c=document.createElement("canvas");if(!(c.getContext("webgl2")||c.getContext("webgl")))d.dataset.gl="off"}catch(e){}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${serif.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://api.fontshare.com" />
        <link rel="preconnect" href="https://cdn.fontshare.com" crossOrigin="" />
        <link rel="stylesheet" href={GENERAL_SANS} />
      </head>
      <body>
        <Script id="qorva-boot" strategy="beforeInteractive">
          {BOOT}
        </Script>
        {children}
      </body>
    </html>
  );
}
