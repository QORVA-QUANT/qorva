// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {QorvaTestBase} from "../utils/QorvaTestBase.sol";
import {TestTree} from "../utils/WotsRef.sol";
import {QorvaFactory} from "../../src/QorvaFactory.sol";
import {IQorvaVault} from "../../src/interfaces/IQorvaVault.sol";

interface IWHYPE {
    function deposit() external payable;
    function transfer(address to, uint256 amount) external returns (bool);
    function balanceOf(address who) external view returns (uint256);
}

/// @notice Full flow on a fork of Elysium mainnet (chain 99901) with the real WHYPE token, and the
///         gas of every action. Run: forge test --match-path "test/fork/*" -vv
contract ElysiumForkTest is QorvaTestBase {
    uint256 internal constant FORK_BLOCK = 21_118_000;
    IWHYPE internal constant WHYPE = IWHYPE(0xbA876237B0F021A6c6D852d6c26E107997cC5E81);
    address payable internal alice = payable(address(0xA11CE));

    function setUp() public override {
        vm.createSelectFork("elysium", FORK_BLOCK);
        super.setUp();
        assertEq(block.chainid, 99901);
        // Wrap 20 HYPE into real WHYPE and put it in the vault.
        vm.deal(address(this), 20 ether);
        WHYPE.deposit{value: 20 ether}();
        require(WHYPE.transfer(address(vault), 20 ether), "WHYPE transfer");
    }

    function _gas(string memory label, uint256 before) internal {
        emit log_named_uint(label, before - gasleft());
    }

    function test_Fork_CreateVaultGas() public {
        uint256 d = soon();
        bytes32 salt2 = keccak256("fork-salt-2");
        address predicted = factory.predictVault(creator, salt2);
        uint256[] memory real = new uint256[](1);
        TestTree t2 = new TestTree(SECRET1, seedOf(predicted, 0), real, false);
        QorvaFactory.VaultConfig memory cfg = QorvaFactory.VaultConfig({
            merkleRoot: t2.root(),
            hotWallet: hot,
            backupAddress: backup,
            fuelCapPerTx: CAP_TX,
            fuelCapPerDay: CAP_DAY,
            deadline: d
        });
        IQorvaVault.WotsProof memory act = t2.proof(0, activationDigest(predicted, cfg, 0));
        vm.deal(creator, FEE);
        vm.prank(creator);
        uint256 g = gasleft();
        factory.createVault{value: FEE}(cfg, salt2, act);
        _gas("createVault (incl. WOTS+ activation)", g);
        assertEq(treasury.balance, 2 * FEE);
    }

    function test_Fork_FullFlowAndGas() public {
        uint256 d = soon();
        uint256 g;

        vm.prank(hot);
        g = gasleft();
        vault.withdrawFuel(1 ether, alice);
        _gas("withdrawFuel (fast lane)", g);

        vm.prank(hot);
        g = gasleft();
        vault.freeze();
        _gas("freeze", g);

        IQorvaVault.WotsProof memory p = sign(1, 6, emptyPayload(), d);
        g = gasleft();
        vault.unfreeze(d, p);
        _gas("unfreeze (WOTS+)", g);

        p = sign(2, 1, keccak256(abi.encode(alice, 5 ether)), d);
        g = gasleft();
        vault.masterWithdrawHype(alice, 5 ether, d, p);
        _gas("masterWithdrawHype (WOTS+)", g);

        p = sign(3, 2, keccak256(abi.encode(address(WHYPE), alice, 4 ether)), d);
        g = gasleft();
        vault.masterWithdrawERC20(address(WHYPE), alice, 4 ether, d, p);
        _gas("masterWithdrawERC20 WHYPE (WOTS+)", g);
        assertEq(WHYPE.balanceOf(alice), 4 ether);

        p = sign(4, 3, keccak256(abi.encode(uint256(1 ether), uint256(3 ether))), d);
        g = gasleft();
        vault.updateFuelPolicy(1 ether, 3 ether, d, p);
        _gas("updateFuelPolicy (WOTS+)", g);

        TestTree next = new TestTree(SECRET1, seedOf(address(vault), 1), realLeaves(), false);
        bytes32 ph = keccak256(abi.encode(next.root()));
        p = sign(5, 7, ph, d);
        IQorvaVault.WotsProof memory np = next.proof(0, digestOf(address(vault), 1, 0, 7, ph, d));
        g = gasleft();
        vault.rotateMerkleRoot(next.root(), d, p, np);
        _gas("rotateMerkleRoot (two WOTS+ proofs)", g);

        address[] memory tokens = new address[](1);
        tokens[0] = address(WHYPE);
        p = signWith(next, 240, 8, keccak256(abi.encode(tokens)), d);
        g = gasleft();
        vault.executePanicSweep(tokens, d, p);
        _gas("executePanicSweep HYPE + WHYPE (WOTS+)", g);

        assertTrue(vault.frozen());
        assertEq(WHYPE.balanceOf(backup), 16 ether);
        assertEq(backup.balance, DEPOSIT - 1 ether - 5 ether);
        assertEq(address(vault).balance, 0);
    }
}
