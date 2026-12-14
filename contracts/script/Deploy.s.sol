// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {QorvaFactory} from "../src/QorvaFactory.sol";
import {QorvaVault} from "../src/QorvaVault.sol";

/// @notice Deploys QorvaFactory (which deploys the QorvaVault implementation) and writes
///         deployments/<chainId>.json. The owner runs this with their own Foundry keystore:
///
///   QORVA_OWNER=0x... QORVA_TREASURY=0x... QORVA_FEE_WEI=150000000000000000 \
///   QORVA_MAX_FEE_WEI=150000000000000000 \
///   forge script script/Deploy.s.sol --rpc-url elysium --account <keystore-name> --broadcast
///
/// Nothing here reads or needs a private key; the keystore stays with the owner.
contract Deploy is Script {
    function run() external returns (QorvaFactory factory) {
        address owner = vm.envAddress("QORVA_OWNER");
        address treasury = vm.envAddress("QORVA_TREASURY");
        uint256 fee = vm.envUint("QORVA_FEE_WEI");
        uint256 maxFee = vm.envUint("QORVA_MAX_FEE_WEI");
        require(fee <= maxFee, "fee above max");
        require(maxFee <= 1 ether, "max fee looks wrong (above 1 HYPE)");

        vm.startBroadcast();
        factory = new QorvaFactory(owner, treasury, fee, maxFee);
        vm.stopBroadcast();

        address implementation = factory.IMPLEMENTATION();
        require(QorvaVault(payable(implementation)).FACTORY() == address(factory), "implementation factory");
        require(factory.owner() == owner && factory.treasury() == treasury, "factory config");

        console.log("QorvaFactory:", address(factory));
        console.log("QorvaVault implementation:", implementation);

        string memory key = "deployment";
        // No deploy block here: on Elysium `block.number` is the HyperEVM block, not the L2 block that
        // eth_getLogs needs. Take it from the receipt in broadcast/Deploy.s.sol/99901/run-latest.json.
        vm.serializeUint(key, "chainId", block.chainid);
        vm.serializeAddress(key, "factory", address(factory));
        vm.serializeAddress(key, "implementation", implementation);
        vm.serializeAddress(key, "owner", owner);
        vm.serializeAddress(key, "treasury", treasury);
        vm.serializeUint(key, "creationFee", fee);
        string memory out = vm.serializeUint(key, "maxCreationFee", maxFee);
        vm.writeJson(out, string.concat("deployments/", vm.toString(block.chainid), ".json"));
    }
}
