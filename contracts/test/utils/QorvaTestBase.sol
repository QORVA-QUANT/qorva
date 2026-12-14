// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {QorvaFactory} from "../../src/QorvaFactory.sol";
import {QorvaVault} from "../../src/QorvaVault.sol";
import {IQorvaVault} from "../../src/interfaces/IQorvaVault.sol";
import {TestTree, WotsRef} from "./WotsRef.sol";

/// @notice Shared setup: a factory, one vault with a funded balance and a test tree.
abstract contract QorvaTestBase is Test {
    bytes32 internal constant SEED_TAG = keccak256("QORVA_WOTS_SEED_V1");
    bytes32 internal constant MESSAGE_TAG = keccak256("QORVA_WOTS_MESSAGE_V1");

    uint256 internal constant FEE = 0.15 ether;
    uint256 internal constant ACTIVATION_LEAF = 0;

    address internal owner = makeAddr("owner");
    address internal treasury = makeAddr("treasury");
    address internal creator = makeAddr("creator");
    address internal hot = makeAddr("hot");
    address internal backup = makeAddr("backup");
    address internal relayer = makeAddr("relayer");
    address internal stranger = makeAddr("stranger");

    bytes32 internal constant SALT = keccak256("salt-1");
    bytes32 internal constant SECRET0 = keccak256("qorva test secret epoch 0");
    bytes32 internal constant SECRET1 = keccak256("qorva test secret epoch 1");

    uint128 internal constant CAP_TX = 2 ether;
    uint128 internal constant CAP_DAY = 5 ether;
    uint256 internal constant DEPOSIT = 100 ether;

    QorvaFactory internal factory;
    QorvaVault internal vault;
    TestTree internal tree;

    function setUp() public virtual {
        vm.warp(1_800_000_000);
        factory = new QorvaFactory(owner, treasury, FEE, FEE);
        address predicted = factory.predictVault(creator, SALT);
        tree = new TestTree(SECRET0, seedOf(predicted, 0), realLeaves(), false);

        QorvaFactory.VaultConfig memory cfg = QorvaFactory.VaultConfig({
            merkleRoot: tree.root(),
            hotWallet: hot,
            backupAddress: backup,
            fuelCapPerTx: CAP_TX,
            fuelCapPerDay: CAP_DAY,
            deadline: block.timestamp + 1 hours
        });
        IQorvaVault.WotsProof memory activation =
            tree.proof(ACTIVATION_LEAF, activationDigest(predicted, cfg, ACTIVATION_LEAF));

        vm.deal(creator, FEE + DEPOSIT);
        vm.prank(creator);
        vault = QorvaVault(payable(factory.createVault{value: FEE + DEPOSIT}(cfg, SALT, activation)));
        assertEq(address(vault), predicted, "vault at predicted address");
    }

    /// @dev Leaves with real keys in the default test tree.
    function realLeaves() internal pure virtual returns (uint256[] memory r) {
        r = new uint256[](20);
        uint256[20] memory list =
            [uint256(0), 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 238, 239, 240, 241, 251, 252, 253, 254, 255];
        for (uint256 i = 0; i < 20; i++) {
            r[i] = list[i];
        }
    }

    // ---------------------------------------------------------------- spec helpers (independent of the vault)

    function seedOf(address v, uint256 ep) internal view returns (bytes32) {
        return keccak256(abi.encode(SEED_TAG, block.chainid, v, ep));
    }

    function digestOf(address v, uint256 ep, uint256 leaf, uint256 action, bytes32 payloadHash, uint256 deadline)
        internal
        view
        returns (bytes32)
    {
        return keccak256(abi.encode(MESSAGE_TAG, block.chainid, v, ep, leaf, action, payloadHash, deadline));
    }

    function activationDigest(address v, QorvaFactory.VaultConfig memory cfg, uint256 leaf)
        internal
        view
        returns (bytes32)
    {
        bytes32 payloadHash = keccak256(
            abi.encode(cfg.hotWallet, cfg.backupAddress, uint256(cfg.fuelCapPerTx), uint256(cfg.fuelCapPerDay))
        );
        return digestOf(v, 0, leaf, 9, payloadHash, cfg.deadline);
    }

    /// @dev Signs an action on the current tree of `vault`.
    function signWith(TestTree t, uint256 leaf, uint256 action, bytes32 payloadHash, uint256 deadline)
        internal
        view
        returns (IQorvaVault.WotsProof memory)
    {
        bytes32 digest = digestOf(address(vault), vault.epoch(), leaf, action, payloadHash, deadline);
        return t.proof(leaf, digest);
    }

    function sign(uint256 leaf, uint256 action, bytes32 payloadHash, uint256 deadline)
        internal
        view
        returns (IQorvaVault.WotsProof memory)
    {
        return signWith(tree, leaf, action, payloadHash, deadline);
    }

    function soon() internal view returns (uint256) {
        return block.timestamp + 10 minutes;
    }

    function emptyPayload() internal pure returns (bytes32) {
        return keccak256("");
    }
}
