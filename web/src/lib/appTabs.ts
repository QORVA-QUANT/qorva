/** The four app areas beside the vault, in the order the app bar shows them. */
export const APP_TABS = [
  { id: "trade", label: "Trade", line: "Trade from the Fuel Tank. The vault stays shut." },
  { id: "swap", label: "Swap", line: "Swap tokens without opening the vault." },
  { id: "bridge", label: "Bridge", line: "Bring assets over to Elysium." },
  { id: "launch", label: "Launch", line: "Launch a token on Elysium." },
] as const;

export type AppTabId = (typeof APP_TABS)[number]["id"];

export const appHref = (id: AppTabId) => `/${id}`;

/** Where "Open app" lands: the vault, with the free scanner. */
export const APP_HOME = "/vault";
