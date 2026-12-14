// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {Address} from "@openzeppelin/contracts/utils/Address.sol";
import {IQorvaVault} from "./interfaces/IQorvaVault.sol";
import {QorvaVault} from "./QorvaVault.sol";

/// @title QorvaFactory
/// @notice Deploys personal QorvaVault clones (EIP-1167, CREATE2) and forwards the one-time creation
///         fee to the treasury. The owner can only change `treasury` and lower or raise `creationFee`
///         up to the permanent `MAX_CREATION_FEE`. Nothing here can touch funds inside a vault.
contract QorvaFactory is Ownable2Step {
    struct VaultConfig {
        bytes32 merkleRoot;
        address hotWallet;
        address backupAddress;
        uint128 fuelCapPerTx;
        uint128 fuelCapPerDay;
        uint256 deadline;
    }

    address public immutable IMPLEMENTATION;
    uint256 public immutable MAX_CREATION_FEE;

    uint256 public creationFee;
    address public treasury;
    mapping(address vault => bool) public isVault;
    mapping(address creator => address[]) private _vaultsOf;

    event VaultCreated(
        address indexed vault,
        address indexed creator,
        address indexed hotWallet,
        address backupAddress,
        bytes32 merkleRoot,
        bytes32 userSalt,
        uint256 feePaid,
        uint256 initialDeposit
    );
    event CreationFeeUpdated(uint256 previousFee, uint256 newFee);
    event TreasuryUpdated(address indexed previousTreasury, address indexed newTreasury);

    error ZeroAddress();
    error FeeAboveMax(uint256 fee, uint256 maxFee);
    error InsufficientFee(uint256 sent, uint256 fee);
    error FeeTransferFailed();

    constructor(address initialOwner, address initialTreasury, uint256 initialFee, uint256 maxFee)
        Ownable(initialOwner)
    {
        if (initialTreasury == address(0)) revert ZeroAddress();
        if (initialFee > maxFee) revert FeeAboveMax(initialFee, maxFee);
        IMPLEMENTATION = address(new QorvaVault());
        MAX_CREATION_FEE = maxFee;
        creationFee = initialFee;
        treasury = initialTreasury;
        emit TreasuryUpdated(address(0), initialTreasury);
        emit CreationFeeUpdated(0, initialFee);
    }

    /// @notice Deploys and initializes a vault. `msg.value` must cover `creationFee`; anything above
    ///         the fee is deposited into the new vault in the same transaction.
    /// @param activation WOTS+ signature on ACTION_ACTIVATE from the new tree (see QorvaVault.initialize).
    ///        It only verifies if the tree was built for the address `predictVault(msg.sender, userSalt)`.
    function createVault(VaultConfig calldata config, bytes32 userSalt, IQorvaVault.WotsProof calldata activation)
        external
        payable
        returns (address vault)
    {
        uint256 fee = creationFee;
        if (msg.value < fee) revert InsufficientFee(msg.value, fee);

        vault = Clones.cloneDeterministic(IMPLEMENTATION, _salt(msg.sender, userSalt));
        isVault[vault] = true;
        _vaultsOf[msg.sender].push(vault);
        uint256 deposit = msg.value - fee;
        emit VaultCreated(
            vault, msg.sender, config.hotWallet, config.backupAddress, config.merkleRoot, userSalt, fee, deposit
        );

        // Our own freshly cloned code; it verifies the activation signature and makes no external calls.
        IQorvaVault(vault).initialize(
            config.merkleRoot,
            config.hotWallet,
            config.backupAddress,
            config.fuelCapPerTx,
            config.fuelCapPerDay,
            config.deadline,
            activation
        );

        if (fee != 0) {
            (bool ok,) = treasury.call{value: fee}("");
            if (!ok) revert FeeTransferFailed();
        }
        // The vault's receive() only emits an event, so this cannot fail; sendValue reverts if it ever does.
        if (deposit != 0) Address.sendValue(payable(vault), deposit);
    }

    /// @notice Address a vault will have for `creator` and `userSalt`. The SDK builds the WOTS+ tree
    ///         for this address before deployment.
    function predictVault(address creator, bytes32 userSalt) external view returns (address) {
        return Clones.predictDeterministicAddress(IMPLEMENTATION, _salt(creator, userSalt));
    }

    function vaultsOf(address creator) external view returns (address[] memory) {
        return _vaultsOf[creator];
    }

    function setCreationFee(uint256 newFee) external onlyOwner {
        if (newFee > MAX_CREATION_FEE) revert FeeAboveMax(newFee, MAX_CREATION_FEE);
        emit CreationFeeUpdated(creationFee, newFee);
        creationFee = newFee;
    }

    function setTreasury(address newTreasury) external onlyOwner {
        if (newTreasury == address(0)) revert ZeroAddress();
        emit TreasuryUpdated(treasury, newTreasury);
        treasury = newTreasury;
    }

    /// @dev The creator is part of the salt, so nobody can take another user's predicted address.
    function _salt(address creator, bytes32 userSalt) private pure returns (bytes32) {
        return keccak256(abi.encode(creator, userSalt));
    }
}
