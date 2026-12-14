// Off-chain mirror of QorvaFactory.predictVault (OpenZeppelin Clones, EIP-1167 + CREATE2).
import { concatHex, encodeAbiParameters, getContractAddress, keccak256, type Address, type Hex } from "viem";

export function vaultSalt(creator: Address, userSalt: Hex): Hex {
  return keccak256(encodeAbiParameters([{ type: "address" }, { type: "bytes32" }], [creator, userSalt]));
}

export function cloneInitCode(implementation: Address): Hex {
  return concatHex(["0x3d602d80600a3d3981f3363d3d373d3d3d363d73", implementation, "0x5af43d82803e903d91602b57fd5bf3"]);
}

/** Same result as `factory.predictVault(creator, userSalt)` on-chain. */
export function predictVaultAddress(factory: Address, implementation: Address, creator: Address, userSalt: Hex): Address {
  return getContractAddress({
    opcode: "CREATE2",
    from: factory,
    salt: vaultSalt(creator, userSalt),
    bytecodeHash: keccak256(cloneInitCode(implementation)),
  });
}
