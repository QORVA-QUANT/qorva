// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {QorvaTestBase} from "./utils/QorvaTestBase.sol";
import {TestTree} from "./utils/WotsRef.sol";
import {
    MockERC20,
    NoReturnToken,
    FalseReturnToken,
    BrokenBalanceToken,
    GasBurnerToken,
    RejectingReceiver,
    GasBurnerReceiver,
    ReentrantHotWallet
} from "./utils/Mocks.sol";
import {QorvaVault} from "../src/QorvaVault.sol";
import {QorvaFactory} from "../src/QorvaFactory.sol";
import {IQorvaVault} from "../src/interfaces/IQorvaVault.sol";

contract QorvaVaultTest is QorvaTestBase {
    uint256 constant WITHDRAW_HYPE = 1;
    uint256 constant WITHDRAW_ERC20 = 2;
    uint256 constant FUEL_POLICY = 3;
    uint256 constant HOT_WALLET = 4;
    uint256 constant BACKUP = 5;
    uint256 constant UNFREEZE = 6;
    uint256 constant ROTATE = 7;
    uint256 constant PANIC = 8;

    address payable alice = payable(makeAddr("alice"));
    MockERC20 token;

    function setUp() public override {
        super.setUp();
        token = new MockERC20("MONTRA-TEST");
        token.mint(address(vault), 1_000 ether);
    }

    // ================================================================ initial state

    function test_InitialState() public view {
        IQorvaVault.VaultState memory s = vault.getState();
        assertEq(s.merkleRoot, tree.root());
        assertEq(s.epoch, 0);
        assertEq(s.usedLeaves, 1 << ACTIVATION_LEAF);
        assertEq(s.hotWallet, hot);
        assertEq(s.backupAddress, backup);
        assertFalse(s.frozen);
        assertEq(s.fuelCapPerTx, CAP_TX);
        assertEq(s.fuelCapPerDay, CAP_DAY);
        assertEq(s.fuelSpent, 0);
        assertEq(s.fuelPeriodStart, 0);
        assertEq(s.fuelAvailable, CAP_DAY);
        assertEq(s.hypeBalance, DEPOSIT);
        assertTrue(vault.isLeafUsed(ACTIVATION_LEAF));
        assertFalse(vault.isLeafUsed(1));
        assertFalse(vault.isLeafUsed(256));
    }

    function test_ViewsMatchSpec() public view {
        assertEq(vault.wotsSeed(), seedOf(address(vault), 0));
        assertEq(vault.wotsSeedFor(5), seedOf(address(vault), 5));
        bytes32 ph = keccak256("payload");
        assertEq(vault.messageDigest(3, 1, ph, 77), digestOf(address(vault), 0, 3, 1, ph, 77));
    }

    function test_ReceiveEmitsDeposit() public {
        vm.deal(stranger, 1 ether);
        vm.expectEmit(address(vault));
        emit IQorvaVault.HypeDeposited(stranger, 1 ether);
        vm.prank(stranger);
        (bool ok,) = address(vault).call{value: 1 ether}("");
        assertTrue(ok);
    }

    function test_RevertWhen_InitializeAgain() public {
        IQorvaVault.WotsProof memory p;
        vm.prank(address(factory));
        vm.expectRevert(IQorvaVault.AlreadyInitialized.selector);
        vault.initialize(bytes32(uint256(1)), hot, backup, 1, 1, block.timestamp, p);
    }

    function test_RevertWhen_InitializeNotFactory() public {
        IQorvaVault.WotsProof memory p;
        vm.expectRevert(IQorvaVault.NotFactory.selector);
        vault.initialize(bytes32(uint256(1)), hot, backup, 1, 1, block.timestamp, p);
    }

    function test_RevertWhen_InitializeImplementation() public {
        IQorvaVault.WotsProof memory p;
        QorvaVault impl = QorvaVault(payable(factory.IMPLEMENTATION()));
        vm.prank(address(factory));
        vm.expectRevert(IQorvaVault.AlreadyInitialized.selector);
        impl.initialize(bytes32(uint256(1)), hot, backup, 1, 1, block.timestamp, p);
    }

    // ================================================================ fast lane: withdrawFuel

    function test_WithdrawFuel() public {
        vm.expectEmit(address(vault));
        emit IQorvaVault.FuelWithdrawn(alice, 2 ether, 2 ether, block.timestamp);
        vm.prank(hot);
        vault.withdrawFuel(2 ether, alice);
        assertEq(alice.balance, 2 ether);
        assertEq(vault.fuelSpent(), 2 ether);
        assertEq(vault.fuelPeriodStart(), block.timestamp);
        assertEq(vault.fuelAvailable(), 3 ether);
    }

    function test_RevertWhen_FuelNotHotWallet() public {
        vm.prank(stranger);
        vm.expectRevert(IQorvaVault.NotHotWallet.selector);
        vault.withdrawFuel(1 ether, alice);
    }

    function test_RevertWhen_FuelFrozen() public {
        vm.startPrank(hot);
        vault.freeze();
        vm.expectRevert(IQorvaVault.VaultIsFrozen.selector);
        vault.withdrawFuel(1 ether, alice);
        vm.stopPrank();
    }

    function test_RevertWhen_FuelZeroRecipient() public {
        vm.prank(hot);
        vm.expectRevert(IQorvaVault.InvalidRecipient.selector);
        vault.withdrawFuel(1 ether, payable(address(0)));
    }

    function test_RevertWhen_FuelZeroAmount() public {
        vm.prank(hot);
        vm.expectRevert(IQorvaVault.InvalidAmount.selector);
        vault.withdrawFuel(0, alice);
    }

    function test_RevertWhen_FuelAboveCapPerTx() public {
        vm.prank(hot);
        vm.expectRevert(abi.encodeWithSelector(IQorvaVault.FuelCapPerTxExceeded.selector, 2 ether + 1, CAP_TX));
        vault.withdrawFuel(2 ether + 1, alice);
    }

    function test_RevertWhen_FuelAboveCapPerDay() public {
        vm.startPrank(hot);
        vault.withdrawFuel(2 ether, alice);
        vault.withdrawFuel(2 ether, alice);
        vm.expectRevert(abi.encodeWithSelector(IQorvaVault.FuelCapPerDayExceeded.selector, 2 ether, 1 ether));
        vault.withdrawFuel(2 ether, alice);
        vault.withdrawFuel(1 ether, alice);
        vm.expectRevert(abi.encodeWithSelector(IQorvaVault.FuelCapPerDayExceeded.selector, 1, 0));
        vault.withdrawFuel(1, alice);
        vm.stopPrank();
        assertEq(vault.fuelAvailable(), 0);
    }

    function test_FuelPeriodResetsAfter24h() public {
        vm.startPrank(hot);
        vault.withdrawFuel(2 ether, alice);
        vault.withdrawFuel(2 ether, alice);
        vault.withdrawFuel(1 ether, alice);
        uint256 start = block.timestamp;
        vm.warp(start + 24 hours - 1);
        assertEq(vault.fuelAvailable(), 0);
        vm.expectRevert(abi.encodeWithSelector(IQorvaVault.FuelCapPerDayExceeded.selector, 1, 0));
        vault.withdrawFuel(1, alice);
        vm.warp(start + 24 hours);
        assertEq(vault.fuelAvailable(), CAP_DAY);
        vault.withdrawFuel(2 ether, alice);
        vm.stopPrank();
        assertEq(vault.fuelPeriodStart(), start + 24 hours);
        assertEq(vault.fuelSpent(), 2 ether);
    }

    function test_RevertWhen_FuelAboveBalance() public {
        _masterWithdrawAll();
        vm.deal(address(vault), 1 ether);
        vm.prank(hot);
        vm.expectRevert(abi.encodeWithSelector(IQorvaVault.InsufficientBalance.selector, 2 ether, 1 ether));
        vault.withdrawFuel(2 ether, alice);
        assertEq(vault.fuelAvailable(), 1 ether, "available limited by balance");
    }

    function test_RevertWhen_FuelRecipientRejects() public {
        RejectingReceiver r = new RejectingReceiver();
        vm.prank(hot);
        vm.expectRevert(IQorvaVault.HypeTransferFailed.selector);
        vault.withdrawFuel(1 ether, payable(address(r)));
    }

    function test_RevertWhen_FuelRecipientBurnsAllGas() public {
        GasBurnerReceiver r = new GasBurnerReceiver();
        vm.prank(hot);
        vm.expectRevert(IQorvaVault.InsufficientGas.selector);
        vault.withdrawFuel{gas: 1_000_000}(1 ether, payable(address(r)));
    }

    function test_FuelReentrancyBlocked() public {
        ReentrantHotWallet r = new ReentrantHotWallet();
        r.setVault(address(vault));
        _updateHotWallet(1, address(r));
        vm.expectRevert(IQorvaVault.HypeTransferFailed.selector);
        r.pull(1 ether);
        assertEq(vault.fuelSpent(), 0);
    }

    function test_FreezeIdempotent() public {
        vm.expectEmit(address(vault));
        emit IQorvaVault.VaultFrozen(hot);
        vm.prank(hot);
        vault.freeze();
        vm.recordLogs();
        vm.prank(hot);
        vault.freeze();
        assertEq(vm.getRecordedLogs().length, 0, "second freeze emits nothing");
        assertTrue(vault.frozen());
        assertEq(vault.fuelAvailable(), 0);
    }

    function test_RevertWhen_FreezeNotHotWallet() public {
        vm.prank(stranger);
        vm.expectRevert(IQorvaVault.NotHotWallet.selector);
        vault.freeze();
    }

    // ================================================================ heavy lane: withdraw HYPE

    function test_MasterWithdrawHypeByRelayer() public {
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(1, WITHDRAW_HYPE, keccak256(abi.encode(alice, 30 ether)), d);
        vm.expectEmit(address(vault));
        emit IQorvaVault.LeafUsed(0, 1, WITHDRAW_HYPE);
        vm.expectEmit(address(vault));
        emit IQorvaVault.MasterHypeWithdrawn(alice, 30 ether, 1);
        vm.prank(relayer);
        vault.masterWithdrawHype(alice, 30 ether, d, p);
        assertEq(alice.balance, 30 ether);
        assertTrue(vault.isLeafUsed(1));
    }

    function test_MasterWithdrawHypeAll() public {
        _masterWithdrawAll();
        assertEq(address(vault).balance, 0);
        assertEq(alice.balance, DEPOSIT);
    }

    function test_MasterWithdrawWhileFrozen() public {
        vm.prank(hot);
        vault.freeze();
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(2, WITHDRAW_HYPE, keccak256(abi.encode(alice, 1 ether)), d);
        vault.masterWithdrawHype(alice, 1 ether, d, p);
        assertEq(alice.balance, 1 ether);
    }

    function test_MasterWithdrawHypeZeroRecipientBurnsLeaf() public {
        uint256 d = soon();
        IQorvaVault.WotsProof memory p =
            sign(1, WITHDRAW_HYPE, keccak256(abi.encode(payable(address(0)), uint256(1 ether))), d);
        _expectFailed(1, WITHDRAW_HYPE, IQorvaVault.Failure.InvalidParams);
        vault.masterWithdrawHype(payable(address(0)), 1 ether, d, p);
        assertTrue(vault.isLeafUsed(1));
    }

    function test_MasterWithdrawHypeZeroAmountBurnsLeaf() public {
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(1, WITHDRAW_HYPE, keccak256(abi.encode(alice, uint256(0))), d);
        _expectFailed(1, WITHDRAW_HYPE, IQorvaVault.Failure.InvalidParams);
        vault.masterWithdrawHype(alice, 0, d, p);
    }

    function test_MasterWithdrawHypeAboveBalanceBurnsLeaf() public {
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(1, WITHDRAW_HYPE, keccak256(abi.encode(alice, DEPOSIT + 1)), d);
        _expectFailed(1, WITHDRAW_HYPE, IQorvaVault.Failure.InsufficientBalance);
        vault.masterWithdrawHype(alice, DEPOSIT + 1, d, p);
        assertTrue(vault.isLeafUsed(1));
        assertEq(address(vault).balance, DEPOSIT);
    }

    function test_MasterWithdrawHypeRejectedBurnsLeaf() public {
        address payable r = payable(address(new RejectingReceiver()));
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(1, WITHDRAW_HYPE, keccak256(abi.encode(r, 1 ether)), d);
        _expectFailed(1, WITHDRAW_HYPE, IQorvaVault.Failure.TransferFailed);
        vault.masterWithdrawHype(r, 1 ether, d, p);
        assertTrue(vault.isLeafUsed(1));
    }

    /// @notice A relayer that sends too little gas cannot burn the leaf: the whole call reverts.
    function test_GasGriefingRevertsWholeCall() public {
        address payable r = payable(address(new GasBurnerReceiver()));
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(1, WITHDRAW_HYPE, keccak256(abi.encode(r, 1 ether)), d);
        vm.expectRevert(IQorvaVault.InsufficientGas.selector);
        vault.masterWithdrawHype{gas: 3_000_000}(r, 1 ether, d, p);
        assertFalse(vault.isLeafUsed(1));
    }

    function test_ExpiredBurnsLeafWithoutAction() public {
        uint256 d = block.timestamp + 1;
        IQorvaVault.WotsProof memory p = sign(1, WITHDRAW_HYPE, keccak256(abi.encode(alice, 1 ether)), d);
        vm.warp(d + 1);
        vm.expectEmit(address(vault));
        emit IQorvaVault.LeafUsed(0, 1, WITHDRAW_HYPE);
        _expectFailed(1, WITHDRAW_HYPE, IQorvaVault.Failure.Expired);
        vault.masterWithdrawHype(alice, 1 ether, d, p);
        assertEq(alice.balance, 0);
        assertTrue(vault.isLeafUsed(1));
    }

    /// @notice Every heavy-lane action with an expired deadline burns its leaf and changes nothing.
    function test_ExpiredDoesNothingForEveryAction() public {
        uint256 d = block.timestamp;
        vm.warp(d + 1); // signatures do not depend on the current time, only on the signed deadline
        IQorvaVault.WotsProof memory p;

        p = sign(1, WITHDRAW_ERC20, keccak256(abi.encode(address(token), alice, uint256(1 ether))), d);
        _expectFailed(1, WITHDRAW_ERC20, IQorvaVault.Failure.Expired);
        vault.masterWithdrawERC20(address(token), alice, 1 ether, d, p);

        p = sign(2, FUEL_POLICY, keccak256(abi.encode(uint256(1 ether), uint256(1 ether))), d);
        _expectFailed(2, FUEL_POLICY, IQorvaVault.Failure.Expired);
        vault.updateFuelPolicy(1 ether, 1 ether, d, p);

        p = sign(3, HOT_WALLET, keccak256(abi.encode(stranger)), d);
        _expectFailed(3, HOT_WALLET, IQorvaVault.Failure.Expired);
        vault.updateHotWallet(stranger, d, p);

        p = sign(4, BACKUP, keccak256(abi.encode(stranger)), d);
        _expectFailed(4, BACKUP, IQorvaVault.Failure.Expired);
        vault.updateBackupAddress(stranger, d, p);

        _expiredRotation(5, d);

        assertEq(token.balanceOf(alice), 0);
        assertEq(vault.fuelCapPerDay(), CAP_DAY);
        assertEq(vault.hotWallet(), hot);
        assertEq(vault.backupAddress(), backup);
        assertEq(vault.epoch(), 0);
        for (uint256 i = 1; i <= 5; i++) {
            assertTrue(vault.isLeafUsed(i), "expired leaf still burned");
        }
    }

    function _expiredRotation(uint256 leaf, uint256 d) internal {
        TestTree next = _nextTree();
        bytes32 ph = keccak256(abi.encode(next.root()));
        IQorvaVault.WotsProof memory np = next.proof(0, digestOf(address(vault), 1, 0, ROTATE, ph, d));
        IQorvaVault.WotsProof memory p = sign(leaf, ROTATE, ph, d);
        _expectFailed(leaf, ROTATE, IQorvaVault.Failure.Expired);
        vault.rotateMerkleRoot(next.root(), d, p, np);
    }

    function test_DeadlineIsInclusive() public {
        uint256 d = block.timestamp + 5;
        IQorvaVault.WotsProof memory p = sign(1, WITHDRAW_HYPE, keccak256(abi.encode(alice, 1 ether)), d);
        vm.warp(d);
        vault.masterWithdrawHype(alice, 1 ether, d, p);
        assertEq(alice.balance, 1 ether);
    }

    function test_RevertWhen_ReplaySameProof() public {
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(1, WITHDRAW_HYPE, keccak256(abi.encode(alice, 1 ether)), d);
        vault.masterWithdrawHype(alice, 1 ether, d, p);
        vm.expectRevert(abi.encodeWithSelector(IQorvaVault.LeafAlreadyUsed.selector, 1));
        vault.masterWithdrawHype(alice, 1 ether, d, p);
    }

    function test_RevertWhen_PayloadTampered() public {
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(1, WITHDRAW_HYPE, keccak256(abi.encode(alice, 1 ether)), d);
        vm.expectRevert(IQorvaVault.InvalidSignature.selector);
        vault.masterWithdrawHype(alice, 2 ether, d, p);
        vm.expectRevert(IQorvaVault.InvalidSignature.selector);
        vault.masterWithdrawHype(payable(stranger), 1 ether, d, p);
        vm.expectRevert(IQorvaVault.InvalidSignature.selector);
        vault.masterWithdrawHype(alice, 1 ether, d + 1, p);
        assertFalse(vault.isLeafUsed(1), "invalid signatures never burn a leaf");
    }

    function test_RevertWhen_WrongActionForSignature() public {
        uint256 d = soon();
        // Signed as an ERC-20 withdrawal, submitted as a HYPE withdrawal with the same payload hash.
        bytes32 ph = keccak256(abi.encode(alice, 1 ether));
        IQorvaVault.WotsProof memory p = sign(1, WITHDRAW_ERC20, ph, d);
        vm.expectRevert(IQorvaVault.InvalidSignature.selector);
        vault.masterWithdrawHype(alice, 1 ether, d, p);
    }

    function test_RevertWhen_ActivationLeafReused() public {
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(0, WITHDRAW_HYPE, keccak256(abi.encode(alice, 1 ether)), d);
        vm.expectRevert(abi.encodeWithSelector(IQorvaVault.LeafAlreadyUsed.selector, 0));
        vault.masterWithdrawHype(alice, 1 ether, d, p);
    }

    function test_RevertWhen_RegularActionUsesPanicLeaf() public {
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(240, WITHDRAW_HYPE, keccak256(abi.encode(alice, 1 ether)), d);
        vm.expectRevert(abi.encodeWithSelector(IQorvaVault.LeafNotAllowed.selector, 240, WITHDRAW_HYPE));
        vault.masterWithdrawHype(alice, 1 ether, d, p);
        p = sign(253, WITHDRAW_HYPE, keccak256(abi.encode(alice, 1 ether)), d);
        vm.expectRevert(abi.encodeWithSelector(IQorvaVault.LeafNotAllowed.selector, 253, WITHDRAW_HYPE));
        vault.masterWithdrawHype(alice, 1 ether, d, p);
    }

    function test_LastRegularLeafWorks() public {
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(239, WITHDRAW_HYPE, keccak256(abi.encode(alice, 1 ether)), d);
        vault.masterWithdrawHype(alice, 1 ether, d, p);
        assertTrue(vault.isLeafUsed(239));
    }

    function test_RevertWhen_ProofFromAnotherVault() public {
        // Second vault built from the SAME secret: its seed differs (other address), so nothing carries over.
        (QorvaVault v2, TestTree t2) = _createSecondVault(SECRET0);
        uint256 d = soon();
        bytes32 ph = keccak256(abi.encode(alice, 1 ether));
        IQorvaVault.WotsProof memory p = sign(1, WITHDRAW_HYPE, ph, d);
        vm.expectRevert(IQorvaVault.InvalidSignature.selector);
        v2.masterWithdrawHype(alice, 1 ether, d, p);
        // And the second vault's own proof does not work on the first vault.
        IQorvaVault.WotsProof memory p2 = t2.proof(1, digestOf(address(v2), 0, 1, WITHDRAW_HYPE, ph, d));
        vm.expectRevert(IQorvaVault.InvalidSignature.selector);
        vault.masterWithdrawHype(alice, 1 ether, d, p2);
        v2.masterWithdrawHype(alice, 1 ether, d, p2);
        assertEq(alice.balance, 1 ether);
    }

    function test_RevertWhen_ProofOnAnotherChain() public {
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(1, WITHDRAW_HYPE, keccak256(abi.encode(alice, 1 ether)), d);
        vm.chainId(1);
        vm.expectRevert(IQorvaVault.InvalidSignature.selector);
        vault.masterWithdrawHype(alice, 1 ether, d, p);
    }

    // ================================================================ heavy lane: withdraw ERC-20

    function test_MasterWithdrawERC20() public {
        uint256 d = soon();
        IQorvaVault.WotsProof memory p =
            sign(1, WITHDRAW_ERC20, keccak256(abi.encode(address(token), alice, 400 ether)), d);
        vm.expectEmit(address(vault));
        emit IQorvaVault.MasterERC20Withdrawn(address(token), alice, 400 ether, 1);
        vault.masterWithdrawERC20(address(token), alice, 400 ether, d, p);
        assertEq(token.balanceOf(alice), 400 ether);
    }

    function test_MasterWithdrawERC20All() public {
        uint256 d = soon();
        uint256 all = type(uint256).max;
        IQorvaVault.WotsProof memory p = sign(1, WITHDRAW_ERC20, keccak256(abi.encode(address(token), alice, all)), d);
        vault.masterWithdrawERC20(address(token), alice, all, d, p);
        assertEq(token.balanceOf(alice), 1_000 ether);
        assertEq(token.balanceOf(address(vault)), 0);
    }

    function test_MasterWithdrawNoReturnToken() public {
        NoReturnToken t = new NoReturnToken();
        t.mint(address(vault), 5 ether);
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(1, WITHDRAW_ERC20, keccak256(abi.encode(address(t), alice, 5 ether)), d);
        vault.masterWithdrawERC20(address(t), alice, 5 ether, d, p);
        assertEq(t.balanceOf(alice), 5 ether);
    }

    function test_MasterWithdrawERC20InvalidParams() public {
        uint256 d = soon();
        IQorvaVault.WotsProof memory p =
            sign(1, WITHDRAW_ERC20, keccak256(abi.encode(address(0), alice, uint256(1 ether))), d);
        _expectFailed(1, WITHDRAW_ERC20, IQorvaVault.Failure.InvalidParams);
        vault.masterWithdrawERC20(address(0), alice, 1 ether, d, p);

        p = sign(2, WITHDRAW_ERC20, keccak256(abi.encode(address(token), address(0), uint256(1 ether))), d);
        _expectFailed(2, WITHDRAW_ERC20, IQorvaVault.Failure.InvalidParams);
        vault.masterWithdrawERC20(address(token), address(0), 1 ether, d, p);

        p = sign(3, WITHDRAW_ERC20, keccak256(abi.encode(address(token), alice, uint256(0))), d);
        _expectFailed(3, WITHDRAW_ERC20, IQorvaVault.Failure.InvalidParams);
        vault.masterWithdrawERC20(address(token), alice, 0, d, p);
    }

    function test_MasterWithdrawERC20AllWithZeroBalance() public {
        MockERC20 empty = new MockERC20("EMPTY");
        uint256 d = soon();
        uint256 all = type(uint256).max;
        IQorvaVault.WotsProof memory p = sign(1, WITHDRAW_ERC20, keccak256(abi.encode(address(empty), alice, all)), d);
        _expectFailed(1, WITHDRAW_ERC20, IQorvaVault.Failure.InsufficientBalance);
        vault.masterWithdrawERC20(address(empty), alice, all, d, p);
    }

    function test_MasterWithdrawERC20AllWithBrokenBalance() public {
        BrokenBalanceToken b = new BrokenBalanceToken();
        uint256 d = soon();
        uint256 all = type(uint256).max;
        IQorvaVault.WotsProof memory p = sign(1, WITHDRAW_ERC20, keccak256(abi.encode(address(b), alice, all)), d);
        _expectFailed(1, WITHDRAW_ERC20, IQorvaVault.Failure.InsufficientBalance);
        vault.masterWithdrawERC20(address(b), alice, all, d, p);
    }

    function test_MasterWithdrawERC20TransferFails() public {
        FalseReturnToken f = new FalseReturnToken();
        f.mint(address(vault), 1 ether);
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(1, WITHDRAW_ERC20, keccak256(abi.encode(address(f), alice, 1 ether)), d);
        _expectFailed(1, WITHDRAW_ERC20, IQorvaVault.Failure.TransferFailed);
        vault.masterWithdrawERC20(address(f), alice, 1 ether, d, p);

        // More than the vault holds: the token reverts, the leaf is burned, nothing moves.
        p = sign(2, WITHDRAW_ERC20, keccak256(abi.encode(address(token), alice, 2_000 ether)), d);
        _expectFailed(2, WITHDRAW_ERC20, IQorvaVault.Failure.TransferFailed);
        vault.masterWithdrawERC20(address(token), alice, 2_000 ether, d, p);
        assertEq(token.balanceOf(address(vault)), 1_000 ether);

        // A token address without code.
        p = sign(3, WITHDRAW_ERC20, keccak256(abi.encode(stranger, alice, 1 ether)), d);
        _expectFailed(3, WITHDRAW_ERC20, IQorvaVault.Failure.TransferFailed);
        vault.masterWithdrawERC20(stranger, alice, 1 ether, d, p);
    }

    function test_RevertWhen_TokenBurnsAllGas() public {
        GasBurnerToken g = new GasBurnerToken();
        g.mint(address(vault), 1 ether);
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(1, WITHDRAW_ERC20, keccak256(abi.encode(address(g), alice, 1 ether)), d);
        vm.expectRevert(IQorvaVault.InsufficientGas.selector);
        vault.masterWithdrawERC20{gas: 3_000_000}(address(g), alice, 1 ether, d, p);
        assertFalse(vault.isLeafUsed(1));
    }

    // ================================================================ heavy lane: policy and keys

    function test_UpdateFuelPolicy() public {
        uint256 d = soon();
        IQorvaVault.WotsProof memory p =
            sign(1, FUEL_POLICY, keccak256(abi.encode(uint256(1 ether), uint256(3 ether))), d);
        vm.expectEmit(address(vault));
        emit IQorvaVault.FuelPolicyUpdated(1 ether, 3 ether, 1);
        vault.updateFuelPolicy(1 ether, 3 ether, d, p);
        assertEq(vault.fuelCapPerTx(), 1 ether);
        assertEq(vault.fuelCapPerDay(), 3 ether);
    }

    function test_UpdateFuelPolicyBelowSpentBlocksFuel() public {
        vm.prank(hot);
        vault.withdrawFuel(2 ether, alice);
        uint256 d = soon();
        IQorvaVault.WotsProof memory p =
            sign(1, FUEL_POLICY, keccak256(abi.encode(uint256(1 ether), uint256(1 ether))), d);
        vault.updateFuelPolicy(1 ether, 1 ether, d, p);
        assertEq(vault.fuelAvailable(), 0);
        vm.prank(hot);
        vm.expectRevert(abi.encodeWithSelector(IQorvaVault.FuelCapPerDayExceeded.selector, 1, 0));
        vault.withdrawFuel(1, alice);
    }

    function test_UpdateFuelPolicyInvalid() public {
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(1, FUEL_POLICY, keccak256(abi.encode(uint256(2), uint256(1))), d);
        _expectFailed(1, FUEL_POLICY, IQorvaVault.Failure.InvalidParams);
        vault.updateFuelPolicy(2, 1, d, p);

        uint256 tooBig = uint256(type(uint128).max) + 1;
        p = sign(2, FUEL_POLICY, keccak256(abi.encode(uint256(1), tooBig)), d);
        _expectFailed(2, FUEL_POLICY, IQorvaVault.Failure.InvalidParams);
        vault.updateFuelPolicy(1, tooBig, d, p);
        assertEq(vault.fuelCapPerDay(), CAP_DAY);
    }

    function test_UpdateHotWallet() public {
        vm.expectEmit(address(vault));
        emit IQorvaVault.HotWalletUpdated(hot, stranger, 1);
        _updateHotWallet(1, stranger);
        assertEq(vault.hotWallet(), stranger);
        vm.prank(hot);
        vm.expectRevert(IQorvaVault.NotHotWallet.selector);
        vault.withdrawFuel(1 ether, alice);
        vm.prank(stranger);
        vault.withdrawFuel(1 ether, alice);
    }

    function test_UpdateHotWalletToZeroDisablesFastLane() public {
        _updateHotWallet(1, address(0));
        vm.prank(hot);
        vm.expectRevert(IQorvaVault.NotHotWallet.selector);
        vault.withdrawFuel(1 ether, alice);
    }

    function test_UpdateHotWalletToVaultFails() public {
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(1, HOT_WALLET, keccak256(abi.encode(address(vault))), d);
        _expectFailed(1, HOT_WALLET, IQorvaVault.Failure.InvalidParams);
        vault.updateHotWallet(address(vault), d, p);
        assertEq(vault.hotWallet(), hot);
    }

    function test_HotWalletAndBackupCanNeverBeEqual() public {
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(1, HOT_WALLET, keccak256(abi.encode(backup)), d);
        _expectFailed(1, HOT_WALLET, IQorvaVault.Failure.InvalidParams);
        vault.updateHotWallet(backup, d, p);
        p = sign(2, BACKUP, keccak256(abi.encode(hot)), d);
        _expectFailed(2, BACKUP, IQorvaVault.Failure.InvalidParams);
        vault.updateBackupAddress(hot, d, p);
        assertEq(vault.hotWallet(), hot);
        assertEq(vault.backupAddress(), backup);
    }

    function test_UpdateBackupAddress() public {
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(1, BACKUP, keccak256(abi.encode(stranger)), d);
        vm.expectEmit(address(vault));
        emit IQorvaVault.BackupAddressUpdated(backup, stranger, 1);
        vault.updateBackupAddress(stranger, d, p);
        assertEq(vault.backupAddress(), stranger);
    }

    function test_UpdateBackupAddressInvalid() public {
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(1, BACKUP, keccak256(abi.encode(address(0))), d);
        _expectFailed(1, BACKUP, IQorvaVault.Failure.InvalidParams);
        vault.updateBackupAddress(address(0), d, p);
        p = sign(2, BACKUP, keccak256(abi.encode(address(vault))), d);
        _expectFailed(2, BACKUP, IQorvaVault.Failure.InvalidParams);
        vault.updateBackupAddress(address(vault), d, p);
        assertEq(vault.backupAddress(), backup);
    }

    function test_Unfreeze() public {
        vm.prank(hot);
        vault.freeze();
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(1, UNFREEZE, emptyPayload(), d);
        vm.expectEmit(address(vault));
        emit IQorvaVault.VaultUnfrozen(1);
        vault.unfreeze(d, p);
        assertFalse(vault.frozen());
        vm.prank(hot);
        vault.withdrawFuel(1 ether, alice);
    }

    function test_UnfreezeExpiredKeepsFrozen() public {
        vm.prank(hot);
        vault.freeze();
        uint256 d = block.timestamp;
        IQorvaVault.WotsProof memory p = sign(1, UNFREEZE, emptyPayload(), d);
        vm.warp(d + 1);
        vault.unfreeze(d, p);
        assertTrue(vault.frozen());
        assertTrue(vault.isLeafUsed(1));
    }

    // ================================================================ rotation

    function test_RotateMerkleRoot() public {
        TestTree next = _nextTree();
        uint256 d = soon();
        bytes32 ph = keccak256(abi.encode(next.root()));
        IQorvaVault.WotsProof memory p = sign(5, ROTATE, ph, d);
        IQorvaVault.WotsProof memory np = next.proof(0, digestOf(address(vault), 1, 0, ROTATE, ph, d));
        bytes32 oldRoot = tree.root();

        vm.expectEmit(address(vault));
        emit IQorvaVault.MerkleRootRotated(oldRoot, next.root(), 1, 5);
        vm.expectEmit(address(vault));
        emit IQorvaVault.LeafUsed(1, 0, ROTATE);
        vault.rotateMerkleRoot(next.root(), d, p, np);

        assertEq(vault.merkleRoot(), next.root());
        assertEq(vault.epoch(), 1);
        assertEq(vault.usedLeaves(), 1, "only leaf 0 of the new tree is used");
        assertEq(vault.wotsSeed(), seedOf(address(vault), 1));

        // Old tree keys are dead, even unused ones.
        IQorvaVault.WotsProof memory oldP = sign(6, WITHDRAW_HYPE, keccak256(abi.encode(alice, 1 ether)), d);
        vm.expectRevert(IQorvaVault.InvalidSignature.selector);
        vault.masterWithdrawHype(alice, 1 ether, d, oldP);

        // New tree works from leaf 1.
        IQorvaVault.WotsProof memory newP = signWith(next, 1, WITHDRAW_HYPE, keccak256(abi.encode(alice, 1 ether)), d);
        vault.masterWithdrawHype(alice, 1 ether, d, newP);
        assertEq(alice.balance, 1 ether);
    }

    function test_RotateWithReserveLeaf() public {
        TestTree next = _nextTree();
        uint256 d = soon();
        bytes32 ph = keccak256(abi.encode(next.root()));
        IQorvaVault.WotsProof memory p = sign(255, ROTATE, ph, d);
        IQorvaVault.WotsProof memory np = next.proof(3, digestOf(address(vault), 1, 3, ROTATE, ph, d));
        vault.rotateMerkleRoot(next.root(), d, p, np);
        assertEq(vault.epoch(), 1);
        assertEq(vault.usedLeaves(), 1 << 3);
    }

    function test_RotateInvalidParamsBurnsOldLeaf() public {
        TestTree next = _nextTree();
        uint256 d = soon();

        // Zero root.
        bytes32 ph = keccak256(abi.encode(bytes32(0)));
        IQorvaVault.WotsProof memory np;
        _expectFailed(1, ROTATE, IQorvaVault.Failure.InvalidParams);
        vault.rotateMerkleRoot(bytes32(0), d, sign(1, ROTATE, ph, d), np);

        // Same root as today.
        ph = keccak256(abi.encode(tree.root()));
        _expectFailed(2, ROTATE, IQorvaVault.Failure.InvalidParams);
        vault.rotateMerkleRoot(tree.root(), d, sign(2, ROTATE, ph, d), np);

        // New-tree proof on a non-regular leaf.
        ph = keccak256(abi.encode(next.root()));
        np = next.proof(240, digestOf(address(vault), 1, 240, ROTATE, ph, d));
        _expectFailed(3, ROTATE, IQorvaVault.Failure.InvalidParams);
        vault.rotateMerkleRoot(next.root(), d, sign(3, ROTATE, ph, d), np);

        // New-tree proof signed for the wrong epoch (0 instead of 1).
        np = next.proof(0, digestOf(address(vault), 0, 0, ROTATE, ph, d));
        _expectFailed(4, ROTATE, IQorvaVault.Failure.InvalidParams);
        vault.rotateMerkleRoot(next.root(), d, sign(4, ROTATE, ph, d), np);

        assertEq(vault.epoch(), 0);
        assertEq(vault.merkleRoot(), tree.root());
    }

    function test_RotateTreeBuiltForWrongEpochIsRejected() public {
        // A tree built with the epoch-0 seed can never become the epoch-1 root.
        uint256[] memory real = new uint256[](1);
        TestTree wrong = new TestTree(SECRET1, seedOf(address(vault), 0), real, false);
        uint256 d = soon();
        bytes32 ph = keccak256(abi.encode(wrong.root()));
        IQorvaVault.WotsProof memory np = wrong.proof(0, digestOf(address(vault), 1, 0, ROTATE, ph, d));
        _expectFailed(1, ROTATE, IQorvaVault.Failure.InvalidParams);
        vault.rotateMerkleRoot(wrong.root(), d, sign(1, ROTATE, ph, d), np);
        assertEq(vault.epoch(), 0);
    }

    function test_RotateEpochOverflowRejected() public {
        // epoch lives in slot 2 next to hotWallet: [hotWallet (160) | epoch (32) | frozen | initialized]
        bytes32 slot2 = vm.load(address(vault), bytes32(uint256(2)));
        uint256 patched = uint256(slot2) | (uint256(type(uint32).max) << 160);
        vm.store(address(vault), bytes32(uint256(2)), bytes32(patched));
        assertEq(vault.epoch(), type(uint32).max);
        assertEq(vault.hotWallet(), hot);

        TestTree t = new TestTree(SECRET0, seedOf(address(vault), type(uint32).max), realLeaves(), false);
        vm.store(address(vault), bytes32(uint256(0)), t.root());
        uint256 d = soon();
        bytes32 newRoot = keccak256("any");
        bytes32 ph = keccak256(abi.encode(newRoot));
        IQorvaVault.WotsProof memory p = signWith(t, 1, ROTATE, ph, d);
        IQorvaVault.WotsProof memory np;
        _expectFailedAt(type(uint32).max, 1, ROTATE, IQorvaVault.Failure.InvalidParams);
        vault.rotateMerkleRoot(newRoot, d, p, np);
    }

    // ================================================================ panic sweep

    function test_PanicSweep() public {
        NoReturnToken t2 = new NoReturnToken();
        t2.mint(address(vault), 7 ether);
        address[] memory tokens = new address[](2);
        tokens[0] = address(token);
        tokens[1] = address(t2);
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(240, PANIC, keccak256(abi.encode(tokens)), d);

        vm.expectEmit(address(vault));
        emit IQorvaVault.VaultFrozen(relayer);
        vm.expectEmit(address(vault));
        emit IQorvaVault.PanicSweepExecuted(backup, DEPOSIT, 2, 240);
        vm.prank(relayer);
        vault.executePanicSweep(tokens, d, p);

        assertTrue(vault.frozen());
        assertEq(backup.balance, DEPOSIT);
        assertEq(token.balanceOf(backup), 1_000 ether);
        assertEq(t2.balanceOf(backup), 7 ether);
        assertEq(address(vault).balance, 0);
    }

    function test_PanicSweepWithRegularLeafAndAlreadyFrozen() public {
        vm.prank(hot);
        vault.freeze();
        address[] memory tokens = new address[](0);
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(1, PANIC, keccak256(abi.encode(tokens)), d);
        vm.recordLogs();
        vault.executePanicSweep(tokens, d, p);
        assertEq(backup.balance, DEPOSIT);
        // LeafUsed + PanicSweepExecuted only; no second VaultFrozen.
        assertEq(vm.getRecordedLogs().length, 2);
    }

    function test_RevertWhen_PanicUsesReserveLeaf() public {
        address[] memory tokens = new address[](0);
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(253, PANIC, keccak256(abi.encode(tokens)), d);
        vm.expectRevert(abi.encodeWithSelector(IQorvaVault.LeafNotAllowed.selector, 253, PANIC));
        vault.executePanicSweep(tokens, d, p);
        p = sign(252, PANIC, keccak256(abi.encode(tokens)), d);
        vault.executePanicSweep(tokens, d, p);
    }

    function test_PanicSweepSurvivesBadTokensAndRejectingBackup() public {
        RejectingReceiver r = new RejectingReceiver();
        _updateBackup(1, address(r));
        BrokenBalanceToken broken = new BrokenBalanceToken();
        FalseReturnToken liar = new FalseReturnToken();
        liar.mint(address(vault), 3 ether);
        MockERC20 empty = new MockERC20("EMPTY");
        address[] memory tokens = new address[](4);
        tokens[0] = address(broken);
        tokens[1] = address(empty);
        tokens[2] = address(liar);
        tokens[3] = address(token);
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(241, PANIC, keccak256(abi.encode(tokens)), d);

        vm.expectEmit(address(vault));
        emit IQorvaVault.SweepTransferFailed(address(0), DEPOSIT);
        vm.expectEmit(address(vault));
        emit IQorvaVault.SweepTransferFailed(address(broken), 0);
        vm.expectEmit(address(vault));
        emit IQorvaVault.SweepTransferFailed(address(liar), 3 ether);
        vm.expectEmit(address(vault));
        emit IQorvaVault.PanicSweepExecuted(address(r), 0, 1, 241);
        vault.executePanicSweep(tokens, d, p);

        assertTrue(vault.frozen());
        assertEq(address(vault).balance, DEPOSIT, "HYPE stays when the backup refuses it");
        assertEq(token.balanceOf(address(r)), 1_000 ether);
    }

    function test_PanicSweepEmptyVault() public {
        _masterWithdrawAll();
        address[] memory tokens = new address[](0);
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(240, PANIC, keccak256(abi.encode(tokens)), d);
        vm.expectEmit(address(vault));
        emit IQorvaVault.PanicSweepExecuted(backup, 0, 0, 240);
        vault.executePanicSweep(tokens, d, p);
    }

    function test_PanicSweepExpiredDoesNothing() public {
        address[] memory tokens = new address[](0);
        uint256 d = block.timestamp;
        IQorvaVault.WotsProof memory p = sign(240, PANIC, keccak256(abi.encode(tokens)), d);
        vm.warp(d + 1);
        vault.executePanicSweep(tokens, d, p);
        assertFalse(vault.frozen());
        assertEq(address(vault).balance, DEPOSIT);
        assertTrue(vault.isLeafUsed(240));
    }

    function test_RevertWhen_PanicTokenListTampered() public {
        address[] memory tokens = new address[](1);
        tokens[0] = address(token);
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(240, PANIC, keccak256(abi.encode(tokens)), d);
        address[] memory other = new address[](0);
        vm.expectRevert(IQorvaVault.InvalidSignature.selector);
        vault.executePanicSweep(other, d, p);
    }

    function test_RevertWhen_PanicTokenBalanceBurnsAllGas() public {
        GasBurnerBalance g = new GasBurnerBalance();
        address[] memory tokens = new address[](1);
        tokens[0] = address(g);
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(240, PANIC, keccak256(abi.encode(tokens)), d);
        vm.expectRevert(IQorvaVault.InsufficientGas.selector);
        vault.executePanicSweep{gas: 3_000_000}(tokens, d, p);
        assertFalse(vault.isLeafUsed(240));
    }

    // ================================================================ helpers

    function _expectFailed(uint256 leaf, uint256 action, IQorvaVault.Failure reason) internal {
        _expectFailedAt(vault.epoch(), leaf, action, reason);
    }

    function _expectFailedAt(uint256 ep, uint256 leaf, uint256 action, IQorvaVault.Failure reason) internal {
        vm.expectEmit(address(vault));
        emit IQorvaVault.ActionFailed(ep, leaf, action, reason);
    }

    function _masterWithdrawAll() internal {
        uint256 d = soon();
        uint256 all = type(uint256).max;
        IQorvaVault.WotsProof memory p = sign(10, WITHDRAW_HYPE, keccak256(abi.encode(alice, all)), d);
        vault.masterWithdrawHype(alice, all, d, p);
    }

    function _updateHotWallet(uint256 leaf, address newHot) internal {
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(leaf, HOT_WALLET, keccak256(abi.encode(newHot)), d);
        vault.updateHotWallet(newHot, d, p);
    }

    function _updateBackup(uint256 leaf, address newBackup) internal {
        uint256 d = soon();
        IQorvaVault.WotsProof memory p = sign(leaf, BACKUP, keccak256(abi.encode(newBackup)), d);
        vault.updateBackupAddress(newBackup, d, p);
    }

    function _nextTree() internal returns (TestTree) {
        return new TestTree(SECRET1, seedOf(address(vault), 1), realLeaves(), false);
    }

    function _createSecondVault(bytes32 secret) internal returns (QorvaVault v2, TestTree t2) {
        bytes32 salt2 = keccak256("salt-2");
        address predicted = factory.predictVault(creator, salt2);
        t2 = new TestTree(secret, seedOf(predicted, 0), realLeaves(), false);
        QorvaFactory.VaultConfig memory cfg = QorvaFactory.VaultConfig({
            merkleRoot: t2.root(),
            hotWallet: hot,
            backupAddress: backup,
            fuelCapPerTx: CAP_TX,
            fuelCapPerDay: CAP_DAY,
            deadline: soon()
        });
        IQorvaVault.WotsProof memory act = t2.proof(0, activationDigest(predicted, cfg, 0));
        vm.deal(creator, FEE + 10 ether);
        vm.prank(creator);
        v2 = QorvaVault(payable(factory.createVault{value: FEE + 10 ether}(cfg, salt2, act)));
    }
}

/// @dev balanceOf burns all gas.
contract GasBurnerBalance {
    function balanceOf(address) external view returns (uint256) {
        while (gasleft() > 0) {}
        return 0;
    }
}
