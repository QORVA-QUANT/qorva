// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {CommonBase} from "forge-std/Base.sol";
import {StdCheats} from "forge-std/StdCheats.sol";
import {StdUtils} from "forge-std/StdUtils.sol";
import {QorvaVault} from "../../src/QorvaVault.sol";
import {IQorvaVault} from "../../src/interfaces/IQorvaVault.sol";
import {TestTree} from "../utils/WotsRef.sol";
import {MockERC20} from "../utils/Mocks.sol";

/// @notice Drives one vault with random fast-lane and heavy-lane calls and keeps a model of what
///         must be true. Any surprise is counted in a ghost "violations" variable.
contract VaultHandler is CommonBase, StdCheats, StdUtils {
    bytes32 internal constant MESSAGE_TAG = keccak256("QORVA_WOTS_MESSAGE_V1");

    QorvaVault public immutable vault;
    QorvaVault public immutable otherVault;
    TestTree public immutable tree;
    MockERC20 public immutable token;
    address public immutable hot;
    address public immutable stranger;

    uint256[] internal regularLeaves;
    uint256 internal nextRegular;
    IQorvaVault.WotsProof internal lastProof;
    bool internal hasLastProof;
    address payable internal lastTo;
    uint256 internal lastAmount;
    uint256 internal lastDeadline;

    // Model of the fuel period (mirrors the contract; committed only when a withdrawal succeeds).
    uint256 public modelStart;
    uint256 public modelSpent;

    // Accounting ghosts.
    uint256 public hypeIn;
    uint256 public hypeOutFuel;
    uint256 public hypeOutMaster;
    uint256 public tokenOutMaster;

    // Violations: must all stay zero.
    uint256 public fuelOverCap;
    uint256 public fuelWhileFrozen;
    uint256 public fuelModelMismatch;
    uint256 public strangerFuelSucceeded;
    uint256 public replaySucceeded;
    uint256 public crossVaultSucceeded;

    // Coverage counters (to see the handler really exercised things).
    uint256 public fuelOk;
    uint256 public masterOk;

    address payable[3] internal recipients;

    constructor(
        QorvaVault vault_,
        QorvaVault otherVault_,
        TestTree tree_,
        MockERC20 token_,
        address hot_,
        uint256 initialHype,
        uint256[] memory leaves
    ) {
        vault = vault_;
        otherVault = otherVault_;
        tree = tree_;
        token = token_;
        hot = hot_;
        stranger = makeAddr("handler-stranger");
        hypeIn = initialHype;
        recipients[0] = payable(makeAddr("r0"));
        recipients[1] = payable(makeAddr("r1"));
        recipients[2] = payable(makeAddr("r2"));
        for (uint256 i = 0; i < leaves.length; i++) {
            regularLeaves.push(leaves[i]);
        }
    }

    // ---------------------------------------------------------------- fast lane

    function withdrawFuel(uint256 amount, uint256 who) external {
        // Mostly within the per-tx cap (to reach the daily cap), sometimes above it.
        uint256 capTx = vault.fuelCapPerTx();
        uint256 hi = (who % 4 == 0 || capTx == 0) ? capTx * 2 + 1 : capTx;
        amount = bound(amount, 1, hi);
        address payable to = recipients[who % 3];

        bool frozen = vault.frozen();
        uint256 start = modelStart;
        uint256 spent = modelSpent;
        if (block.timestamp >= start + 24 hours) {
            start = block.timestamp;
            spent = 0;
        }
        bool expectOk = !frozen && amount <= vault.fuelCapPerTx() && spent + amount <= vault.fuelCapPerDay()
            && amount <= address(vault).balance;

        vm.prank(hot);
        try vault.withdrawFuel(amount, to) {
            if (frozen) fuelWhileFrozen++;
            if (!expectOk) fuelModelMismatch++;
            if (amount > vault.fuelCapPerTx() || spent + amount > vault.fuelCapPerDay()) fuelOverCap++;
            modelStart = start;
            modelSpent = spent + amount;
            hypeOutFuel += amount;
            fuelOk++;
        } catch {
            if (expectOk) fuelModelMismatch++;
        }
    }

    function strangerFuel(uint256 amount) external {
        amount = bound(amount, 1, 1 ether);
        vm.prank(stranger);
        try vault.withdrawFuel(amount, payable(stranger)) {
            strangerFuelSucceeded++;
        } catch {}
    }

    /// @dev Rare on purpose (1 in 8), so most of a run exercises the fuel tank, not a frozen vault.
    function freeze(uint256 dice) external {
        if (dice % 8 != 0) return;
        vm.prank(hot);
        vault.freeze();
    }

    function warp(uint256 secs) external {
        secs = bound(secs, 0, 30 hours);
        vm.warp(block.timestamp + secs);
    }

    function deposit(uint256 amount) external {
        amount = bound(amount, 1, 50 ether);
        vm.deal(address(this), amount);
        (bool ok,) = address(vault).call{value: amount}("");
        require(ok, "deposit");
        hypeIn += amount;
    }

    // ---------------------------------------------------------------- heavy lane

    function masterWithdrawHype(uint256 amount, uint256 who) external {
        if (who % 3 != 0) return; // heavy-lane calls are rarer, so a run keeps keys and a funded tank
        (bool have, uint256 leaf) = _takeLeaf();
        if (!have) return;
        uint256 balance = address(vault).balance;
        // Mostly small withdrawals so the fuel tank keeps a balance; sometimes more than the balance.
        amount = who % 10 == 0 ? bound(amount, 1, balance + 1 ether) : bound(amount, 1, balance / 20 + 1);
        address payable to = recipients[who % 3];
        uint256 d = block.timestamp + 10 minutes;
        IQorvaVault.WotsProof memory p = _sign(leaf, 1, keccak256(abi.encode(to, amount)), d);
        vault.masterWithdrawHype(to, amount, d, p);
        if (amount <= balance) {
            hypeOutMaster += amount;
            masterOk++;
        }
        _remember(p, to, amount, d);
        _tryReplay();
    }

    function masterWithdrawToken(uint256 amount, uint256 who) external {
        if (who % 3 != 0) return;
        (bool have, uint256 leaf) = _takeLeaf();
        if (!have) return;
        uint256 balance = token.balanceOf(address(vault));
        amount = bound(amount, 1, balance + 1 ether);
        address to = recipients[who % 3];
        uint256 d = block.timestamp + 10 minutes;
        IQorvaVault.WotsProof memory p = _sign(leaf, 2, keccak256(abi.encode(address(token), to, amount)), d);
        vault.masterWithdrawERC20(address(token), to, amount, d, p);
        if (amount <= balance) {
            tokenOutMaster += amount;
            masterOk++;
        }
    }

    function unfreeze() external {
        if (!vault.frozen()) return;
        (bool have, uint256 leaf) = _takeLeaf();
        if (!have) return;
        uint256 d = block.timestamp + 10 minutes;
        vault.unfreeze(d, _sign(leaf, 6, keccak256(""), d));
    }

    function updateFuelPolicy(uint256 capTx, uint256 capDay) external {
        if (capTx % 4 != 0) return;
        (bool have, uint256 leaf) = _takeLeaf();
        if (!have) return;
        capDay = bound(capDay, 0, 20 ether);
        capTx = bound(capTx, 0, capDay);
        uint256 d = block.timestamp + 10 minutes;
        vault.updateFuelPolicy(capTx, capDay, d, _sign(leaf, 3, keccak256(abi.encode(capTx, capDay)), d));
    }

    /// @dev Replays the last heavy-lane proof on the other vault: must always fail.
    function crossVaultReplay() external {
        if (!hasLastProof) return;
        try otherVault.masterWithdrawHype(lastTo, lastAmount, lastDeadline, lastProof) {
            crossVaultSucceeded++;
        } catch {}
    }

    // ---------------------------------------------------------------- helpers

    function regularLeavesLeft() external view returns (uint256) {
        return regularLeaves.length - nextRegular;
    }

    function _takeLeaf() internal returns (bool, uint256) {
        if (nextRegular >= regularLeaves.length) return (false, 0);
        return (true, regularLeaves[nextRegular++]);
    }

    function _sign(uint256 leaf, uint256 action, bytes32 payloadHash, uint256 deadline)
        internal
        view
        returns (IQorvaVault.WotsProof memory)
    {
        bytes32 digest = keccak256(
            abi.encode(
                MESSAGE_TAG, block.chainid, address(vault), uint256(vault.epoch()), leaf, action, payloadHash, deadline
            )
        );
        return tree.proof(leaf, digest);
    }

    function _remember(IQorvaVault.WotsProof memory p, address payable to, uint256 amount, uint256 d) internal {
        lastProof = p;
        lastTo = to;
        lastAmount = amount;
        lastDeadline = d;
        hasLastProof = true;
    }

    function _tryReplay() internal {
        try vault.masterWithdrawHype(lastTo, lastAmount, lastDeadline, lastProof) {
            replaySucceeded++;
        } catch {}
    }

    receive() external payable {}
}
