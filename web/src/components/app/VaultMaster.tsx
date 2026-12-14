"use client";

// A master action, as a sheet over the vault page (docs/design/vault-flows-mock.html, approved
// 2026-12-12): open the backup file on this device, fill in the details, check exactly what will
// change and which key is spent, sign and send, then save the updated file. Every check that could
// waste a key runs before signing; a signed action is kept so a failed send goes out again unchanged.

import { elysium } from "@qorva/config";
import type { JournalStore, QorvaKeyring } from "@qorva/pqc-sdk";
import { useEffect, useRef, useState } from "react";
import { getAddress, isAddress, maxUint256, parseUnits, zeroAddress, type Address, type Hash } from "viem";
import { amountText } from "@/components/trade/TradePanel";
import { keyLabel } from "@/lib/keys";
import type { SwapToken } from "@/lib/swapTokens";
import { ensureElysium, explain } from "@/lib/trade";
import {
  lockFile,
  makeKeys,
  masterOutcome,
  masterProblem,
  mergeJournal,
  openFile,
  previewKey,
  readVaultNow,
  sendSigned,
  signMaster,
  SIGN_WINDOW,
  type Master,
  type MasterKind,
  type SavedFile,
  type SignedMaster,
  type VaultNow,
} from "@/lib/vaultKeys";
import { shortAddress } from "@/lib/wallet";
import { downloadText, FileCard, FilePicker, KeyForge, nextPaint, Note, PassphraseFields } from "./vaultParts";

const EXPLORER = elysium.blockExplorers.default.url;

/** The backup file once opened in this page: kept in memory only, until the page is left. */
export interface OpenedVault {
  keyring: QorvaKeyring;
  passphrase: string;
  name: string;
}

export const MASTER_ACTIONS: { kind: MasterKind; title: string; line: string }[] = [
  { kind: "withdrawHype", title: "Withdraw HYPE", line: "Out of the vault to any address" },
  { kind: "withdrawToken", title: "Withdraw a token", line: "Any token the vault holds" },
  { kind: "fuel", title: "Change Fuel Tank limits", line: "Per payment and per day" },
  { kind: "hot", title: "Change hot wallet", line: "If the bot's key is lost or stolen" },
  { kind: "backup", title: "Change backup address", line: "Where a panic sweep sends funds" },
  { kind: "rotate", title: "Rotate keys", line: "A fresh set of 256 before they run out" },
  { kind: "unfreeze", title: "Unfreeze", line: "After a freeze by the hot wallet" },
  { kind: "panic", title: "Panic sweep", line: "Freeze and move everything to the backup address" },
];

const TITLE = Object.fromEntries(MASTER_ACTIONS.map((a) => [a.kind, a.title])) as Record<MasterKind, string>;

const num = (v: string, decimals = 18) => {
  try {
    const t = v.trim();
    return t && /^\d*\.?\d*$/.test(t) ? parseUnits(t, decimals) : null;
  } catch {
    return null;
  }
};

type Held = { token: SwapToken; amount: bigint };
type Stage = "open" | "details" | "check" | "done";

export function VaultMaster({
  vault,
  account,
  start,
  opened,
  onOpened,
  store,
  held,
  example,
  onClose,
  onChanged,
}: {
  vault: VaultNow;
  account: Address | null;
  start: MasterKind;
  opened: OpenedVault | null;
  onOpened: (o: OpenedVault | null) => void;
  store: JournalStore;
  held: Held[];
  /** development preview: signs nothing that could be sent, sends nothing */
  example: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [kind, setKind] = useState<MasterKind>(start);
  const [stage, setStage] = useState<Stage>(opened ? "details" : "open");
  const [v, setV] = useState<VaultNow>(vault);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [made, setMade] = useState(0);

  // open
  const [picked, setPicked] = useState<{ name: string; text: string } | null>(null);
  const [pass, setPass] = useState("");

  // details
  const [to, setTo] = useState(account ?? "");
  const [amount, setAmount] = useState("");
  const [all, setAll] = useState(false);
  const [token, setToken] = useState<string>(held[0]?.token.address ?? "");
  const [capTx, setCapTx] = useState(amountText(vault.capPerTx, 18, 6).replaceAll(",", ""));
  const [capDay, setCapDay] = useState(amountText(vault.capPerDay, 18, 6).replaceAll(",", ""));
  const [hotNone, setHotNone] = useState(false);
  const [addr, setAddr] = useState("");
  const [sweep, setSweep] = useState<Set<string>>(() => new Set(held.map((h) => h.token.address.toLowerCase())));

  // rotation: a new key set, its own file, checked before use
  const [next, setNext] = useState<QorvaKeyring | null>(null);
  const [nextPass, setNextPass] = useState<string | null>(null);
  const [nextFile, setNextFile] = useState<SavedFile | null>(null);
  const [nextPicked, setNextPicked] = useState<{ name: string; text: string } | null>(null);
  const [nextCheckPass, setNextCheckPass] = useState("");
  const [nextChecked, setNextChecked] = useState(false);

  // check and send
  const [key, setKey] = useState<number | null>(null);
  const [otherDevice, setOtherDevice] = useState(false);
  const [signed, setSigned] = useState<SignedMaster | null>(null);
  const [hash, setHash] = useState<Hash | null>(null);
  const [updated, setUpdated] = useState<SavedFile | null>(null);

  const sheet = useRef<HTMLElement>(null);

  // Escape closes, unless something is being signed or sent
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  useEffect(() => {
    sheet.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const heldToken = held.find((h) => h.token.address.toLowerCase() === token.toLowerCase()) ?? null;

  /** The action as typed, or null while something is missing. */
  function action(): Master | null {
    switch (kind) {
      case "withdrawHype": {
        const a = all ? maxUint256 : num(amount);
        return a != null && isAddress(to.trim()) ? { kind, to: getAddress(to.trim()), amount: a } : null;
      }
      case "withdrawToken": {
        if (!heldToken) return null;
        const a = all ? maxUint256 : num(amount, heldToken.token.decimals);
        return a != null && isAddress(to.trim())
          ? { kind, token: heldToken.token.address, to: getAddress(to.trim()), amount: a }
          : null;
      }
      case "fuel": {
        const tx = num(capTx);
        const day = num(capDay);
        return tx != null && day != null ? { kind, capPerTx: tx, capPerDay: day } : null;
      }
      case "hot":
        if (hotNone) return { kind, hot: zeroAddress };
        return isAddress(addr.trim()) ? { kind, hot: getAddress(addr.trim()) } : null;
      case "backup":
        return isAddress(addr.trim()) ? { kind, backup: getAddress(addr.trim()) } : null;
      case "unfreeze":
        return { kind };
      case "panic":
        return {
          kind,
          tokens: held.filter((h) => sweep.has(h.token.address.toLowerCase())).map((h) => h.token.address),
        };
      case "rotate":
        return next && nextChecked ? { kind, next } : null;
    }
  }

  async function open() {
    if (!picked) return;
    setBusy("open");
    setNote(null);
    try {
      await nextPaint();
      setMade(0);
      const o = await openFile(
        picked.text,
        pass,
        { vault: v.address, epoch: v.epoch, root: example ? undefined : v.root },
        setMade,
      );
      await mergeJournal(store, o.journal, v.address, v.epoch);
      onOpened({ keyring: o.keyring, passphrase: pass, name: picked.name });
      setPass("");
      setStage("details");
    } catch (e) {
      setNote(e instanceof Error ? e.message : "The file could not be opened.");
    } finally {
      setBusy(null);
    }
  }

  async function toCheck() {
    const m = action();
    if (!m) {
      setNote(
        kind === "rotate" ? "Make the new keys, save their file and open it once first." : "Fill in the details.",
      );
      return;
    }
    setBusy("check");
    setNote(null);
    try {
      const fresh = example ? v : await readVaultNow(v.address);
      setV(fresh);
      const problem = masterProblem(m, fresh);
      if (problem) {
        setNote(problem);
        return;
      }
      const choice = await previewKey(kind, fresh, store);
      setKey(choice.leafIndex);
      setOtherDevice(choice.otherDeviceSuspected);
      setStage("check");
    } catch (e) {
      setNote(e instanceof Error ? e.message : explain(e));
    } finally {
      setBusy(null);
    }
  }

  async function signAndSend() {
    if (!opened) return;
    setBusy("send");
    setNote(null);
    try {
      let s = signed;
      if (!s) {
        const m = action();
        if (!m) throw new Error("Fill in the details.");
        const fresh = example ? v : await readVaultNow(v.address);
        setV(fresh);
        await nextPaint();
        s = await signMaster(opened.keyring, store, m, fresh);
        setSigned(s);
      }
      if (example) {
        setStage("done");
        return;
      }
      if (!account) throw new Error("Connect a wallet to send it. Any wallet can; it only pays the gas.");
      await ensureElysium();
      const h = await sendSigned(account, s);
      setHash(h);
      const out = await masterOutcome(h);
      if (!out.ok) {
        setNote(out.reason);
        if (out.reason.startsWith("The key was spent")) {
          onChanged();
          setStage("done");
        }
        return;
      }
      onChanged();
      setStage("done");
    } catch (e) {
      setNote(e instanceof Error && !("shortMessage" in e) ? e.message : explain(e));
    } finally {
      setBusy(null);
    }
  }

  // After the action: the file again, now knowing which keys are spent (after a rotation: the new key set).
  async function saveUpdated() {
    if (!opened) return;
    setBusy("save");
    try {
      await nextPaint();
      if (kind === "rotate" && next && nextPass) {
        const f = await lockFile(next, nextPass, await store.list(next.ctx.vault, Number(next.ctx.epoch)));
        setUpdated(f);
        downloadText(f.name, f.text);
        onOpened({ keyring: next, passphrase: nextPass, name: f.name });
      } else {
        const k = opened.keyring;
        const f = await lockFile(k, opened.passphrase, await store.list(k.ctx.vault, Number(k.ctx.epoch)));
        setUpdated(f);
        downloadText(f.name, f.text);
      }
    } catch (e) {
      setNote(e instanceof Error ? e.message : "The file could not be made.");
    } finally {
      setBusy(null);
    }
  }

  async function makeNext() {
    setBusy("keys");
    await nextPaint();
    setMade(0);
    setNext(await makeKeys(v.address, BigInt(v.epoch) + 1n, setMade));
    setNextFile(null);
    setNextChecked(false);
    setBusy(null);
  }

  async function saveNext() {
    if (!next || !nextPass) return;
    setBusy("lock");
    try {
      await nextPaint();
      const f = await lockFile(next, nextPass, []);
      setNextFile(f);
      downloadText(f.name, f.text);
    } finally {
      setBusy(null);
    }
  }

  async function checkNext() {
    if (!next || !nextPicked) return;
    setBusy("checknext");
    setNote(null);
    try {
      await nextPaint();
      setMade(0);
      await openFile(
        nextPicked.text,
        nextCheckPass,
        { vault: v.address, epoch: v.epoch + 1, root: next.root },
        setMade,
      );
      setNextChecked(true);
    } catch (e) {
      setNextChecked(false);
      setNote(e instanceof Error ? e.message : "The file could not be opened.");
    } finally {
      setBusy(null);
    }
  }

  const danger = kind === "panic";
  let used = 0;
  for (let b = v.usedLeaves; b > 0n; b >>= 1n) used += Number(b & 1n);
  const keysLeft = 256 - used;
  const validUntil = new Date(Date.now() + SIGN_WINDOW * 1000).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  const prog: Stage[] = ["open", "details", "check", "done"];
  const at = prog.indexOf(stage);

  return (
    <div className="vf-scrim" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <section
        ref={sheet}
        tabIndex={-1}
        className="vf-sheet"
        data-danger={danger ? "" : undefined}
        role="dialog"
        aria-modal="true"
        aria-labelledby="vf-sheet-title"
      >
        <header className="vf-sheet-head">
          <div>
            <h2 id="vf-sheet-title">
              {stage === "check"
                ? "Check before signing"
                : stage === "done"
                  ? hash || example
                    ? "Sent"
                    : "Done"
                  : TITLE[kind]}
            </h2>
            <p className="vf-sheet-sub">
              <span className="vf-key-chip" data-danger={danger ? "" : undefined}>
                {stage === "check" && key != null
                  ? `${danger && key >= 240 ? "PANIC " : ""}KEY ${keyLabel(key)}`
                  : stage === "done" && signed
                    ? `KEY ${keyLabel(signed.leafIndex)} USED`
                    : "1 KEY"}
              </span>
              {stage === "open" ? (
                MASTER_ACTIONS.find((a) => a.kind === kind)?.line
              ) : stage === "details" ? (
                `File open · ${opened ? opened.name : ""}`
              ) : stage === "check" ? (
                "Read on chain a moment ago"
              ) : hash ? (
                <a className="vf-link" href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer">
                  See the transaction
                </a>
              ) : example ? (
                "Development preview: signed, not sent"
              ) : null}
            </p>
          </div>
          <button type="button" className="vf-x" aria-label="Close" disabled={!!busy} onClick={onClose}>
            ✕
          </button>
        </header>
        <ol className="vf-prog" aria-label="Steps">
          {["Open file", "Details", "Check", "Done"].map((t, i) => (
            <li key={t} data-s={i < at ? "done" : i === at ? "now" : undefined}>
              {t}
            </li>
          ))}
        </ol>

        {stage === "open" ? (
          <>
            <div className="vf-sheet-body">
              <FilePicker file={picked} onFile={setPicked} />
              <div className="vf-field">
                <label htmlFor="vf-mp">Passphrase</label>
                <span className="vf-input">
                  <input
                    id="vf-mp"
                    type="password"
                    autoComplete="current-password"
                    placeholder="The one you chose when saving the file"
                    value={pass}
                    onChange={(e) => setPass(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && open()}
                  />
                </span>
              </div>
              {note ? <Note tone="bad">{note}</Note> : null}
              <Note>
                The file is opened <b>on this device only</b>. It is never uploaded, and it is closed again when you
                leave this page.
              </Note>
            </div>
            <footer className="vf-sheet-foot">
              <small>Each file opens one vault, and one key set.</small>
              <button type="button" className="btn" disabled={!picked || !pass || !!busy} onClick={open}>
                {busy === "open" ? `Opening… ${Math.round((made / 256) * 100)}%` : "Open"}
              </button>
            </footer>
          </>
        ) : null}

        {stage === "details" ? (
          <>
            <div className="vf-sheet-body">
              <div className="vf-act-pick" role="group" aria-label="Master action">
                {MASTER_ACTIONS.map((a) => (
                  <button
                    key={a.kind}
                    type="button"
                    aria-pressed={kind === a.kind}
                    data-danger={a.kind === "panic" ? "" : undefined}
                    onClick={() => {
                      setKind(a.kind);
                      setNote(null);
                      setAll(false);
                      setAmount("");
                      setAddr("");
                    }}
                  >
                    {a.title}
                  </button>
                ))}
              </div>

              {kind === "withdrawHype" || kind === "withdrawToken" ? (
                <>
                  {kind === "withdrawToken" ? (
                    held.length ? (
                      <div className="vf-field">
                        <label htmlFor="vf-tok">Token</label>
                        <span className="vf-input">
                          <select id="vf-tok" value={token} onChange={(e) => setToken(e.target.value)}>
                            {held.map((h) => (
                              <option key={h.token.address} value={h.token.address}>
                                {h.token.symbol} · {amountText(h.amount, h.token.decimals)}
                              </option>
                            ))}
                          </select>
                        </span>
                      </div>
                    ) : (
                      <Note tone="warn">The vault holds none of the listed tokens.</Note>
                    )
                  ) : null}
                  <div className="vf-field">
                    <label htmlFor="vf-to">Send to</label>
                    <span className="vf-input" data-ok={isAddress(to.trim()) ? "" : undefined}>
                      <input
                        id="vf-to"
                        spellCheck={false}
                        placeholder="0x…"
                        value={to}
                        onChange={(e) => setTo(e.target.value)}
                      />
                      {account ? (
                        <button type="button" className="vf-mini" onClick={() => setTo(account)}>
                          My wallet
                        </button>
                      ) : null}
                    </span>
                  </div>
                  <div className="vf-field">
                    <label htmlFor="vf-amt">
                      Amount{" "}
                      <small>
                        Vault holds{" "}
                        {kind === "withdrawHype"
                          ? `${amountText(v.hype, 18)} HYPE`
                          : heldToken
                            ? `${amountText(heldToken.amount, heldToken.token.decimals)} ${heldToken.token.symbol}`
                            : "–"}
                      </small>
                    </label>
                    <span className="vf-input">
                      <input
                        id="vf-amt"
                        className="vf-big"
                        inputMode="decimal"
                        placeholder="0"
                        value={all ? "All" : amount}
                        readOnly={all}
                        onChange={(e) => setAmount(e.target.value.replace(",", "."))}
                      />
                      <span className="vf-unit">
                        {kind === "withdrawHype" ? "HYPE" : (heldToken?.token.symbol ?? "")}
                      </span>
                      <button type="button" className="vf-mini" aria-pressed={all} onClick={() => setAll((x) => !x)}>
                        All
                      </button>
                    </span>
                  </div>
                </>
              ) : null}

              {kind === "fuel" ? (
                <div className="vf-two">
                  <div className="vf-field">
                    <label htmlFor="vf-ftx">
                      Per payment <small>now {amountText(v.capPerTx, 18)}</small>
                    </label>
                    <span className="vf-input">
                      <input
                        id="vf-ftx"
                        className="vf-big"
                        inputMode="decimal"
                        value={capTx}
                        onChange={(e) => setCapTx(e.target.value.replace(",", "."))}
                      />
                      <span className="vf-unit">HYPE</span>
                    </span>
                  </div>
                  <div className="vf-field">
                    <label htmlFor="vf-fday">
                      Per day <small>now {amountText(v.capPerDay, 18)}</small>
                    </label>
                    <span className="vf-input">
                      <input
                        id="vf-fday"
                        className="vf-big"
                        inputMode="decimal"
                        value={capDay}
                        onChange={(e) => setCapDay(e.target.value.replace(",", "."))}
                      />
                      <span className="vf-unit">HYPE</span>
                    </span>
                  </div>
                </div>
              ) : null}

              {kind === "hot" ? (
                <>
                  <div className="vf-choices" role="radiogroup" aria-label="New hot wallet">
                    <button
                      type="button"
                      role="radio"
                      className="vf-choice"
                      aria-checked={!hotNone}
                      onClick={() => setHotNone(false)}
                    >
                      <b>A new address</b>
                      <small>Now {v.hotWallet === zeroAddress ? "none" : shortAddress(v.hotWallet)}</small>
                    </button>
                    <button
                      type="button"
                      role="radio"
                      className="vf-choice"
                      aria-checked={hotNone}
                      onClick={() => setHotNone(true)}
                    >
                      <b>None</b>
                      <small>Cold mode: the Fuel Tank stops</small>
                    </button>
                  </div>
                  {hotNone ? null : (
                    <span className="vf-input">
                      <input
                        aria-label="New hot wallet"
                        spellCheck={false}
                        placeholder="0x…"
                        value={addr}
                        onChange={(e) => setAddr(e.target.value)}
                      />
                    </span>
                  )}
                </>
              ) : null}

              {kind === "backup" ? (
                <div className="vf-field">
                  <label htmlFor="vf-bk">
                    New backup address <small>Now {shortAddress(v.backupAddress)}</small>
                  </label>
                  <span className="vf-input">
                    <input
                      id="vf-bk"
                      spellCheck={false}
                      placeholder="0x…"
                      value={addr}
                      onChange={(e) => setAddr(e.target.value)}
                    />
                  </span>
                </div>
              ) : null}

              {kind === "unfreeze" ? (
                <Note tone={v.frozen ? undefined : "warn"}>
                  {v.frozen
                    ? "The vault is frozen. Unfreezing lets the hot wallet take fuel again."
                    : "The vault is not frozen, so there is nothing to unfreeze."}
                </Note>
              ) : null}

              {kind === "panic" ? (
                <>
                  <p className="vf-help">
                    HYPE always goes. Choose the tokens to sweep with it to{" "}
                    <span className="vf-mono">{shortAddress(v.backupAddress)}</span>.
                  </p>
                  {held.length ? (
                    <ul className="vf-toks">
                      {held.map((h) => {
                        const k = h.token.address.toLowerCase();
                        return (
                          <li key={k}>
                            <label>
                              <input
                                type="checkbox"
                                checked={sweep.has(k)}
                                onChange={(e) =>
                                  setSweep((s) => {
                                    const n = new Set(s);
                                    if (e.target.checked) n.add(k);
                                    else n.delete(k);
                                    return n;
                                  })
                                }
                              />
                              <span className="vf-tok-av">{h.token.symbol.slice(0, 2)}</span>
                              <span>{h.token.symbol}</span>
                              <em>{amountText(h.amount, h.token.decimals)}</em>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="vf-help">The vault holds none of the listed tokens.</p>
                  )}
                </>
              ) : null}

              {kind === "rotate" ? (
                <div className="vf-rotate">
                  <div className="vf-forge vf-forge-sm">
                    <KeyForge count={next ? 256 : busy === "keys" ? made : 0} />
                    <div className="vf-forge-side">
                      <b>{next ? "256 new keys made" : "A fresh set of 256 keys"}</b>
                      <small>
                        Key set {v.epoch} → {v.epoch + 1}. After the rotation the current file stops working.
                      </small>
                      {next ? null : (
                        <button type="button" className="btn btn-sm" disabled={!!busy} onClick={makeNext}>
                          {busy === "keys" ? `Making keys… ${made} of 256` : "Make new keys"}
                        </button>
                      )}
                    </div>
                  </div>
                  {next ? (
                    <>
                      {nextFile ? null : <PassphraseFields onReady={setNextPass} disabled={busy === "lock"} />}
                      <FileCard
                        name={nextFile?.name ?? `New file · key set ${v.epoch + 1}`}
                        line={nextFile ? "Saved to this device's downloads" : "Locked with the passphrase above"}
                        action={
                          <button
                            type="button"
                            className="btn btn-bright btn-sm"
                            disabled={!!busy || (!nextFile && !nextPass)}
                            onClick={() => (nextFile ? downloadText(nextFile.name, nextFile.text) : saveNext())}
                          >
                            {busy === "lock" ? "Locking…" : nextFile ? "Download again" : "Download file"}
                          </button>
                        }
                      />
                    </>
                  ) : null}
                  {nextFile ? (
                    <>
                      <FilePicker
                        file={nextPicked}
                        title="Drop the new file to check it"
                        onFile={(f) => {
                          setNextPicked(f);
                          setNextChecked(false);
                        }}
                      />
                      <span className="vf-input" data-ok={nextChecked ? "" : undefined}>
                        <input
                          type="password"
                          aria-label="Passphrase of the new file"
                          placeholder="The new file's passphrase"
                          value={nextCheckPass}
                          onChange={(e) => {
                            setNextCheckPass(e.target.value);
                            setNextChecked(false);
                          }}
                        />
                        {nextChecked ? (
                          <span className="vf-ok">Opened</span>
                        ) : (
                          <button
                            type="button"
                            className="vf-mini"
                            disabled={!nextPicked || !nextCheckPass || !!busy}
                            onClick={checkNext}
                          >
                            {busy === "checknext" ? `Opening… ${Math.round((made / 256) * 100)}%` : "Open"}
                          </button>
                        )}
                      </span>
                    </>
                  ) : null}
                </div>
              ) : null}

              {note ? <Note tone="warn">{note}</Note> : null}
            </div>
            <footer className="vf-sheet-foot">
              <small>Nothing is signed yet.</small>
              <button type="button" className="btn" disabled={!!busy} onClick={toCheck}>
                {busy === "check" ? "Reading the vault…" : "Check"}
              </button>
            </footer>
          </>
        ) : null}

        {stage === "check" ? (
          <>
            <div className="vf-sheet-body">
              <Change m={action()} v={v} held={held} keysLeft={keysLeft} validUntil={validUntil} />
              {danger ? (
                <Note tone="bad">
                  <b>The vault stays frozen</b> until you unfreeze it with another key. Your hot wallet can no longer
                  take fuel.
                </Note>
              ) : (
                <Note tone="warn">
                  Once signed, <b>key {key != null ? keyLabel(key) : ""} is spent</b>, even if the transaction is never
                  sent. That is how one-time keys stay safe.
                </Note>
              )}
              {otherDevice || signed?.otherDeviceSuspected ? (
                <Note tone="warn">
                  The vault shows keys spent that this file does not know about, as if another device or an older copy
                  of the file signed. A few keys are skipped to stay safe.
                </Note>
              ) : null}
              {note ? <Note tone="bad">{note}</Note> : null}
            </div>
            <footer className="vf-sheet-foot">
              <small>
                {signed
                  ? "Signed. Sending again uses the same signature, not a new key."
                  : "Your wallet sends it and pays the gas. It cannot change what was signed."}
              </small>
              {signed ? null : (
                <button type="button" className="btn btn-light" disabled={!!busy} onClick={() => setStage("details")}>
                  Back
                </button>
              )}
              <button
                type="button"
                className={danger ? "btn vf-btn-danger" : "btn btn-bright"}
                disabled={!!busy}
                onClick={signAndSend}
              >
                {busy === "send"
                  ? signed
                    ? "Check your wallet…"
                    : "Signing…"
                  : signed
                    ? "Send again"
                    : danger
                      ? "Sign and sweep everything"
                      : "Sign and send"}
              </button>
            </footer>
          </>
        ) : null}

        {stage === "done" ? (
          <>
            <div className="vf-sheet-body">
              {note ? <Note tone="bad">{note}</Note> : null}
              <FileCard
                name={updated?.name ?? opened?.name ?? "Backup file"}
                line={
                  kind === "rotate"
                    ? "Your new file for key set " + (v.epoch + 1) + ", now with its first key marked spent"
                    : `Updated: remembers key ${signed ? keyLabel(signed.leafIndex) : ""} is spent`
                }
                action={
                  <button type="button" className="btn btn-bright" disabled={!!busy} onClick={saveUpdated}>
                    {busy === "save" ? "Locking…" : updated ? "Save again" : "Save updated file"}
                  </button>
                }
              />
              <Note>
                {kind === "rotate"
                  ? "Replace every copy of your old file with this one. The old file no longer opens the vault."
                  : "Replace your saved copies with this one. An old copy still works, but this one knows which keys are gone, which keeps signing from another device safe."}
              </Note>
            </div>
            <footer className="vf-sheet-foot">
              <small>{example ? "Development preview: nothing was sent." : ""}</small>
              <button type="button" className="btn" onClick={onClose}>
                Done
              </button>
            </footer>
          </>
        ) : null}
      </section>
    </div>
  );
}

/** Before → after, for the check screen. */
function Change({
  m,
  v,
  held,
  keysLeft,
  validUntil,
}: {
  m: Master | null;
  v: VaultNow;
  held: Held[];
  keysLeft: number;
  validUntil: string;
}) {
  if (!m) return null;
  const rows: [string, React.ReactNode][] = [];
  const was = (a: React.ReactNode, b: React.ReactNode, tone?: "minus" | "plus") => (
    <>
      <s>{a}</s>
      <span className="vf-arrow">→</span>
      <span data-tone={tone}>{b}</span>
    </>
  );
  const who = (a: string) => (a === zeroAddress ? "None" : shortAddress(a));
  switch (m.kind) {
    case "withdrawHype": {
      const out = m.amount === maxUint256 ? v.hype : m.amount;
      rows.push(["Vault HYPE", was(amountText(v.hype, 18), amountText(v.hype - out, 18), "minus")]);
      rows.push([
        "Goes to",
        <>
          <span className="vf-mono">{shortAddress(m.to)}</span>
          <span data-tone="plus">+{amountText(out, 18)} HYPE</span>
        </>,
      ]);
      break;
    }
    case "withdrawToken": {
      const h = held.find((x) => x.token.address.toLowerCase() === m.token.toLowerCase());
      const d = h?.token.decimals ?? 18;
      const have = h?.amount ?? 0n;
      const out = m.amount === maxUint256 ? have : m.amount;
      rows.push([`Vault ${h?.token.symbol ?? "token"}`, was(amountText(have, d), amountText(have - out, d), "minus")]);
      rows.push([
        "Goes to",
        <>
          <span className="vf-mono">{shortAddress(m.to)}</span>
          <span data-tone="plus">
            +{amountText(out, d)} {h?.token.symbol}
          </span>
        </>,
      ]);
      break;
    }
    case "fuel":
      rows.push(["Per payment", was(`${amountText(v.capPerTx, 18)} HYPE`, `${amountText(m.capPerTx, 18)} HYPE`)]);
      rows.push(["Per day", was(`${amountText(v.capPerDay, 18)} HYPE`, `${amountText(m.capPerDay, 18)} HYPE`)]);
      break;
    case "hot":
      rows.push(["Hot wallet", was(who(v.hotWallet), who(m.hot))]);
      break;
    case "backup":
      rows.push(["Backup address", was(shortAddress(v.backupAddress), shortAddress(m.backup))]);
      break;
    case "unfreeze":
      rows.push(["Vault", was("Frozen", "Active", "plus")]);
      break;
    case "panic": {
      rows.push(["Vault", was(v.frozen ? "Frozen" : "Active", "Frozen", "minus")]);
      rows.push([
        "Everything goes to",
        <>
          <span className="vf-mono">{shortAddress(v.backupAddress)}</span>
          <span className="vf-dim">your backup address</span>
        </>,
      ]);
      rows.push(["HYPE", `${amountText(v.hype, 18)}`]);
      for (const t of m.tokens) {
        const h = held.find((x) => x.token.address.toLowerCase() === t.toLowerCase());
        if (h) rows.push([h.token.symbol, amountText(h.amount, h.token.decimals)]);
      }
      break;
    }
    case "rotate":
      rows.push(["Key set", was(String(v.epoch), String(v.epoch + 1))]);
      rows.push(["Keys left", was(String(keysLeft), "255", "plus")]);
      rows.push(["Old backup file", <span data-tone="minus">Stops working</span>]);
      break;
  }
  if (m.kind !== "rotate") rows.push(["Keys left", was(String(keysLeft), String(Math.max(0, keysLeft - 1)))]);
  rows.push([
    "Valid until",
    <>
      {validUntil} <span className="vf-dim">(30 minutes)</span>
    </>,
  ]);
  return (
    <dl className="vf-change">
      {rows.map(([k, val]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{val}</dd>
        </div>
      ))}
    </dl>
  );
}
