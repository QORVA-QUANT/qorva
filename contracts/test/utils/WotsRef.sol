// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IQorvaVault} from "../../src/interfaces/IQorvaVault.sol";

/// @notice Plain-Solidity reference of the WOTS+ scheme in docs/ARCHITECTURE.md section 3.
///         Written independently of the assembly verifier (abi.encodePacked, no assembly) so the
///         two implementations check each other. Test-only: it handles secret keys.
library WotsRef {
    uint256 internal constant LEN = 67;
    uint256 internal constant W_MAX = 15;

    function adrs(uint256 kind, uint256 a, uint256 b, uint256 c) internal pure returns (bytes32) {
        return bytes32(abi.encodePacked(uint128(0), uint32(kind), uint32(a), uint32(b), uint32(c)));
    }

    function f(bytes32 seed, bytes32 ad, bytes32 x) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked(seed, ad, x));
    }

    /// @notice Secret key of one chain: keccak256(secret || seed || adrs(3, leaf, chain, 0)).
    function secretKey(bytes32 secret, bytes32 seed, uint256 leaf, uint256 chainIndex) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked(secret, seed, adrs(3, leaf, chainIndex, 0)));
    }

    function chain(bytes32 seed, uint256 leaf, uint256 chainIndex, bytes32 x, uint256 start, uint256 steps)
        internal
        pure
        returns (bytes32)
    {
        for (uint256 s = start; s < start + steps; s++) {
            x = f(seed, adrs(0, leaf, chainIndex, s), x);
        }
        return x;
    }

    /// @notice 64 base-16 digits of the digest (most significant first) + 3 checksum digits.
    function digits(bytes32 digest) internal pure returns (uint256[67] memory m) {
        uint256 checksum = 0;
        for (uint256 i = 0; i < 32; i++) {
            uint8 b = uint8(digest[i]);
            m[2 * i] = b >> 4;
            m[2 * i + 1] = b & 0x0f;
        }
        for (uint256 i = 0; i < 64; i++) {
            checksum += W_MAX - m[i];
        }
        m[64] = (checksum >> 8) & 0x0f;
        m[65] = (checksum >> 4) & 0x0f;
        m[66] = checksum & 0x0f;
    }

    function leafHash(bytes32 secret, bytes32 seed, uint256 leaf) internal pure returns (bytes32) {
        bytes32[67] memory pk;
        for (uint256 i = 0; i < LEN; i++) {
            pk[i] = chain(seed, leaf, i, secretKey(secret, seed, leaf, i), 0, W_MAX);
        }
        return keccak256(abi.encodePacked(seed, adrs(1, leaf, 0, 0), pk));
    }

    function sign(bytes32 secret, bytes32 seed, uint256 leaf, bytes32 digest)
        internal
        pure
        returns (bytes32[67] memory sig)
    {
        uint256[67] memory m = digits(digest);
        for (uint256 i = 0; i < LEN; i++) {
            sig[i] = chain(seed, leaf, i, secretKey(secret, seed, leaf, i), 0, m[i]);
        }
    }

    function node(bytes32 seed, uint256 level, uint256 index, bytes32 left, bytes32 right)
        internal
        pure
        returns (bytes32)
    {
        return keccak256(abi.encodePacked(seed, adrs(2, level, index, 0), left, right));
    }
}

/// @notice A 256-leaf test tree. Leaves listed as "real" get WOTS+ keys from `secret`; every other
///         leaf is a stand-in hash (building all 256 real leaves costs ~80M gas per tree). The root
///         is still a correct root for the real leaves.
contract TestTree {
    bytes32 public immutable SECRET;
    bytes32 public immutable SEED;
    bytes32 public root;
    bytes32[256] internal leaves;
    mapping(uint256 => bool) public isReal;

    constructor(bytes32 secret, bytes32 seed, uint256[] memory realLeaves, bool allReal) {
        SECRET = secret;
        SEED = seed;
        for (uint256 i = 0; i < realLeaves.length; i++) {
            isReal[realLeaves[i]] = true;
        }
        for (uint256 i = 0; i < 256; i++) {
            if (allReal || isReal[i]) {
                isReal[i] = true;
                leaves[i] = WotsRef.leafHash(secret, seed, i);
            } else {
                leaves[i] = keccak256(abi.encodePacked("qorva-test-stand-in", seed, i));
            }
        }
        root = _root();
    }

    function leafAt(uint256 i) external view returns (bytes32) {
        return leaves[i];
    }

    function authPath(uint256 leaf) public view returns (bytes32[8] memory path) {
        bytes32[] memory level = new bytes32[](256);
        for (uint256 i = 0; i < 256; i++) {
            level[i] = leaves[i];
        }
        uint256 index = leaf;
        for (uint256 h = 1; h <= 8; h++) {
            path[h - 1] = level[index ^ 1];
            bytes32[] memory up = new bytes32[](level.length / 2);
            for (uint256 j = 0; j < up.length; j++) {
                up[j] = WotsRef.node(SEED, h, j, level[2 * j], level[2 * j + 1]);
            }
            level = up;
            index >>= 1;
        }
    }

    function proof(uint256 leaf, bytes32 digest) external view returns (IQorvaVault.WotsProof memory p) {
        require(isReal[leaf], "TestTree: leaf has no keys");
        p.leafIndex = uint8(leaf);
        p.signature = WotsRef.sign(SECRET, SEED, leaf, digest);
        p.authPath = authPath(leaf);
    }

    function _root() internal view returns (bytes32) {
        bytes32[] memory level = new bytes32[](256);
        for (uint256 i = 0; i < 256; i++) {
            level[i] = leaves[i];
        }
        for (uint256 h = 1; h <= 8; h++) {
            bytes32[] memory up = new bytes32[](level.length / 2);
            for (uint256 j = 0; j < up.length; j++) {
                up[j] = WotsRef.node(SEED, h, j, level[2 * j], level[2 * j + 1]);
            }
            level = up;
        }
        return level[0];
    }
}
