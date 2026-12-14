import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { DocGlyph } from "@/components/docs/DocGlyph";
import { DocsSearch } from "@/components/docs/DocsSearch";
import { DocsToc, type TocItem } from "@/components/docs/DocsToc";
import { ObjFuel, ObjScan, ObjSwap, ObjVault } from "@/components/site/objects";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteHeader } from "@/components/site/SiteHeader";
import { BannerField } from "@/components/trade/BannerField";
import { APP_HOME } from "@/lib/appTabs";
import { BUILT_ON, SECURITY_CONTACT } from "@/lib/site";

export const metadata: Metadata = {
  title: "Docs",
  description:
    "How the QORVA vault, its Fuel Tank, its one-time keys, the scanner, Trade, Swap, Bridge and Launch work, and what they do not do.",
};

// The chapters in three groups, each with its mark: the vault itself, the tools beside it, and what
// lets a visitor check the work.
const VAULT = "The vault";
const TOOLS = "Tools";
const TRUST = "Trust";

const SECTIONS: TocItem[] = [
  { id: "overview", label: "Overview", group: VAULT, tone: "vault", glyph: "overview" },
  { id: "vault", label: "The vault", group: VAULT, tone: "vault", glyph: "vault" },
  { id: "fuel-tank", label: "Fuel Tank", group: VAULT, tone: "fuel", glyph: "fuel" },
  { id: "keys", label: "One-time keys", group: VAULT, tone: "vault", glyph: "key" },
  { id: "backup", label: "Backup file", group: VAULT, tone: "vault", glyph: "file" },
  { id: "actions", label: "Master actions", group: VAULT, tone: "vault", glyph: "list" },
  { id: "panic", label: "Panic and rotation", group: VAULT, tone: "launch", glyph: "alert" },
  { id: "scanner", label: "Scanner", group: TOOLS, tone: "scan", glyph: "scan" },
  { id: "trade", label: "Trade", group: TOOLS, tone: "trade", glyph: "trade" },
  { id: "swap", label: "Swap", group: TOOLS, tone: "swap", glyph: "swap" },
  { id: "bridge", label: "Bridge", group: TOOLS, tone: "bridge", glyph: "bridge" },
  { id: "launch", label: "Launch", group: TOOLS, tone: "launch", glyph: "launch" },
  { id: "fees", label: "Fees", group: TRUST, tone: "trust", glyph: "tag" },
  { id: "built-on", label: "Built on", group: TRUST, tone: "trust", glyph: "stack" },
  { id: "security", label: "Security", group: TRUST, tone: "trust", glyph: "shield" },
  { id: "limits", label: "Known limits", group: TRUST, tone: "trust", glyph: "alert" },
  { id: "audit", label: "Self-audit", group: TRUST, tone: "trust", glyph: "check" },
  { id: "contracts", label: "Contracts", group: TRUST, tone: "trust", glyph: "doc" },
];

/** Four ways in for a first read, each with its object. */
const STARTS = [
  {
    href: "#vault",
    tone: "vault",
    icon: <ObjVault size={56} />,
    title: "Protect your HYPE",
    line: "The vault, its two lanes and the one-time keys.",
  },
  {
    href: "#fuel-tank",
    tone: "fuel",
    icon: <ObjFuel size={56} />,
    title: "Let a bot spend safely",
    line: "The Fuel Tank: a capped daily allowance.",
  },
  {
    href: "#trade",
    tone: "swap",
    icon: <ObjSwap size={56} />,
    title: "Use DeFi",
    line: "Trade, Swap, Bridge and Launch without opening the vault.",
  },
  {
    href: "#security",
    tone: "scan",
    icon: <ObjScan size={56} />,
    title: "Check our work",
    line: "Security, known limits, the self-audit and the contracts.",
  },
];

/** The numbers people look for first, each taken from a chapter below. */
const GLANCE = [
  ["256", "one-time keys in every vault"],
  ["108 / 100%", "contract tests passed / coverage"],
  ["0%", "QORVA fee on Trade, Swap, Bridge, Launch"],
  ["No owner", "no admin, no upgrade path in a vault"],
];

function Section({ id, children }: { id: string; children: ReactNode }) {
  const s = SECTIONS.find((x) => x.id === id)!;
  return (
    <section className="docs-sec" id={id} data-tone={s.tone} aria-labelledby={`${id}-h`}>
      <header className="docs-sec-head">
        <DocGlyph glyph={s.glyph!} tone={s.tone!} size={48} />
        <span>
          <small>{s.group}</small>
          <h2 id={`${id}-h`}>{s.label}</h2>
        </span>
      </header>
      {children}
    </section>
  );
}

function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="docs-table">
      <table>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const EXPLORER = "https://elysium.kinetiq.xyz/explorer/address/";
const Addr = ({ a }: { a: string }) => (
  <a className="docs-addr" href={`${EXPLORER}${a}`} target="_blank" rel="noreferrer">
    <code>{a}</code> ↗
  </a>
);

/**
 * The docs across the whole screen: a banner with a search and four ways in, the numbers people look
 * for first, then three columns: the grouped contents, the chapters as cards, and what to check next.
 */
export default function DocsPage() {
  return (
    <>
      <SiteHeader wide />
      <main className="docs">
        <div className="docs-wrap">
          <section className="docs-hero" aria-labelledby="docs-title">
            <BannerField className="docs-hero-field" />
            <div className="docs-hero-copy">
              <p className="pill">Docs</p>
              <h1 id="docs-title" className="display docs-title">
                How QORVA works
              </h1>
              <p className="lede">
                A vault contract and a signing tool for HYPE on Elysium, and the tools around it: what each does, what
                it does not do, and how it was checked.
              </p>
              <p className="fine docs-status">
                <span className="status-dot" aria-hidden="true" />
                Built and self-audited. Live on Elysium mainnet.
              </p>
              <DocsSearch />
            </div>
            <nav className="docs-starts" aria-label="Start here">
              {STARTS.map((st) => (
                <a key={st.href} href={st.href} className="docs-start" data-tone={st.tone}>
                  {st.icon}
                  <b>{st.title}</b>
                  <span>{st.line}</span>
                </a>
              ))}
            </nav>
          </section>

          <ul className="docs-glance">
            {GLANCE.map(([n, line]) => (
              <li key={n}>
                <b>{n}</b>
                <span>{line}</span>
              </li>
            ))}
          </ul>

          <div className="docs-layout">
            <aside className="docs-side">
              <DocsToc items={SECTIONS} />
            </aside>

            <article className="docs-body">
              <Section id="overview">
                <p>
                  QORVA is a personal vault on Elysium. Your hot wallet or trading bot spends from a capped{" "}
                  <b>Fuel Tank</b>. Everything else in the vault moves only with <b>one-time keys</b> built from hashes,
                  not from the elliptic-curve keys a quantum computer is expected to break.
                </p>
                <p>
                  Every time a wallet signs a transaction, its public key goes on-chain for good. A large enough quantum
                  computer could rebuild the private key from it. No such machine exists yet, but published keys stay
                  published.
                </p>
                <p className="docs-note">
                  QORVA is not a custodian, a bank or insurance, and it runs no bridge or exchange of its own: Trade,
                  Swap, Bridge and Launch work through the services listed under <a href="#built-on">Built on</a>. QORVA
                  protects what sits inside the vault. Your hot wallet still uses a normal key, so QORVA never makes a
                  wallet fully quantum-safe.
                </p>
              </Section>

              <Section id="vault">
                <p>Each vault has two lanes.</p>
                <Table
                  head={["Lane", "Who signs", "What it can do"]}
                  rows={[
                    [
                      <b key="l">Fast lane</b>,
                      "Your hot wallet: a normal wallet or a bot",
                      "Withdraw HYPE within the Fuel Tank limits. Freeze the vault.",
                    ],
                    [
                      <b key="l">Master lane</b>,
                      "Your one-time keys: backup file plus passphrase",
                      "Everything else: withdraw any HYPE or token, change the limits, change the hot wallet or backup address, unfreeze, rotate keys, panic sweep.",
                    ],
                  ]}
                />
                <p>
                  Each vault is its own contract with <b>no owner, no admin and no upgrade path</b>. A master signature
                  can be sent from any wallet, and it only works for one vault on one chain.
                </p>
              </Section>

              <Section id="fuel-tank">
                <p>
                  The Fuel Tank lets your hot wallet spend without touching your one-time keys, inside two limits you
                  choose.
                </p>
                <ul>
                  <li>
                    <b>A cap per transaction</b> and <b>a cap per day</b>.
                  </li>
                  <li>
                    A day is a fixed 24-hour period that starts with the first withdrawal after the last one ended.
                    Across the edge of two periods, the hot wallet can spend up to two daily caps within 24 hours.
                  </li>
                  <li>Only HYPE moves through the Fuel Tank. Tokens leave only through the master lane.</li>
                  <li>The hot wallet can freeze the vault at any time. Unfreezing needs a one-time key.</li>
                  <li>Setting no hot wallet turns the fast lane off.</li>
                </ul>
              </Section>

              <Section id="keys">
                <p>
                  The master lane signs with <b>WOTS+</b>, a hash-based one-time signature. Each key may sign exactly
                  once. Your vault has 256 of them, joined in a Merkle tree; the vault stores only the root of that
                  tree.
                </p>
                <Table
                  head={["Keys", "Used for"]}
                  rows={[
                    ["#000 to #239", "Regular actions (240 keys)"],
                    ["#240 to #252", "Panic sweep (13 keys)"],
                    ["#253 to #255", "Kept for rotation (3 keys)"],
                  ]}
                />
                <p>
                  A key is burned as soon as a valid signature reaches the vault, even if the action then fails. A
                  copied signature is worthless.
                </p>
                <p>
                  Signing with the same key twice would weaken it. The signing tool writes every key to a journal before
                  it signs and never reuses one. Sign from one device, and keep your newest backup file.
                </p>
              </Section>

              <Section id="backup">
                <p>
                  Your master key is a random secret made on your device when you create the vault. It is saved in a{" "}
                  <code>.qorva</code> file, encrypted with your passphrase (AES-GCM, with a key from PBKDF2-SHA256 at
                  600,000 rounds). The file also carries the key journal.
                </p>
                <ul>
                  <li>
                    Before a vault is created, the file is loaded back and unlocked once, so a broken file is caught
                    early.
                  </li>
                  <li>After each master action, save the new file. It holds the updated journal.</li>
                  <li>
                    Lose <b>both</b> the file and the passphrase, and nobody, including the QORVA team, can move the
                    master vault. The Fuel Tank keeps working within its caps while the hot wallet exists.
                  </li>
                </ul>
              </Section>

              <Section id="actions">
                <p>Every master action costs one key.</p>
                <ul className="docs-cols">
                  <li>Withdraw HYPE</li>
                  <li>Withdraw a token</li>
                  <li>Change the Fuel Tank limits</li>
                  <li>Change the hot wallet</li>
                  <li>Change the backup address</li>
                  <li>Unfreeze</li>
                  <li>Rotate keys</li>
                  <li>Panic sweep</li>
                </ul>
                <p>
                  Each signed message names the chain, the vault, the key set, the key number, the action, its details
                  and a deadline. A signature for one vault never works on another. Past its deadline, the action does
                  not run.
                </p>
              </Section>

              <Section id="panic">
                <h3>Panic sweep</h3>
                <p>
                  One signature freezes the vault and moves its HYPE and the tokens you pick to your backup address. Use
                  a second QORVA vault as the backup if you can: a normal wallet takes the funds out of post-quantum
                  protection. The vault refuses a backup address equal to the hot wallet.
                </p>
                <h3>Rotation</h3>
                <p>
                  Before the keys run out, or if your file may have leaked, rotate. QORVA makes a new secret and a new
                  set of 256 keys, you sign once with the old set and once with the new one, and the old file stops
                  working.
                </p>
              </Section>

              <Section id="scanner">
                <p>
                  The scanner reads one address on Elysium and reports only what it can prove. It needs no wallet and
                  signs nothing. <Link href="/vault">Open the scanner</Link>.
                </p>
                <Table
                  head={["It reads", "What that tells you"]}
                  rows={[
                    ["Transactions sent", "One or more means the public key is already on-chain."],
                    ["HYPE balance", "What sits behind that key."],
                    ["Approvals", "Token and operator approvals that are still open. Unlimited ones weigh most."],
                  ]}
                />
                <Table
                  head={["Exposure score", "Points"]}
                  rows={[
                    ["Public key exposed", "40"],
                    ["Exposed key that still holds funds", "20"],
                    ["Each unlimited approval or operator", "10, up to 40"],
                  ]}
                />
                <p>
                  The score runs from 0 to 100; higher means more proven risk.{" "}
                  <b>Not seen on Elysium is not proof of safety</b>: other chains and signed messages can expose a key
                  too. Anything the scanner cannot prove is shown as Unknown. Today it reads Elysium only.
                </p>
              </Section>

              <Section id="trade">
                <p>
                  Trade lists Montra&apos;s markets that trade against HYPE and buys or sells them through Montra&apos;s
                  own router, with an exact quote from the router itself.
                </p>
                <ul>
                  <li>
                    <b>Pay from the Fuel Tank</b> (protected): the vault sends today&apos;s allowance to your hot
                    wallet, which then buys. Or <b>pay from this wallet</b>, marked as not protected.
                  </li>
                  <li>
                    Before you buy, QORVA quotes a buy and an immediate sale back in one go, so you see whether the
                    token sells back and what a round trip costs. The pool&apos;s fee, and any anti-snipe fee, is shown.
                  </li>
                  <li>
                    A sale asks for an allowance of exactly that sale, never an unlimited one. Open allowances can be
                    revoked.
                  </li>
                  <li>After a trade, one button sends the result back into your vault.</li>
                </ul>
              </Section>

              <Section id="swap">
                <p>
                  Swap trades any asset on Elysium for another, through at most two pools in one transaction
                  (Uniswap&apos;s Universal Router). Every quote is read from the chain.
                </p>
                <ul>
                  <li>
                    A swap is stopped when it would move the price 15% or more, or pay 15% or more under
                    Hyperliquid&apos;s price.
                  </li>
                  <li>Pools with an unknown hook, or a fee above 3%, are never used.</li>
                  <li>
                    Tokens are spent through Permit2 with an allowance of exactly the amount, signed for this swap only.
                  </li>
                  <li>Every swap is simulated before your wallet is asked to sign.</li>
                </ul>
              </Section>

              <Section id="bridge">
                <Table
                  head={["Way", "Through", "Time and cost"]}
                  rows={[
                    [
                      "Into Elysium from HyperEVM",
                      "Elysium's own bridge",
                      "Seconds; gas only. Can land straight in your vault.",
                    ],
                    ["Into Elysium from another chain", "Relay", "Seconds to minutes; Relay's fee shown first"],
                    ["Out to HyperEVM, standard", "Elysium's own bridge", "About a day, then a claim on HyperEVM"],
                    ["Out to HyperEVM, fast", "Relay", "Seconds; about 0.5%"],
                  ]}
                />
                <p>
                  Relay routes are asked for by your browser and checked step by step (chain, amount, recipient) before
                  you sign; a route costing more than 3% is refused. Deposits through the official bridge from a smart
                  wallet are blocked, because they would land at an address you cannot use.
                </p>
              </Section>

              <Section id="launch">
                <p>
                  Launch makes a new token on Montra in one transaction from your wallet: the token, its own Uniswap v4
                  pool, the whole supply locked in it for good, and your first buy before anyone else can trade.
                </p>
                <ul>
                  <li>
                    You pick the trading fee (1% to 10%), an anti-snipe window and where your share of the fee goes:
                    your wallet or the token&apos;s holders.
                  </li>
                  <li>
                    The first buy can come from this wallet or from your Fuel Tank. Its result is estimated from the
                    pool itself and protected by a minimum.
                  </li>
                  <li>
                    The token&apos;s address is shown before you sign. Tickers of assets Elysium already lists are
                    refused.
                  </li>
                  <li>Your creator fees can be claimed to your wallet or straight into your vault.</li>
                </ul>
              </Section>

              <Section id="fees">
                <Table
                  head={["Where", "You pay", "QORVA takes"]}
                  rows={[
                    [
                      "Vault",
                      "A one-time creation fee, shown before you sign; it can never exceed the factory's fixed maximum",
                      "That fee",
                    ],
                    ["Trade", "The pool's fee (1% to 10% on Montra tokens) and gas", "Nothing"],
                    ["Swap", "Each pool's fee and gas", "Nothing"],
                    ["Bridge", "Gas, or Relay's fee on Relay routes", "Nothing"],
                    ["Launch", "Montra's launch fee (none today) and gas", "Nothing from you or your token's fees"],
                  ]}
                />
                <p>
                  Launches sent from QORVA carry QORVA&apos;s code for Montra&apos;s builder programme. Montra may pay
                  QORVA a share of its own protocol fee on those tokens; it comes from Montra, never from you or the
                  creator.
                </p>
              </Section>

              <Section id="built-on">
                <p>QORVA works through these services. It is not affiliated with any of them.</p>
                <Table
                  head={["Service", "What QORVA uses it for"]}
                  rows={BUILT_ON.map((b) => [<b key="n">{b.name}</b>, b.role])}
                />
              </Section>

              <Section id="security">
                <ul>
                  <li>
                    Hash-based signatures rely only on keccak256. Grover&apos;s algorithm on a quantum computer brings
                    its 256-bit preimage resistance down to about 128 bits.
                  </li>
                  <li>
                    WOTS+ with w = 16 and 67 hash chains, under a Merkle tree of depth 8. Every hash is tagged with a
                    seed unique to the vault and the key set, plus its position.
                  </li>
                  <li>
                    The factory owner can only change the treasury address and the creation fee, never above a permanent
                    maximum. Nothing in the factory can touch a vault.
                  </li>
                </ul>
                <p>
                  Found a security problem?{" "}
                  {SECURITY_CONTACT ? (
                    <a href={SECURITY_CONTACT}>Tell us privately</a>
                  ) : (
                    "A private address for security reports will be published here before mainnet."
                  )}{" "}
                  Please do not post it in public first.
                </p>
              </Section>

              <Section id="limits">
                <Table
                  head={["If", "Then"]}
                  rows={[
                    [
                      "You lose the file and the passphrase",
                      "Nobody can move the master vault. The Fuel Tank still works within its caps.",
                    ],
                    [
                      "Your hot wallet or bot is stolen",
                      "The thief can take at most the Fuel Tank limits. Freeze the vault, then change the hot wallet with your master key.",
                    ],
                    [
                      "You sign from two devices with an old file",
                      "A key could sign twice and weaken. Use one device and the newest file.",
                    ],
                    [
                      "Your backup address is a normal wallet",
                      "A panic sweep moves funds out of post-quantum protection.",
                    ],
                    ["Elysium itself", "Its sequencer, bridge and validators still use normal keys, outside QORVA."],
                    [
                      "A token has an admin key",
                      "That admin can change the token even while your vault is safe. WHYPE is an upgradeable proxy.",
                    ],
                    [
                      "A copycat website appears",
                      "Check the domain and the factory address on this page before you sign.",
                    ],
                  ]}
                />
              </Section>

              <Section id="audit">
                <p>
                  This is our own audit, not a third-party one. No outside audit and no formal verification have been
                  done yet.
                </p>
                <Table
                  head={["Check", "Result"]}
                  rows={[
                    ["Foundry tests: unit, fuzz, invariant, cross-language, fork", "108 passed, 0 failed"],
                    ["Deep invariant run", "250,000 calls, no broken rule"],
                    ["Coverage of the three contracts", "100% of lines, statements, branches and functions"],
                    ["SDK and Solidity cross-language test", "5 of 5 passed"],
                    ["Fork tests on Elysium mainnet, real WHYPE", "2 of 2 passed"],
                    ["SDK tests", "33 of 33 passed"],
                    ["Slither 0.11.6", "No High. One Medium, judged a false positive"],
                    ["Aderyn 0.6.8", "Two High, both judged false positives"],
                  ]}
                />
              </Section>

              <Section id="contracts">
                <Table
                  head={["Contract", "Role", "Address"]}
                  rows={[
                    [
                      "QorvaVault",
                      "Your personal vault, a minimal clone with no owner (this is the code every vault copies)",
                      <Addr key="a" a="0x4CBaf1AF19513fE746883E8bA356Cc02D91E5D44" />,
                    ],
                    [
                      "QorvaFactory",
                      "Creates vaults at an address known in advance",
                      <Addr key="a" a="0xdcb4d8B4F41bb132C4e3951F86427353667f6d2f" />,
                    ],
                    ["WotsVerifier", "Checks a one-time signature against the vault tree", "Library inside the vault"],
                  ]}
                />
                <p>Both are verified on the Elysium explorer. Check the factory address before you sign anything.</p>
              </Section>
            </article>

            <aside className="docs-rail">
              <section className="docs-card" aria-labelledby="rail-glance">
                <h2 id="rail-glance">At a glance</h2>
                <dl className="docs-facts">
                  <div>
                    <dt>Status</dt>
                    <dd data-state="wait">Mainnet pending</dd>
                  </div>
                  <div>
                    <dt>Audit</dt>
                    <dd>Self-audit, no outside firm yet</dd>
                  </div>
                  <div>
                    <dt>Chain</dt>
                    <dd>Elysium (99901)</dd>
                  </div>
                  <div>
                    <dt>Keys</dt>
                    <dd>WOTS+, keccak256</dd>
                  </div>
                  <div>
                    <dt>Custody</dt>
                    <dd data-state="ok">None: you hold it</dd>
                  </div>
                </dl>
              </section>
              <section className="docs-card" aria-labelledby="rail-next">
                <h2 id="rail-next">Read next</h2>
                <ul className="docs-links">
                  <li>
                    <a href="#contracts">
                      Contract addresses <span aria-hidden="true">→</span>
                    </a>
                  </li>
                  <li>
                    <a href="#fees">
                      Fees <span aria-hidden="true">→</span>
                    </a>
                  </li>
                  <li>
                    <Link href="/risk">
                      Risks <span aria-hidden="true">→</span>
                    </Link>
                  </li>
                  <li>
                    <Link href="/terms">
                      Terms <span aria-hidden="true">→</span>
                    </Link>
                  </li>
                </ul>
              </section>
              <section className="docs-card docs-card-dark" aria-labelledby="rail-try">
                <h2 id="rail-try">Try it</h2>
                <p>Scan any Elysium address for free. No wallet, nothing to sign.</p>
                <Link href={APP_HOME} className="btn btn-bright btn-sm">
                  Check a wallet
                </Link>
              </section>
            </aside>
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
