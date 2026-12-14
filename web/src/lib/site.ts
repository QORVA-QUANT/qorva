// Where QORVA can be found and what it is built on: one place for the footers, the docs and the legal
// pages. An account with no link yet shows its icon as "coming soon" instead of a dead link.

export interface Social {
  id: "x" | "github" | "email";
  label: string;
  /** full link (https://… or mailto:…); empty until the account exists */
  href: string;
}

export const SOCIAL: Social[] = [
  { id: "x", label: "X", href: "" },
  { id: "github", label: "GitHub", href: "" },
  { id: "email", label: "Email", href: "" },
];

/** Where to report a security problem (mailto:…); empty until the address exists. */
export const SECURITY_CONTACT = "";

export const LEGAL = [
  { href: "/terms", label: "Terms" },
  { href: "/privacy", label: "Privacy" },
  { href: "/risk", label: "Risks" },
] as const;

/** The services QORVA's app works through. QORVA is not affiliated with any of them. */
export const BUILT_ON = [
  { name: "Elysium", role: "The chain QORVA runs on, and its own bridge to HyperEVM." },
  { name: "Montra", role: "Token launches, their markets and the market data on Trade." },
  { name: "Uniswap v4", role: "The pools, the Universal Router and Permit2 that Swap and Trade use." },
  { name: "Relay", role: "Bridge routes to and from other chains." },
  { name: "Hyperliquid", role: "The reference prices Swap checks a trade against." },
] as const;

export const LEGAL_UPDATED = "12 December 2026";
