import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, type LegalSection } from "@/components/site/LegalPage";

export const metadata: Metadata = {
  title: "Risks",
  description: "The risks of using QORVA, its vault, and the markets and bridges it connects to, in plain words.",
};

const SECTIONS: LegalSection[] = [
  {
    id: "contracts",
    label: "Smart contracts",
    body: (
      <p>
        The QORVA contracts were tested and self-audited (<Link href="/docs#audit">results</Link>), but no outside firm
        has audited them yet. A bug could lock or lose funds. Start small.
      </p>
    ),
  },
  {
    id: "quantum",
    label: "What post-quantum covers",
    body: (
      <ul>
        <li>
          Only the vault&apos;s master lane signs with one-time hash-based keys. Your hot wallet, your bot and every
          other wallet still use normal keys.
        </li>
        <li>Elysium itself, its bridge and the tokens you hold rely on normal keys run by others.</li>
        <li>So QORVA lowers one risk; it never makes you fully quantum-safe.</li>
      </ul>
    ),
  },
  {
    id: "keys",
    label: "Your keys and files",
    body: (
      <ul>
        <li>Lose both your backup file and your passphrase, and nobody can ever move your master vault.</li>
        <li>Signing from two devices with an old file can reuse a key and weaken it.</li>
        <li>If your hot wallet is stolen, the thief can take up to your Fuel Tank limits. Freeze the vault at once.</li>
      </ul>
    ),
  },
  {
    id: "tokens",
    label: "New tokens",
    body: (
      <ul>
        <li>Most new tokens lose most or all of their value. Anyone can launch a token with any name or picture.</li>
        <li>In a token&apos;s first minutes, buys can pay an anti-snipe fee of up to 99%.</li>
        <li>
          Thin pools move a lot on each trade. QORVA&apos;s checks (quotes, sell-back, price impact) describe the
          moment, not the future.
        </li>
        <li>Never put in more than you can afford to lose.</li>
      </ul>
    ),
  },
  {
    id: "others",
    label: "Services run by others",
    body: (
      <p>
        Montra, Uniswap v4 pools, Relay, Elysium&apos;s bridge and Hyperliquid prices can fail, pause, change or be
        attacked without QORVA being able to do anything about it.
      </p>
    ),
  },
  {
    id: "bridge",
    label: "Bridging",
    body: (
      <ul>
        <li>Leaving Elysium through its own bridge takes about a day, then a claim on HyperEVM.</li>
        <li>Deposits from a smart wallet on HyperEVM can land at an address you cannot use; QORVA blocks those.</li>
        <li>Never deposit straight from an exchange.</li>
      </ul>
    ),
  },
  {
    id: "network",
    label: "The network",
    body: (
      <p>
        Elysium is a young chain. It can slow down, stop for a while or change its rules. Fees, block times and the
        assets on it can change.
      </p>
    ),
  },
  {
    id: "advice",
    label: "Not advice",
    body: (
      <p>
        Nothing on QORVA is financial advice. You decide what to do with your funds, and you carry the result. See the{" "}
        <Link href="/terms">terms</Link>.
      </p>
    ),
  },
];

export default function RiskPage() {
  return (
    <LegalPage
      pill="Risks"
      glyph="alert"
      title="Know the risks"
      lede="QORVA lowers some risks and cannot remove others. Read this before you put money in."
      sections={SECTIONS}
    />
  );
}
