// The assets Swap offers before anyone searches. Official: Elysium's native HYPE, Kinetiq's KNTQ and
// USDC. Stocks: tokenized shares, their addresses taken from Montra's public list and each one checked
// on chain by us (symbol, name, decimals; docs/SWAP-PLAN.md section 4). We are not their issuer, so the
// page says "checked on chain", not "official". Montra tokens come from Montra's API at run time, and any
// other token can be pasted by address ("not reviewed").

import { getAddress, zeroAddress, type Address } from "viem";

export type SwapGroup = "official" | "stock" | "montra" | "other";

export interface SwapToken {
  address: Address;
  symbol: string;
  name: string;
  decimals: number;
  group: SwapGroup;
  image?: string | null;
  /** Hyperliquid spot market for the price check ("@107"), or "usd" for a dollar stablecoin */
  market?: string;
  /** a dollar price from Montra's market data, for tokens with no Hyperliquid market */
  usd?: number | null;
}

const t = (
  address: string,
  symbol: string,
  name: string,
  decimals: number,
  group: SwapGroup,
  market?: string,
): SwapToken => ({
  address: address === zeroAddress ? zeroAddress : getAddress(address),
  symbol,
  name,
  decimals,
  group,
  market,
});

export const HYPE = t(zeroAddress, "HYPE", "Hyperliquid", 18, "official", "@107");
export const KNTQ = t("0xe45a355d9e9cad2ad85f2d03e3ee3102a036acf0", "KNTQ", "Kinetiq", 18, "official", "@334");
export const USDC = t("0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65", "USDC", "USD Coin", 6, "official", "usd");

export const OFFICIAL: SwapToken[] = [HYPE, KNTQ, USDC];

/** Hubs a two-pool route may pass through. */
export const HUBS: SwapToken[] = [HYPE, KNTQ, USDC];

export const STOCKS: SwapToken[] = [
  t("0x11265018bF2d5a99fb71EFaE73aD670203C1dF44", "wNVDAx", "Wrapped NVIDIA xStock", 18, "stock", "@702"),
  t("0x437c847644ff22Cbcf0eA56896aA25504Aad93b4", "wSPYx", "Wrapped SP500 xStock", 18, "stock", "@703"),
  t("0x9039Ebd84eE2a0e198EB265E692390762995872C", "wQQQx", "Wrapped Nasdaq xStock", 18, "stock", "@704"),
  t("0x7559191F12413d122493Fe43dE6d0B4544C6579F", "EQTSLA", "EQX Tokenized TSLA", 8, "stock", "@1156"),
  t("0x8264c91CedFE6CC078116083d5a3e198c16B1898", "EQSPCX", "EQX Tokenized SPCX", 8, "stock", "@1163"),
  t("0x529F5B123D6782f0A09f59587Bc87D86aDC65652", "EQANT", "EQX Tokenized ANT", 8, "stock", "@1190"),
  t("0x5CeFf5C7316067b81B537a9aE011d6882f0A558A", "EQNVDA", "EQX Tokenized NVDA", 8, "stock"),
  t("0x60F8bf68d4B85CB9079FE68742edAd328d35f004", "EQAAPL", "EQX Tokenized AAPL", 8, "stock"),
  t("0x3ADb8e7a4EDa0A1581b59AA168Aa5dbCB2880f51", "EQGOOG", "EQX Tokenized GOOGL", 8, "stock"),
  t("0x6a62E27ea23a933990e3B444cC23809314E9991B", "EQMETA", "EQX Tokenized META", 8, "stock"),
  t("0x05a297057bC92CeA0259D87901a65284E2E32026", "EQMSFT", "EQX Tokenized MSFT", 8, "stock"),
  t("0xA98485140Bc6d87C74B5fd59D11F086221Cef0bC", "EQAMZN", "EQX Tokenized AMZN", 8, "stock"),
  t("0x85854E22a602FFF395240d0739D42E51f542018a", "EQMU", "EQX Tokenized MU", 8, "stock"),
  t("0xacC8303c19a7D686339304405E0519fC14f90b87", "EQSPY", "EQX Tokenized SPY", 8, "stock"),
  t("0x6c4a8a4712c8dEB7d14b97A35c6e96d2e83aE1b7", "EQQQQ", "EQX Tokenized QQQ", 8, "stock"),
];

const KNOWN = new Map([...OFFICIAL, ...STOCKS].map((x) => [x.address.toLowerCase(), x]));

/** Our own entry for an address, if it is one of the listed assets. */
export const listed = (address: string) => KNOWN.get(address.toLowerCase()) ?? null;

export const isNative = (address: Address) => address === zeroAddress;
