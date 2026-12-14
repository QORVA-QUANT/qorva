# Uji lokal di fork (`npm run test:fork`)

Menjalankan **kode web QORVA yang asli** (`src/lib/swap.ts`, `src/lib/trade.ts`, `src/lib/bridge.ts`, `src/lib/launch.ts`) dan **kontrak QORVA** terhadap salinan lokal Elysium dan HyperEVM (fork anvil). Transaksi benar-benar ditandatangani dan ditambang, tetapi hanya di salinan lokal. Jalankan sebelum deploy mainnet, atau setelah mengubah kode Swap / Trade / Bridge / Fuel Tank.

## Cara menjalankan

1. Server dev web harus hidup: `npm run dev` (port 4400). Skrip memakai API kita (`/api/market`, `/api/bridge/claim`).
2. Pastikan RAM bebas minimal 1,5 GB dan tidak ada pekerjaan berat lain (lihat `ATURAN-SELF-AUDIT.md` di root workspace). Skrip berhenti sendiri bila RAM kurang atau port 8545/8546 sudah dipakai.
3. Dari folder `apps/qorva/web`:

```bash
npm run test:fork
```

Lama: ±3–4 menit. Kedua fork dinyalakan dengan prioritas rendah dan dimatikan sendiri di akhir (juga saat gagal atau Ctrl+C).

## Yang terjadi

- Fork Elysium di port 8545 (`--chain-id 99901`, batas gas blok 60 juta, satu blok ditambang dulu karena header blok Arbitrum tidak punya data blob) dan fork HyperEVM di 8546.
- Akun uji dari **mnemonic acak yang dibuat setiap kali jalan** dan tidak disimpan di mana pun. Tidak ada kunci sungguhan.
- Dompet tiruan (`window.ethereum`) meneruskan semua permintaan ke anvil; RPC Elysium/HyperEVM di kode dialihkan ke fork.

| Bagian | Diuji |
| :-- | :-- |
| Swap | HYPE → KNTQ; KNTQ → HYPE lewat Permit2 (langkah approve, sign, swap; tepat sejumlah itu keluar; tanpa sisa izin); KNTQ → UNSEEN dua pool satu transaksi; penjaga minimum (ditolak dengan pesan jelas, tidak ada yang bergerak); daftar izin + Revoke |
| Trade | Beli UNSEEN lewat LaunchRouter, jual kembali dengan izin persis (habis terpakai) |
| QORVA | Deploy factory dari `contracts/out`, buat brankas dengan aktivasi WOTS+ (pqc-sdk), tarik Fuel Tank, batas per pembayaran dan dompet bukan hot wallet ditolak, beli dari Fuel Tank, simpan HYPE + token ke brankas |
| Launch | Menu Montra dicocokkan dengan registry dan chain; ticker aset resmi ditolak; launch dari dompet (alamat token sesuai pratinjau, beli pertama sesuai perkiraan, kode builder `qorva` ada di transaksi); dompet lain beli lalu fee pembuat diklaim (dompet yang bukan penerima ditolak); launch dari Fuel Tank lalu fee diklaim **langsung ke brankas**; rute fee ke holder. Gambar tidak diunggah (URI tiruan). |
| Bridge (HyperEVM) | Cek rantai bridge resmi, dompet polos, setor ke dompet, setor langsung ke brankas (retryable ticket), klaim penarikan 7366 membayar pemiliknya |

**Tidak bisa diuji di fork:** Relay (layanan sungguhan; kutipan dan cek langkah diuji dengan data asli) dan penarikan standar Elysium (anvil tidak punya precompile ArbSys; dibuktikan dengan `eth_call` di chain asli). Bila penarikan 7366 suatu hari sudah diklaim orang di mainnet, uji klaim tercatat sebagai NOTE.

Hasil terakhir (2026-12-12, Launch lewat `launchWith` / terms book Montra): **46 lolos, 0 gagal**.

## File

- `loader.mjs` / `hooks.mjs`: Node menjalankan TypeScript `src/` langsung (`--experimental-strip-types`) dengan alias `@/` dan impor tanpa ekstensi.
- `run.mjs`: menyalakan fork, skenario, ringkasan, mematikan fork. Opsi: `ANVIL_BIN` (lokasi anvil lain), `QORVA_WEB` (alamat server dev lain).
