// Calldata builders for every vault and factory function. Any wallet (or a relayer) can send these.
import { encodeFunctionData, type Address, type Hex } from "viem";
import { qorvaFactoryAbi, qorvaVaultAbi } from "./abi.ts";
import type { WotsProof } from "./keyring.ts";

type Sig67 = readonly [Hex, ...Hex[]] & { length: 67 };
type Path8 = readonly [Hex, Hex, Hex, Hex, Hex, Hex, Hex, Hex];

/** Checks the shape and converts to the ABI tuple form viem expects. */
export function toAbiProof(p: WotsProof) {
  if (p.signature.length !== 67 || p.authPath.length !== 8) throw new Error("bad proof shape");
  if (!Number.isInteger(p.leafIndex) || p.leafIndex < 0 || p.leafIndex > 255) throw new Error("bad leaf index");
  return {
    leafIndex: p.leafIndex,
    signature: p.signature as unknown as Sig67,
    authPath: p.authPath as unknown as Path8,
  };
}

export interface VaultConfig {
  merkleRoot: Hex;
  hotWallet: Address;
  backupAddress: Address;
  fuelCapPerTx: bigint;
  fuelCapPerDay: bigint;
  deadline: bigint;
}

/* eslint-disable @typescript-eslint/no-explicit-any -- fixed-size tuples are checked by toAbiProof */
const enc = (abi: any, functionName: string, args: unknown[]): Hex =>
  encodeFunctionData({ abi, functionName, args } as any);

export const calldata = {
  createVault: (cfg: VaultConfig, userSalt: Hex, activation: WotsProof): Hex =>
    enc(qorvaFactoryAbi, "createVault", [cfg, userSalt, toAbiProof(activation)]),
  withdrawFuel: (amount: bigint, to: Address): Hex => enc(qorvaVaultAbi, "withdrawFuel", [amount, to]),
  freeze: (): Hex => enc(qorvaVaultAbi, "freeze", []),
  masterWithdrawHype: (to: Address, amount: bigint, deadline: bigint, proof: WotsProof): Hex =>
    enc(qorvaVaultAbi, "masterWithdrawHype", [to, amount, deadline, toAbiProof(proof)]),
  masterWithdrawERC20: (token: Address, to: Address, amount: bigint, deadline: bigint, proof: WotsProof): Hex =>
    enc(qorvaVaultAbi, "masterWithdrawERC20", [token, to, amount, deadline, toAbiProof(proof)]),
  updateFuelPolicy: (capPerTx: bigint, capPerDay: bigint, deadline: bigint, proof: WotsProof): Hex =>
    enc(qorvaVaultAbi, "updateFuelPolicy", [capPerTx, capPerDay, deadline, toAbiProof(proof)]),
  updateHotWallet: (newHotWallet: Address, deadline: bigint, proof: WotsProof): Hex =>
    enc(qorvaVaultAbi, "updateHotWallet", [newHotWallet, deadline, toAbiProof(proof)]),
  updateBackupAddress: (newBackup: Address, deadline: bigint, proof: WotsProof): Hex =>
    enc(qorvaVaultAbi, "updateBackupAddress", [newBackup, deadline, toAbiProof(proof)]),
  unfreeze: (deadline: bigint, proof: WotsProof): Hex => enc(qorvaVaultAbi, "unfreeze", [deadline, toAbiProof(proof)]),
  rotateMerkleRoot: (newRoot: Hex, deadline: bigint, proof: WotsProof, newTreeProof: WotsProof): Hex =>
    enc(qorvaVaultAbi, "rotateMerkleRoot", [newRoot, deadline, toAbiProof(proof), toAbiProof(newTreeProof)]),
  executePanicSweep: (tokens: readonly Address[], deadline: bigint, proof: WotsProof): Hex =>
    enc(qorvaVaultAbi, "executePanicSweep", [tokens, deadline, toAbiProof(proof)]),
};
