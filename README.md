# 🌾 SolHarvest Bot

An **owner-only** Telegram bot that farms on [SolHarvest](https://www.solharvest.xyz) automatically, smartly, and efficiently. It logs in with your Solana wallet, reads your farm state (crops, animals, weather, pests), then makes the best decision every cycle: harvest, replant, water, feed, heal, place scarecrows, and even expand plots — all automatic, with guard rails so it never overspends.

> ⚠️ **Disclaimer:** This project is independent and **not affiliated** with SolHarvest. Use at your own risk. You are fully responsible for your wallet and your financial decisions. Never load a main wallet that holds large assets — use a dedicated burner wallet for farming.

---

## ✨ Features

- **Smart farming brain** — each cycle reads `/api/game/state`, scores every possible action, then runs the most profitable ones with budget reservation (it cannot overspend).
- **Harvest batching** — harvests only when total pending HC is worth it (`HARVEST_MIN_PENDING`), not micro-harvest spam.
- **Auto maintenance** — automatically waters, feeds, heals (medicine), places a scarecrow on pests / high-rarity crops, and uses fertilizer in good weather.
- **Auto recycle** — dead assets (rate = 0) are automatically removed so the slot can be replanted.
- **ROI-gated expansion** — buys seeds/eggs only when HC is sufficient and the world multiplier is ≥ `MIN_EXPAND_WORLD_MULT` (skips in bad weather like winter/snow).
- **Resilience:**
  - Auto re-auth: the game JWT only lives ~24h. The bot refreshes the token proactively before expiry **and** auto re-logs in on any `401`, then retries — so it never silently dies.
  - 429 backoff that is `Retry-After` aware.
- **Anti-ban:** real browser User-Agent + timing jitter on the auto loop and between actions (request pattern is not constant).
- **Safe:** owner-only (only your Telegram ID can control it); on-chain deposit/withdraw are always manual, require inline-button confirmation, and have amount caps.

---

## 📋 Prerequisites

Before you start, prepare:

1. A **server / VPS / PC** with **Node.js v20+** (check: `node --version`).
2. A **Telegram account** + a **bot token** from [@BotFather](https://t.me/BotFather).
3. Your **Telegram user ID** (a number). Get it from [@userinfobot](https://t.me/userinfobot).
4. A **Solana wallet** (preferably a dedicated farming wallet, not your main one) that already plays SolHarvest, plus its **private key** (export base58 from Phantom, or a JSON array).
5. (Optional) Your own **Solana RPC** (Helius/QuickNode/Triton) for better stability. Defaults to the public RPC `api.mainnet-beta.solana.com`.

---

## 🚀 Installation (Step by Step)

### 1. Clone & install dependencies

```bash
git clone https://github.com/rygroup-dev/solharvest-bot.git
cd solharvest-bot
npm install
```

### 2. Create a Telegram bot

1. Open [@BotFather](https://t.me/BotFather) → send `/newbot`.
2. Follow the prompts, give it a name + username.
3. BotFather returns a **token** like `860018xxxx:AAH...`. Keep it.

### 3. Find your Telegram user ID

Open [@userinfobot](https://t.me/userinfobot), send `/start`, and it replies with `Id: 123456789`. That number is your user ID.

### 4. Prepare your wallet private key

In Phantom: Settings → Manage Account → Show Private Key → copy (base58).
**Use a dedicated farming wallet.** Do not use your main wallet.

### 5. Fill in the `.env` file

```bash
cp .env.example .env
nano .env
```

Minimum required values:

```bash
# From BotFather
TELEGRAM_BOT_TOKEN=860018xxxx:AAH...

# Your Telegram user ID — ONLY this ID can control the bot (required for safety)
TELEGRAM_OWNER_IDS=123456789

# Solana wallet private key (base58) — lets the bot auto-login & re-auth
SOLANA_PRIVATE_KEY=your_base58_secret_key

# (Optional) Your own RPC for performance. Works without it by default.
SOLANA_RPC_URL=https://api.mainnet-beta.solana.com
```

> 🔒 **IMPORTANT:** The `.env` file holds secrets (bot token + private key). Never commit or share it. Lock down its permissions:
> ```bash
> chmod 600 .env
> ```

### 6. Run the bot

```bash
npm start
```

Open your bot chat in Telegram and send `/start`. If the menu shows up, you're set! Turn on autopilot with `/auto_on`.

---

## 🖥️ Run 24/7 with systemd (Linux)

To keep the bot alive across reboots:

```bash
sudo cp solharvest-bot.service /etc/systemd/system/solharvest-bot.service
# Edit WorkingDirectory & EnvironmentFile inside that file if your paths differ
sudo systemctl daemon-reload
sudo systemctl enable --now solharvest-bot
sudo journalctl -u solharvest-bot -f   # live logs
```

Prefer PM2? `pm2 start src/index.js --name solharvest-bot && pm2 save`.

---

## 💬 Telegram Commands

| Command | What it does |
| --- | --- |
| `/start`, `/help`, `/menu` | Open the bot menu |
| `/commands` | Detailed guide for every command |
| `/status` | Farm state, inventory, world, alerts |
| `/assets` | Crop/animal details: rarity, rate, status |
| `/plan` | Show the smart plan **without executing** (safe mode) |
| `/smart` | Run one smart farming cycle with guard rails |
| `/auto_on` / `/auto_off` | Turn autopilot loop on / off |
| `/harvest` | Harvest all plots/pens now |
| `/shop` | Live item prices |
| `/economy` | Rate/pending/world/tax dashboard |
| `/balance` | Check on-chain `$HARVEST`, HC, and pending |
| `/login` | Refresh the JWT using the private key in `.env` |
| `/deposit <amount>` | Deposit `$HARVEST` to the pool (inline confirm first) |
| `/withdraw <amount>` | Withdraw HC back to `$HARVEST` (inline confirm first) |
| `/history` | In-game transaction history |
| `/scarecrow` | Place a scarecrow |
| `/buy_plot` | Buy 1 plot |
| `/notifications`, `/read` | Notifications & mark as read |
| `/referral` | Referral summary |
| `/health` | Check Telegram + API connectivity + counters |

---

## 🧠 How the Brain Decides (priority order)

Each cycle the brain scores and prioritizes every action. The rough order is:

1. **Survival/maintenance** (highest priority): heal sick assets, water, feed, scarecrow on pests — because a troubled asset means rate 0.
2. **Cleanup:** remove dead assets to free up slots.
3. **Harvest** (when pending ≥ threshold).
4. **Crop expansion** (fill empty plots) — gated by HC budget + world multiplier.
5. **Animal expansion** (fill empty pens) — lowest priority.

So the bot **fills empty plots automatically**, but it prioritizes saving and maintaining existing assets first, then expands only when HC is sufficient and the weather is favorable.

---

## ⚙️ Advanced Configuration (`.env`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `AUTO_INTERVAL_MS` | 120000 | Delay between autopilot cycles (ms) |
| `MIN_ACTION_INTERVAL_MS` | 45000 | Minimum cooldown between actions |
| `HARVEST_MIN_PENDING` | 1 | Harvest only runs when pending HC ≥ this |
| `AUTO_MIN_HC_RESERVE` | 0 | HC always kept (never spent) |
| `MIN_EXPAND_WORLD_MULT` | 0.8 | Skip expansion when world mult is below this |
| `FERTILIZER_MIN_WORLD_MULT` | 1.2 | Use fertilizer only when world mult ≥ this |
| `AUTO_REMOVE_DEAD` | true | Auto-remove dead assets |
| `REAUTH_WINDOW_SECONDS` | 1800 | Re-auth this many seconds before JWT expiry |
| `ANTI_BAN_JITTER` | true | Randomize request timing |
| `AUTO_INTERVAL_JITTER_PCT` | 0.25 | Interval jitter magnitude (±) |
| `DEPOSIT_MAX_AMOUNT` / `WITHDRAW_MAX_AMOUNT` | 1000 | Per-command amount cap |

See `.env.example` for the full list with comments.

---

## 🔐 Security Notes

- **Owner-only:** set `TELEGRAM_OWNER_IDS`. Without it, anyone who finds the bot can control it.
- **Never commit** `.env`, the JWT, signatures, or the private key. `.gitignore` already covers these.
- **Deposit/withdraw are always manual**, require button confirmation, and are capped.
- Use a **dedicated farming wallet** with a modest balance.
- `chmod 600 .env` on your server.

---

## 🧪 Tests

```bash
npm test
```

Runs unit tests for the farming brain (harvest batching, dead recycle, pest protection, ROI guard, no-overspend invariant) and the client auth (401 re-auth interceptor).

---

## 🛠️ Project Structure

```
src/
  index.js            # command handler + autopilot loop
  farmingBrain.js     # planner: scoring, guard rails, executor
  solharvestClient.js # API client (retry/backoff, 401 re-auth)
  telegram.js         # long polling with no external dependency
  config.js           # reads all env vars
  store.js            # local state (auto mode/counters)
scripts/
  auth-solana.js      # manual Solana login / JWT refresh helper
  test-brain.mjs      # farming brain unit tests
  test-client-auth.mjs# auth interceptor unit tests
```

---

Made for farming `$HARVEST` smarter. Happy harvesting! 🌱
