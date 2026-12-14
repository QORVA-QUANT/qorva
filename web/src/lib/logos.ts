// Logos we host ourselves (web/public/logos) for assets whose pictures do not come with Montra's market
// data. Downloaded 2026-12-11 with the owner's OK and checked (plain SVG/PNG, no scripts, no outside
// links): HYPE and USDC from Hyperliquid's app, KNTQ, the three xStocks and MONTRA from CoinGecko, the
// EQX tokenized stocks from montramarkets.xyz/logos/assets. Each logo belongs to its issuer.

const LOGOS: Record<string, string> = {
  "0x0000000000000000000000000000000000000000": "/logos/hype.svg",
  "0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65": "/logos/usdc.svg",
  "0xe45a355d9e9cad2ad85f2d03e3ee3102a036acf0": "/logos/kntq.png",
  "0x063f7cc5339f92a5fd7baf3d22233044fda1f327": "/logos/montra.png",
  "0x11265018bf2d5a99fb71efae73ad670203c1df44": "/logos/wnvdax.png",
  "0x437c847644ff22cbcf0ea56896aa25504aad93b4": "/logos/wspyx.png",
  "0x9039ebd84ee2a0e198eb265e692390762995872c": "/logos/wqqqx.png",
  "0x7559191f12413d122493fe43de6d0b4544c6579f": "/logos/eqtsla.svg",
  "0x8264c91cedfe6cc078116083d5a3e198c16b1898": "/logos/eqspcx.svg",
  "0x529f5b123d6782f0a09f59587bc87d86adc65652": "/logos/eqant.svg",
  "0x5ceff5c7316067b81b537a9ae011d6882f0a558a": "/logos/eqnvda.svg",
  "0x60f8bf68d4b85cb9079fe68742edad328d35f004": "/logos/eqaapl.svg",
  "0x3adb8e7a4eda0a1581b59aa168aa5dbcb2880f51": "/logos/eqgoog.svg",
  "0x6a62e27ea23a933990e3b444cc23809314e9991b": "/logos/eqmeta.svg",
  "0x05a297057bc92cea0259d87901a65284e2e32026": "/logos/eqmsft.svg",
  "0xa98485140bc6d87c74b5fd59d11f086221cef0bc": "/logos/eqamzn.svg",
  "0x85854e22a602fff395240d0739d42e51f542018a": "/logos/eqmu.svg",
  "0xacc8303c19a7d686339304405e0519fc14f90b87": "/logos/eqspy.svg",
  "0x6c4a8a4712c8deb7d14b97a35c6e96d2e83ae1b7": "/logos/eqqqq.svg",
};

/** Our own logo for an address, if we host one. */
export const localLogo = (address?: string | null) => (address ? (LOGOS[address.toLowerCase()] ?? null) : null);
