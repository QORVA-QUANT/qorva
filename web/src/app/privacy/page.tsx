import type { Metadata } from "next";
import { LegalPage, type LegalSection } from "@/components/site/LegalPage";

export const metadata: Metadata = {
  title: "Privacy",
  description:
    "What the QORVA website and app keep about you (almost nothing), and what goes to the services it works with.",
};

const SECTIONS: LegalSection[] = [
  {
    id: "short",
    label: "In short",
    body: (
      <p>
        QORVA has no accounts, no sign-up, no tracking cookies and no analytics. It does not ask for your name or email.
        Your wallet address is public on the chain anyway; QORVA reads it to show your balances and does not store it.
      </p>
    ),
  },
  {
    id: "browser",
    label: "In your browser",
    body: (
      <ul>
        <li>
          One small note in your browser&apos;s storage remembers that you connected a wallet, so you stay connected.
          Disconnecting removes it.
        </li>
        <li>Your one-time keys, backup file and passphrase stay on your device. They are never sent to QORVA.</li>
      </ul>
    ),
  },
  {
    id: "server",
    label: "Through our server",
    body: (
      <ul>
        <li>
          Market data from Montra and prices from Hyperliquid pass through our server. For &ldquo;Your launches&rdquo;,
          your wallet address is part of that request to Montra.
        </li>
        <li>
          When you launch a token, its picture and details pass through our server to Montra, which stores them and
          makes them public once the token is launched.
        </li>
        <li>
          To share Montra&apos;s upload limit fairly, our server counts uploads per visitor using the visitor&apos;s IP
          address, in memory only, for one hour. It is never stored or sent on.
        </li>
        <li>
          Like most websites, the server may keep short technical logs (time, page, IP address) to keep it running.
        </li>
      </ul>
    ),
  },
  {
    id: "direct",
    label: "Straight from your browser",
    body: (
      <ul>
        <li>
          Reading the chain: Elysium&apos;s and HyperEVM&apos;s public RPC endpoints, which see the addresses being
          read.
        </li>
        <li>Bridge routes: Relay&apos;s API, which sees the chains, amounts and addresses of a quote you ask for.</li>
        <li>Token pictures: Montra&apos;s image host. The General Sans font: Fontshare.</li>
      </ul>
    ),
  },
  {
    id: "chain",
    label: "On the chain",
    body: (
      <p>
        Everything you sign is public and permanent on Elysium (and on HyperEVM for the bridge). Nobody, QORVA included,
        can remove it.
      </p>
    ),
  },
  {
    id: "contact",
    label: "Changes and contact",
    body: (
      <p>
        This page changes when QORVA does; the date at the top shows the last change. Questions go to the contacts in
        the footer.
      </p>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      pill="Privacy"
      glyph="shield"
      title="Privacy"
      lede="What QORVA keeps about you, which is almost nothing, and what the services it works with can see."
      sections={SECTIONS}
    />
  );
}
