# QORVA

A post-quantum HYPE vault on [Elysium](https://elysium.kinetiq.xyz), and the tools around it.

**Live:** https://qorvaquant.xyz

A normal wallet signs with an elliptic-curve key, and every transaction publishes the public key. A large
quantum computer is expected to be able to rebuild the private key from it. QORVA keeps your HYPE in a
vault that only opens with **one-time hash-based keys (WOTS+)**, while a trading bot can still spend a
small, capped daily amount.

## How the vault works

- **Two lanes.** A *Fuel Tank* lets your hot wallet or bot take up to a fixed amount per payment and per
  day, with its normal key. *Everything else* (withdrawals, changing settings, rotating keys, a panic
  sweep) needs a one-time key from your backup file.
- **256 one-time keys** per key set (240 regular, 13 panic, 3 for a fresh set). Each key signs once; the
  vault marks it spent even if the action is refused, so a signature can never be reused.
- **Keys never leave the browser.** They are made on your device and kept in a `.qorva` file locked with
  your passphrase (PBKDF2-SHA256, 600,000 rounds, AES-GCM). The site never sees the file or the passphrase.
- **No owner, no admin, no upgrade path** on vaults. The factory owner can only change the treasury and
  lower the creation fee, never above a fixed maximum.

The full cryptographic specification is in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Contracts (Elysium mainnet, chain 99901)

| Contract | Address |
| :-- | :-- |
| QorvaFactory | [`0xdcb4d8B4F41bb132C4e3951F86427353667f6d2f`](https://elysium.kinetiq.xyz/explorer/address/0xdcb4d8B4F41bb132C4e3951F86427353667f6d2f) |
| QorvaVault (implementation every vault clones) | [`0x4CBaf1AF19513fE746883E8bA356Cc02D91E5D44`](https://elysium.kinetiq.xyz/explorer/address/0x4CBaf1AF19513fE746883E8bA356Cc02D91E5D44) |

Both are verified on the Elysium explorer. Creation fee: 0.15 HYPE (fixed maximum 0.15 HYPE).

## Repository

| Folder | What it is |
| :-- | :-- |
| `contracts/` | Foundry project: `WotsVerifier`, `QorvaVault`, `QorvaFactory`, tests, deploy script |
| `packages/pqc-sdk/` | TypeScript SDK: WOTS+ keys and signing, the spent-key journal, encrypted `.qorva` backups, calldata |
| `packages/scanner/` | Wallet exposure scanner (public key already on chain, open approvals) |
| `packages/config/` | Elysium chain settings and deployment addresses |
| `web/` | The website (Next.js): vault, trade board, swap, bridge, token launch |
| `docs/` | Architecture, security notes, self-audit report |

## Build and test

```bash
# contracts (Foundry)
cd contracts && forge test

# SDK and website (Node 22)
npm ci
npm run test:sdk
npm run dev            # website on http://localhost:4400
```

## Security status

**Self-audited, not audited by a third party.** The self-audit (in [`docs/SELF-AUDIT.md`](docs/SELF-AUDIT.md))
covers 108 Foundry tests with 100% line and branch coverage of the three contracts, fuzz and invariant runs,
cross-language tests between the SDK and Solidity, fork tests against Elysium mainnet, Slither and Aderyn.
Known limits are listed in [`docs/SECURITY.md`](docs/SECURITY.md). Use at your own risk, and start small.

Found a problem? Please report it privately before sharing it publicly.
