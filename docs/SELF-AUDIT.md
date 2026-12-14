# QORVA — Audit internal (Fase 3)

Tanggal: 2026-12-10. **Ini audit internal kami sendiri, bukan audit pihak ketiga.** Semua pekerjaan berat mengikuti [ATURAN-SELF-AUDIT.md](../../../ATURAN-SELF-AUDIT.md): satu pekerjaan berat dalam satu waktu, Foundry 2 thread, prioritas rendah, profil berat sekali saja.

Keluaran mentah ada di [audit-raw/](audit-raw/).

## 1. Ringkasan

| Pemeriksaan | Hasil |
| :--- | :--- |
| Tes Foundry (unit, fuzz 1.000 run, invariant 256 × 100, silang, fork) | **108 lulus, 0 gagal** (`audit-raw/forge-test-all.txt`) |
| Profil berat (fuzz 20.000 run, invariant 2.500 × 100 = 250.000 panggilan) | **Lulus, 0 pelanggaran** (`audit-raw/forge-test-deep.txt`) |
| Coverage `WotsVerifier`, `QorvaVault`, `QorvaFactory` | **100% baris, statement, cabang, fungsi** (`audit-raw/coverage.txt`) |
| Tes silang TypeScript SDK ↔ Solidity | **5/5 lulus** (`test/CrossLanguage.t.sol`) |
| Tes fork Elysium mainnet (blok 21.118.000, WHYPE asli) | **2/2 lulus**, gas di Bagian 4 |
| Tes SDK (node:test) | **33/33 lulus** |
| Slither 0.11.6 | 0 High, 1 Medium (positif palsu), 4 Low (disengaja), 8 Informational |
| Aderyn 0.6.8 | 2 "High" (keduanya positif palsu), 4 Low (dijelaskan) |
| `forge fmt --check` | Bersih |

Temuan nyata yang diperbaiki selama audit: lihat Bagian 5.

## 2. Invariant (blueprint 9.4)

Diuji oleh `test/invariant/VaultInvariants.t.sol` dengan *handler* yang mengacak penarikan Fuel Tank, freeze, lompatan waktu, setoran, penarikan HYPE/token lewat WOTS+, ubah kebijakan, unfreeze, pemutaran ulang tanda tangan, dan pemakaian tanda tangan di brankas lain.

| Invariant | Status |
| :--- | :--- |
| Hot wallet tidak pernah melewati `fuelCapPerTx` per transaksi atau `fuelCapPerDay` per periode | Lulus |
| Model Fuel Tank dan kontrak selalu sepakat (tidak ada sukses/gagal yang tak terduga) | Lulus |
| Saat beku, `withdrawFuel` selalu gagal | Lulus |
| Hanya hot wallet yang bisa memakai jalur cepat | Lulus |
| Hot wallet tidak pernah menerima 1 unit token pun; token hanya keluar lewat jalur berat | Lulus |
| Setiap wei HYPE tercatat (masuk − Fuel − master = saldo) | Lulus |
| Satu daun tidak pernah bisa dipakai dua kali | Lulus |
| Tanda tangan sah untuk brankas A tidak pernah berlaku di brankas B | Lulus |
| Factory dan treasury tidak memegang apa pun | Lulus |

Catatan: invariant blueprint "jendela 24 jam mana pun" diperjelas menjadi "per periode 24 jam" (keputusan D6). Dalam jendela yang melintasi dua periode maksimum 2 × batas harian; ini tertulis di SECURITY.md.

Per run, handler benar-benar bekerja: contoh 3 run memperlihatkan 12–22 penarikan Fuel Tank sukses dan 11–20 aksi jalur berat sukses (dicek dengan `afterInvariant`).

## 3. Profil berat (sekali sebelum mainnet)

Perintah: `FOUNDRY_PROFILE=deep forge test --no-match-path "test/fork/*"` dengan `start /belownormal`, 2 thread.

| Bagian | Hasil |
| :--- | :--- |
| Invariant (`VaultInvariants`) | **2.500 run × 100 = 250.000 panggilan, 0 revert, 0 pelanggaran**, 177 detik |
| Fuzz `WotsVerifier` (20.000 run per tes) | Lulus: tanda tangan sah untuk digest acak; 1 bit diubah di tanda tangan, digest, atau jalur Merkle selalu gagal |
| Semua suite lain | 106/106 lulus |
| Durasi total | 186 detik (2 thread, prioritas rendah); tidak ada proses tertinggal |

Bytecode yang diuji = bytecode final. Jalankan ulang profil ini hanya bila kode kontrak berubah.

## 4. Gas di fork Elysium mainnet

Diukur di dalam tes (angka atas; sudah termasuk menyusun calldata di pemanggil). Harga gas saat Fase 0: 0,5 gwei; biaya data L1 saat itu 0.

| Aksi | Gas | ≈ HYPE pada 0,5 gwei |
| :--- | ---: | ---: |
| `createVault` (termasuk tanda tangan aktivasi) | 400.975 | 0,0002 |
| `withdrawFuel` | 95.860 | 0,00005 |
| `freeze` | 30.956 | 0,00002 |
| `unfreeze` (WOTS+) | 183.582 | 0,00009 |
| `masterWithdrawHype` (WOTS+) | 202.388 | 0,0001 |
| `masterWithdrawERC20` WHYPE (WOTS+) | 227.519 | 0,00011 |
| `updateFuelPolicy` (WOTS+) | 183.053 | 0,00009 |
| `rotateMerkleRoot` (dua tanda tangan) | 345.408 | 0,00017 |
| `executePanicSweep` HYPE + WHYPE | 275.088 | 0,00014 |

Verifikasi WOTS+ saja: 32.006 (terbaik) / 89.516 (biasa) / 166.196 (terburuk).

## 5. Temuan dan perbaikan selama audit

| # | Temuan | Tingkat | Status |
| :--- | :--- | :--- | :--- |
| F-1 | `_tokenBalance` membaca `returndatasize()` sebelum `staticcall` dijalankan (Yul mengevaluasi argumen dari kanan ke kiri) | Tinggi bila lolos | **Diperbaiki** sebelum tes pertama |
| F-2 | Root salah saat membuat brankas atau rotasi bisa mengunci dana selamanya | Tinggi (desain) | **Diperbaiki**: bukti kepemilikan kunci saat aktivasi dan rotasi (D3) |
| F-3 | Hot wallet = alamat backup membuat panic sweep membayar pencuri | Sedang (desain) | **Diperbaiki**: kontrak menolak kombinasi ini di `initialize`, `updateHotWallet`, `updateBackupAddress` |
| F-4 | Relayer bisa membakar daun dengan sengaja mengirim gas terlalu sedikit (aturan 63/64) | Sedang | **Diperbaiki**: panggilan keluar yang gagal karena kehabisan gas me-*revert* seluruh transaksi (`InsufficientGas`) |
| F-5 | Satu daun cadangan rotasi bisa hangus karena satu kegagalan | Sedang (desain) | **Diperbaiki**: 3 daun cadangan + rotasi boleh pakai daun reguler (D1) |
| F-6 | Factory menulis state setelah memanggil vault (Slither reentrancy-benign) | Rendah | **Diperbaiki**: urutan efek sebelum panggilan |
| F-7 | Invariant handler awal hampir tidak menguji Fuel Tank (brankas cepat beku) | Kualitas tes | **Diperbaiki**: handler diseimbangkan |
| F-8 | `block.number` untuk blok deploy salah di Elysium | Rendah (operasional) | **Diperbaiki**: script tidak mencatatnya; ambil dari receipt |

## 6. Temuan alat yang diterima (dengan alasan)

| Alat | Temuan | Alasan diterima |
| :--- | :--- | :--- |
| Slither | `incorrect-equality` (Medium): `value == 0` di `masterWithdrawHype` | Disengaja; mengirim wei ke brankas tidak merugikan siapa pun |
| Slither | `timestamp` (Low) ×4 | Disengaja: Elysium `block.number` = blok HyperEVM, jadi waktu memakai timestamp. Sequencer hanya bisa menggeser beberapa detik |
| Slither | `assembly` ×4 | Ditinjau manual; diuji 100% cabang |
| Slither | `low-level-calls` (factory → treasury) | Hasilnya dicek; gagal = revert |
| Slither | `naming-convention` ×3 | Gaya: *immutable* ditulis HURUF BESAR |
| Aderyn | H-1 "Ether terkunci" | Positif palsu: brankas punya `withdrawFuel`, `masterWithdrawHype`, `executePanicSweep` (transfer lewat assembly yang tidak dikenali alat) |
| Aderyn | H-2 "urutan shift assembly" | Positif palsu: `shl(224, selector)` benar (menggeser selector ke 4 byte teratas) |
| Aderyn | L-1 sentralisasi | Owner factory hanya bisa ubah treasury dan biaya ≤ batas permanen |
| Aderyn | L-2 fungsi internal dipakai sekali | Gaya |
| Aderyn | L-3 revert di dalam loop | Disengaja: deteksi kehabisan gas di panic sweep |
| Aderyn | L-4 error tidak dipakai | Positif palsu: error dideklarasikan di interface dan dipakai di kontrak |

## 7. Yang tidak dicakup

- Tidak ada audit pihak ketiga, tidak ada *formal verification* (Halmos tidak bisa dipasang di Windows), Medusa/Echidna tidak terpasang.
- Tes di testnet Elysium tidak dijalankan (tes fork mainnet sebagai gantinya).
- Web (Fase 5) belum ada, jadi alur ujung-ke-ujung di browser belum diuji.
