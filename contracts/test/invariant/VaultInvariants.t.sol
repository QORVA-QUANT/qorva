// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {QorvaTestBase} from "../utils/QorvaTestBase.sol";
import {TestTree} from "../utils/WotsRef.sol";
import {MockERC20} from "../utils/Mocks.sol";
import {QorvaFactory} from "../../src/QorvaFactory.sol";
import {QorvaVault} from "../../src/QorvaVault.sol";
import {IQorvaVault} from "../../src/interfaces/IQorvaVault.sol";
import {VaultHandler} from "./VaultHandler.sol";
import {console} from "forge-std/console.sol";

/// @notice Blueprint 9.4 invariants. Default profile: 256 runs x depth 100. Deep profile (once
///         before mainnet): 2,500 runs x depth 100 = 250,000 calls.
contract VaultInvariants is QorvaTestBase {
    VaultHandler internal handler;
    MockERC20 internal token;
    QorvaVault internal other;
    uint256 internal constant TOKEN_START = 1_000 ether;
    uint256 internal constant REGULAR_KEYS = 60;

    /// @dev Leaves 0..60 get real keys here (leaf 0 activates the vault), enough heavy-lane actions per run.
    function realLeaves() internal pure override returns (uint256[] memory r) {
        r = new uint256[](REGULAR_KEYS + 1);
        for (uint256 i = 0; i <= REGULAR_KEYS; i++) {
            r[i] = i;
        }
    }

    function setUp() public override {
        super.setUp();
        token = new MockERC20("MONTRA-TEST");
        token.mint(address(vault), TOKEN_START);

        // A second vault from the same secret, for cross-vault replay attempts.
        bytes32 salt2 = keccak256("salt-2");
        address predicted = factory.predictVault(creator, salt2);
        TestTree t2 = new TestTree(SECRET0, seedOf(predicted, 0), realLeaves(), false);
        QorvaFactory.VaultConfig memory cfg = QorvaFactory.VaultConfig({
            merkleRoot: t2.root(),
            hotWallet: hot,
            backupAddress: backup,
            fuelCapPerTx: CAP_TX,
            fuelCapPerDay: CAP_DAY,
            deadline: soon()
        });
        IQorvaVault.WotsProof memory act = t2.proof(0, activationDigest(predicted, cfg, 0));
        vm.deal(creator, FEE + 50 ether);
        vm.prank(creator);
        other = QorvaVault(payable(factory.createVault{value: FEE + 50 ether}(cfg, salt2, act)));

        uint256[] memory leaves = new uint256[](REGULAR_KEYS);
        for (uint256 i = 0; i < REGULAR_KEYS; i++) {
            leaves[i] = i + 1;
        }
        handler = new VaultHandler(vault, other, tree, token, hot, DEPOSIT, leaves);
        targetContract(address(handler));
    }

    /// Fast lane never exceeds fuelCapPerTx per call or fuelCapPerDay per 24-hour period.
    function invariant_FuelWithinCaps() public view {
        assertEq(handler.fuelOverCap(), 0);
    }

    /// The model of the fuel tank and the contract always agree (no unexpected success or revert).
    function invariant_FuelMatchesModel() public view {
        assertEq(handler.fuelModelMismatch(), 0);
    }

    /// While frozen, withdrawFuel always reverts.
    function invariant_FrozenBlocksFuel() public view {
        assertEq(handler.fuelWhileFrozen(), 0);
    }

    /// Only the hot wallet can use the fast lane.
    function invariant_OnlyHotWalletFuels() public view {
        assertEq(handler.strangerFuelSucceeded(), 0);
    }

    /// The hot wallet never gets a single token unit; tokens only leave through the heavy lane.
    function invariant_TokensOnlyLeaveByMaster() public view {
        assertEq(token.balanceOf(hot), 0);
        assertEq(token.balanceOf(address(vault)), TOKEN_START - handler.tokenOutMaster());
    }

    /// Every wei of HYPE is accounted for: nothing leaves except fuel and master withdrawals.
    function invariant_HypeAccounting() public view {
        assertEq(address(vault).balance, handler.hypeIn() - handler.hypeOutFuel() - handler.hypeOutMaster());
    }

    /// A leaf can never be used twice on the same root.
    function invariant_NoLeafReplay() public view {
        assertEq(handler.replaySucceeded(), 0);
    }

    /// A valid signature for vault A never works on vault B.
    function invariant_NoCrossVaultReplay() public view {
        assertEq(handler.crossVaultSucceeded(), 0);
    }

    /// Prints how much each run really did (visible with -vv and few runs).
    function afterInvariant() public view {
        console.log("fuel ok:", handler.fuelOk(), "master ok:", handler.masterOk());
        console.log("leaves left:", handler.regularLeavesLeft(), "frozen:", vault.frozen() ? 1 : 0);
    }

    /// Factory and treasury hold nothing and have no path to vault funds.
    function invariant_FactoryHoldsNothing() public view {
        assertEq(address(factory).balance, 0);
        assertEq(token.balanceOf(address(factory)), 0);
        assertEq(token.balanceOf(treasury), 0);
    }
}
