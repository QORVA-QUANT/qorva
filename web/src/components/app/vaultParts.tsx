"use client";

// Pieces shared by making a vault (VaultCreate) and the master actions (VaultMaster): the key grid
// that fills as keys are made, the passphrase fields with their meter, the backup-file card, and the
// picker that reads a saved .qorva file back in. Nothing here sends anything anywhere.

import { MIN_PASSPHRASE_LENGTH } from "@qorva/pqc-sdk";
import { useEffect, useRef, useState } from "react";
import { KEY_COUNT, keyKind } from "@/lib/keys";
import { passphraseScore } from "@/lib/vaultKeys";

/** Saves text as a file on this device (the browser's download, nothing is uploaded). */
export function downloadText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/**
 * Lets the browser paint before a long piece of work on the main thread (making keys, PBKDF2). A hidden
 * tab runs no animation frames, so a short timer goes ahead anyway.
 */
export const nextPaint = () =>
  new Promise<void>((r) => {
    let done = false;
    const go = () => {
      if (done) return;
      done = true;
      setTimeout(r, 0);
    };
    requestAnimationFrame(() => requestAnimationFrame(go));
    setTimeout(go, 120);
  });

/**
 * The 256 keys as small tiles, lit as they are really made (`count` keys so far). `active` marks the key
 * that signed the setup.
 */
export function KeyForge({ count, active }: { count: number; active?: number | null }) {
  return (
    <div className="vf-forge-keys" aria-hidden="true">
      {Array.from({ length: KEY_COUNT }, (_, k) => (
        <i key={k} data-k={k < count ? (k === active ? "act" : keyKind(k)) : undefined} />
      ))}
    </div>
  );
}

const STRENGTH = ["", "Too short", "Fair", "Good", "Strong"];

/** Passphrase + repeat + strength meter. Reports the passphrase once it is long enough and typed twice. */
export function PassphraseFields({ onReady, disabled }: { onReady: (p: string | null) => void; disabled?: boolean }) {
  const [p, setP] = useState("");
  const [p2, setP2] = useState("");
  const [show, setShow] = useState(false);
  const score = passphraseScore(p);
  const match = p2.length > 0 && p === p2;
  const ready = p.length >= MIN_PASSPHRASE_LENGTH && match;
  const report = useRef(onReady);
  report.current = onReady;
  useEffect(() => report.current(ready ? p : null), [ready, p]);

  return (
    <>
      <div className="vf-two">
        <div className="vf-field">
          <label htmlFor="vf-pp">
            Passphrase <small>{MIN_PASSPHRASE_LENGTH} characters or more</small>
          </label>
          <span className="vf-input">
            <input
              id="vf-pp"
              type={show ? "text" : "password"}
              autoComplete="new-password"
              value={p}
              disabled={disabled}
              onChange={(e) => setP(e.target.value)}
            />
            <button type="button" className="vf-mini" onClick={() => setShow((s) => !s)}>
              {show ? "Hide" : "Show"}
            </button>
          </span>
        </div>
        <div className="vf-field">
          <label htmlFor="vf-pp2">Type it again</label>
          <span className="vf-input" data-ok={match ? "" : undefined}>
            <input
              id="vf-pp2"
              type={show ? "text" : "password"}
              autoComplete="new-password"
              value={p2}
              disabled={disabled}
              onChange={(e) => setP2(e.target.value)}
            />
            {match ? <span className="vf-ok">Same</span> : null}
          </span>
        </div>
      </div>
      <div className="vf-field">
        <div className="vf-meter" data-v={score} aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </div>
        <p className="vf-meter-line">
          <span>Four words or a long sentence works well.</span>
          <b data-v={score}>{STRENGTH[score]}</b>
        </p>
      </div>
    </>
  );
}

/** The dark card for a .qorva file, with its one action. */
export function FileCard({ name, line, action }: { name: string; line: string; action?: React.ReactNode }) {
  return (
    <div className="vf-file">
      <span className="vf-file-ico">.qorva</span>
      <span className="vf-file-name">
        <b>{name}</b>
        <small>{line}</small>
      </span>
      {action}
    </div>
  );
}

/** Reads a .qorva file chosen or dropped by the visitor. The text stays in this page. */
export function FilePicker({
  file,
  onFile,
  title = "Drop your backup file here",
}: {
  file: { name: string } | null;
  onFile: (f: { name: string; text: string }) => void;
  title?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function take(list: FileList | null) {
    const f = list?.[0];
    if (!f) return;
    if (f.size > 512 * 1024) {
      setError("That file is too large to be a .qorva backup.");
      return;
    }
    setError(null);
    onFile({ name: f.name, text: await f.text() });
  }

  return (
    <>
      <div
        className="vf-drop"
        data-got={file ? "" : undefined}
        data-over={over ? "" : undefined}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          take(e.dataTransfer.files);
        }}
      >
        {file ? (
          <>
            <span className="vf-file-ico">.qorva</span>
            <span className="vf-drop-name">
              <b>{file.name}</b>
              <small>Read on this device only</small>
            </span>
            <button type="button" className="btn btn-light btn-sm" onClick={() => input.current?.click()}>
              Change
            </button>
          </>
        ) : (
          <>
            <b>{title}</b>
            <small>
              or{" "}
              <button type="button" className="vf-link" onClick={() => input.current?.click()}>
                choose it
              </button>{" "}
              · a .qorva file
            </small>
          </>
        )}
        <input
          ref={input}
          type="file"
          accept=".qorva,application/json"
          hidden
          onChange={(e) => {
            take(e.target.files);
            e.target.value = "";
          }}
        />
      </div>
      {error ? <p className="vf-error">{error}</p> : null}
    </>
  );
}

/** A note with a triangle: plain, warning or danger. */
export function Note({ tone, children }: { tone?: "warn" | "bad"; children: React.ReactNode }) {
  return (
    <p className="vf-note" data-tone={tone}>
      <span>{children}</span>
    </p>
  );
}
