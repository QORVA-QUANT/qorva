import Link from "next/link";

const QUESTIONS = [
  {
    q: "Is QORVA quantum-safe?",
    a: "It protects what sits in the vault: moving it needs a one-time hash-based key, not your wallet key. Your hot wallet still uses a normal key, so QORVA is never fully quantum-safe on its own.",
  },
  {
    q: "What if my bot's key is stolen?",
    a: "The thief can only spend what the Fuel Tank allows, per transaction and per day. Freeze the vault from the hot wallet, then swap in a new one with your master key.",
  },
  {
    q: "Does QORVA hold my funds?",
    a: "No. Each vault is your own contract, with no owner, no admin and no upgrade path. Nobody else can move it, including us.",
  },
  {
    q: "What if I lose my backup file?",
    a: "Your master key lives in an encrypted .qorva file plus a passphrase. Lose both and nobody can move the master vault. The Fuel Tank keeps working within its caps.",
  },
  {
    q: "What happens when the keys run out?",
    a: "Rotate before they do. One signed step moves the vault to a fresh set of 256 keys. Three keys are set aside just for that, and 13 for a panic sweep.",
  },
  {
    q: "Does the scanner need my wallet?",
    a: "No. Paste any address. It only reads Elysium, signs nothing, and says Unknown when it cannot prove something.",
  },
  {
    q: "Is it live? Has it been audited?",
    a: "Built and self-audited: 108 tests, 100% coverage and a 250,000-call invariant run. No outside audit yet. Mainnet deployment is pending.",
  },
];

/** Act 4: the questions people ask before they trust a vault. One open at a time. */
export function Faq() {
  return (
    <section className="faq" id="faq" aria-labelledby="faq-title">
      <div className="wrap faq-grid">
        <header className="faq-head" data-reveal>
          <p className="pill">FAQ</p>
          <h2 id="faq-title" className="display h2">
            Before you trust a vault.
          </h2>
          <p className="lede">The short answers. The long ones live in the docs.</p>
          <Link href="/docs" className="btn btn-light btn-sm">
            Read the docs
          </Link>
        </header>

        <div className="faq-list" data-reveal>
          {QUESTIONS.map((item, n) => (
            <details key={item.q} name="faq" className="faq-item" open={n === 0}>
              <summary>
                <span>{item.q}</span>
                <span className="faq-mark" aria-hidden="true" />
              </summary>
              <p>{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
