// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {QorvaFactory} from "../src/QorvaFactory.sol";
import {QorvaVault} from "../src/QorvaVault.sol";
import {IQorvaVault} from "../src/interfaces/IQorvaVault.sol";
import {WotsRef} from "./utils/WotsRef.sol";

/// @notice Blueprint 13.1 "Cross-Language Test": everything in test/fixtures/vectors.json was made
///         by the TypeScript SDK (packages/pqc-sdk/scripts/make-fixtures.ts). Here the real
///         contracts must accept it, and the Solidity reference must reproduce it.
contract CrossLanguageTest is Test {
    string internal json;
    QorvaFactory internal factory;

    function setUp() public {
        // Must be the first contract this test deploys: the SDK predicted its address (nonce 1).
        factory = new QorvaFactory(makeAddr("owner"), makeAddr("treasury"), 0.15 ether, 0.15 ether);
        json = vm.readFile("test/fixtures/vectors.json");
        vm.warp(1_800_000_000);
    }

    function _addr(string memory key) internal view returns (address) {
        return vm.parseJsonAddress(json, key);
    }

    function _b32(string memory key) internal view returns (bytes32) {
        return vm.parseJsonBytes32(json, key);
    }

    function _uint(string memory key) internal view returns (uint256) {
        return vm.parseJsonUint(json, key);
    }

    function _proof(string memory key) internal view returns (IQorvaVault.WotsProof memory p) {
        p.leafIndex = uint8(vm.parseJsonUint(json, string.concat(key, ".leafIndex")));
        bytes32[] memory sig = vm.parseJsonBytes32Array(json, string.concat(key, ".signature"));
        bytes32[] memory path = vm.parseJsonBytes32Array(json, string.concat(key, ".authPath"));
        assertEq(sig.length, 67);
        assertEq(path.length, 8);
        for (uint256 i = 0; i < 67; i++) {
            p.signature[i] = sig[i];
        }
        for (uint256 i = 0; i < 8; i++) {
            p.authPath[i] = path[i];
        }
    }

    function _createVault() internal returns (QorvaVault vault) {
        QorvaFactory.VaultConfig memory cfg = QorvaFactory.VaultConfig({
            merkleRoot: _b32(".root0"),
            hotWallet: _addr(".hot"),
            backupAddress: _addr(".backup"),
            fuelCapPerTx: uint128(_uint(".capPerTx")),
            fuelCapPerDay: uint128(_uint(".capPerDay")),
            deadline: _uint(".deadline")
        });
        address creator = _addr(".creator");
        vm.deal(creator, 10 ether + 0.15 ether);
        vm.prank(creator);
        vault = QorvaVault(
            payable(factory.createVault{value: 10 ether + 0.15 ether}(cfg, _b32(".userSalt"), _proof(".activation")))
        );
    }

    function test_AddressesMatchSdkPrediction() public view {
        assertEq(block.chainid, _uint(".chainId"));
        assertEq(address(factory), _addr(".factory"), "factory address (SDK assumed nonce 1)");
        assertEq(factory.IMPLEMENTATION(), _addr(".implementation"));
        assertEq(factory.predictVault(_addr(".creator"), _b32(".userSalt")), _addr(".vault"), "predictVault");
    }

    function test_SolidityReferenceReproducesSdkKeys() public view {
        bytes32 seed0 =
            keccak256(abi.encode(keccak256("QORVA_WOTS_SEED_V1"), block.chainid, _addr(".vault"), uint256(0)));
        assertEq(seed0, _b32(".seed0"), "seed");
        uint256[] memory leaves = vm.parseJsonUintArray(json, ".sampleLeaves");
        bytes32[] memory hashes = vm.parseJsonBytes32Array(json, ".sampleLeafHashes");
        for (uint256 k = 0; k < leaves.length; k++) {
            assertEq(WotsRef.leafHash(_b32(".secret0"), seed0, leaves[k]), hashes[k], "leaf hash");
        }
    }

    /// The SDK's activation signature is accepted by the factory and vault: keys, seed, digest,
    /// payload and Merkle path all agree bit for bit.
    function test_SdkActivationCreatesVault() public {
        QorvaVault vault = _createVault();
        assertEq(address(vault), _addr(".vault"));
        assertEq(vault.merkleRoot(), _b32(".root0"));
        assertEq(vault.wotsSeed(), _b32(".seed0"));
        assertTrue(vault.isLeafUsed(0));
    }

    function test_SdkActionsExecute() public {
        QorvaVault vault = _createVault();
        address payable alice = payable(_addr(".alice"));
        uint256 deadline = _uint(".deadline");

        // Leaf 1: withdraw 3 HYPE.
        vault.masterWithdrawHype(alice, 3 ether, deadline, _proof(".withdraw"));
        assertEq(alice.balance, 3 ether);

        // Leaf 240: panic sweep (no tokens) sends the rest to backup and freezes.
        address[] memory none = new address[](0);
        vault.executePanicSweep(none, deadline, _proof(".panic"));
        assertTrue(vault.frozen());
        assertEq(_addr(".backup").balance, 7 ether);

        // Rotation signed by both trees.
        vault.rotateMerkleRoot(_b32(".root1"), deadline, _proof(".rotation"), _proof(".rotationNew"));
        assertEq(vault.epoch(), 1);
        assertEq(vault.merkleRoot(), _b32(".root1"));
        assertEq(vault.wotsSeed(), _b32(".seed1"));

        // Epoch-1 withdrawal of "everything" (amount = max) with the new tree.
        vm.deal(address(vault), 2 ether);
        vault.masterWithdrawHype(alice, type(uint256).max, deadline, _proof(".withdrawEpoch1"));
        assertEq(alice.balance, 5 ether);
    }

    function test_PayloadsAndDigestsMatch() public {
        QorvaVault vault = _createVault();
        address alice = _addr(".alice");
        address token = _addr(".token");
        address[] memory tokens = new address[](2);
        tokens[0] = token;
        tokens[1] = alice;

        bytes32[9] memory expected = [
            keccak256(abi.encode(alice, uint256(123))),
            keccak256(abi.encode(token, alice, uint256(456))),
            keccak256(abi.encode(uint256(1), uint256(2))),
            keccak256(abi.encode(alice)),
            keccak256(abi.encode(alice)),
            keccak256(""),
            keccak256(abi.encode(_b32(".root1"))),
            keccak256(abi.encode(tokens)),
            keccak256(abi.encode(_addr(".hot"), _addr(".backup"), _uint(".capPerTx"), _uint(".capPerDay")))
        ];
        string[9] memory names = [
            "withdrawHype",
            "withdrawERC20",
            "updateFuelPolicy",
            "updateHotWallet",
            "updateBackup",
            "unfreeze",
            "rotateRoot",
            "panicSweep",
            "activate"
        ];
        bytes32[] memory digests = vm.parseJsonBytes32Array(json, ".payloadDigests");
        for (uint256 i = 0; i < 9; i++) {
            bytes32 sdkPayload = _b32(string.concat(".payloads.", names[i]));
            assertEq(sdkPayload, expected[i], names[i]);
            assertEq(vault.messageDigest(2, i + 1, sdkPayload, 777), digests[i], string.concat("digest ", names[i]));
        }
    }
}
