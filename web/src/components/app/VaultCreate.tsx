"use client";

// Making a vault, in five steps (docs/design/vault-flows-mock.html, approved 2026-12-12): set it up, make
// the 256 keys on this device, save the backup file, open that saved file once to prove it works, then
// one createVault transaction. A dark summary on the right fills in as the steps are done.

import { elysium } from "@qorva/config";
import { IndexedDbJournal, MemoryJournal, type JournalStore, type QorvaKeyring } from "@qorva/pqc-sdk";
import { useEffect, useMemo, useRef, useState } from "react";
import { bytesToHex, getAddress, isAddress, parseUnits, zeroAddress, type Address, type Hash } from "viem";
import { ObjFuel, ObjVault } from "@/components/site/objects";
import { amountText } from "@/components/trade/TradePanel";
import { ensureElysium, explain, hypeBalance, settle } from "@/lib/trade";
import { rememberVault } from "@/lib/vaultFind";
import {
  lockFile,
  makeKeys,
  openFile,
  planVault,
  sendCreateVault,
  setupProblem,
  signActivation,
  activationPayload,
  type Activation,
  type SavedFile,
  type VaultPlan,
  type VaultSetup,
} from "@/lib/vaultKeys";
import { shortAddress } from "@/lib/wallet";
import { downloadText, FileCard, FilePicker, KeyForge, nextPaint, Note, PassphraseFields } from "./vaultParts";

const EXPLORER = elysium.blockExplorers.default.url;
const GAS_RESERVE = parseUnits("0.01", 18);

const PRESETS = [
  { label: "Small", tx: "0.5", day: "2" },
  { label: "Medium", tx: "2", day: "10" },
  { label: "Large", tx: "10", day: "50" },
] as const;

const STEPS = [
  ["Set it up", "Hot wallet, backup, limits"],
  ["Make your keys", "256, on this device"],
  ["Save backup file", "Locked with a passphrase"],
  ["Check the file", "Open it once, together"],
  ["Create", "One transaction"],
] as const;

/** Development preview only: a made-up vault, so the steps can be looked at before mainnet. */
export const PREVIEW_VAULT: Address = "0x7c1e9d40A2B3f6E1C8d5A7B90E4F2C31d6b0b04a";
const PREVIEW_ACCOUNT: Address = "0x9A3C8f1B2D47e05a6c9b3e81F0A2D74C5B1e41F2";

const hype = (v: string) => {
  try {
    const t = v.trim();
    return t && /^\d*\.?\d*$/.test(t) ? parseUnits(t, 18) : null;
  } catch {
    return null;
  }
};

export function VaultCreate({
  account,
  factory,
  preview,
  onCancel,
  onCreated,
}: {
  account: Address | null;
  factory: Address | null;
  preview: boolean;
  onCancel: () => void;
  onCreated: (vault: Address) => void;
}) {
  const me = account ?? (preview ? PREVIEW_ACCOUNT : null);
  const journal = useMemo<JournalStore>(() => (preview ? new MemoryJournal() : new IndexedDbJournal()), [preview]);

  const [plan, setPlan] = useState<VaultPlan | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const [step, setStep] = useState(1);
  const [balance, setBalance] = useState<bigint | null>(null);

  // step 1
  const [hotMode, setHotMode] = useState<"this" | "other" | "none">("this");
  const [hotOther, setHotOther] = useState("");
  const [backup, setBackup] = useState("");
  const [preset, setPreset] = useState<number | null>(1);
  const [capTx, setCapTx] = useState("2");
  const [capDay, setCapDay] = useState("10");
  const [deposit, setDeposit] = useState("");
  const [setupNote, setSetupNote] = useState<string | null>(null);

  // step 2
  const [keyring, setKeyring] = useState<QorvaKeyring | null>(null);
  const [keysMs, setKeysMs] = useState<number | null>(null);
  const [made, setMade] = useState(0);

  // step 3
  const [passphrase, setPassphrase] = useState<string | null>(null);
  const [activation, setActivation] = useState<Activation | null>(null);
  const [saved, setSaved] = useState<SavedFile | null>(null);
  const [locking, setLocking] = useState(false);
  const [savedTwice, setSavedTwice] = useState(false);
  const [fileNote, setFileNote] = useState<string | null>(null);

  // step 4
  const [picked, setPicked] = useState<{ name: string; text: string } | null>(null);
  const [checkPass, setCheckPass] = useState("");
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);
  const [checkNote, setCheckNote] = useState<string | null>(null);
  const [opening, setOpening] = useState(0);

  // step 5
  const [sending, setSending] = useState(false);
  const [sendNote, setSendNote] = useState<string | null>(null);
  const [tx, setTx] = useState<Hash | null>(null);

  const top = useRef<HTMLDivElement>(null);

  // the vault's address is fixed first: the keys are made for it
  useEffect(() => {
    if (!me) return;
    if (preview || !factory) {
      setPlan({
        factory: zeroAddress,
        implementation: zeroAddress,
        creator: me,
        userSalt: bytesToHex(crypto.getRandomValues(new Uint8Array(32))),
        vault: PREVIEW_VAULT,
        fee: parseUnits("0.15", 18),
      });
      setBalance(parseUnits("31.82", 18));
      return;
    }
    let live = true;
    planVault(factory, me)
      .then((p) => live && setPlan(p))
      .catch((e) => live && setPlanError(explain(e)));
    hypeBalance(me)
      .then((b) => live && setBalance(b))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [me, factory, preview]);

  const hot: string = hotMode === "this" ? (me ?? "") : hotMode === "none" ? zeroAddress : hotOther.trim();
  const cold = hotMode === "none";
  const setup: VaultSetup | null = (() => {
    const tx = cold ? 0n : hype(capTx);
    const day = cold ? 0n : hype(capDay);
    const dep = deposit.trim() ? hype(deposit) : 0n;
    if (tx == null || day == null || dep == null || !isAddress(hot) || !isAddress(backup.trim())) return null;
    return { hot: getAddress(hot), backup: getAddress(backup.trim()), capPerTx: tx, capPerDay: day, deposit: dep };
  })();
  const fee = plan?.fee ?? null;
  const total = setup && fee != null ? fee + setup.deposit : null;
  const maxDeposit = balance != null && fee != null ? balance - fee - GAS_RESERVE : null;

  // a file made for another setup no longer matches: steps 3 and 4 start again
  const fileFits = !!activation && !!setup && activation.payloadHash === activationPayload(setup);

  function go(n: number) {
    setStep(n);
    requestAnimationFrame(() => top.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
  }

  function continueSetup() {
    if (!plan) return;
    if (!setup) {
      setSetupNote(
        !isAddress(backup.trim())
          ? "Enter a backup address."
          : !isAddress(hot)
            ? "Enter the hot wallet's address."
            : "Check the Fuel Tank limits and the deposit.",
      );
      return;
    }
    const problem = setupProblem(setup, plan.vault);
    if (problem) return setSetupNote(problem);
    if (maxDeposit != null && setup.deposit > (maxDeposit > 0n ? maxDeposit : 0n))
      return setSetupNote("This wallet does not hold enough HYPE for that deposit plus the fee and gas.");
    setSetupNote(null);
    if (activation && !fileFits) {
      setActivation(null);
      setSaved(null);
      setSavedTwice(false);
      setChecked(false);
      setPicked(null);
    }
    go(keyring ? (saved && fileFits ? (checked ? 5 : 4) : 3) : 2);
  }

  // step 2 makes the keys as soon as it opens
  useEffect(() => {
    if (step !== 2 || keyring || !plan) return;
    let live = true;
    (async () => {
      await nextPaint();
      const t0 = performance.now();
      const k = await makeKeys(plan.vault, 0n, (n) => live && setMade(n));
      if (!live) return;
      setKeysMs(performance.now() - t0);
      setKeyring(k);
    })();
    return () => {
      live = false;
    };
  }, [step, keyring, plan]);

  async function saveFile() {
    if (!keyring || !setup || !passphrase) return;
    setLocking(true);
    setFileNote(null);
    try {
      await nextPaint();
      const act = fileFits && activation ? activation : await signActivation(keyring, journal, setup);
      setActivation(act);
      const f = await lockFile(keyring, passphrase, [act.entry]);
      setSaved(f);
      downloadText(f.name, f.text);
    } catch (e) {
      setFileNote(e instanceof Error ? e.message : "The file could not be made.");
    } finally {
      setLocking(false);
    }
  }

  async function checkFile() {
    if (!picked || !keyring || !plan) return;
    setChecking(true);
    setCheckNote(null);
    try {
      await nextPaint();
      setOpening(0);
      await openFile(picked.text, checkPass, { vault: plan.vault, epoch: 0, root: keyring.root }, setOpening);
      setChecked(true);
    } catch (e) {
      setChecked(false);
      setCheckNote(e instanceof Error ? e.message : "The file could not be opened.");
    } finally {
      setChecking(false);
    }
  }

  async function create() {
    if (!plan || !keyring || !setup || !activation || !account) return;
    setSending(true);
    setSendNote(null);
    try {
      await ensureElysium();
      const hash = await sendCreateVault({ account, plan, keyring, setup, activation });
      setTx(hash);
      await settle(hash);
      rememberVault(plan.vault);
      go(6);
    } catch (e) {
      setSendNote(explain(e));
    } finally {
      setSending(false);
    }
  }

  const stepState = (n: number) => (n < step ? "done" : n === step ? "now" : undefined);
  const canJump = (n: number) => step < 6 && n < step && !sending && (n !== 2 || !!keyring) && (n !== 3 || !!keyring);

  if (!me)
    return (
      <div className="vf-solo">
        <Note>Connect a wallet first. The vault is created from it.</Note>
        <button type="button" className="btn btn-light" onClick={onCancel}>
          Back
        </button>
      </div>
    );

  return (
    <div className="vf" ref={top}>
      <ol className="vf-card vf-rail" aria-label="Making your vault">
        <li className="vf-rail-head">
          New vault
          {step < 6 ? (
            <button type="button" className="vf-link" onClick={onCancel}>
              Cancel
            </button>
          ) : null}
        </li>
        {STEPS.map(([title, line], i) => (
          <li key={title} data-s={stepState(i + 1)}>
            <button type="button" className="vf-step" disabled={!canJump(i + 1)} onClick={() => go(i + 1)}>
              <span className="vf-n">{i + 1 < step ? "✓" : i + 1}</span>
              <span>
                <b>{title}</b>
                <small>{line}</small>
              </span>
            </button>
          </li>
        ))}
        <li className="vf-rail-foot">
          Stay on this page until the vault is made. Leaving before step 5 costs nothing; start again any time.
        </li>
      </ol>

      {step === 1 ? (
        <section className="vf-card vf-panel" aria-labelledby="vf-h">
          <p className="vf-kicker">Step 1 of 5</p>
          <h2 id="vf-h">Set up your vault</h2>
          <p className="vf-lede">Three choices. Each one can be changed later with one key.</p>
          <div className="vf-body">
            <div className="vf-field">
              <span className="vf-label">
                Hot wallet <small>Spends from the Fuel Tank only</small>
              </span>
              <div className="vf-choices" role="radiogroup" aria-label="Hot wallet">
                {(
                  [
                    ["this", "This wallet", shortAddress(me)],
                    ["other", "Another address", "Your bot's wallet, for example"],
                    ["none", "None", "Cold mode: every move needs a key"],
                  ] as const
                ).map(([mode, title, line]) => (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={hotMode === mode}
                    className="vf-choice"
                    onClick={() => setHotMode(mode)}
                  >
                    <b>{title}</b>
                    <small className={mode === "this" ? "vf-mono" : undefined}>{line}</small>
                  </button>
                ))}
              </div>
              {hotMode === "other" ? (
                <span className="vf-input">
                  <input
                    aria-label="Hot wallet address"
                    placeholder="0x…"
                    spellCheck={false}
                    value={hotOther}
                    onChange={(e) => setHotOther(e.target.value)}
                  />
                </span>
              ) : null}
            </div>

            <div className="vf-field">
              <label htmlFor="vf-backup">
                Backup address <small>Where a panic sweep sends everything</small>
              </label>
              <span
                className="vf-input"
                data-ok={isAddress(backup.trim()) && backup.trim().toLowerCase() !== hot.toLowerCase() ? "" : undefined}
              >
                <input
                  id="vf-backup"
                  placeholder="0x…"
                  spellCheck={false}
                  value={backup}
                  onChange={(e) => setBackup(e.target.value)}
                />
                {isAddress(backup.trim()) && backup.trim().toLowerCase() !== hot.toLowerCase() ? (
                  <span className="vf-ok">Not the hot wallet</span>
                ) : null}
              </span>
              <p className="vf-help">
                A wallet you keep apart, like a hardware wallet or another vault. It cannot touch the vault; it only
                receives a panic sweep.
              </p>
            </div>

            <div className="vf-group" data-off={cold ? "" : undefined}>
              <div className="vf-group-head">
                <ObjFuel size={44} />
                <span>
                  <b>Fuel Tank</b>
                  <small>{cold ? "Off: there is no hot wallet" : "What the hot wallet may take, without a key"}</small>
                </span>
              </div>
              {cold ? null : (
                <>
                  <div className="vf-presets" role="group" aria-label="Fuel Tank size">
                    {PRESETS.map((p, i) => (
                      <button
                        key={p.label}
                        type="button"
                        aria-pressed={preset === i}
                        onClick={() => {
                          setPreset(i);
                          setCapTx(p.tx);
                          setCapDay(p.day);
                        }}
                      >
                        {p.label} · {p.tx} / {p.day}
                      </button>
                    ))}
                    <button type="button" aria-pressed={preset == null} onClick={() => setPreset(null)}>
                      Custom
                    </button>
                  </div>
                  <div className="vf-two">
                    <div className="vf-field">
                      <label htmlFor="vf-ptx">Per payment</label>
                      <span className="vf-input">
                        <input
                          id="vf-ptx"
                          className="vf-big"
                          inputMode="decimal"
                          value={capTx}
                          onChange={(e) => {
                            setPreset(null);
                            setCapTx(e.target.value.replace(",", "."));
                          }}
                        />
                        <span className="vf-unit">HYPE</span>
                      </span>
                    </div>
                    <div className="vf-field">
                      <label htmlFor="vf-pday">Per day</label>
                      <span className="vf-input">
                        <input
                          id="vf-pday"
                          className="vf-big"
                          inputMode="decimal"
                          value={capDay}
                          onChange={(e) => {
                            setPreset(null);
                            setCapDay(e.target.value.replace(",", "."));
                          }}
                        />
                        <span className="vf-unit">HYPE</span>
                      </span>
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="vf-field">
              <label htmlFor="vf-dep">
                First deposit{" "}
                <small>Optional{balance != null ? ` · wallet holds ${amountText(balance, 18, 2)} HYPE` : ""}</small>
              </label>
              <span className="vf-input">
                <input
                  id="vf-dep"
                  className="vf-big"
                  inputMode="decimal"
                  placeholder="0"
                  value={deposit}
                  onChange={(e) => setDeposit(e.target.value.replace(",", "."))}
                />
                <span className="vf-unit">HYPE</span>
                <button
                  type="button"
                  className="vf-mini"
                  disabled={maxDeposit == null || maxDeposit <= 0n}
                  onClick={() =>
                    maxDeposit != null &&
                    maxDeposit > 0n &&
                    setDeposit(amountText(maxDeposit, 18, 4).replaceAll(",", ""))
                  }
                >
                  Max
                </button>
              </span>
              <p className="vf-help">Goes into the vault in the same transaction. You can add more any time.</p>
            </div>
            {planError ? <Note tone="bad">{planError}</Note> : null}
            {setupNote ? <Note tone="warn">{setupNote}</Note> : null}
          </div>
          <footer className="vf-foot">
            <small>Nothing is sent yet.</small>
            <div className="vf-go">
              <button type="button" className="btn" disabled={!plan} onClick={continueSetup}>
                {plan ? "Continue" : "Reading the factory…"}
              </button>
            </div>
          </footer>
        </section>
      ) : null}

      {step === 2 ? (
        <section className="vf-card vf-panel" aria-labelledby="vf-h">
          <p className="vf-kicker">Step 2 of 5</p>
          <h2 id="vf-h">Make your keys</h2>
          <p className="vf-lede">
            256 one-time keys, made here in your browser for vault{" "}
            <span className="vf-mono">{plan ? shortAddress(plan.vault) : "…"}</span>. Nothing leaves this device.
          </p>
          <div className="vf-body">
            <div className="vf-forge">
              <KeyForge count={keyring ? 256 : made} />
              <div className="vf-forge-side">
                <p className="vf-forge-count">
                  {keyring ? 256 : made} <small>of 256 keys</small>
                </p>
                <div className="vf-bar" aria-hidden="true">
                  <i style={{ width: `${((keyring ? 256 : made) / 256) * 100}%` }} />
                </div>
                <dl className="vf-facts">
                  <div>
                    <dt>Regular keys</dt>
                    <dd>240 · one per action</dd>
                  </div>
                  <div>
                    <dt>Panic keys</dt>
                    <dd>13</dd>
                  </div>
                  <div>
                    <dt>For a fresh key set</dt>
                    <dd>3</dd>
                  </div>
                  <div>
                    <dt>Key fingerprint</dt>
                    <dd className="vf-mono">{keyring ? shortAddress(keyring.root) : "…"}</dd>
                  </div>
                </dl>
              </div>
            </div>
            <Note>
              Each key signs <b>once</b>, then it is spent for good. The vault counts them for you; when they run low it
              asks you to make a fresh set.
            </Note>
          </div>
          <footer className="vf-foot">
            <small aria-live="polite">
              {keyring && keysMs != null
                ? `Done in ${(keysMs / 1000).toFixed(1)} seconds.`
                : "Making keys… this can take up to a minute on a phone."}
            </small>
            <div className="vf-go">
              <button type="button" className="btn btn-light" onClick={() => go(1)}>
                Back
              </button>
              <button type="button" className="btn" disabled={!keyring} onClick={() => go(3)}>
                Continue
              </button>
            </div>
          </footer>
        </section>
      ) : null}

      {step === 3 ? (
        <section className="vf-card vf-panel" aria-labelledby="vf-h">
          <p className="vf-kicker">Step 3 of 5</p>
          <h2 id="vf-h">Save your backup file</h2>
          <p className="vf-lede">
            Your keys go into one file, locked with a passphrase you choose. This file is the only way to open the
            vault&apos;s master lane.
          </p>
          <div className="vf-body">
            {saved && fileFits ? (
              <p className="vf-help">
                Locked with your passphrase.{" "}
                <button
                  type="button"
                  className="vf-link"
                  onClick={() => {
                    setSaved(null);
                    setSavedTwice(false);
                    setChecked(false);
                    setPassphrase(null);
                  }}
                >
                  Use another passphrase
                </button>
              </p>
            ) : (
              <PassphraseFields onReady={setPassphrase} disabled={locking} />
            )}
            <FileCard
              name={saved?.name ?? (plan ? `qorva-${plan.vault.slice(0, 10).toLowerCase()}-epoch0.qorva` : "…")}
              line={
                saved && fileFits
                  ? "Locked · saved to this device's downloads"
                  : "Locked with your passphrase · key set 0"
              }
              action={
                <button
                  type="button"
                  className="btn btn-bright"
                  disabled={locking || (!saved && !passphrase)}
                  onClick={() => (saved && fileFits ? downloadText(saved.name, saved.text) : saveFile())}
                >
                  {locking ? "Locking…" : saved && fileFits ? "Download again" : "Download file"}
                </button>
              }
            />
            {fileNote ? <Note tone="bad">{fileNote}</Note> : null}
            <Note tone="warn">
              <b>Nobody can reset this.</b> Not QORVA, not anyone. Lose the file <b>and</b> the passphrase, and the
              master lane is gone. The Fuel Tank still works for your hot wallet.
            </Note>
            <label className="vf-check">
              <input
                type="checkbox"
                checked={savedTwice}
                disabled={!saved}
                onChange={(e) => setSavedTwice(e.target.checked)}
              />
              <span>
                I saved the file in two places, and wrote the passphrase down away from it.
                <small>A USB stick and a cloud folder, for example.</small>
              </span>
            </label>
          </div>
          <footer className="vf-foot">
            <small>{saved && fileFits ? "Downloaded." : "Not downloaded yet."}</small>
            <div className="vf-go">
              <button type="button" className="btn btn-light" onClick={() => go(2)}>
                Back
              </button>
              <button type="button" className="btn" disabled={!saved || !fileFits || !savedTwice} onClick={() => go(4)}>
                Continue
              </button>
            </div>
          </footer>
        </section>
      ) : null}

      {step === 4 ? (
        <section className="vf-card vf-panel" aria-labelledby="vf-h">
          <p className="vf-kicker">Step 4 of 5</p>
          <h2 id="vf-h">Check the file you kept</h2>
          <p className="vf-lede">
            Open the saved copy once, here, before any HYPE goes in. If it opens now, it will open later.
          </p>
          <div className="vf-body">
            <FilePicker
              file={picked}
              title="Drop the file you just saved"
              onFile={(f) => {
                setPicked(f);
                setChecked(false);
                setCheckNote(null);
              }}
            />
            <div className="vf-field">
              <label htmlFor="vf-cp">Passphrase</label>
              <span className="vf-input" data-ok={checked ? "" : undefined}>
                <input
                  id="vf-cp"
                  type="password"
                  autoComplete="current-password"
                  value={checkPass}
                  onChange={(e) => {
                    setCheckPass(e.target.value);
                    setChecked(false);
                  }}
                  onKeyDown={(e) => e.key === "Enter" && checkFile()}
                />
                {checked ? (
                  <span className="vf-ok">Opened</span>
                ) : (
                  <button
                    type="button"
                    className="vf-mini"
                    disabled={!picked || !checkPass || checking}
                    onClick={checkFile}
                  >
                    {checking ? `Opening… ${Math.round((opening / 256) * 100)}%` : "Open"}
                  </button>
                )}
              </span>
            </div>
            {checkNote ? <Note tone="bad">{checkNote}</Note> : null}
            {checked && keyring && plan ? (
              <ul className="vf-proof">
                <li>
                  <span>The file opens with your passphrase</span>
                  <em>OK</em>
                </li>
                <li>
                  <span>Its keys match the 256 just made</span>
                  <em>{shortAddress(keyring.root)}</em>
                </li>
                <li>
                  <span>It belongs to this vault, on Elysium</span>
                  <em>{shortAddress(plan.vault)}</em>
                </li>
              </ul>
            ) : null}
          </div>
          <footer className="vf-foot">
            <small>Opened on this device only.</small>
            <div className="vf-go">
              <button type="button" className="btn btn-light" onClick={() => go(3)}>
                Back
              </button>
              <button type="button" className="btn" disabled={!checked} onClick={() => go(5)}>
                Continue
              </button>
            </div>
          </footer>
        </section>
      ) : null}

      {step === 5 && plan && setup ? (
        <section className="vf-card vf-panel" aria-labelledby="vf-h">
          <p className="vf-kicker">Step 5 of 5</p>
          <h2 id="vf-h">Create your vault</h2>
          <p className="vf-lede">
            Read it once more. Key {activation ? `#${activation.entry.leafIndex}` : "#0"} signed this setup, so the
            vault starts with {activation ? 255 - activation.entry.leafIndex : 255} keys.
          </p>
          <div className="vf-body">
            <dl className="vf-review">
              <div>
                <dt>Vault address</dt>
                <dd className="vf-mono">
                  {plan.vault}
                  <small>Fixed before it exists, so your keys could be made for it</small>
                </dd>
                <span />
              </div>
              <div>
                <dt>Hot wallet</dt>
                <dd className="vf-mono">
                  {cold ? "None" : shortAddress(setup.hot)}
                  <small>{cold ? "Cold mode" : hotMode === "this" ? "This wallet" : "Another address"}</small>
                </dd>
                <button type="button" className="vf-link" onClick={() => go(1)}>
                  Edit
                </button>
              </div>
              <div>
                <dt>Backup address</dt>
                <dd className="vf-mono">{shortAddress(setup.backup)}</dd>
                <button type="button" className="vf-link" onClick={() => go(1)}>
                  Edit
                </button>
              </div>
              <div>
                <dt>Fuel Tank</dt>
                <dd>
                  {cold
                    ? "Off"
                    : `${amountText(setup.capPerTx, 18, 4)} HYPE per payment · ${amountText(setup.capPerDay, 18, 4)} HYPE per day`}
                </dd>
                <button type="button" className="vf-link" onClick={() => go(1)}>
                  Edit
                </button>
              </div>
              <div>
                <dt>First deposit</dt>
                <dd>{amountText(setup.deposit, 18, 4)} HYPE</dd>
                <button type="button" className="vf-link" onClick={() => go(1)}>
                  Edit
                </button>
              </div>
              <div>
                <dt>Creation fee</dt>
                <dd>
                  {amountText(plan.fee, 18, 4)} HYPE<small>Once. To the QORVA treasury</small>
                </dd>
                <span />
              </div>
              <div className="vf-total">
                <dt>You send</dt>
                <dd>{total != null ? amountText(total, 18, 4) : "–"} HYPE</dd>
                <span className="vf-gas">+ gas</span>
              </div>
            </dl>
            <Note>
              Your wallet asks you to confirm <b>one</b> transaction. The vault has no owner and no admin: after this,
              only your keys and your hot wallet can move anything.
            </Note>
            {sendNote ? <Note tone="bad">{sendNote}</Note> : null}
            {preview ? <Note tone="warn">Development preview: nothing is sent.</Note> : null}
          </div>
          <footer className="vf-foot">
            <small>
              {tx ? (
                <a href={`${EXPLORER}/tx/${tx}`} target="_blank" rel="noreferrer">
                  Transaction sent ↗
                </a>
              ) : (
                "The signed setup stays valid for a day."
              )}
            </small>
            <div className="vf-go">
              <button type="button" className="btn btn-light" disabled={sending} onClick={() => go(4)}>
                Back
              </button>
              <button
                type="button"
                className="btn btn-bright"
                disabled={sending || preview || !account || total == null}
                onClick={create}
              >
                {sending
                  ? "Check your wallet…"
                  : `Create vault · ${total != null ? amountText(total, 18, 4) : "–"} HYPE`}
              </button>
            </div>
          </footer>
        </section>
      ) : null}

      {step === 6 && plan && setup ? (
        <section className="vf-card vf-panel" aria-labelledby="vf-h">
          <div className="vf-done">
            <span className="vf-seal">
              <ObjVault size={96} />
            </span>
            <div>
              <p className="vf-kicker">Vault created</p>
              <h2 id="vf-h">Your vault is live.</h2>
              <p className="vf-lede">
                {setup.deposit > 0n ? `${amountText(setup.deposit, 18, 4)} HYPE is inside, ` : "It is ready, "}
                behind {activation ? 255 - activation.entry.leafIndex : 255} one-time keys.{" "}
                {tx ? (
                  <a className="vf-link" href={`${EXPLORER}/tx/${tx}`} target="_blank" rel="noreferrer">
                    See the transaction
                  </a>
                ) : null}
              </p>
            </div>
          </div>
          <div className="vf-body">
            <ul className="vf-next">
              <li>
                <b>Keep the file safe</b>
                <small>Two copies, passphrase apart. You need both for every master action.</small>
              </li>
              <li>
                <b>{cold ? "No hot wallet" : "Point your bot here"}</b>
                <small>
                  {cold
                    ? "Every move out of the vault uses one key."
                    : `It takes fuel up to ${amountText(setup.capPerTx, 18, 4)} HYPE a payment.`}
                </small>
              </li>
              <li>
                <b>Add more any time</b>
                <small>Send HYPE or listed tokens to the vault address from any wallet.</small>
              </li>
            </ul>
          </div>
          <footer className="vf-foot">
            <small className="vf-mono">{shortAddress(plan.vault)}</small>
            <div className="vf-go">
              <button type="button" className="btn" onClick={() => onCreated(plan.vault)}>
                Go to your vault
              </button>
            </div>
          </footer>
        </section>
      ) : null}

      <aside className="vf-card vf-sum" aria-label="Your vault so far">
        <div className="vf-sum-head">
          <h3>Your vault</h3>
          <small>{step === 6 ? "Live" : "Not created yet"}</small>
        </div>
        <span className="vf-sum-addr" data-live={step === 6 ? "" : undefined}>
          <i />
          {plan ? shortAddress(plan.vault) : "Reading…"}
        </span>
        <div className="vf-sum-keys">
          <KeyForge count={keyring ? 256 : made} active={step === 6 ? (activation?.entry.leafIndex ?? 0) : null} />
        </div>
        <p className="vf-sum-cap">
          {!keyring
            ? "Keys: not made yet"
            : step === 6
              ? `${activation ? 255 - activation.entry.leafIndex : 255} keys left · one signed the setup`
              : "256 keys made on this device"}
        </p>
        <dl>
          <div>
            <dt>Hot wallet</dt>
            <dd className="vf-mono">{cold ? "None" : isAddress(hot) ? shortAddress(hot) : "–"}</dd>
          </div>
          <div>
            <dt>Backup address</dt>
            <dd className="vf-mono">{isAddress(backup.trim()) ? shortAddress(backup.trim()) : "–"}</dd>
          </div>
          <div>
            <dt>Fuel Tank</dt>
            <dd>{cold ? "Off" : `${capTx || "0"} / payment · ${capDay || "0"} / day`}</dd>
          </div>
          <div>
            <dt>Backup file</dt>
            <dd data-wait={saved && fileFits ? undefined : ""}>{saved && fileFits ? "Saved" : "Step 3"}</dd>
          </div>
          <div>
            <dt>File checked</dt>
            <dd data-wait={checked ? undefined : ""}>{checked ? "Opens · keys match" : "Step 4"}</dd>
          </div>
          <div>
            <dt>First deposit</dt>
            <dd>{setup ? `${amountText(setup.deposit, 18, 4)} HYPE` : "–"}</dd>
          </div>
          <div>
            <dt>Creation fee</dt>
            <dd>{fee != null ? `${amountText(fee, 18, 4)} HYPE` : "–"}</dd>
          </div>
        </dl>
        <p className="vf-sum-total">
          <span>Total</span>
          <b>{total != null ? `${amountText(total, 18, 4)} HYPE` : "–"}</b>
        </p>
      </aside>
    </div>
  );
}
