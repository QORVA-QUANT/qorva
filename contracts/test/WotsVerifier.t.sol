// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {WotsVerifier} from "../src/WotsVerifier.sol";
import {IQorvaVault} from "../src/interfaces/IQorvaVault.sol";
import {TestTree, WotsRef} from "./utils/WotsRef.sol";

/// @dev Exposes the library with calldata arguments, as the vault uses it.
contract VerifierHarness {
    function computeRoot(
        bytes32 digest,
        bytes32 seed,
        uint256 leafIndex,
        bytes32[67] calldata sig,
        bytes32[8] calldata path
    ) external pure returns (bytes32) {
        return WotsVerifier.computeRoot(digest, seed, leafIndex, sig, path);
    }

    function measure(
        bytes32 digest,
        bytes32 seed,
        uint256 leafIndex,
        bytes32[67] calldata sig,
        bytes32[8] calldata path
    ) external view returns (bytes32 root, uint256 gasUsed) {
        uint256 g = gasleft();
        root = WotsVerifier.computeRoot(digest, seed, leafIndex, sig, path);
        gasUsed = g - gasleft();
    }
}

contract WotsVerifierTest is Test {
    VerifierHarness internal h;
    TestTree internal tree;
    bytes32 internal constant SEED = keccak256("seed");
    bytes32 internal constant SECRET = keccak256("secret");

    function setUp() public {
        h = new VerifierHarness();
        uint256[] memory real = new uint256[](4);
        real[0] = 0;
        real[1] = 7;
        real[2] = 128;
        real[3] = 255;
        tree = new TestTree(SECRET, SEED, real, false);
    }

    function _check(uint256 leaf, bytes32 digest) internal view returns (bytes32) {
        IQorvaVault.WotsProof memory p = tree.proof(leaf, digest);
        return h.computeRoot(digest, SEED, leaf, p.signature, p.authPath);
    }

    function test_ValidSignatureGivesRoot() public view {
        assertEq(_check(0, keccak256("m0")), tree.root());
        assertEq(_check(7, keccak256("m7")), tree.root());
        assertEq(_check(128, keccak256("m128")), tree.root());
        assertEq(_check(255, keccak256("m255")), tree.root());
    }

    function testFuzz_ValidSignatureAnyDigest(bytes32 digest, uint8 pick) public view {
        uint256[4] memory leaves = [uint256(0), 7, 128, 255];
        uint256 leaf = leaves[pick % 4];
        assertEq(_check(leaf, digest), tree.root());
    }

    function test_ExtremeDigests() public view {
        assertEq(_check(0, bytes32(0)), tree.root(), "all-zero digest: longest verification");
        assertEq(_check(0, bytes32(type(uint256).max)), tree.root(), "all-ones digest: shortest verification");
    }

    function testFuzz_OneBitFlipInSignatureFails(bytes32 digest, uint8 word, uint8 bit) public view {
        uint256 w = uint256(word) % 67;
        IQorvaVault.WotsProof memory p = tree.proof(7, digest);
        p.signature[w] = p.signature[w] ^ bytes32(uint256(1) << bit);
        assertTrue(h.computeRoot(digest, SEED, 7, p.signature, p.authPath) != tree.root());
    }

    function testFuzz_OneBitFlipInDigestFails(bytes32 digest, uint8 bit) public view {
        IQorvaVault.WotsProof memory p = tree.proof(7, digest);
        bytes32 other = digest ^ bytes32(uint256(1) << bit);
        assertTrue(h.computeRoot(other, SEED, 7, p.signature, p.authPath) != tree.root());
    }

    function testFuzz_OneBitFlipInAuthPathFails(bytes32 digest, uint8 level, uint8 bit) public view {
        uint256 l = uint256(level) % 8;
        IQorvaVault.WotsProof memory p = tree.proof(128, digest);
        p.authPath[l] = p.authPath[l] ^ bytes32(uint256(1) << bit);
        assertTrue(h.computeRoot(digest, SEED, 128, p.signature, p.authPath) != tree.root());
    }

    function test_WrongLeafIndexFails() public view {
        bytes32 digest = keccak256("m");
        IQorvaVault.WotsProof memory p = tree.proof(7, digest);
        assertTrue(h.computeRoot(digest, SEED, 6, p.signature, p.authPath) != tree.root());
        assertTrue(h.computeRoot(digest, SEED, 135, p.signature, p.authPath) != tree.root());
    }

    function test_WrongSeedFails() public view {
        bytes32 digest = keccak256("m");
        IQorvaVault.WotsProof memory p = tree.proof(7, digest);
        assertTrue(h.computeRoot(digest, keccak256("other seed"), 7, p.signature, p.authPath) != tree.root());
    }

    function test_RevertWhen_LeafIndexOutOfRange() public {
        bytes32[67] memory sig;
        bytes32[8] memory path;
        vm.expectRevert(abi.encodeWithSelector(WotsVerifier.LeafIndexOutOfRange.selector, 256));
        h.computeRoot(bytes32(0), SEED, 256, sig, path);
    }

    /// @notice With ONE signature, raising a message digit (hashing that chain forward) always
    ///         lowers the checksum, so the forged signature cannot verify. This is the property
    ///         that breaks when one leaf signs TWO messages (docs/ARCHITECTURE.md section 5).
    function test_ChecksumBlocksSingleSignatureForgery() public view {
        bytes32 digest = keccak256("pay 1 HYPE to alice");
        IQorvaVault.WotsProof memory p = tree.proof(7, digest);
        uint256[67] memory m = WotsRef.digits(digest);
        // Find a message digit we can raise by one.
        uint256 i = 0;
        while (m[i] == 15) i++;
        bytes32 forgedDigest = bytes32(uint256(digest) + (uint256(1) << (252 - 4 * i)));
        p.signature[i] = WotsRef.f(SEED, WotsRef.adrs(0, 7, i, m[i]), p.signature[i]);
        // The message part now matches the forged digest, but the checksum part does not.
        assertTrue(h.computeRoot(forgedDigest, SEED, 7, p.signature, p.authPath) != tree.root());
    }

    function test_ReferenceDigitsMatchSpec() public pure {
        uint256[67] memory m = WotsRef.digits(bytes32(uint256(0x1f) << 248));
        assertEq(m[0], 1);
        assertEq(m[1], 15);
        assertEq(m[2], 0);
        // checksum = (15-1) + (15-15) + 62 * 15 = 944 = 0x3B0
        assertEq(m[64], 3);
        assertEq(m[65], 11);
        assertEq(m[66], 0);
    }

    function test_GasVerify() public {
        bytes32[3] memory ds = [bytes32(0), keccak256("typical"), bytes32(type(uint256).max)];
        string[3] memory names = ["worst (all-zero digest)", "typical", "best (all-ones digest)"];
        for (uint256 k = 0; k < 3; k++) {
            IQorvaVault.WotsProof memory p = tree.proof(128, ds[k]);
            (bytes32 r, uint256 g) = h.measure(ds[k], SEED, 128, p.signature, p.authPath);
            assertEq(r, tree.root());
            emit log_named_uint(string.concat("verify gas, ", names[k]), g);
        }
    }
}
