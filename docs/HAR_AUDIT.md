# SolHarvest HAR Audit

Source HAR: `/root/.openclaw/media/inbound/www.solharvest.xyz---0d41be4d-6f99-4db6-b6ae-79378172d0f7.har`

## Ringkasan

- Total request: 37.
- API utama: `https://web-production-507a1.up.railway.app`.
- Frontend origin: `https://www.solharvest.xyz`.
- Auth flow: `GET /api/auth/nonce` -> wallet signs message -> `POST /api/auth/connect` -> JWT returned.
- Rate limit terlihat aktif: `GET /api/auth/nonce` dan `GET /api/game/state` pernah merespons `429 Too many requests`.
- Ada request RPC Solana ke `https://mainnet.helius-rpc.com/`.

## Endpoint Yang Terlihat

| Method | Path | Status | Catatan |
| --- | --- | --- | --- |
| GET | `/api/auth/me` | 401 | Butuh bearer token. |
| GET | `/api/auth/nonce` | 200, 429 | Login nonce. |
| POST | `/api/auth/connect` | 200 | Body: `wallet`, `signature`, `nonce`, `referrer`; response berisi JWT. |
| GET | `/api/game/stats` | 200 | Public stats: players, pool. |
| GET | `/api/game/state` | 200, 429 | Farm state lengkap. |
| GET | `/api/game/notifications` | 200 | Notifikasi user. |
| POST | `/api/game/notifications/read` | 200 | Mark read. |
| GET | `/api/game/announcements` | 200 | Announcement list. |
| GET | `/api/game/referral` | 200 | Referral summary. |
| POST | `/api/farm/harvest-all` | 200 | Harvest semua plot/pen. |
| POST | `/api/farm/scarecrow` | 400 | Error saat inventory kosong. |
| POST | `/api/shop/buy` | 400 | Body sample: `{"item":"plot","quantity":1}`. |

## Security Findings

1. Protected game endpoints appear callable without `Authorization` or cookie in the captured HAR.
   - Evidence: `/api/game/state`, `/api/game/notifications`, `/api/game/referral`, `/api/farm/harvest-all`, and `/api/game/notifications/read` returned user-specific data/action responses while the captured request headers had no bearer token and no cookie.
   - Impact: if reproducible from a clean IP/browser, this is a high-risk authorization/session binding issue.
   - Fix: require JWT on every user-scoped endpoint, verify subject/user id server-side, and reject missing/invalid token with 401.

2. Rate limiting exists but the UI hit 429 during normal polling.
   - Impact: bots or impatient UI refresh can degrade UX and trigger blocked state.
   - Fix: add client-side cache/debounce, server-side per-user limits, and `Retry-After` headers.

3. HAR contains sensitive auth material.
   - Captured `/api/auth/connect` response included a JWT and request body included wallet/signature/nonce/referrer.
   - Treat the raw HAR as a secret; do not share or commit it.

4. CORS/browser headers alone are not security boundaries.
   - The API accepts cross-site frontend calls from `www.solharvest.xyz`; backend authorization must not rely on Origin/Referer.

## Bot Design Decision

The Telegram bot uses conservative polling and retry/backoff. It supports `SOLHARVEST_TOKEN` but does not hardcode token/signature/nonce from the HAR.

The bot also supports Solana private-key login refresh:

- Derive wallet public key from `SOLANA_PRIVATE_KEY`.
- Call `/api/auth/nonce?wallet=<wallet>`.
- Sign the exact nonce message with Ed25519.
- Submit `/api/auth/connect` with wallet, signature, nonce, and optional referrer.
- Persist the returned JWT to `.env` as `SOLHARVEST_TOKEN`.

Deposit/withdraw support:

- `/balance` checks on-chain `$HARVEST`, game HC, and pending farm income.
- `/deposit <amount>` transfers `$HARVEST` from the signer wallet to the pool associated token account, then calls `/api/bank/notify-deposit` with the transaction signature.
- `/withdraw <amount>` calls `/api/bank/withdraw` after checking game HC balance.
- Both actions require explicit amount input and are capped by `DEPOSIT_MAX_AMOUNT` / `WITHDRAW_MAX_AMOUNT`.
- Current signer wallet had on-chain `$HARVEST` available during audit, but game HC was 0 before any deposit.

Autopilot scope:

- In-game actions can run automatically from HC balance: harvest, water/feed, heal, buy maintenance items, activate scarecrow, fertilize high-rarity crops, buy seed/egg, plant, and hatch.
- On-chain deposit and withdraw are intentionally manual-only because they move wallet funds.
- Action execution is owner-only, has cooldown/backoff, and uses one smart-cycle lock to prevent duplicate farming actions.
- The planner reserves configured HC through `AUTO_MIN_HC_RESERVE` and will not spend beyond the current state snapshot.

Chromium inspection:

- `npm run inspect:chromium` opens the site in headless Chromium, injects the current JWT into `localStorage`, captures `/how-it-works` and game screenshots, and writes `recon/chromium/inspect.json`.
- Last run captured 58 SolHarvest-related requests and 56 responses.
- HTTP statuses were clean: 42 x 200, 1 x 206, 13 x 304, no console errors.

## Deeper Frontend Reverse Engineering

Fetched frontend assets from:

- `https://www.solharvest.xyz/assets/index-Bld6gGU0.js`
- `https://www.solharvest.xyz/assets/solana-Kd-nI4eh.js`

`https://www.solharvest.xyz/how-it-works` is served by the same SPA shell, so the readable docs content lives in the frontend bundle.

Additional endpoints discovered from the frontend bundle:

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/game/dashboard` | Current farm rate, pending, daily/weekly/monthly projections. |
| GET | `/api/game/alerts` | Water/pest/sick/hungry/dead alert counts. |
| GET | `/api/game/world` | Current season/weather/multiplier. |
| GET | `/api/bank/history` | User transaction history. |
| GET | `/api/shop/items` | Live shop prices. |
| GET | `/api/inventory` | Inventory only. |
| POST | `/api/farm/plant` | Plant seed by `plotIndex`. |
| POST | `/api/farm/water` | Water plant by `plotIndex`. |
| POST | `/api/farm/water-all` | Water all plants. |
| POST | `/api/farm/fertilize` | Fertilize plant by `plotIndex`. |
| POST | `/api/farm/remove` | Remove plant by `plotIndex`. |
| POST | `/api/ranch/hatch` | Hatch egg by `penIndex`. |
| POST | `/api/ranch/feed` | Feed animal by `penIndex`. |
| POST | `/api/ranch/feed-all` | Feed all animals. |
| POST | `/api/ranch/heal` | Heal animal by `penIndex`. |
| POST | `/api/ranch/collect` | Collect animal yield by `penIndex`. |
| POST | `/api/ranch/remove` | Remove animal by `penIndex`. |
| POST | `/api/bank/notify-deposit` | Backend credit after on-chain deposit signature. |
| POST | `/api/bank/withdraw` | Withdraw HC back to `$HARVEST`. |

Live shop prices validated from `/api/shop/items`:

| Item | Price |
| --- | ---: |
| Seed Pack | 50 HC |
| Animal Egg | 80 HC |
| Water x5 | 2 HC |
| Feed x5 | 3 HC |
| Scarecrow | 40 HC |
| Fertilizer | 12 HC |
| Medicine | 10 HC |
| Extra Plot | 20 HC |
| Extra Pen | 20 HC |

Economy constants seen in the frontend bundle:

- Deposit tax: 5%.
- Withdraw tax: 10%.
- Rarity drop weights: common 40, uncommon 25, rare 15, epic 10, legendary 5, mythic 3, celestial 2.
- Crops average ROI is shown in the UI as about 203%.
- Animals average ROI is shown in the UI as about 250%.
- Crop risk: pests about 15% per hour.
- Animal risk: disease about 10% per hour.
- Seasons: spring 1.1x, summer 1.2x, autumn 1x, winter 0.8x.
- Weather: sunny 1x, rain 1.15x, snow 0.75x, wind 1x.
- Effective rate: baseRate x seasonMod x weatherMod x fertilizer 2x if active.

Current audited account state:

- On-chain `$HARVEST`: 0.
- Off-chain HC: 0.
- Inventory: all zero.
- Active plants/animals: 0.
- Current world during audit: winter/sunny, multiplier 0.8x.

Conclusion: normal gameplay needs capital or an existing inventory. The minimum crop start is 50 HC for one Seed Pack, but the practical minimum is 52 HC with Water x5. Animal start is 80 HC for one Egg, practical minimum 83 HC with Feed x5. Since the current account had 0 HC and no inventory before funding, it could not start farming normally until `$HARVEST` was deposited and credited as HC.

Later live execution after explicit owner approval:

- Deposited 250,000 `$HARVEST` to the pool and received 237.5 HC after 5% tax.
- Starter allocation bought 3 Seed Packs, Water x5, 1 Animal Egg, and Feed x5.
- Rolled Mythic wheat, Rare celery, Common tomato, and Legendary fox.
- Smart autopilot was enabled for harvest/maintenance/reinvestment while deposit/withdraw remained manual.

## How-It-Works Notes

- Main loop: acquire `$HARVEST`, deposit to get HC, buy seeds/eggs/tools, earn HC/hour, then optionally withdraw back to `$HARVEST`.
- The docs explicitly warn that ROI depends on maintenance and token price.
- Crop docs:
  - Seed Pack costs 50 HC.
  - Plants need water once every 24h; if not watered, farming stops until watered.
  - Water x5 costs 2 HC.
  - Pests can attack crops at about 15% per hour.
  - Scarecrow protects all plants for 12h and costs 40 HC.
  - Fertilizer doubles one plant's farming rate for 6h and costs 12 HC.
- Animal docs:
  - Animal Egg costs 80 HC.
  - Animals have higher upfront cost but longer lifespan and slightly higher ROI.
  - Animals need food once every 24h.
  - Feed x5 costs 3 HC.
  - Disease chance is about 10% per hour.
  - Medicine costs 10 HC.
- Strategy docs:
  - Reinvest early HC into more seeds before withdrawing.
  - Summer is best at +20%.
  - Rain boosts farming by +15%.
  - Summer + Rain is +38%.
  - Summer + Rain + Fertilizer is the max documented farming window at +176%.
  - Winter + Snow is the worst documented window at -40%; focus on maintenance, not expansion.
- Referral docs:
  - Referral reward is 5% of a friend's first deposit, paid in HC.
  - The referrer must have deposited at least once.
  - Each friend rewards once, referral binding cannot be changed later, and self-referral is blocked.
