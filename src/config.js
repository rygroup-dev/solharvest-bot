import fs from "node:fs";
import path from "node:path";

function loadDotEnv(filePath = path.resolve(process.cwd(), ".env")) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const index = trimmed.indexOf("=");
    const key = trimmed.slice(0, index).trim();
    let value = trimmed.slice(index + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

function numberEnv(name, fallback) {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

loadDotEnv();

export const config = {
  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN || "",
  telegramOwnerIds: (process.env.TELEGRAM_OWNER_IDS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean),
  apiBase: process.env.SOLHARVEST_API_BASE || "https://web-production-507a1.up.railway.app",
  origin: process.env.SOLHARVEST_ORIGIN || "https://www.solharvest.xyz",
  token: process.env.SOLHARVEST_TOKEN || "",
  solanaPrivateKey: process.env.SOLANA_PRIVATE_KEY || "",
  referrer: process.env.SOLHARVEST_REFERRER || "",
  solanaRpcUrl: process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com",
  harvestMint: process.env.HARVEST_MINT || "GQ26xMQocFbPMZmYwisQ8CZEnQdZxsn31u7EKnqzpump",
  poolWallet: process.env.POOL_WALLET_ADDRESS || "PFrqmXcmmsP7zfBnz9HnEnQexPLTe3uMAqwvXhLLwMe",
  depositMaxAmount: numberEnv("DEPOSIT_MAX_AMOUNT", 1000),
  withdrawMaxAmount: numberEnv("WITHDRAW_MAX_AMOUNT", 1000),
  pollIntervalMs: numberEnv("POLL_INTERVAL_MS", 1200),
  commandCooldownMs: numberEnv("COMMAND_COOLDOWN_MS", 2500),
  apiTimeoutMs: numberEnv("API_TIMEOUT_MS", 15000),
  apiMaxRetries: numberEnv("API_MAX_RETRIES", 2),
  autoIntervalMs: numberEnv("AUTO_INTERVAL_MS", 120000),
  minActionIntervalMs: numberEnv("MIN_ACTION_INTERVAL_MS", 45000),
  harvestMinPending: numberEnv("HARVEST_MIN_PENDING", 1),
  autoBuyPlots: process.env.AUTO_BUY_PLOTS === "true",
  autoManageInGame: process.env.AUTO_MANAGE_INGAME !== "false",
  autoExpandCrops: process.env.AUTO_EXPAND_CROPS !== "false",
  autoExpandAnimals: process.env.AUTO_EXPAND_ANIMALS !== "false",
  autoBuyProtection: process.env.AUTO_BUY_PROTECTION !== "false",
  autoBuyFertilizer: process.env.AUTO_BUY_FERTILIZER !== "false",
  autoMinHcReserve: numberEnv("AUTO_MIN_HC_RESERVE", 0),
  fertilizerMinWorldMult: numberEnv("FERTILIZER_MIN_WORLD_MULT", 1.2),
  autoUseScarecrow: process.env.AUTO_USE_SCARECROW !== "false",
  autoRemoveDead: process.env.AUTO_REMOVE_DEAD !== "false",
  minExpandWorldMult: numberEnv("MIN_EXPAND_WORLD_MULT", 0.8),
  // Anti-ban: mimic real browser UA + randomize timing fingerprint
  userAgent: process.env.SOLHARVEST_USER_AGENT
    || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  jitterEnabled: process.env.ANTI_BAN_JITTER !== "false",
  autoIntervalJitterPct: numberEnv("AUTO_INTERVAL_JITTER_PCT", 0.25),
  reauthWindowSeconds: numberEnv("REAUTH_WINDOW_SECONDS", 1800),
  statePath: process.env.STATE_PATH || "data/runtime.json"
};

export function validateConfig() {
  const missing = [];
  if (!config.telegramBotToken) missing.push("TELEGRAM_BOT_TOKEN");
  if (missing.length) {
    throw new Error(`Missing required env: ${missing.join(", ")}`);
  }
}
