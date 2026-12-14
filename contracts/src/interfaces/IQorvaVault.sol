// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title IQorvaVault
/// @notice Hybrid vault: a capped HYPE Fuel Tank for a hot wallet (fast lane, ECDSA) and a
///         master vault controlled only by WOTS+ one-time signatures (heavy lane, post-quantum).
interface IQorvaVault {
    /// @notice One WOTS+ signature plus its Merkle path. `leafIndex` is the one-time key used.
    struct WotsProof {
        uint8 leafIndex;
        bytes32[67] signature;
        bytes32[8] authPath;
    }

    /// @notice Full vault state in one call, for the web app.
    struct VaultState {
        bytes32 merkleRoot;
        uint32 epoch;
        uint256 usedLeaves;
        address hotWallet;
        address backupAddress;
        bool frozen;
        uint128 fuelCapPerTx;
        uint128 fuelCapPerDay;
        uint128 fuelSpent;
        uint64 fuelPeriodStart;
        uint256 fuelAvailable;
        uint256 hypeBalance;
    }

    /// @notice Why a heavy-lane action with a valid signature did nothing (its leaf is still burned).
    enum Failure {
        None,
        Expired,
        InvalidParams,
        InsufficientBalance,
        TransferFailed
    }

    // ---------------------------------------------------------------- events

    event HypeDeposited(address indexed from, uint256 amount);
    event FuelWithdrawn(address indexed to, uint256 amount, uint256 spentInPeriod, uint256 periodStart);
    event VaultFrozen(address indexed by);
    event VaultUnfrozen(uint256 indexed leafIndex);
    event LeafUsed(uint256 indexed epoch, uint256 indexed leafIndex, uint256 indexed action);
    event ActionFailed(uint256 indexed epoch, uint256 indexed leafIndex, uint256 indexed action, Failure reason);
    event MasterHypeWithdrawn(address indexed to, uint256 amount, uint256 indexed leafIndex);
    event MasterERC20Withdrawn(address indexed token, address indexed to, uint256 amount, uint256 indexed leafIndex);
    event FuelPolicyUpdated(uint256 capPerTx, uint256 capPerDay, uint256 indexed leafIndex);
    event HotWalletUpdated(address indexed previous, address indexed current, uint256 indexed leafIndex);
    event BackupAddressUpdated(address indexed previous, address indexed current, uint256 indexed leafIndex);
    event MerkleRootRotated(bytes32 previousRoot, bytes32 newRoot, uint256 indexed newEpoch, uint256 indexed leafIndex);
    event PanicSweepExecuted(address indexed backup, uint256 hypeAmount, uint256 tokenCount, uint256 indexed leafIndex);
    event SweepTransferFailed(address indexed token, uint256 amount);

    // ---------------------------------------------------------------- errors

    error NotFactory();
    error AlreadyInitialized();
    error InvalidConfig();
    error NotHotWallet();
    error VaultIsFrozen();
    error InvalidRecipient();
    error InvalidAmount();
    error FuelCapPerTxExceeded(uint256 amount, uint256 capPerTx);
    error FuelCapPerDayExceeded(uint256 amount, uint256 available);
    error InsufficientBalance(uint256 amount, uint256 balance);
    error HypeTransferFailed();
    error LeafNotAllowed(uint256 leafIndex, uint256 action);
    error LeafAlreadyUsed(uint256 leafIndex);
    error InvalidSignature();
    error InsufficientGas();

    // ---------------------------------------------------------------- setup

    /// @dev `activation` is a signature from the new tree on ACTION_ACTIVATE. It proves the root's keys
    ///      exist and were built for this vault address, chain and epoch 0, so a wrong root can never
    ///      lock funds. Its leaf is marked used.
    function initialize(
        bytes32 root,
        address hot,
        address backup,
        uint128 capPerTx,
        uint128 capPerDay,
        uint256 deadline,
        WotsProof calldata activation
    ) external;

    // ---------------------------------------------------------------- fast lane (hot wallet)

    function withdrawFuel(uint256 amount, address payable to) external;
    function freeze() external;

    // ---------------------------------------------------------------- heavy lane (anyone may relay a valid proof)

    function masterWithdrawHype(address payable to, uint256 amount, uint256 deadline, WotsProof calldata proof) external;
    function masterWithdrawERC20(address token, address to, uint256 amount, uint256 deadline, WotsProof calldata proof)
        external;
    function updateFuelPolicy(uint256 capPerTx, uint256 capPerDay, uint256 deadline, WotsProof calldata proof) external;
    function updateHotWallet(address newHotWallet, uint256 deadline, WotsProof calldata proof) external;
    function updateBackupAddress(address newBackup, uint256 deadline, WotsProof calldata proof) external;
    function unfreeze(uint256 deadline, WotsProof calldata proof) external;
    /// @dev `proof` is from the current tree. `newTreeProof` is from the new tree (epoch + 1) on the same
    ///      message; it proves the new root works before the old one is dropped.
    function rotateMerkleRoot(
        bytes32 newMerkleRoot,
        uint256 deadline,
        WotsProof calldata proof,
        WotsProof calldata newTreeProof
    ) external;
    function executePanicSweep(address[] calldata tokens, uint256 deadline, WotsProof calldata proof) external;

    // ---------------------------------------------------------------- views

    function wotsSeed() external view returns (bytes32);
    function wotsSeedFor(uint256 forEpoch) external view returns (bytes32);
    function messageDigest(uint256 leafIndex, uint256 action, bytes32 payloadHash, uint256 deadline)
        external
        view
        returns (bytes32);
    function fuelAvailable() external view returns (uint256);
    function isLeafUsed(uint256 leafIndex) external view returns (bool);
    function getState() external view returns (VaultState memory);
}
