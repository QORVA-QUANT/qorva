import type { Address } from "viem";

/**
 * Elysium's canonical bridge. On HyperEVM: the rollup and the contracts it names (checked on chain
 * 2026-12-11: rollup.chainId() = 99901, inbox.bridge() = rollup.bridge(), bridge.rollup() = rollup;
 * docs/BRIDGE-PLAN.md). On Elysium: Arbitrum's precompiles.
 */
export const BRIDGE = {
  rollup: "0x508C173dFe5F737B3493195Bf785d71fA76fD217",
  inbox: "0xce59f8B65ad41C9DAE4c07A0571a39824bD92cff",
  bridge: "0x503D572157113fAaaD4DbeD2647Bb10b949216B6",
  outbox: "0xeC6B106DfA14428FE5Eec2a4065a7be599f02728",
  arbSys: "0x0000000000000000000000000000000000000064",
  nodeInterface: "0x00000000000000000000000000000000000000C8",
} as const satisfies Record<string, Address>;
