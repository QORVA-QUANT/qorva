import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, type LegalSection } from "@/components/site/LegalPage";

export const metadata: Metadata = {
  title: "Terms",
  description:
    "The terms for using the QORVA website and app: what QORVA is, what it is not, and who is responsible for what.",
};

const SECTIONS: LegalSection[] = [
  {
    id: "what",
    label: "What QORVA is",
    body: (
      <>
        <p>
          QORVA is a website and an app that help you use smart contracts on Elysium: the QORVA vault, and pools,
          routers and bridges run by others. Using QORVA means you accept these terms. If you do not, please do not use
          it.
        </p>
        <p>
          QORVA is <b>non-custodial</b>. It never holds your funds, your wallet keys, your backup file or your
          passphrase. Every transaction is signed by you, in your own wallet, and goes straight to the chain. Nobody at
          QORVA can stop, undo or refund a transaction once it is on the chain.
        </p>
      </>
    ),
  },
  {
    id: "you",
    label: "Your part",
    body: (
      <ul>
        <li>
          Keep your wallet, your backup file and your passphrase safe. Lose both the file and the passphrase, and nobody
          can move your master vault.
        </li>
        <li>
          Check what you sign: the amount, the address and the network. QORVA shows its checks before you sign, but the
          decision is yours.
        </li>
        <li>
          Check the website address and the contract addresses in the <Link href="/docs#contracts">docs</Link> before
          you sign anything.
        </li>
        <li>Make sure using QORVA and the assets you trade is allowed where you live, and pay your own taxes.</li>
      </ul>
    ),
  },
  {
    id: "others",
    label: "Services run by others",
    body: (
      <>
        <p>
          Trade, Swap, Bridge and Launch work through services QORVA does not run: Montra, Uniswap v4 pools, Relay,
          Elysium&apos;s own bridge and Hyperliquid prices (<Link href="/docs#built-on">the full list</Link>). Their own
          terms and risks apply. QORVA is not affiliated with them and cannot change what they do.
        </p>
      </>
    ),
  },
  {
    id: "launch",
    label: "Launching a token",
    body: (
      <>
        <p>
          A token you launch from QORVA is created by your wallet on Montra and belongs to nobody, QORVA included. You
          alone are responsible for its name, picture, description and links, and for what you say about it.
        </p>
        <p>
          Do not use QORVA to launch a token that copies another project or person, misleads buyers, or breaks the law.
          QORVA&apos;s form refuses the tickers of assets Elysium already lists, and may refuse other launches it judges
          misleading.
        </p>
      </>
    ),
  },
  {
    id: "advice",
    label: "No advice",
    body: (
      <p>
        Nothing on QORVA is financial, investment, legal or tax advice. Prices, checks and scores describe what the
        chain shows; they do not tell you to buy, sell or hold anything. Read <Link href="/risk">the risks</Link> first.
      </p>
    ),
  },
  {
    id: "as-is",
    label: "No warranty",
    body: (
      <>
        <p>
          QORVA is offered as it is, without any promise that it works without errors, is always available or fits your
          purpose. The contracts were self-audited; no outside audit has been done yet.
        </p>
        <p>
          As far as the law allows, the people behind QORVA are not liable for losses from using it, from services run
          by others, from bugs, from network problems or from your own mistakes.
        </p>
      </>
    ),
  },
  {
    id: "changes",
    label: "Changes and contact",
    body: (
      <p>
        These terms may change; the date at the top shows the last change. Questions go to the contacts in the footer.
      </p>
    ),
  },
];

export default function TermsPage() {
  return (
    <LegalPage
      pill="Terms"
      title="Terms of use"
      lede="Plain terms for a non-custodial tool: what QORVA does, what it does not do, and what stays with you."
      sections={SECTIONS}
    />
  );
}
