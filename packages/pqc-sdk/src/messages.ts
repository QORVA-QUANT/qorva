// Seeds, payload hashes and message digests (docs/ARCHITECTURE.md sections 3.3 and 3.9).
import { encodeAbiParameters, keccak256, stringToBytes, type Address, type Hex } from "viem";

export const SEED_TAG: Hex = keccak256(stringToBytes("QORVA_WOTS_SEED_V1"));
export const MESSAGE_TAG: Hex = keccak256(stringToBytes("QORVA_WOTS_MESSAGE_V1"));

export const Action = {
  WithdrawHype: 1,
  WithdrawERC20: 2,
  UpdateFuelPolicy: 3,
  UpdateHotWallet: 4,
  UpdateBackup: 5,
  Unfreeze: 6,
  RotateRoot: 7,
  PanicSweep: 8,
  Activate: 9,
} as const;
export type ActionId = (typeof Action)[keyof typeof Action];

export const MAX_AMOUNT = (1n << 256n) - 1n;

export interface VaultContext {
  chainId: bigint;
  vault: Address;
  epoch: bigint;
}

export function seedFor(ctx: VaultContext): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "bytes32" }, { type: "uint256" }, { type: "address" }, { type: "uint256" }],
      [SEED_TAG, ctx.chainId, ctx.vault, ctx.epoch],
    ),
  );
}

export function messageDigest(
  ctx: VaultContext,
  leafIndex: number,
  action: ActionId,
  payloadHash: Hex,
  deadline: bigint,
): Hex {
  return keccak256(
    encodeAbiParameters(
      [
        { type: "bytes32" },
        { type: "uint256" },
        { type: "address" },
        { type: "uint256" },
        { type: "uint256" },
        { type: "uint256" },
        { type: "bytes32" },
        { type: "uint256" },
      ],
      [MESSAGE_TAG, ctx.chainId, ctx.vault, ctx.epoch, BigInt(leafIndex), BigInt(action), payloadHash, deadline],
    ),
  );
}

/** Payload hash for each action, exactly as the vault computes it. */
export const payload = {
  withdrawHype: (to: Address, amount: bigint): Hex =>
    keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [to, amount])),
  withdrawERC20: (token: Address, to: Address, amount: bigint): Hex =>
    keccak256(
      encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "uint256" }], [token, to, amount]),
    ),
  updateFuelPolicy: (capPerTx: bigint, capPerDay: bigint): Hex =>
    keccak256(encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }], [capPerTx, capPerDay])),
  updateHotWallet: (newHotWallet: Address): Hex =>
    keccak256(encodeAbiParameters([{ type: "address" }], [newHotWallet])),
  updateBackup: (newBackup: Address): Hex => keccak256(encodeAbiParameters([{ type: "address" }], [newBackup])),
  unfreeze: (): Hex => keccak256("0x"),
  rotateRoot: (newRoot: Hex): Hex => keccak256(encodeAbiParameters([{ type: "bytes32" }], [newRoot])),
  panicSweep: (tokens: readonly Address[]): Hex =>
    keccak256(encodeAbiParameters([{ type: "address[]" }], [tokens])),
  activate: (hotWallet: Address, backup: Address, capPerTx: bigint, capPerDay: bigint): Hex =>
    keccak256(
      encodeAbiParameters(
        [{ type: "address" }, { type: "address" }, { type: "uint256" }, { type: "uint256" }],
        [hotWallet, backup, capPerTx, capPerDay],
      ),
    ),
};
