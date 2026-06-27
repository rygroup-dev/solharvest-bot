# 🌾 SolHarvest Bot

Bot Telegram **owner-only** untuk menjalankan farming di [SolHarvest](https://www.solharvest.xyz) secara otomatis, pintar, dan hemat. Bot ini login pakai wallet Solana kamu, membaca kondisi farm (tanaman, hewan, cuaca, hama), lalu mengambil keputusan terbaik: panen, tanam ulang, siram, kasih makan, obati, pasang scarecrow, sampai ekspansi plot — semua otomatis dengan guard rail biar tidak boros.

> ⚠️ **Disclaimer:** Project ini independen dan **tidak berafiliasi** dengan SolHarvest. Pakai dengan risiko sendiri. Kamu bertanggung jawab penuh atas wallet dan keputusan finansial kamu. Jangan pernah memasukkan private key wallet utama yang berisi aset besar — pakai wallet khusus (burner) untuk farming.

---

## ✨ Fitur Utama

- **Smart farming brain** — setiap siklus baca `/api/game/state`, hitung skor tiap aksi, lalu jalankan yang paling menguntungkan dengan budget reservation (tidak akan overspend).
- **Harvest batching** — panen hanya saat total pending HC sudah cukup (`HARVEST_MIN_PENDING`), bukan micro-harvest spam.
- **Auto maintenance** — otomatis siram (water), kasih makan (feed), obati (medicine), pasang scarecrow saat hama/rarity tinggi, dan fertilizer saat cuaca bagus.
- **Auto recycle** — aset yang mati (rate = 0) otomatis di-`remove` supaya slot bisa ditanami ulang.
- **ROI-gated expansion** — beli seed/egg hanya kalau HC cukup dan world multiplier ≥ `MIN_EXPAND_WORLD_MULT` (skip saat cuaca jelek seperti winter/snow).
- **Tahan banting (resilience):**
  - Auto re-auth: JWT game cuma hidup ~24 jam. Bot refresh token proaktif sebelum expiry **dan** otomatis re-login saat dapat response `401`, lalu retry — jadi bot tidak mati sendiri.
  - 429 backoff dengan `Retry-After` aware.
- **Anti-ban:** User-Agent browser asli + timing jitter di interval auto loop dan jeda antar-aksi (pola request tidak konstan).
- **Aman:** owner-only (cuma Telegram ID kamu yang bisa kontrol), deposit/withdraw on-chain selalu manual + konfirmasi tombol inline + ada cap nominal.

---

## 📋 Prasyarat

Sebelum mulai, siapkan:

1. **Server / VPS / PC** dengan **Node.js v20+** (cek: `node --version`).
2. **Akun Telegram** + **bot token** dari [@BotFather](https://t.me/BotFather).
3. **Telegram user ID kamu** (angka). Dapatkan dari [@userinfobot](https://t.me/userinfobot).
4. **Wallet Solana** (disarankan wallet khusus farming, bukan wallet utama) yang sudah terdaftar/main di SolHarvest, beserta **private key**-nya (export base58 dari Phantom, atau format JSON array).
5. (Opsional) **RPC Solana** sendiri (Helius/QuickNode/Triton) untuk performa lebih stabil. Default pakai RPC publik `api.mainnet-beta.solana.com`.

---

## 🚀 Cara Install (Langkah demi Langkah)

### 1. Clone & install dependency

```bash
git clone https://github.com/rygroup-dev/solharvest-bot.git
cd solharvest-bot
npm install
```

### 2. Buat bot Telegram

1. Buka [@BotFather](https://t.me/BotFather) → kirim `/newbot`.
2. Ikuti instruksi, kasih nama + username bot.
3. BotFather kasih **token** seperti `860018xxxx:AAH...`. Simpan.

### 3. Cari Telegram user ID kamu

Buka [@userinfobot](https://t.me/userinfobot), kirim `/start`, dia balas `Id: 123456789`. Angka itu user ID kamu.

### 4. Siapkan private key wallet

Di Phantom: Settings → Manage Account → Show Private Key → copy (base58).
**Pakai wallet khusus farming.** Jangan pakai wallet utama.

### 5. Isi file `.env`

```bash
cp .env.example .env
nano .env
```

Minimal yang wajib diisi:

```bash
# Dari BotFather
TELEGRAM_BOT_TOKEN=860018xxxx:AAH...

# Telegram user ID kamu — HANYA ID ini yang boleh kontrol bot (wajib biar aman)
TELEGRAM_OWNER_IDS=123456789

# Private key wallet Solana (base58) — supaya bot bisa auto-login & re-auth
SOLANA_PRIVATE_KEY=your_base58_secret_key

# (Opsional) RPC sendiri untuk performa. Default sudah jalan tanpa ini.
SOLANA_RPC_URL=https://api.mainnet-beta.solana.com
```

> 🔒 **PENTING:** File `.env` berisi rahasia (bot token + private key). Jangan pernah commit/share file ini. Pastikan permission-nya ketat:
> ```bash
> chmod 600 .env
> ```

### 6. Jalankan bot

```bash
npm start
```

Buka chat bot kamu di Telegram, kirim `/start`. Kalau muncul menu → berhasil! Aktifkan autopilot dengan `/auto_on`.

---

## 🖥️ Jalankan 24/7 dengan systemd (Linux)

Supaya bot tetap hidup walau server reboot:

```bash
sudo cp solharvest-bot.service /etc/systemd/system/solharvest-bot.service
# Edit WorkingDirectory & EnvironmentFile di file itu kalau path-mu beda
sudo systemctl daemon-reload
sudo systemctl enable --now solharvest-bot
sudo journalctl -u solharvest-bot -f   # lihat log live
```

Pakai PM2? `pm2 start src/index.js --name solharvest-bot && pm2 save`.

---

## 💬 Daftar Command Telegram

| Command | Fungsi |
| --- | --- |
| `/start`, `/help`, `/menu` | Buka menu bot |
| `/commands` | Panduan detail semua command |
| `/status` | Farm state, inventory, world, alert |
| `/assets` | Detail tanaman/hewan: rarity, rate, status |
| `/plan` | Lihat rekomendasi smart plan **tanpa eksekusi** (mode aman) |
| `/smart` | Jalankan 1 siklus smart farming dengan guard rail |
| `/auto_on` / `/auto_off` | Nyalakan / matikan autopilot loop |
| `/harvest` | Panen semua plot/pen sekarang |
| `/shop` | Harga item live |
| `/economy` | Dashboard rate/pending/world/tax |
| `/balance` | Cek `$HARVEST` on-chain, HC, dan pending |
| `/login` | Refresh JWT pakai private key di `.env` |
| `/deposit <jumlah>` | Deposit `$HARVEST` ke pool (konfirmasi inline dulu) |
| `/withdraw <jumlah>` | Withdraw HC balik ke `$HARVEST` (konfirmasi inline dulu) |
| `/history` | Riwayat transaksi game |
| `/scarecrow` | Pasang scarecrow |
| `/buy_plot` | Beli 1 plot |
| `/notifications`, `/read` | Notifikasi & tandai dibaca |
| `/referral` | Ringkasan referral |
| `/health` | Cek koneksi Telegram + API + counter |

---

## 🧠 Cara Brain Mengambil Keputusan (prioritas)

Tiap siklus, brain memberi skor & prioritas ke setiap aksi. Urutan kira-kira:

1. **Survival/maintenance** (prio tertinggi): heal aset sakit, siram, kasih makan, scarecrow saat ada hama → karena aset bermasalah = rate 0.
2. **Cleanup:** remove aset mati supaya slot kosong.
3. **Harvest** (saat pending ≥ threshold).
4. **Ekspansi tanaman** (isi plot kosong) — di-gate budget HC + world mult.
5. **Ekspansi hewan** (isi pen kosong) — prioritas paling bawah.

Jadi bot **mengisi plot kosong otomatis**, tapi mengutamakan menyelamatkan & merawat aset yang sudah ada dulu, baru ekspansi kalau HC cukup dan cuaca mendukung.

---

## ⚙️ Konfigurasi Lanjutan (`.env`)

| Variable | Default | Fungsi |
| --- | --- | --- |
| `AUTO_INTERVAL_MS` | 120000 | Jeda antar siklus autopilot (ms) |
| `MIN_ACTION_INTERVAL_MS` | 45000 | Cooldown minimal antar aksi |
| `HARVEST_MIN_PENDING` | 1 | Panen baru jalan kalau pending HC ≥ ini |
| `AUTO_MIN_HC_RESERVE` | 0 | HC yang selalu disisakan (tidak dibelanjakan) |
| `MIN_EXPAND_WORLD_MULT` | 0.8 | Skip ekspansi kalau world mult di bawah ini |
| `FERTILIZER_MIN_WORLD_MULT` | 1.2 | Pakai fertilizer hanya kalau world mult ≥ ini |
| `AUTO_REMOVE_DEAD` | true | Auto-remove aset mati |
| `REAUTH_WINDOW_SECONDS` | 1800 | Re-auth proaktif sekian detik sebelum JWT expiry |
| `ANTI_BAN_JITTER` | true | Randomize timing request |
| `AUTO_INTERVAL_JITTER_PCT` | 0.25 | Besar jitter interval (±) |
| `DEPOSIT_MAX_AMOUNT` / `WITHDRAW_MAX_AMOUNT` | 1000 | Batas nominal per command |

Lihat `.env.example` untuk daftar lengkap + komentar.

---

## 🔐 Catatan Keamanan

- **Owner-only:** isi `TELEGRAM_OWNER_IDS`. Tanpa ini siapa pun yang nemu bot bisa kontrol.
- **Jangan commit** `.env`, JWT, signature, atau private key. `.gitignore` sudah menutup file-file ini.
- **Deposit/withdraw selalu manual**, butuh konfirmasi tombol, dan dibatasi cap nominal.
- Pakai **wallet farming khusus** dengan saldo secukupnya.
- `chmod 600 .env` di server.

---

## 🧪 Test

```bash
npm test
```

Menjalankan unit test untuk farming brain (harvest batching, dead recycle, pest protection, ROI guard, no-overspend invariant) dan client auth (401 re-auth interceptor).

---

## 🛠️ Struktur Project

```
src/
  index.js            # command handler + autopilot loop
  farmingBrain.js     # planner: scoring, guard rail, executor
  solharvestClient.js # API client (retry/backoff, 401 re-auth)
  telegram.js         # long polling tanpa dependency eksternal
  config.js           # baca semua env
  store.js            # state lokal (auto mode/counter)
scripts/              # tool bantu (auth, analisa)
data/endpoints.redacted.json  # daftar endpoint (tanpa secret)
docs/HAR_AUDIT.md     # ringkasan reverse engineering
```

---

Made for farming `$HARVEST` smarter. Happy harvesting! 🌱
