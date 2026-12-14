"use client";

import { useEffect, useState } from "react";
import type { Address } from "viem";
import { fuelFor, type Fuel } from "./trade";

// One Fuel Tank read per wallet, shared by the gauge, the trade panel and the wallet tools. A trade
// calls refreshFuel(), and every reader loads it again.

const cache = new Map<string, { at: number; p: Promise<Fuel> }>();
const EVENT = "qorva:fuel";

function load(account: Address, force: boolean) {
  const key = account.toLowerCase();
  const hit = cache.get(key);
  if (!force && hit && Date.now() - hit.at < 15_000) return hit.p;
  const p = fuelFor(account).catch((): Fuel => ({ status: "none" }));
  cache.set(key, { at: Date.now(), p });
  return p;
}

/** Asks every Fuel Tank reader on the page to read the chain again (after a trade or a send). */
export function refreshFuel() {
  cache.clear();
  window.dispatchEvent(new Event(EVENT));
}

export function useFuel(account: Address | null) {
  const [fuel, setFuel] = useState<Fuel | null>(null);
  const [n, setN] = useState(0);

  useEffect(() => {
    const again = () => setN((x) => x + 1);
    window.addEventListener(EVENT, again);
    return () => window.removeEventListener(EVENT, again);
  }, []);

  useEffect(() => {
    if (!account) {
      setFuel(null);
      return;
    }
    let live = true;
    load(account, n > 0).then((f) => live && setFuel(f));
    return () => {
      live = false;
    };
  }, [account, n]);

  return fuel;
}
