// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {QorvaTestBase} from "./utils/QorvaTestBase.sol";
import {TestTree} from "./utils/WotsRef.sol";
import {RejectingReceiver} from "./utils/Mocks.sol";
import {QorvaFactory} from "../src/QorvaFactory.sol";
import {QorvaVault} from "../src/QorvaVault.sol";
import {IQorvaVault} from "../src/interfaces/IQorvaVault.sol";

contract QorvaFactoryTest is QorvaTestBase {
    bytes32 constant SALT2 = keccak256("salt-2");

    function test_CreateVaultState() public view {
        assertTrue(factory.isVault(address(vault)));
        address[] memory list = factory.vaultsOf(creator);
        assertEq(list.length, 1);
        assertEq(list[0], address(vault));
        assertEq(treasury.balance, FEE, "fee forwarded");
        assertEq(address(vault).balance, DEPOSIT, "rest deposited");
        assertEq(address(factory).balance, 0, "factory keeps nothing");
        assertEq(factory.MAX_CREATION_FEE(), FEE);
        assertEq(factory.creationFee(), FEE);
        assertEq(factory.treasury(), treasury);
        assertEq(factory.owner(), owner);
        assertEq(QorvaVault(payable(factory.IMPLEMENTATION())).FACTORY(), address(factory));
    }

    function test_CreateVaultEmits() public {
        (QorvaFactory.VaultConfig memory cfg, IQorvaVault.WotsProof memory act, address predicted) =
            _prepare(creator, SALT2);
        vm.deal(creator, FEE);
        vm.expectEmit(address(factory));
        emit QorvaFactory.VaultCreated(predicted, creator, hot, backup, cfg.merkleRoot, SALT2, FEE, 0);
        vm.prank(creator);
        address v = factory.createVault{value: FEE}(cfg, SALT2, act);
        assertEq(v, predicted);
        assertEq(v.balance, 0);
        assertEq(factory.vaultsOf(creator).length, 2);
    }

    function test_PredictDependsOnCreator() public view {
        assertTrue(factory.predictVault(creator, SALT2) != factory.predictVault(stranger, SALT2));
        assertTrue(factory.predictVault(creator, SALT2) != factory.predictVault(creator, SALT));
    }

    function test_RevertWhen_FeeTooLow() public {
        (QorvaFactory.VaultConfig memory cfg, IQorvaVault.WotsProof memory act,) = _prepare(creator, SALT2);
        vm.deal(creator, FEE);
        vm.prank(creator);
        vm.expectRevert(abi.encodeWithSelector(QorvaFactory.InsufficientFee.selector, FEE - 1, FEE));
        factory.createVault{value: FEE - 1}(cfg, SALT2, act);
    }

    function test_ZeroFee() public {
        vm.prank(owner);
        factory.setCreationFee(0);
        (QorvaFactory.VaultConfig memory cfg, IQorvaVault.WotsProof memory act,) = _prepare(creator, SALT2);
        uint256 before = treasury.balance;
        vm.prank(creator);
        factory.createVault(cfg, SALT2, act);
        assertEq(treasury.balance, before);
    }

    function test_RevertWhen_TreasuryRejects() public {
        RejectingReceiver r = new RejectingReceiver();
        vm.prank(owner);
        factory.setTreasury(address(r));
        (QorvaFactory.VaultConfig memory cfg, IQorvaVault.WotsProof memory act,) = _prepare(creator, SALT2);
        vm.deal(creator, FEE);
        vm.prank(creator);
        vm.expectRevert(QorvaFactory.FeeTransferFailed.selector);
        factory.createVault{value: FEE}(cfg, SALT2, act);
    }

    /// @notice Keys built for the address of one creator cannot activate a vault sent by another.
    function test_RevertWhen_SentFromAnotherWallet() public {
        (QorvaFactory.VaultConfig memory cfg, IQorvaVault.WotsProof memory act,) = _prepare(creator, SALT2);
        vm.deal(stranger, FEE);
        vm.prank(stranger);
        vm.expectRevert(IQorvaVault.InvalidSignature.selector);
        factory.createVault{value: FEE}(cfg, SALT2, act);
    }

    /// @notice The activation signature binds the config: changing the hot wallet breaks it.
    function test_RevertWhen_ConfigChangedAfterSigning() public {
        (QorvaFactory.VaultConfig memory cfg, IQorvaVault.WotsProof memory act,) = _prepare(creator, SALT2);
        cfg.hotWallet = stranger;
        vm.deal(creator, FEE);
        vm.prank(creator);
        vm.expectRevert(IQorvaVault.InvalidSignature.selector);
        factory.createVault{value: FEE}(cfg, SALT2, act);
    }

    function test_RevertWhen_ActivationLeafNotRegular() public {
        address predicted = factory.predictVault(creator, SALT2);
        uint256[] memory real = new uint256[](1);
        real[0] = 240;
        TestTree t = new TestTree(SECRET1, seedOf(predicted, 0), real, false);
        QorvaFactory.VaultConfig memory cfg = _cfg(t.root());
        IQorvaVault.WotsProof memory act = t.proof(240, activationDigest(predicted, cfg, 240));
        vm.deal(creator, FEE);
        vm.prank(creator);
        vm.expectRevert(abi.encodeWithSelector(IQorvaVault.LeafNotAllowed.selector, 240, 9));
        factory.createVault{value: FEE}(cfg, SALT2, act);
    }

    function test_RevertWhen_InvalidConfig() public {
        (QorvaFactory.VaultConfig memory cfg, IQorvaVault.WotsProof memory act, address predicted) =
            _prepare(creator, SALT2);
        vm.deal(creator, 10 * FEE);
        QorvaFactory.VaultConfig memory bad;

        bad = _copy(cfg);
        bad.merkleRoot = bytes32(0);
        _expectInvalidConfig(bad, act);

        bad = _copy(cfg);
        bad.backupAddress = address(0);
        _expectInvalidConfig(bad, act);

        bad = _copy(cfg);
        bad.backupAddress = predicted;
        _expectInvalidConfig(bad, act);

        bad = _copy(cfg);
        bad.hotWallet = predicted;
        _expectInvalidConfig(bad, act);

        bad = _copy(cfg);
        bad.hotWallet = bad.backupAddress;
        _expectInvalidConfig(bad, act);

        bad = _copy(cfg);
        bad.fuelCapPerTx = bad.fuelCapPerDay + 1;
        _expectInvalidConfig(bad, act);

        bad = _copy(cfg);
        bad.deadline = block.timestamp - 1;
        _expectInvalidConfig(bad, act);
    }

    function test_RevertWhen_SaltReused() public {
        (QorvaFactory.VaultConfig memory cfg, IQorvaVault.WotsProof memory act,) = _prepare(creator, SALT);
        vm.deal(creator, FEE);
        vm.prank(creator);
        vm.expectRevert();
        factory.createVault{value: FEE}(cfg, SALT, act);
    }

    function test_SetCreationFee() public {
        vm.expectEmit(address(factory));
        emit QorvaFactory.CreationFeeUpdated(FEE, 0.1 ether);
        vm.prank(owner);
        factory.setCreationFee(0.1 ether);
        assertEq(factory.creationFee(), 0.1 ether);
    }

    function test_RevertWhen_FeeAboveMax() public {
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(QorvaFactory.FeeAboveMax.selector, FEE + 1, FEE));
        factory.setCreationFee(FEE + 1);
    }

    function test_RevertWhen_NotOwner() public {
        vm.startPrank(stranger);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, stranger));
        factory.setCreationFee(0);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, stranger));
        factory.setTreasury(stranger);
        vm.stopPrank();
    }

    function test_SetTreasury() public {
        vm.expectEmit(address(factory));
        emit QorvaFactory.TreasuryUpdated(treasury, stranger);
        vm.prank(owner);
        factory.setTreasury(stranger);
        assertEq(factory.treasury(), stranger);
        vm.prank(owner);
        vm.expectRevert(QorvaFactory.ZeroAddress.selector);
        factory.setTreasury(address(0));
    }

    function test_OwnershipTwoStep() public {
        vm.prank(owner);
        factory.transferOwnership(stranger);
        assertEq(factory.owner(), owner);
        vm.prank(stranger);
        factory.acceptOwnership();
        assertEq(factory.owner(), stranger);
    }

    function test_RevertWhen_ConstructorArgsBad() public {
        vm.expectRevert(QorvaFactory.ZeroAddress.selector);
        new QorvaFactory(owner, address(0), 0, 0);
        vm.expectRevert(abi.encodeWithSelector(QorvaFactory.FeeAboveMax.selector, 2, 1));
        new QorvaFactory(owner, treasury, 2, 1);
    }

    // ---------------------------------------------------------------- helpers

    function _cfg(bytes32 root) internal view returns (QorvaFactory.VaultConfig memory) {
        return QorvaFactory.VaultConfig({
            merkleRoot: root,
            hotWallet: hot,
            backupAddress: backup,
            fuelCapPerTx: CAP_TX,
            fuelCapPerDay: CAP_DAY,
            deadline: soon()
        });
    }

    function _copy(QorvaFactory.VaultConfig memory c) internal pure returns (QorvaFactory.VaultConfig memory) {
        return QorvaFactory.VaultConfig(
            c.merkleRoot, c.hotWallet, c.backupAddress, c.fuelCapPerTx, c.fuelCapPerDay, c.deadline
        );
    }

    function _prepare(address who, bytes32 salt)
        internal
        returns (QorvaFactory.VaultConfig memory cfg, IQorvaVault.WotsProof memory act, address predicted)
    {
        predicted = factory.predictVault(who, salt);
        uint256[] memory real = new uint256[](1);
        TestTree t = new TestTree(SECRET1, seedOf(predicted, 0), real, false);
        cfg = _cfg(t.root());
        act = t.proof(0, activationDigest(predicted, cfg, 0));
    }

    function _expectInvalidConfig(QorvaFactory.VaultConfig memory cfg, IQorvaVault.WotsProof memory act) internal {
        vm.prank(creator);
        vm.expectRevert(IQorvaVault.InvalidConfig.selector);
        factory.createVault{value: FEE}(cfg, SALT2, act);
    }
}
