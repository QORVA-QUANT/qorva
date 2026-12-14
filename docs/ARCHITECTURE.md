# QORVA — Arsitektur & Spesifikasi Kripto (Fase 1)

Versi spesifikasi: **v1** (2026-12-10). Kode kontrak dan SDK wajib cocok bit demi bit dengan dokumen ini. Tes silang di `contracts/test/CrossLanguage.t.sol` membuktikannya.

---

## 1. Komponen

| Komponen | Lokasi | Tugas |
| :--- | :--- | :--- |
| `WotsVerifier` | `contracts/src/WotsVerifier.sol` | Library: dari tanda tangan WOTS+ + jalur Merkle, hitung ulang root |
| `QorvaVault` | `contracts/src/QorvaVault.sol` | Brankas pribadi (clone EIP-1167), tanpa owner/admin |
| `QorvaFactory` | `contracts/src/QorvaFactory.sol` | Deploy brankas (CREATE2), teruskan biaya ke treasury |
| `@qorva/pqc-sdk` | `packages/pqc-sdk` | Buat kunci, tanda tangan, jurnal daun, file `.qorva` terenkripsi, calldata |
| `@qorva/scanner` | `packages/scanner` | Logika scanner (nonce, saldo, approval, skor), tanpa UI |

---

## 2. Keputusan Fase 1

Pemilik menyerahkan pilihan kepada saya ("terserah kamu", 2026-12-10). Pilihan di bawah bisa diubah pemilik sebelum deploy.

| # | Keputusan | Alasan |
| :--- | :--- | :--- |
| D1 | Daun: reguler `0–239`, panic `240–252` (13), cadangan rotasi `253–255` (3). Panic juga boleh memakai daun reguler; rotasi boleh memakai daun mana pun | Sesuai usulan blueprint 1.1 |
| D2 | **Consume-on-valid**: daun dengan tanda tangan sah selalu tercatat terpakai, walau aksinya gagal (`ActionFailed`, tanpa revert) | Tanda tangan yang sudah terlihat publik tidak pernah bisa dipakai lagi di chain |
| D3 | **Bukti kepemilikan kunci (baru)**: saat brankas dibuat dan saat rotasi, kontrak meminta satu tanda tangan dari pohon *baru*. Bila pohon tidak cocok dengan alamat brankas, chain, dan epoch, transaksi gagal | Mencegah brankas terkunci selamanya karena root salah. Biaya: ±150 ribu gas sekali |
| D4 | Fungsi baru `updateBackupAddress` (jalur berat, daun reguler) | Dompet backup bisa hilang; mengubahnya tetap butuh kunci WOTS+ |
| D5 | Jurnal daun di IndexedDB browser **dan** di dalam file `.qorva` | Blueprint 7.3 |
| D6 | Periode Fuel Tank **tetap** 24 jam: periode baru dimulai pada penarikan pertama setelah periode lama habis. Batas per periode tidak pernah terlewati; dalam jendela 24 jam sembarang (melintasi batas dua periode) maksimum 2 × `fuelCapPerDay` | Sesuai blueprint 6.1 (`lastReset + 24 hours`). Kalimat invariant blueprint 9.4 "jendela 24 jam mana pun" diperjelas |
| D7 | KDF file `.qorva`: PBKDF2-SHA256, 600.000 iterasi (Web Crypto). Argon2id ditunda karena butuh library tambahan | Tanpa dependensi baru |
| D8 | Rotasi membuat **secret seed baru** (file `.qorva` baru), bukan turunan seed lama | Bila file lama bocor, rotasi benar-benar memutus akses |
| D9 | Biaya pembuatan dan batas atas permanen ditentukan pemilik saat deploy (argumen konstruktor). Usulan: 0,15 HYPE dan batas 0,15 HYPE (biaya hanya bisa turun) | Blueprint 8 |
| D10 | `createVault` boleh membawa HYPE lebih dari biaya; kelebihannya langsung masuk brankas | Satu transaksi untuk buat + isi |
| D11 | `amount = type(uint256).max` pada penarikan master = seluruh saldo | Token dengan biaya transfer / saldo berubah |
| D12 | `hotWallet = address(0)` mematikan jalur cepat | Mode "cold holder" |

---

## 3. Kriptografi (bit-level)

### 3.1 Parameter

- Hash: `keccak256`, n = 32 byte.
- Winternitz w = 16 (4 bit per digit). `len1 = 64` digit pesan, `len2 = 3` digit checksum, `len = 67` rantai.
- Pohon Merkle tinggi 8 = 256 daun.

### 3.2 Alamat (ADRS)

Satu word 32 byte, big-endian: `adrs(kind, a, b, c) = (kind << 96) | (a << 64) | (b << 32) | c`, tiap field 32 bit.

| kind | Dipakai untuk | a | b | c |
| :--- | :--- | :--- | :--- | :--- |
| 0 | Satu langkah rantai | leaf | chain (0–66) | step (0–14) |
| 1 | Kompresi kunci publik daun | leaf | 0 | 0 |
| 2 | Simpul pohon | level (1–8) | index di level itu | 0 |
| 3 | PRF kunci rahasia (hanya SDK) | leaf | chain | 0 |

### 3.3 Seed publik (per brankas, per epoch)

```
SEED_TAG = keccak256("QORVA_WOTS_SEED_V1")
seed     = keccak256(abi.encode(SEED_TAG, uint256 chainId, address vault, uint256 epoch))
```

Alamat brankas diketahui sebelum deploy lewat `QorvaFactory.predictVault(creator, userSalt)`. Seed berbeda untuk setiap brankas dan setiap epoch, sehingga serangan *multi-target* tidak bisa menggabungkan pohon yang berbeda.

### 3.4 Kunci rahasia

```
secretSeed = 32 byte acak (crypto.getRandomValues), baru untuk setiap epoch
sk[leaf][i] = keccak256(secretSeed || seed || adrs(3, leaf, i, 0))      // 96 byte input
```

### 3.5 Fungsi rantai

```
F(seed, adrs, x) = keccak256(seed || adrs || x)                          // 96 byte input
chain(x, leaf, i, start, steps): untuk s = start .. start+steps-1: x = F(seed, adrs(0, leaf, i, s), x)
pk[leaf][i] = chain(sk[leaf][i], leaf, i, 0, 15)
```

### 3.6 Digit pesan dan checksum

Digest 256 bit dipecah menjadi 64 digit 4-bit, **digit paling signifikan dulu**: `m[i] = (digest >> (252 − 4i)) & 15`.

```
C = Σ_{i=0..63} (15 − m[i])          // 0 .. 960
m[64] = (C >> 8) & 15
m[65] = (C >> 4) & 15
m[66] = C & 15
```

### 3.7 Tanda tangan dan verifikasi

```
sig[i] = chain(sk[leaf][i], leaf, i, 0, m[i])
verifikasi: pk'[i] = chain(sig[i], leaf, i, m[i], 15 − m[i])
```

### 3.8 Daun dan pohon

```
leafHash = keccak256(seed || adrs(1, leaf, 0, 0) || pk[0] || … || pk[66])       // 2.208 byte
node(level, j) = keccak256(seed || adrs(2, level, j, 0) || left || right)        // 128 byte
               dengan left = node(level−1, 2j), right = node(level−1, 2j+1), node(0, j) = leafHash(j)
root = node(8, 0)
authPath[h−1] = saudara di level h−1 pada jalur leaf (h = 1..8)
```

Saat verifikasi, simpul level h memakai `index = leaf >> h`.

### 3.9 Pesan yang ditandatangani

```
MESSAGE_TAG = keccak256("QORVA_WOTS_MESSAGE_V1")
digest = keccak256(abi.encode(MESSAGE_TAG, uint256 chainId, address vault, uint256 epoch,
                              uint256 leafIndex, uint256 action, bytes32 payloadHash, uint256 deadline))
```

| Aksi | id | `payloadHash` | Daun yang boleh |
| :--- | :--- | :--- | :--- |
| Tarik HYPE | 1 | `keccak256(abi.encode(address to, uint256 amount))` | 0–239 |
| Tarik ERC-20 | 2 | `keccak256(abi.encode(address token, address to, uint256 amount))` | 0–239 |
| Ubah Fuel Tank | 3 | `keccak256(abi.encode(uint256 capPerTx, uint256 capPerDay))` | 0–239 |
| Ganti hot wallet | 4 | `keccak256(abi.encode(address newHotWallet))` | 0–239 |
| Ganti backup | 5 | `keccak256(abi.encode(address newBackup))` | 0–239 |
| Unfreeze | 6 | `keccak256("")` = `0xc5d2…a470` | 0–239 |
| Rotasi root | 7 | `keccak256(abi.encode(bytes32 newRoot))` | 0–255 |
| Panic sweep | 8 | `keccak256(abi.encode(address[] tokens))` | 0–252 |
| Aktivasi brankas | 9 | `keccak256(abi.encode(address hot, address backup, uint256 capPerTx, uint256 capPerDay))` | 0–239 |

`amount = 2^256 − 1` berarti seluruh saldo (aksi 1 dan 2).

### 3.10 Mengapa satu daun hanya untuk satu pesan

Satu tanda tangan membuka nilai rantai pada posisi `m[i]`. Penyerang bisa melanjutkan rantai ke posisi lebih tinggi, tetapi checksum lalu turun dan tidak bisa dipalsukan (dibuktikan oleh tes `test_ChecksumBlocksSingleSignatureForgery`). Dengan **dua** tanda tangan pada daun yang sama, penyerang memegang posisi minimum dari keduanya di setiap rantai, termasuk rantai checksum, sehingga banyak pesan lain bisa dipalsukan. Karena itu Bagian 5 (jurnal) wajib.

---

## 4. Kontrak

### 4.1 State `QorvaVault`

| Slot | Isi |
| :--- | :--- |
| 0 | `merkleRoot` |
| 1 | `usedLeaves` (bitmap 256 bit) |
| 2 | `hotWallet` (160) · `epoch` (32) · `frozen` · `_initialized` |
| 3 | `backupAddress` |
| 4 | `fuelCapPerTx` (128) · `fuelCapPerDay` (128) |
| 5 | `fuelSpent` (128) · `fuelPeriodStart` (64) |

`FACTORY` adalah *immutable* di kode implementasi (dibaca juga oleh semua clone).

### 4.2 Jalur berat: urutan pemeriksaan

1. Daun dalam rentang aksi? Kalau tidak → **revert** `LeafNotAllowed`.
2. Daun belum terpakai? Kalau sudah → **revert** `LeafAlreadyUsed`.
3. Hitung digest dan seed epoch sekarang, hitung ulang root. Tidak sama → **revert** `InvalidSignature`.
4. Tandai daun terpakai, emit `LeafUsed`.
5. `block.timestamp > deadline` → emit `ActionFailed(Expired)`, **selesai tanpa revert**.
6. Jalankan aksi. Parameter salah / saldo kurang / transfer ditolak → `ActionFailed(alasan)`, tanpa revert.

Pengecualian: bila sebuah panggilan keluar (transfer HYPE, token, `balanceOf`) gagal dengan sisa gas ≤ 1/63 dari sebelumnya, seluruh transaksi **revert** `InsufficientGas`. Dengan begitu relayer tidak bisa membakar daun dengan sengaja mengirim gas terlalu sedikit.

### 4.3 Jalur cepat

`withdrawFuel(amount, to)`: hanya `hotWallet`, tidak beku, `0 < amount ≤ fuelCapPerTx`, `spent + amount ≤ fuelCapPerDay` dalam periode berjalan, `amount ≤ saldo`. Periode baru dimulai bila `block.timestamp ≥ fuelPeriodStart + 24 jam`.
`freeze()`: hanya `hotWallet`.

### 4.4 Aktivasi dan rotasi (bukti kepemilikan)

- `QorvaFactory.createVault(config, userSalt, activation)`: clone di `predictVault(msg.sender, userSalt)`, lalu `initialize` memverifikasi `activation` (aksi 9, epoch 0) terhadap `config.merkleRoot`. Daun aktivasi langsung terpakai.
- `rotateMerkleRoot(newRoot, deadline, proof, newTreeProof)`: `proof` dari pohon lama (aksi 7, epoch e). `newTreeProof` dari pohon baru atas **pesan yang sama** tetapi dengan epoch e+1 dan daun pohon baru. Bila sah: root diganti, epoch + 1, bitmap = hanya daun `newTreeProof`.

### 4.5 Factory

Owner (Ownable2Step) hanya bisa `setTreasury` dan `setCreationFee ≤ MAX_CREATION_FEE`. Tidak ada fungsi yang menyentuh brankas. `salt = keccak256(abi.encode(creator, userSalt))`, jadi orang lain tidak bisa merebut alamat yang sudah diprediksi.

---

## 5. Jurnal daun (SDK)

Aturan (blueprint 7.3):

1. Sebelum tanda tangan dikembalikan, SDK menulis `{vault, epoch, leaf, action, digest, deadline, signedAt}` ke jurnal. Gagal menulis = tanda tangan tidak dikeluarkan.
2. Daun di jurnal tidak pernah dipakai untuk digest lain. Mengirim ulang **digest yang sama** boleh.
3. Pilihan daun berikutnya per kelompok (reguler 0–239, panic 240–252, cadangan 253–255): satu di atas angka tertinggi dari (bitmap kontrak ∪ jurnal) di kelompok itu.
4. Bila bitmap kontrak memuat daun yang **tidak** ada di jurnal (perangkat lain aktif), SDK memberi peringatan dan melompati `MARGIN = 3` daun tambahan.
5. Panic: pakai kelompok panic; kalau habis, pakai reguler. Rotasi: pakai reguler dulu; kalau habis, pakai cadangan.
6. Jurnal di IndexedDB hanya berisi data publik (nomor daun, digest), **tanpa rahasia**. Jurnal juga ikut di dalam isi terenkripsi file `.qorva`.

---

## 6. Format file `.qorva` (v1)

JSON UTF-8:

```json
{
  "format": "qorva-backup",
  "version": 1,
  "chainId": 99901,
  "vault": "0x…",
  "epoch": 0,
  "merkleRoot": "0x…",
  "createdAt": "2026-12-10T00:00:00.000Z",
  "kdf": { "name": "PBKDF2", "hash": "SHA-256", "iterations": 600000, "salt": "<base64 16 byte>" },
  "cipher": { "name": "AES-GCM", "iv": "<base64 12 byte>" },
  "ciphertext": "<base64>"
}
```

- Kunci AES-256 = PBKDF2(passphrase UTF-8, salt, 600.000, SHA-256).
- AAD = UTF-8 dari `qorva-backup|v1|<chainId>|<vault huruf kecil>|<epoch>|<merkleRoot huruf kecil>`. Header yang diubah membuat dekripsi gagal.
- Isi terenkripsi: `{"secretSeed":"0x…","journal":[…]}`.
- Setelah dekripsi, SDK membangun ulang pohon dan mencocokkan `merkleRoot`. Tidak cocok = file ditolak.

---

## 7. Alur utama

**Membuat brankas:** sambung dompet → `predictVault(wallet, userSalt)` → buat `secretSeed` + pohon (±1 detik) → pengguna membuat passphrase → unduh `.qorva` → **unggah ulang dan dekripsi untuk verifikasi** (wajib) → tanda tangan aktivasi daun 0 (masuk jurnal) → `createVault{value: fee + deposit}`.

**Aksi berat:** unggah `.qorva` + passphrase → baca `getState()` → pilih daun (Bagian 5) → tanda tangan (jurnal dulu) → kirim dari dompet mana pun (relayer) → unduh ulang `.qorva` dengan jurnal baru.

**Rotasi:** buat `secretSeed` baru + pohon epoch e+1 → unduh dan verifikasi `.qorva` baru → tanda tangan pesan rotasi dengan pohon lama **dan** pohon baru → kirim → file lama tidak berguna lagi.

**Panic:** pilih token yang disapu → tanda tangan aksi 8 dengan daun panic → kirim. Hasil: brankas beku, HYPE dan token terpilih pindah ke `backupAddress`.

---

## 8. Batas yang diketahui

- Kunci WOTS+ hanya melindungi brankas. Daftar lengkap bagian yang masih ECDSA ada di blueprint 12.3.
- Jurnal tidak bisa melindungi pengguna yang menandatangani dari dua perangkat dengan file lama tanpa sinkron; margin 3 daun hanya mengurangi risiko.
- Dalam jendela 24 jam yang melintasi dua periode, hot wallet bisa menarik hingga 2 × `fuelCapPerDay` (D6).
- Kehilangan file `.qorva` **dan** passphrase = akses master hilang. Jalur cepat tetap bisa menarik HYPE sebatas kuota selama hot wallet masih ada.
