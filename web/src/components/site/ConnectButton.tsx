"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { APP_HOME } from "@/lib/appTabs";
import { connectNote, connectWallet, disconnectWallet, shortAddress, useWallet } from "@/lib/wallet";
import { IconScan } from "./icons";

/** The app bar's wallet button. Connected, it opens a small menu: scan this wallet, or disconnect. */
export function ConnectButton() {
  const { account, busy } = useWallet();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const router = useRouter();

  // The small panel under the button closes on Escape or a click anywhere else.
  useEffect(() => {
    if (!open && !note) return;
    const close = (e: Event) => {
      const away = e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node);
      if (!away) return;
      setOpen(false);
      setNote(null);
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", close);
    };
  }, [open, note]);

  async function connect() {
    setNote(null);
    setNote(connectNote(await connectWallet()));
  }

  // The vault page scans the connected wallet by itself; there, this runs the scan again.
  function scan() {
    setOpen(false);
    if (pathname === APP_HOME) window.dispatchEvent(new CustomEvent("qorva:scan", { detail: { address: account } }));
    else router.push(APP_HOME);
  }

  function disconnect() {
    disconnectWallet();
    setOpen(false);
  }

  return (
    <div className="wallet" ref={box}>
      {account ? (
        <button
          type="button"
          className="btn btn-sm btn-light wallet-on"
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <span className="wallet-dot" aria-hidden="true" />
          <span className="wallet-addr">{shortAddress(account)}</span>
        </button>
      ) : (
        <button type="button" className="btn btn-sm" disabled={busy} onClick={connect}>
          {busy ? "Connecting…" : "Connect wallet"}
        </button>
      )}
      {account && open ? (
        <div className="wallet-pop" role="menu">
          <button type="button" role="menuitem" onClick={scan}>
            <IconScan size={18} />
            Scan this wallet
          </button>
          <button type="button" role="menuitem" onClick={disconnect}>
            Disconnect
          </button>
        </div>
      ) : null}
      {note ? (
        <p className="wallet-pop wallet-note" role="status">
          {note}
        </p>
      ) : null}
    </div>
  );
}
