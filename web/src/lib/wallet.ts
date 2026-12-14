import { useSyncExternalStore } from "react";

interface Eip1193 {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
  on?(event: string, handler: (accounts: string[]) => void): void;
}

export interface WalletState {
  account: string | null;
  busy: boolean;
}

/** What a connect attempt ended with; only "none" and "pending" need a word to the visitor. */
export type ConnectResult = "ok" | "none" | "pending" | "refused";

// Only a yes/no flag is kept in this browser, so a visitor who disconnected stays disconnected.
const KEY = "qorva:wallet";
const SERVER: WalletState = { account: null, busy: false };

let state: WalletState = SERVER;
let started = false;
const subs = new Set<() => void>();

const provider = () => (window as unknown as { ethereum?: Eip1193 }).ethereum;

function remembered() {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

function remember(yes: boolean) {
  try {
    if (yes) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    // Private windows can refuse storage: the wallet still works for this visit.
  }
}

function set(next: Partial<WalletState>) {
  state = { ...state, ...next };
  subs.forEach((fn) => fn());
}

// The first component that reads the wallet restores a remembered connection, without a prompt.
function start() {
  if (started) return;
  started = true;
  const eth = provider();
  if (!eth) return;
  if (remembered()) {
    eth
      .request({ method: "eth_accounts" })
      .then((list) => {
        const first = (list as string[])[0];
        if (first && remembered()) set({ account: first });
      })
      .catch(() => {});
  }
  eth.on?.("accountsChanged", (list) => {
    if (!remembered()) return;
    set({ account: list[0] ?? null });
    if (!list[0]) remember(false);
  });
}

function subscribe(fn: () => void) {
  start();
  subs.add(fn);
  return () => {
    subs.delete(fn);
  };
}

/** The wallet the browser already has (an injected EIP-1193 provider), shared by every component. */
export function useWallet() {
  return useSyncExternalStore(subscribe, () => state, () => SERVER);
}

/** Asks only for the address: nothing is signed, no transaction is sent, the network is not switched. */
export async function connectWallet(): Promise<ConnectResult> {
  const eth = provider();
  if (!eth) return "none";
  set({ busy: true });
  try {
    const list = (await eth.request({ method: "eth_requestAccounts" })) as string[];
    if (!list[0]) return "refused";
    remember(true);
    set({ account: list[0] });
    return "ok";
  } catch (e) {
    // 4001 = the visitor said no. -32002 = the wallet already shows a request.
    return (e as { code?: number }).code === -32002 ? "pending" : "refused";
  } finally {
    set({ busy: false });
  }
}

/** Forgets the address on this site. The permission inside the wallet stays as it is. */
export function disconnectWallet() {
  remember(false);
  set({ account: null });
}

export function connectNote(result: ConnectResult) {
  if (result === "none") return "No wallet found in this browser.";
  if (result === "pending") return "A request is already open in your wallet.";
  return null;
}

export const shortAddress = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
