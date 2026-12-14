// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {IQorvaVault} from "./interfaces/IQorvaVault.sol";
import {WotsVerifier} from "./WotsVerifier.sol";

/// @title QorvaVault
/// @notice Personal hybrid vault, deployed as an EIP-1167 clone by QorvaFactory. No owner, no admin,
///         no upgrade path. Spec: docs/ARCHITECTURE.md.
///
///         Fast lane: `hotWallet` may withdraw native HYPE up to `fuelCapPerTx` per transaction and
///         `fuelCapPerDay` per 24-hour period, and may freeze the vault.
///         Heavy lane: everything else needs a WOTS+ signature from one unused leaf of `merkleRoot`.
///         Anyone may submit (relay) a valid heavy-lane proof.
///
///         Consume-on-valid: once a heavy-lane signature is valid its leaf is marked used, even if
///         the action itself then fails (expired, bad parameters, transfer refused). The failure is
///         reported with `ActionFailed` instead of a revert, so a published signature always burns
///         its leaf on-chain. Only an invalid signature, a used or out-of-range leaf, or running out
///         of gas reverts.
contract QorvaVault is IQorvaVault, ReentrancyGuardTransient {
    using SafeERC20 for IERC20;

    // Action ids, signed inside every message digest.
    uint256 public constant ACTION_WITHDRAW_HYPE = 1;
    uint256 public constant ACTION_WITHDRAW_ERC20 = 2;
    uint256 public constant ACTION_UPDATE_FUEL_POLICY = 3;
    uint256 public constant ACTION_UPDATE_HOT_WALLET = 4;
    uint256 public constant ACTION_UPDATE_BACKUP = 5;
    uint256 public constant ACTION_UNFREEZE = 6;
    uint256 public constant ACTION_ROTATE_ROOT = 7;
    uint256 public constant ACTION_PANIC_SWEEP = 8;
    uint256 public constant ACTION_ACTIVATE = 9;

    // Leaf allocation (blueprint 7.2): regular 0-239, panic 240-252, rotation reserve 253-255.
    uint256 public constant LAST_REGULAR_LEAF = 239;
    uint256 public constant LAST_PANIC_LEAF = 252;
    uint256 public constant LAST_LEAF = 255;

    uint256 public constant FUEL_PERIOD = 24 hours;

    bytes32 public constant SEED_TAG = keccak256("QORVA_WOTS_SEED_V1");
    bytes32 public constant MESSAGE_TAG = keccak256("QORVA_WOTS_MESSAGE_V1");

    /// @notice The factory that deployed the implementation; the only caller allowed to initialize.
    address public immutable FACTORY;

    bytes32 public merkleRoot;
    /// @notice Bit i set = leaf i of the current root is used.
    uint256 public usedLeaves;
    address public hotWallet;
    /// @notice Increases on every root rotation; part of the WOTS+ seed and of every digest.
    uint32 public epoch;
    bool public frozen;
    bool private _initialized;
    address public backupAddress;
    uint128 public fuelCapPerTx;
    uint128 public fuelCapPerDay;
    uint128 public fuelSpent;
    uint64 public fuelPeriodStart;

    constructor() {
        FACTORY = msg.sender;
        _initialized = true; // the implementation itself can never be initialized
    }

    receive() external payable {
        emit HypeDeposited(msg.sender, msg.value);
    }

    // ================================================================ setup

    /// @inheritdoc IQorvaVault
    function initialize(
        bytes32 root,
        address hot,
        address backup,
        uint128 capPerTx,
        uint128 capPerDay,
        uint256 deadline,
        WotsProof calldata activation
    ) external {
        if (msg.sender != FACTORY) revert NotFactory();
        if (_initialized) revert AlreadyInitialized();
        if (
            root == bytes32(0) || backup == address(0) || backup == address(this) || hot == address(this)
                || hot == backup || capPerTx > capPerDay || block.timestamp > deadline
        ) revert InvalidConfig();

        uint256 leaf = activation.leafIndex;
        if (leaf > LAST_REGULAR_LEAF) revert LeafNotAllowed(leaf, ACTION_ACTIVATE);
        bytes32 payloadHash = keccak256(abi.encode(hot, backup, uint256(capPerTx), uint256(capPerDay)));
        bytes32 digest = _digest(0, leaf, ACTION_ACTIVATE, payloadHash, deadline);
        if (WotsVerifier.computeRoot(digest, _seed(0), leaf, activation.signature, activation.authPath) != root) {
            revert InvalidSignature();
        }

        _initialized = true;
        merkleRoot = root;
        usedLeaves = 1 << leaf;
        hotWallet = hot;
        backupAddress = backup;
        fuelCapPerTx = capPerTx;
        fuelCapPerDay = capPerDay;
        emit LeafUsed(0, leaf, ACTION_ACTIVATE);
    }

    // ================================================================ fast lane

    /// @inheritdoc IQorvaVault
    function withdrawFuel(uint256 amount, address payable to) external nonReentrant {
        if (msg.sender != hotWallet) revert NotHotWallet();
        if (frozen) revert VaultIsFrozen();
        if (to == address(0)) revert InvalidRecipient();
        if (amount == 0) revert InvalidAmount();
        uint256 capTx = fuelCapPerTx;
        if (amount > capTx) revert FuelCapPerTxExceeded(amount, capTx);

        uint256 start = fuelPeriodStart;
        uint256 spent = fuelSpent;
        if (block.timestamp >= start + FUEL_PERIOD) {
            start = block.timestamp;
            spent = 0;
        }
        uint256 capDay = fuelCapPerDay;
        if (spent + amount > capDay) revert FuelCapPerDayExceeded(amount, capDay > spent ? capDay - spent : 0);
        uint256 balance = address(this).balance;
        if (amount > balance) revert InsufficientBalance(amount, balance);

        spent += amount;
        fuelSpent = uint128(spent); // spent <= fuelCapPerDay <= type(uint128).max
        fuelPeriodStart = uint64(start);
        emit FuelWithdrawn(to, amount, spent, start);
        if (!_sendHype(to, amount)) revert HypeTransferFailed();
    }

    /// @inheritdoc IQorvaVault
    function freeze() external {
        if (msg.sender != hotWallet) revert NotHotWallet();
        if (!frozen) {
            frozen = true;
            emit VaultFrozen(msg.sender);
        }
    }

    // ================================================================ heavy lane

    /// @inheritdoc IQorvaVault
    function masterWithdrawHype(address payable to, uint256 amount, uint256 deadline, WotsProof calldata proof)
        external
        nonReentrant
    {
        if (!_consume(ACTION_WITHDRAW_HYPE, keccak256(abi.encode(to, amount)), deadline, proof)) return;
        uint256 leaf = proof.leafIndex;
        uint256 balance = address(this).balance;
        uint256 value = amount == type(uint256).max ? balance : amount;
        if (to == address(0) || value == 0) {
            _fail(leaf, ACTION_WITHDRAW_HYPE, Failure.InvalidParams);
            return;
        }
        if (value > balance) {
            _fail(leaf, ACTION_WITHDRAW_HYPE, Failure.InsufficientBalance);
            return;
        }
        if (!_sendHype(to, value)) {
            _fail(leaf, ACTION_WITHDRAW_HYPE, Failure.TransferFailed);
            return;
        }
        emit MasterHypeWithdrawn(to, value, leaf);
    }

    /// @inheritdoc IQorvaVault
    function masterWithdrawERC20(address token, address to, uint256 amount, uint256 deadline, WotsProof calldata proof)
        external
        nonReentrant
    {
        if (!_consume(ACTION_WITHDRAW_ERC20, keccak256(abi.encode(token, to, amount)), deadline, proof)) return;
        uint256 leaf = proof.leafIndex;
        if (token == address(0) || to == address(0) || amount == 0) {
            _fail(leaf, ACTION_WITHDRAW_ERC20, Failure.InvalidParams);
            return;
        }
        uint256 value = amount;
        if (amount == type(uint256).max) {
            (bool ok, uint256 balance) = _tokenBalance(token);
            if (!ok || balance == 0) {
                _fail(leaf, ACTION_WITHDRAW_ERC20, Failure.InsufficientBalance);
                return;
            }
            value = balance;
        }
        if (!_sendToken(token, to, value)) {
            _fail(leaf, ACTION_WITHDRAW_ERC20, Failure.TransferFailed);
            return;
        }
        emit MasterERC20Withdrawn(token, to, value, leaf);
    }

    /// @inheritdoc IQorvaVault
    function updateFuelPolicy(uint256 capPerTx, uint256 capPerDay, uint256 deadline, WotsProof calldata proof)
        external
        nonReentrant
    {
        if (!_consume(ACTION_UPDATE_FUEL_POLICY, keccak256(abi.encode(capPerTx, capPerDay)), deadline, proof)) {
            return;
        }
        uint256 leaf = proof.leafIndex;
        if (capPerTx > capPerDay || capPerDay > type(uint128).max) {
            _fail(leaf, ACTION_UPDATE_FUEL_POLICY, Failure.InvalidParams);
            return;
        }
        fuelCapPerTx = uint128(capPerTx);
        fuelCapPerDay = uint128(capPerDay);
        emit FuelPolicyUpdated(capPerTx, capPerDay, leaf);
    }

    /// @inheritdoc IQorvaVault
    function updateHotWallet(address newHotWallet, uint256 deadline, WotsProof calldata proof) external nonReentrant {
        if (!_consume(ACTION_UPDATE_HOT_WALLET, keccak256(abi.encode(newHotWallet)), deadline, proof)) return;
        uint256 leaf = proof.leafIndex;
        // The backup must never be the hot wallet: a panic sweep would then pay a thief.
        if (newHotWallet == address(this) || newHotWallet == backupAddress) {
            _fail(leaf, ACTION_UPDATE_HOT_WALLET, Failure.InvalidParams);
            return;
        }
        emit HotWalletUpdated(hotWallet, newHotWallet, leaf);
        hotWallet = newHotWallet; // address(0) switches the fast lane off
    }

    /// @inheritdoc IQorvaVault
    function updateBackupAddress(address newBackup, uint256 deadline, WotsProof calldata proof) external nonReentrant {
        if (!_consume(ACTION_UPDATE_BACKUP, keccak256(abi.encode(newBackup)), deadline, proof)) return;
        uint256 leaf = proof.leafIndex;
        if (newBackup == address(0) || newBackup == address(this) || newBackup == hotWallet) {
            _fail(leaf, ACTION_UPDATE_BACKUP, Failure.InvalidParams);
            return;
        }
        emit BackupAddressUpdated(backupAddress, newBackup, leaf);
        backupAddress = newBackup;
    }

    /// @inheritdoc IQorvaVault
    function unfreeze(uint256 deadline, WotsProof calldata proof) external nonReentrant {
        if (!_consume(ACTION_UNFREEZE, keccak256(""), deadline, proof)) return;
        frozen = false;
        emit VaultUnfrozen(proof.leafIndex);
    }

    /// @inheritdoc IQorvaVault
    function rotateMerkleRoot(
        bytes32 newMerkleRoot,
        uint256 deadline,
        WotsProof calldata proof,
        WotsProof calldata newTreeProof
    ) external nonReentrant {
        bytes32 payloadHash = keccak256(abi.encode(newMerkleRoot));
        if (!_consume(ACTION_ROTATE_ROOT, payloadHash, deadline, proof)) return;
        uint256 leaf = proof.leafIndex;
        bytes32 oldRoot = merkleRoot;
        uint256 newEpoch = uint256(epoch) + 1;
        uint256 newLeaf = newTreeProof.leafIndex;
        if (
            newMerkleRoot == bytes32(0) || newMerkleRoot == oldRoot || newLeaf > LAST_REGULAR_LEAF
                || newEpoch > type(uint32).max
        ) {
            _fail(leaf, ACTION_ROTATE_ROOT, Failure.InvalidParams);
            return;
        }
        bytes32 newDigest = _digest(newEpoch, newLeaf, ACTION_ROTATE_ROOT, payloadHash, deadline);
        bytes32 provenRoot = WotsVerifier.computeRoot(
            newDigest, _seed(newEpoch), newLeaf, newTreeProof.signature, newTreeProof.authPath
        );
        if (provenRoot != newMerkleRoot) {
            _fail(leaf, ACTION_ROTATE_ROOT, Failure.InvalidParams);
            return;
        }

        merkleRoot = newMerkleRoot;
        epoch = uint32(newEpoch);
        usedLeaves = 1 << newLeaf;
        emit MerkleRootRotated(oldRoot, newMerkleRoot, newEpoch, leaf);
        emit LeafUsed(newEpoch, newLeaf, ACTION_ROTATE_ROOT);
    }

    /// @inheritdoc IQorvaVault
    function executePanicSweep(address[] calldata tokens, uint256 deadline, WotsProof calldata proof)
        external
        nonReentrant
    {
        if (!_consume(ACTION_PANIC_SWEEP, keccak256(abi.encode(tokens)), deadline, proof)) return;
        if (!frozen) {
            frozen = true;
            emit VaultFrozen(msg.sender);
        }
        address backup = backupAddress;

        uint256 hype = address(this).balance;
        if (hype != 0 && !_sendHype(backup, hype)) {
            emit SweepTransferFailed(address(0), hype);
            hype = 0;
        }

        uint256 sent = 0;
        for (uint256 i = 0; i < tokens.length; ++i) {
            address token = tokens[i];
            (bool ok, uint256 balance) = _tokenBalance(token);
            if (!ok) {
                emit SweepTransferFailed(token, 0);
                continue;
            }
            if (balance == 0) continue;
            if (_sendToken(token, backup, balance)) {
                ++sent;
            } else {
                emit SweepTransferFailed(token, balance);
            }
        }
        emit PanicSweepExecuted(backup, hype, sent, proof.leafIndex);
    }

    // ================================================================ views

    /// @inheritdoc IQorvaVault
    function wotsSeed() external view returns (bytes32) {
        return _seed(epoch);
    }

    /// @inheritdoc IQorvaVault
    function wotsSeedFor(uint256 forEpoch) external view returns (bytes32) {
        return _seed(forEpoch);
    }

    /// @inheritdoc IQorvaVault
    function messageDigest(uint256 leafIndex, uint256 action, bytes32 payloadHash, uint256 deadline)
        external
        view
        returns (bytes32)
    {
        return _digest(epoch, leafIndex, action, payloadHash, deadline);
    }

    /// @inheritdoc IQorvaVault
    function fuelAvailable() public view returns (uint256) {
        if (frozen) return 0;
        uint256 spent = block.timestamp >= uint256(fuelPeriodStart) + FUEL_PERIOD ? 0 : fuelSpent;
        uint256 capDay = fuelCapPerDay;
        uint256 left = spent >= capDay ? 0 : capDay - spent;
        uint256 balance = address(this).balance;
        return left < balance ? left : balance;
    }

    /// @inheritdoc IQorvaVault
    function isLeafUsed(uint256 leafIndex) external view returns (bool) {
        return leafIndex <= LAST_LEAF && (usedLeaves >> leafIndex) & 1 == 1;
    }

    /// @inheritdoc IQorvaVault
    function getState() external view returns (VaultState memory s) {
        s.merkleRoot = merkleRoot;
        s.epoch = epoch;
        s.usedLeaves = usedLeaves;
        s.hotWallet = hotWallet;
        s.backupAddress = backupAddress;
        s.frozen = frozen;
        s.fuelCapPerTx = fuelCapPerTx;
        s.fuelCapPerDay = fuelCapPerDay;
        s.fuelSpent = fuelSpent;
        s.fuelPeriodStart = fuelPeriodStart;
        s.fuelAvailable = fuelAvailable();
        s.hypeBalance = address(this).balance;
    }

    // ================================================================ internals

    function _seed(uint256 forEpoch) private view returns (bytes32) {
        return keccak256(abi.encode(SEED_TAG, block.chainid, address(this), forEpoch));
    }

    function _digest(uint256 forEpoch, uint256 leafIndex, uint256 action, bytes32 payloadHash, uint256 deadline)
        private
        view
        returns (bytes32)
    {
        return keccak256(
            abi.encode(MESSAGE_TAG, block.chainid, address(this), forEpoch, leafIndex, action, payloadHash, deadline)
        );
    }

    function _maxLeaf(uint256 action) private pure returns (uint256) {
        if (action == ACTION_ROTATE_ROOT) return LAST_LEAF;
        if (action == ACTION_PANIC_SWEEP) return LAST_PANIC_LEAF;
        return LAST_REGULAR_LEAF;
    }

    /// @dev Checks leaf range and reuse, verifies the signature, marks the leaf used.
    ///      Returns false (leaf still burned) when the signed deadline has passed.
    function _consume(uint256 action, bytes32 payloadHash, uint256 deadline, WotsProof calldata proof)
        private
        returns (bool)
    {
        uint256 leaf = proof.leafIndex;
        if (leaf > _maxLeaf(action)) revert LeafNotAllowed(leaf, action);
        uint256 bit = 1 << leaf;
        uint256 used = usedLeaves;
        if (used & bit != 0) revert LeafAlreadyUsed(leaf);

        uint256 currentEpoch = epoch;
        bytes32 digest = _digest(currentEpoch, leaf, action, payloadHash, deadline);
        if (WotsVerifier.computeRoot(digest, _seed(currentEpoch), leaf, proof.signature, proof.authPath) != merkleRoot)
        {
            revert InvalidSignature();
        }

        usedLeaves = used | bit;
        emit LeafUsed(currentEpoch, leaf, action);
        if (block.timestamp > deadline) {
            emit ActionFailed(currentEpoch, leaf, action, Failure.Expired);
            return false;
        }
        return true;
    }

    function _fail(uint256 leaf, uint256 action, Failure reason) private {
        emit ActionFailed(epoch, leaf, action, reason);
    }

    /// @dev Native transfer without copying return data. If the call failed because it ran out of
    ///      gas, the whole transaction reverts, so a relayer cannot burn a leaf by sending too little gas.
    function _sendHype(address to, uint256 amount) private returns (bool ok) {
        uint256 gasBefore = gasleft();
        assembly ("memory-safe") {
            ok := call(gas(), to, amount, 0, 0, 0, 0)
        }
        if (!ok) _revertIfOutOfGas(gasBefore);
    }

    function _sendToken(address token, address to, uint256 amount) private returns (bool ok) {
        uint256 gasBefore = gasleft();
        ok = IERC20(token).trySafeTransfer(to, amount);
        if (!ok) _revertIfOutOfGas(gasBefore);
    }

    /// @dev balanceOf(this) via staticcall, reading at most 32 bytes of return data.
    function _tokenBalance(address token) private view returns (bool ok, uint256 amount) {
        uint256 gasBefore = gasleft();
        assembly ("memory-safe") {
            let p := mload(0x40)
            mstore(p, shl(224, 0x70a08231))
            mstore(add(p, 4), address())
            // Two steps on purpose: Yul evaluates arguments right to left, so returndatasize()
            // must be read after the staticcall has run.
            ok := staticcall(gas(), token, p, 36, 0, 32)
            ok := and(ok, gt(returndatasize(), 31))
            amount := mload(0)
        }
        if (!ok) _revertIfOutOfGas(gasBefore);
    }

    /// @dev A call that fails with almost nothing left (63/64 rule) is treated as out-of-gas.
    function _revertIfOutOfGas(uint256 gasBefore) private view {
        if (gasleft() <= gasBefore / 63) revert InsufficientGas();
    }
}
