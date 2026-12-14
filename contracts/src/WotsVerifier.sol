// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title WotsVerifier
/// @notice Verifies a WOTS+ one-time signature (w = 16, n = 32 bytes, keccak256) and its
///         Merkle path in a depth-8 tree (256 leaves). Bit-level spec: docs/ARCHITECTURE.md section 3.
/// @dev Every hash is keccak256(seed || adrs || data). `adrs` is one 32-byte word:
///      (kind << 96) | (a << 64) | (b << 32) | c, with
///        kind 0 = chain step  (a = leaf, b = chain, c = step)
///        kind 1 = leaf public key compression (a = leaf)
///        kind 2 = tree node   (a = level 1..8, b = node index at that level)
///      Kind 3 is the secret-key PRF used only off-chain by the SDK.
library WotsVerifier {
    uint256 internal constant W_MAX = 15; // w - 1
    uint256 internal constant LEN1 = 64; // 256-bit digest / 4 bits
    uint256 internal constant LEN = 67; // LEN1 + 3 checksum chains
    uint256 internal constant HEIGHT = 8;
    uint256 internal constant LEAVES = 256;

    uint256 internal constant KIND_LEAF = 1;
    uint256 internal constant KIND_NODE = 2;

    error LeafIndexOutOfRange(uint256 leafIndex);

    /// @notice Recomputes the Merkle root implied by a signature on `digest`.
    /// @dev Never reverts on a wrong signature: it simply returns a different root.
    ///      The caller compares the result with its stored root.
    function computeRoot(
        bytes32 digest,
        bytes32 seed,
        uint256 leafIndex,
        bytes32[67] calldata signature,
        bytes32[8] calldata authPath
    ) internal pure returns (bytes32 node) {
        if (leafIndex >= LEAVES) revert LeafIndexOutOfRange(leafIndex);

        uint256 d = uint256(digest);
        uint256 checksum;
        unchecked {
            for (uint256 i; i < LEN1; ++i) {
                checksum += W_MAX - ((d >> (252 - 4 * i)) & 15);
            }
        }

        assembly ("memory-safe") {
            // Scratch memory past the free pointer, never kept:
            //   buf     = seed | adrs(leaf) | pk[0..66]   (69 words = 2208 bytes)
            //   scratch = seed | adrs(step) | x           (3 words)
            let buf := mload(0x40)
            let scratch := add(buf, 2208)
            let leafBits := shl(64, leafIndex)
            mstore(buf, seed)
            mstore(add(buf, 32), or(shl(96, KIND_LEAF), leafBits))
            mstore(scratch, seed)

            for { let i := 0 } lt(i, LEN) { i := add(i, 1) } {
                let m
                switch lt(i, LEN1)
                case 1 { m := and(shr(sub(252, mul(4, i)), d), 15) }
                default { m := and(shr(mul(4, sub(66, i)), checksum), 15) }

                let x := calldataload(add(signature, mul(32, i)))
                let base := or(leafBits, shl(32, i))
                for { let s := m } lt(s, W_MAX) { s := add(s, 1) } {
                    mstore(add(scratch, 32), or(base, s))
                    mstore(add(scratch, 64), x)
                    x := keccak256(scratch, 96)
                }
                mstore(add(buf, add(64, mul(32, i))), x)
            }
            node := keccak256(buf, 2208)
        }

        uint256 index = leafIndex;
        for (uint256 level = 1; level <= HEIGHT; ++level) {
            bytes32 sibling = authPath[level - 1];
            bool isRight = index & 1 == 1;
            index >>= 1;
            node = hashNode(seed, level, index, isRight ? sibling : node, isRight ? node : sibling);
        }
    }

    /// @notice Tree node hash: keccak256(seed || adrs(2, level, index, 0) || left || right).
    function hashNode(bytes32 seed, uint256 level, uint256 index, bytes32 left, bytes32 right)
        internal
        pure
        returns (bytes32 h)
    {
        assembly ("memory-safe") {
            let p := mload(0x40)
            mstore(p, seed)
            mstore(add(p, 32), or(shl(96, KIND_NODE), or(shl(64, level), shl(32, index))))
            mstore(add(p, 64), left)
            mstore(add(p, 96), right)
            h := keccak256(p, 128)
        }
    }
}
