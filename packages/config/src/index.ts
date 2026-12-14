// Elysium mainnet config checked in Fase 0 (docs/PHASE0.md), known tokens, QORVA addresses.
import { defineChain, type Address } from "viem";

export const elysium = defineChain({
  id: 99901,
  name: "Elysium",
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
  rpcUrls: {
    default: { http: ["https://rpc.elysium.kinetiq.xyz"] },
  },
  blockExplorers: {
    default: { name: "Elysium Explorer", url: "https://elysium.kinetiq.xyz/explorer" },
  },
  // Multicall3 at its usual address (3,808 bytes of code on Elysium, checked 2026-12-10; LINTEL uses it too).
  contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } },
});

/**
 * Batch JSON-RPC was refused (-32017) on 2026-12-09 and accepted on 2026-12-10, so clients use
 * `batch: false` (docs/PHASE0.md).
 */
export const RPC_BATCH = false;

export const KNOWN_TOKENS: Record<string, Address> = {
  WHYPE: "0xbA876237B0F021A6c6D852d6c26E107997cC5E81",
};

export interface QorvaDeployment {
  chainId: number;
  factory: Address;
  implementation: Address;
  /** Elysium L2 block of the factory deployment (from the receipt, not EVM block.number). */
  deployBlock: number;
}

/** Filled from contracts/deployments/<chainId>.json after the owner deploys. Empty = not deployed. */
export const deployments: Partial<Record<number, QorvaDeployment>> = {
  // Elysium mainnet, deployed by the owner 2026-12-12 (tx 0x70c0789b…2a30, contracts/deployments/99901.json).
  // Owner and treasury 0xa1C3FEB8709e2aFAc8f6F92d8De85be4A17Dade3; creation fee 0.15 HYPE, max 0.15.
  99901: {
    chainId: 99901,
    factory: "0xdcb4d8B4F41bb132C4e3951F86427353667f6d2f",
    implementation: "0x4CBaf1AF19513fE746883E8bA356Cc02D91E5D44",
    deployBlock: 23325488,
  },
};
