# QORVA — Security

Status: **not deployed. Self-audited only; no external audit.** This file is also the source for the `/security` page.

## 1. What QORVA protects

A `QorvaVault` holds native HYPE and ERC-20 tokens (including Montra tokens). It has two lanes:

| Lane | Who | Can do |
| :--- | :--- | :--- |
| Fast lane | The hot wallet (ECDSA, e.g. MetaMask or a trading bot) | Withdraw native HYPE up to `fuelCapPerTx` per transaction and `fuelCapPerDay` per 24-hour period; freeze the vault |
| Heavy lane | Whoever holds the WOTS+ master key (the `.qorva` file + passphrase) | Everything else: withdraw any HYPE or token, change limits, change hot wallet or backup, unfreeze, rotate keys, panic sweep |

The vault has **no owner, no admin and no upgrade path**. The factory owner can only change the treasury address and the one-time creation fee (never above `MAX_CREATION_FEE`). Nothing in the factory can touch a vault.

## 2. Known limits (read before using)

| Risk | What happens |
| :--- | :--- |
| You lose **both** the `.qorva` file and its passphrase | Nobody, including the QORVA team, can recover the master vault. The fast lane can still withdraw HYPE within its daily cap while the hot wallet exists. |
| Hot wallet or trading bot is stolen | The thief can take at most what the fuel tank allows: `fuelCapPerTx` per transaction, `fuelCapPerDay` per period. Across the edge of two periods that can reach 2 × `fuelCapPerDay` within 24 hours. Freeze the vault from the hot wallet, then change the hot wallet with the master key. |
| One-time key signs two different messages | WOTS+ breaks. The SDK writes every leaf to a journal before it signs and never reuses one, and the contract burns a leaf as soon as a valid signature reaches it (even if the action fails). Remaining risk: signing from two devices with an old `.qorva` file. Sign from one device and keep the newest file. |
| Backup address is a normal wallet | A panic sweep moves funds **out of** post-quantum protection into that ECDSA wallet. Prefer a second QORVA vault as the backup. The contract refuses a backup equal to the hot wallet. |
| Elysium itself (sequencer, bridge, rollup validators) | Still ECDSA and outside QORVA's control. |
| Token contracts with admin keys | WHYPE is an upgradeable proxy; the Montra launch factory is upgradeable (2-of-3 Safe). A token admin can change a token even while your vault is safe. |
| Copycat websites | Signatures are bound to one vault address and one chain ID. Always check the domain and the factory address on `/security`. |

QORVA does **not** make a wallet "fully quantum-safe". It moves control of the assets inside the vault to hash-based keys.

## 3. Cryptography

WOTS+ (w = 16, 67 chains, keccak256) under a depth-8 Merkle tree (256 one-time keys). Every hash carries a per-vault, per-epoch seed and a position tag. Every signed message carries the chain ID, the vault address, the epoch, the leaf index, the action, a hash of its parameters and a deadline. Full bit-level spec: `docs/ARCHITECTURE.md`.

Hash-based signatures rely only on the security of keccak256. A quantum computer running Grover's algorithm reduces 256-bit preimage resistance to about 128 bits.

## 4. Self-audit results

See `docs/SELF-AUDIT.md` for commands, raw outputs and the full list. Summary:

- Foundry: unit, fuzz, invariant, fork (Elysium mainnet, real WHYPE) and cross-language (TypeScript SDK ↔ Solidity) tests.
- Slither 0.11.6: no High finding; one Medium judged a false positive; Low findings are by design (timestamps).
- Aderyn 0.6.8: two "High" findings judged false positives (explained in `SELF-AUDIT.md`).

## 5. Reporting a problem

Until a public channel exists, report privately to the project owner. Please do not publish an issue before it is fixed.
