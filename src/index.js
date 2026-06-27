import { config, validateConfig } from "./config.js";
import { isTokenExpiring, refreshSolHarvestAuth, tokenExpiry } from "./auth.js";
import { economy } from "./economy.js";
import { buildPlan, runSmartCycle } from "./farmingBrain.js";
import { SolHarvestClient } from "./solharvestClient.js";
import { SolanaWallet } from "./solanaWallet.js";
import { JsonStore } from "./store.js";
import { TelegramBot } from "./telegram.js";

validateConfig();

const client = new SolHarvestClient();
const bot = new TelegramBot(config.telegramBotToken, { pollIntervalMs: config.pollIntervalMs });
const store = new JsonStore(config.statePath);
const cooldowns = new Map();
let smartLock = false;

// Durability: when any API call hits 401 mid-run, refresh the JWT once and retry.
// Deduped so concurrent 401s share a single re-auth.
let reauthInFlight = null;
client.onUnauthorized = async () => {
  if (!config.solanaPrivateKey) return null;
  if (reauthInFlight) return reauthInFlight;
  reauthInFlight = (async () => {
    try {
      const result = await refreshSolHarvestAuth(client);
      console.log(`[auth] token refreshed on 401, exp ${tokenExpiry(result.token)}`);
      return result.token;
    } finally {
      reauthInFlight = null;
    }
  })();
  return reauthInFlight;
};

const commands = [
  { command: "menu", description: "Open farming control menu" },
  { command: "commands", description: "Details of every command" },
  { command: "status", description: "Farm state, inventory, alerts" },
  { command: "assets", description: "Plant and animal details" },
  { command: "plan", description: "Smart profit plan without executing" },
  { command: "smart", description: "Run one smart farming cycle" },
  { command: "auto_on", description: "Enable smart auto loop" },
  { command: "auto_off", description: "Disable smart auto loop" },
  { command: "harvest", description: "Harvest all now" },
  { command: "shop", description: "Live item prices" },
  { command: "economy", description: "Economy/farm rate dashboard" },
  { command: "login", description: "Refresh JWT via Solana signer" },
  { command: "balance", description: "Check on-chain balance and HC" },
  { command: "deposit", description: "Deposit $HARVEST: /deposit 52" },
  { command: "withdraw", description: "Withdraw HC: /withdraw 10" },
  { command: "history", description: "Transaction history" },
  { command: "notifications", description: "Check notifications" },
  { command: "read", description: "Mark notifications read" },
  { command: "buy_plot", description: "Buy 1 plot manually" },
  { command: "scarecrow", description: "Activate scarecrow manually" },
  { command: "referral", description: "Referral summary" },
  { command: "health", description: "Check bot and API connectivity" }
];

const menuKeyboard = {
  keyboard: [
    [{ text: "/status" }, { text: "/plan" }, { text: "/smart" }],
    [{ text: "/assets" }, { text: "/commands" }, { text: "/balance" }],
    [{ text: "/auto_on" }, { text: "/auto_off" }, { text: "/harvest" }],
    [{ text: "/shop" }, { text: "/economy" }, { text: "/login" }],
    [{ text: "/deposit" }, { text: "/withdraw" }, { text: "/history" }],
    [{ text: "/notifications" }, { text: "/referral" }, { text: "/health" }],
    [{ text: "/buy_plot" }, { text: "/scarecrow" }]
  ],
  resize_keyboard: true,
  is_persistent: true
};

const helpText = [
  "<b>SolHarvest Smart Farming Bot</b>",
  "",
  "Status: live, owner-only, Token-2022 ready, in-game autopilot guarded.",
  "",
  "<b>Core</b>",
  "/status - farm live state",
  "/assets - plants/animals detail",
  "/plan - profit planner",
  "/smart - run safe farming cycle",
  "",
  "<b>Money</b>",
  "/balance - on-chain + HC balance",
  "/deposit 52 - deposit $HARVEST to HC",
  "/withdraw 10 - withdraw HC to $HARVEST",
  "",
  "Use /commands for full guide."
].join("\n");

await ensureAuthToken();
await bootstrapTelegram();

bot.start(async (update) => {
  if (update.callback_query) {
    await handleCallback(update.callback_query);
    return;
  }
  const message = update.message;
  if (!message?.text) return;

  const chatId = message.chat.id;
  const fromId = String(message.from?.id || "");
  const text = message.text.trim();
  const command = normalizeCommand(text);

  if (!isAllowed(fromId)) {
    await bot.sendMessage(chatId, "Access denied. Bot ini private; set TELEGRAM_OWNER_IDS sesuai user ID.", {
      reply_markup: { remove_keyboard: true }
    });
    return;
  }

  store.data.lastChatId = chatId;
  store.save();

  if (isCoolingDown(fromId, command)) {
    await bot.sendMessage(chatId, "Hold on, cooldown active so the API doesn't hit 429.", withMenu());
    return;
  }

  try {
    if (command === "/start" || command === "/help" || command === "/menu") {
      await bot.sendMessage(chatId, helpText, withMenu());
    } else if (command === "/commands") {
      await bot.sendMessage(chatId, commandGuide(), withMenu());
    } else if (command === "/status") {
      await bot.sendMessage(chatId, formatState(await client.state()), withMenu());
    } else if (command === "/assets") {
      await bot.sendMessage(chatId, formatAssets(await client.state(), await client.dashboard()), withMenu());
    } else if (command === "/plan") {
      await bot.sendMessage(chatId, formatPlan(buildPlan(await client.state()), false), withMenu());
    } else if (command === "/smart") {
      await bot.sendMessage(chatId, await smartRunMessage(false), withMenu());
    } else if (command === "/auto_on") {
      store.set("auto", true);
      await bot.sendMessage(chatId, `Auto smart farming active. Interval: ${Math.round(config.autoIntervalMs / 1000)}s`, withMenu());
    } else if (command === "/auto_off") {
      store.set("auto", false);
      await bot.sendMessage(chatId, "Auto smart farming dimatikan.", withMenu());
    } else if (command === "/notifications") {
      await bot.sendMessage(chatId, formatNotifications(await client.notifications()), withMenu());
    } else if (command === "/read") {
      await bot.sendMessage(chatId, formatJson("Notifications read", await client.markNotificationsRead()), withMenu());
    } else if (command === "/harvest") {
      await bot.sendMessage(chatId, formatHarvest(await client.harvestAll()), withMenu());
    } else if (command === "/shop") {
      await bot.sendMessage(chatId, formatShop(await client.shopItems()), withMenu());
    } else if (command === "/economy") {
      await bot.sendMessage(chatId, formatEconomy(await client.dashboard(), await client.world()), withMenu());
    } else if (command === "/login") {
      await bot.sendMessage(chatId, await loginMessage(), withMenu());
    } else if (command === "/balance") {
      await bot.sendMessage(chatId, await formatBalance(), withMenu());
    } else if (command === "/deposit") {
      const confirm = await depositConfirm(text);
      await bot.sendMessage(chatId, confirm.text, { reply_markup: confirm.reply_markup });
    } else if (command === "/withdraw") {
      const confirm = await withdrawConfirm(text);
      await bot.sendMessage(chatId, confirm.text, { reply_markup: confirm.reply_markup });
    } else if (command === "/history") {
      await bot.sendMessage(chatId, formatHistory(await client.history()), withMenu());
    } else if (command === "/scarecrow") {
      await bot.sendMessage(chatId, formatJson("Scarecrow", await client.scarecrow()), withMenu());
    } else if (command === "/buy_plot") {
      await bot.sendMessage(chatId, formatJson("Buy plot", await client.buy("plot", 1)), withMenu());
    } else if (command === "/referral") {
      await bot.sendMessage(chatId, formatReferral(await client.referral()), withMenu());
    } else if (command === "/health") {
      await bot.sendMessage(chatId, await formatHealth(), withMenu());
    } else {
      await bot.sendMessage(chatId, helpText, withMenu());
    }
  } catch (error) {
    store.incrementCounter("errors");
    await bot.sendMessage(chatId, `Error: ${escapeHtml(error.message)}`, withMenu());
  }
});

// Anti-ban: self-scheduling loop with jittered interval instead of a fixed setInterval.
function nextAutoDelay() {
  const base = config.autoIntervalMs;
  if (!config.jitterEnabled) return base;
  const d = base * config.autoIntervalJitterPct;
  return Math.round(base - d + Math.random() * d * 2);
}

async function autoTick() {
  try {
    if (store.data.auto && store.data.lastChatId && !smartLock) {
      await ensureAuthToken().catch((e) => console.error(`[auth] proactive refresh failed: ${e.message}`));
      const message = await smartRunMessage(true);
      if (message && !message.includes("No action")) {
        await bot.sendMessage(store.data.lastChatId, message, withMenu());
      }
    }
  } catch (error) {
    store.incrementCounter("errors");
    if (store.data.lastChatId) {
      try { await bot.sendMessage(store.data.lastChatId, `Auto error: ${escapeHtml(error.message)}`, withMenu()); } catch { /* ignore */ }
    }
  } finally {
    setTimeout(autoTick, nextAutoDelay());
  }
}
setTimeout(autoTick, nextAutoDelay());

console.log("SolHarvest smart farming Telegram bot started.");

async function bootstrapTelegram() {
  await bot.deleteWebhook();
  await bot.setMyCommands(commands);
  const me = await bot.getMe();
  console.log(`Telegram bot connected: @${me.username || me.first_name}`);
}

async function ensureAuthToken() {
  if (!config.solanaPrivateKey) return;
  const liveToken = client.token || config.token;
  if (liveToken && !isTokenExpiring(liveToken, config.reauthWindowSeconds)) return;
  const result = await refreshSolHarvestAuth(client);
  console.log(`SolHarvest auth refreshed for ${result.wallet.slice(0, 6)}...${result.wallet.slice(-4)}, exp ${tokenExpiry(result.token)}`);
}

async function loginMessage() {
  const result = await refreshSolHarvestAuth(client);
  return [
    "<b>SolHarvest Login</b>",
    `Wallet: ${shorten(result.wallet)}`,
    `User ID: ${escapeHtml(result.user?.id ?? "-")}`,
    `JWT expiry: ${escapeHtml(tokenExpiry(result.token) || "-")}`,
    "Runtime token updated."
  ].join("\n");
}

async function formatBalance() {
  const wallet = new SolanaWallet();
  const [onchain, state] = await Promise.all([wallet.tokenBalance(), client.state()]);
  return [
    "<b>Balance</b>",
    `Wallet: ${shorten(wallet.publicKey())}`,
    `On-chain $HARVEST: ${formatNumber(onchain)}`,
    `Game HC: ${formatNumber(state.user?.offchainBalance)}`,
    `Pending farm: ${formatNumber((await client.dashboard()).pending)} HC`
  ].join("\n");
}

// Deposit/withdraw move real funds, so step 1 only validates and asks for an
// explicit inline confirmation; the transfer runs in step 2 from the callback.
async function depositConfirm(text) {
  const amount = amountFromText(text);
  if (!amount) return { text: depositHelp(), reply_markup: menuKeyboard };
  if (amount > config.depositMaxAmount) {
    throw new Error(`Deposit max per command is ${config.depositMaxAmount}`);
  }
  const wallet = new SolanaWallet();
  const balance = await wallet.tokenBalance();
  if (balance < amount) {
    throw new Error(`Insufficient on-chain $HARVEST: ${formatNumber(balance)} available`);
  }
  return {
    text: [
      "🔐 <b>Confirm Deposit</b>",
      `Send <b>${formatNumber(amount)}</b> $HARVEST to the pool.`,
      `Estimated credit (5% tax): ~<b>${formatNumber(amount * 0.95)}</b> HC`,
      `On-chain balance: ${formatNumber(balance)} $HARVEST`,
      "",
      "Proceed?"
    ].join("\n"),
    reply_markup: { inline_keyboard: [[
      { text: `✅ Deposit ${formatNumber(amount)}`, callback_data: `dep:${amount}` },
      { text: "❌ Cancel", callback_data: "cancel" }
    ]] }
  };
}

async function executeDeposit(amount) {
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("Amount must be a positive number");
  if (amount > config.depositMaxAmount) {
    throw new Error(`Deposit max per command is ${config.depositMaxAmount}`);
  }
  const wallet = new SolanaWallet();
  const balance = await wallet.tokenBalance();
  if (balance < amount) {
    throw new Error(`Insufficient on-chain $HARVEST: ${formatNumber(balance)} available`);
  }
  const signature = await wallet.depositToPool(amount);
  const credited = await client.notifyDeposit(signature);
  await sleep(1200);
  const state = await client.state();
  return [
    "📥 <b>Deposit Complete</b>",
    `Amount sent: ${formatNumber(amount)} $HARVEST`,
    `Tx: ${escapeHtml(signature)}`,
    `Credited: ${formatNumber(credited.credited ?? credited.amount ?? "-")} HC`,
    `Game HC now: ${formatNumber(state.user?.offchainBalance)}`
  ].join("\n");
}

async function withdrawConfirm(text) {
  const amount = amountFromText(text);
  if (!amount) return { text: withdrawHelp(), reply_markup: menuKeyboard };
  if (amount > config.withdrawMaxAmount) {
    throw new Error(`Withdraw max per command is ${config.withdrawMaxAmount}`);
  }
  const state = await client.state();
  if (Number(state.user?.offchainBalance || 0) < amount) {
    throw new Error(`Insufficient game HC: ${formatNumber(state.user?.offchainBalance)} available`);
  }
  return {
    text: [
      "🔐 <b>Confirm Withdraw</b>",
      `Withdraw <b>${formatNumber(Math.floor(amount))}</b> HC to on-chain $HARVEST.`,
      `Estimated received (10% tax): ~<b>${formatNumber(Math.floor(amount) * 0.9)}</b> $HARVEST`,
      `HC balance: ${formatNumber(state.user?.offchainBalance)}`,
      "",
      "Proceed?"
    ].join("\n"),
    reply_markup: { inline_keyboard: [[
      { text: `✅ Withdraw ${formatNumber(Math.floor(amount))}`, callback_data: `wd:${Math.floor(amount)}` },
      { text: "❌ Cancel", callback_data: "cancel" }
    ]] }
  };
}

async function executeWithdraw(amount) {
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("Amount must be a positive number");
  if (amount > config.withdrawMaxAmount) {
    throw new Error(`Withdraw max per command is ${config.withdrawMaxAmount}`);
  }
  const state = await client.state();
  if (Number(state.user?.offchainBalance || 0) < amount) {
    throw new Error(`Insufficient game HC: ${formatNumber(state.user?.offchainBalance)} available`);
  }
  const result = await client.withdraw(Math.floor(amount));
  return [
    "📤 <b>Withdraw Requested</b>",
    `Amount burned: ${formatNumber(Math.floor(amount))} HC`,
    `Received: ${formatNumber(result.received ?? "-")} $HARVEST`,
    `Tx: ${escapeHtml(result.signature || result.tx || "-")}`
  ].join("\n");
}

async function handleCallback(cq) {
  const chatId = cq.message?.chat?.id;
  const fromId = String(cq.from?.id || "");
  const data = String(cq.data || "");
  try {
    if (!isAllowed(fromId)) {
      await bot.answerCallbackQuery(cq.id, "Access denied");
      return;
    }
    if (data === "cancel") {
      await bot.answerCallbackQuery(cq.id, "Dibatalkan");
      await bot.sendMessage(chatId, "❌ Dibatalkan.", withMenu());
      return;
    }
    const [kind, arg] = data.split(":");
    const amount = Number(arg);
    if (kind === "dep") {
      await bot.answerCallbackQuery(cq.id, "Memproses deposit...");
      await bot.sendMessage(chatId, await executeDeposit(amount), withMenu());
    } else if (kind === "wd") {
      await bot.answerCallbackQuery(cq.id, "Memproses withdraw...");
      await bot.sendMessage(chatId, await executeWithdraw(amount), withMenu());
    } else {
      await bot.answerCallbackQuery(cq.id);
    }
  } catch (error) {
    store.incrementCounter("errors");
    try { await bot.answerCallbackQuery(cq.id, "Error"); } catch { /* ignore */ }
    if (chatId) await bot.sendMessage(chatId, `Error: ${escapeHtml(error.message)}`, withMenu());
  }
}

function depositHelp() {
  return [
    "<b>Deposit</b>",
    "Usage: /deposit 52",
    "This transfers on-chain $HARVEST to the game pool, then credits HC after backend confirmation.",
    `Per-command max: ${formatNumber(config.depositMaxAmount)}`
  ].join("\n");
}

function withdrawHelp() {
  return [
    "<b>Withdraw</b>",
    "Usage: /withdraw 10",
    "This converts game HC back to on-chain $HARVEST through the game API.",
    `Per-command max: ${formatNumber(config.withdrawMaxAmount)}`
  ].join("\n");
}

function formatHistory(data) {
  const rows = Array.isArray(data.transactions) ? data.transactions.slice(0, 8) : [];
  const lines = ["<b>Transaction History</b>"];
  if (!rows.length) lines.push("No transactions yet.");
  for (const tx of rows) {
    lines.push(`- ${escapeHtml(tx.type || "-")}: ${formatNumber(tx.amount)} (${escapeHtml(tx.item_detail || tx.created_at || "")})`);
  }
  return lines.join("\n");
}

function amountFromText(text) {
  const raw = text.split(/\s+/)[1];
  if (!raw) return null;
  const amount = Number(raw.replace(",", "."));
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("Amount must be a positive number");
  return amount;
}

async function smartRunMessage(isAuto) {
  if (smartLock) return "Smart farming sedang jalan, tunggu cycle selesai.";
  smartLock = true;
  try {
    const result = await runSmartCycle(client, store, { dryRun: false });
    return formatSmartResult(result, isAuto);
  } finally {
    smartLock = false;
  }
}

async function formatHealth() {
  const [me, stats] = await Promise.all([bot.getMe(), client.stats()]);
  const counters = store.data.counters || {};
  return [
    "<b>Health</b>",
    `Telegram: @${escapeHtml(me.username || me.first_name || "connected")}`,
    `API stats: players ${formatNumber(stats.players)} | pool ${formatNumber(stats.pool)}`,
    `JWT expiry: ${escapeHtml(tokenExpiry(client.token) || "-")}`,
    `Auto: ${store.data.auto ? "ON" : "OFF"}`,
    `Last smart run: ${escapeHtml(store.data.lastSmartRunAt || "-")}`,
    `Counters: smart ${counters.smartRuns || 0}, harvest ${counters.harvests || 0}, scarecrow ${counters.scarecrows || 0}, buy ${counters.buys || 0}, remove ${counters.removes || 0}, errors ${counters.errors || 0}`
  ].join("\n");
}

function isAllowed(fromId) {
  return config.telegramOwnerIds.length === 0 || config.telegramOwnerIds.includes(fromId);
}

function isCoolingDown(fromId, command) {
  if (["/start", "/help", "/menu"].includes(command)) return false;
  const key = `${fromId}:${command}`;
  const now = Date.now();
  const nextAllowed = cooldowns.get(key) || 0;
  if (now < nextAllowed) return true;
  cooldowns.set(key, now + config.commandCooldownMs);
  return false;
}

function normalizeCommand(text) {
  const command = text.split(/\s+/)[0].split("@")[0].toLowerCase();
  const aliases = {
    "📊": "/status",
    "🧠": "/plan",
    "🚜": "/smart"
  };
  return aliases[command] || command;
}

function withMenu(extra = {}) {
  return { reply_markup: menuKeyboard, ...extra };
}


function formatState(data) {
  const now   = Date.now();
  const plan  = buildPlan(data, { now });
  const user  = data.user  || {};
  const inv   = data.inventory || {};
  const world = data.world || {};
  const alerts= data.alerts || {};
  const plots = data.plots  || [];
  const pens  = data.pens   || [];
  const sc    = data.scarecrow || {};
  const totalAccrued = [...plots,...pens].reduce((s,a)=>s+Number(a.accrued||0),0);
  const totalRate    = [...plots,...pens].filter(a=>!a.dead&&!a.needsWater&&!a.needsFood&&!a.isSick&&!a.hasPest)
                         .reduce((s,a)=>s+Number(a.currentRate||a.baseFarmRate||0),0);
  const deadCount = [...plots,...pens].filter(a=>a.dead).length;
  // Life expiry warnings
  const expiryLines = [];
  [...plots,...pens].forEach(a => {
    if (a.dead) return;
    const bornMs = new Date(a.plantedAt ?? a.bornAt ?? now).getTime();
    const remH = a.lifeHours ? Math.max(0, a.lifeHours - (now - bornMs)/3600000) : null;
    if (remH !== null && remH <= 6)  expiryLines.push(`🚨 ${rarityEmojiInline(a.rarity)} ${a.rarity||'?'} ${a.crop||a.animal||'asset'} dies in <b>${remH.toFixed(1)}h</b>!`);
    else if (remH !== null && remH <= 24) expiryLines.push(`⚠️ ${rarityEmojiInline(a.rarity)} ${a.rarity||'?'} ${a.crop||a.animal||'asset'} ${remH.toFixed(1)}h left`);
  });
  const lines = [
    '🌾 <b>SolHarvest Farm Status</b>',
    '',
    `👋 Wallet: ${shorten(user.wallet)}`,
    `💰 HC: <b>${formatNumber(user.offchainBalance)}</b>  |  ⏳ Pending: <b>${formatNumber(totalAccrued)} HC</b>`,
    `📈 Active Rate: <b>${formatNumber(totalRate)} HC/h</b>${deadCount>0?' ⚠️ '+deadCount+' dead':''}`,
    `🌱 Plots: ${plots.length}/${user.maxPlots||6}  |  🐾 Pens: ${pens.length}/${user.maxPens||6}`,
    '',
    `🌍 World: <b>${world.season||'?'} / ${world.weather||'?'}</b>  Mult: ×${formatNumber(world.mult)}`,
    '',
    `🏷️ Inventory: seed ${inv.seed||0} | egg ${inv.egg||0} | water ${inv.water||0} | feed ${inv.feed||0}`,
    `               scarecrow ${inv.scarecrow||0} | fertilizer ${inv.fertilizer||0} | medicine ${inv.medicine||0}`,
    '',
    `⚠️ Alerts: water ${alerts.water||0} | pest ${alerts.pest||0} | sick ${alerts.sick||0} | hungry ${alerts.hungry||0} | dead ${alerts.dead||0}`,
    sc.active ? `🪃 Scarecrow active${sc.expiresAt?' until '+new Date(sc.expiresAt).toUTCString().slice(5,22):''}` : '',
  ];
  if (expiryLines.length > 0) {
    lines.push('', '<b>⏰ Life Expiry Warnings:</b>');
    expiryLines.forEach(l => lines.push(l));
  }
  if (plan.warnings && plan.warnings.length > 0) {
    const newWarns = plan.warnings.filter(w => !expiryLines.some(e => e.includes(w.replace(/[<>*_]/g,''))));
    if (newWarns.length > 0) newWarns.forEach(w => lines.push(`⚠️ ${escapeHtml(w)}`));
  }
  lines.push(
    '',
    `🤖 Autopilot: ${plan.snapshot.autopilot||'OFF'}  |  Score: ${plan.score}/100`,
    `⏭️ Next: <b>${escapeHtml(plan.actions[0]?.type||'hold')}</b>  —  ${escapeHtml(plan.actions[0]?.reason||'no urgent action')}`
  );
  return lines.filter(l=>l!==null&&l!==undefined).join('\n');
}

function rarityEmojiInline(r) { return RARITY_EMOJI[(r||'').toLowerCase()] || '⚪'; }

const RARITY_EMOJI = { mythic: '🔴', legendary: '🟠', epic: '🟣', rare: '🔵', uncommon: '🟢', common: '⚪' };
function rarityEmoji(r) { return RARITY_EMOJI[(r||'').toLowerCase()] || '⚪'; }

function formatAssets(state, dashboard) {
  const plots = Array.isArray(state.plots) ? state.plots : [];
  const pens  = Array.isArray(state.pens)  ? state.pens  : [];
  const world = state.world || {};
  const scarecrow = state.scarecrow || {};
  const lines = [
    '🌾 <b>Farm Assets</b>',
    `💹 Rate: <b>${formatNumber(dashboard.totalRate)} HC/h</b>  |  ⏳ Pending: <b>${formatNumber(dashboard.pending)} HC</b>`,
    `🌍 World: <b>${world.season||'?'} / ${world.weather||'?'}</b> (×${formatNumber(world.mult)})`,
    scarecrow.active ? `🪃 Scarecrow: active${scarecrow.expiresAt ? ' until ' + new Date(scarecrow.expiresAt).toUTCString().slice(5,22) : ''}` : '',
    '',
    `🌱 <b>Plants (${plots.length}/${state.user?.maxPlots||6} plot)</b>`
  ].filter(l => l !== null);

  if (!plots.length) {
    lines.push('  — (empty)');
  } else {
    for (const p of plots) {
      const em  = rarityEmoji(p.rarity);
      const rar = (p.rarity||'?').charAt(0).toUpperCase() + (p.rarity||'').slice(1);
      const statusFlags = [
        p.dead       ? '💀DEAD'   : '',
        p.hasPest    ? '🐛PEST'   : '',
        p.needsWater ? '💧WATER'  : ''
      ].filter(Boolean).join(' ') || '✅OK';
      const accrued = Number(p.accrued||0);
      const effRate = Number(p.currentRate||p.baseFarmRate||0);
      const now2 = Date.now();
      const bornMs = p.plantedAt ? new Date(p.plantedAt).getTime() : now2;
      const remH = p.lifeHours ? Math.max(0, p.lifeHours - (now2-bornMs)/3600000) : null;
      const lastWaterMs = p.lastWatered ? new Date(p.lastWatered).getTime() : bornMs;
      const waterAgeH = ((now2 - lastWaterMs)/3600000).toFixed(1);
      const remStr = remH !== null ? (remH <= 6 ? `🚨${remH.toFixed(1)}h` : remH <= 24 ? `⚠️${remH.toFixed(1)}h` : `${remH.toFixed(0)}h`) : '?';
      lines.push(
        `${em} #${p.plotIndex} <b>${rar} ${escapeHtml(p.crop||'?')}</b>  ${statusFlags}`,
        `   Rate: ${formatNumber(effRate)} HC/h  |  Accrued: ${formatNumber(accrued)} HC`,
        `   Life: ${remStr} left  |  Last water: ${waterAgeH}h ago  |  Farmed: ${formatNumber(p.totalFarmed)} HC`
      );
    }
  }

  lines.push('', `🐾 <b>Animals (${pens.length}/${state.user?.maxPens||6} pen)</b>`);
  if (!pens.length) {
    lines.push('  — (empty)');
  } else {
    for (const p of pens) {
      const em  = rarityEmoji(p.rarity);
      const rar = (p.rarity||'?').charAt(0).toUpperCase() + (p.rarity||'').slice(1);
      const statusFlags = [
        p.dead      ? '💀DEAD'  : '',
        p.isSick    ? '🤒SICK'  : '',
        p.needsFood ? '🌾FEED'  : ''
      ].filter(Boolean).join(' ') || '✅OK';
      const accrued = Number(p.accrued||0);
      const effRate = Number(p.currentRate||p.baseFarmRate||0);
      const nowP = Date.now();
      const bornMsP = p.bornAt ? new Date(p.bornAt).getTime() : nowP;
      const remHP = p.lifeHours ? Math.max(0, p.lifeHours - (nowP-bornMsP)/3600000) : null;
      const lastFedMs = p.lastFed ? new Date(p.lastFed).getTime() : bornMsP;
      const feedAgeH = ((nowP - lastFedMs)/3600000).toFixed(1);
      const remStrP = remHP !== null ? (remHP <= 6 ? `🚨${remHP.toFixed(1)}h` : remHP <= 24 ? `⚠️${remHP.toFixed(1)}h` : `${remHP.toFixed(0)}h`) : '?';
      lines.push(
        `${em} #${p.penIndex} <b>${rar} ${escapeHtml(p.species||p.name||'animal')}</b>  ${statusFlags}`,
        `   Rate: ${formatNumber(effRate)} HC/h  |  Accrued: ${formatNumber(accrued)} HC`,
        `   Life: ${remStrP} left  |  Last fed: ${feedAgeH}h ago  |  Produced: ${formatNumber(p.totalProduced)} HC`
      );
    }
  }

  return lines.join("\n");
}

function commandGuide() {
  return [
    "<b>Command Guide</b>",
    "",
    "<b>Monitoring</b>",
    "/status - farm summary, balance, inventory, alerts, next plan",
    "/assets - plot/pen detail, rarity, rate, water/feed/pest/sick",
    "/balance - on-chain $HARVEST, game HC, pending income",
    "/economy - income dashboard, world multiplier, tax",
    "/history - deposit/withdraw/purchase/harvest transactions",
    "/notifications - game notifications",
    "",
    "<b>Smart Farming</b>",
    "/plan - simulate recommendations without action",
    "/smart - run a safe autopilot cycle now",
    "/auto_on - enable the in-game auto loop",
    "/auto_off - disable the auto loop",
    "/harvest - manually harvest pending HC",
    "/scarecrow - activate crop protection if you have the item",
    "",
    "<b>Money</b>",
    "/deposit 52 - send 52 $HARVEST to the game pool, becomes HC after tax",
    "/withdraw 10 - withdraw 10 HC to on-chain $HARVEST after tax",
    "/login - refresh JWT via Solana signer",
    "",
    "<b>Other</b>",
    "/shop - live item prices",
    "/health - bot/API/service status"
  ].join("\n");
}

function formatPlan(plan, compact) {
  const lines = [
    compact ? "<b>Smart Plan</b>" : "<b>Smart Profit Plan</b>",
    `Score: ${plan.score}/100`,
    `Next: ${escapeHtml(plan.actions[0]?.type || "hold")}`
  ];

  if (!compact) {
    lines.push("", formatSnapshot(plan.snapshot), "", "<b>Actions</b>");
  }

  for (const action of plan.actions.slice(0, 5)) {
    lines.push(`- ${escapeHtml(action.type)}: ${escapeHtml(action.reason)}${action.manual ? " (manual)" : ""}`);
  }

  return lines.join("\n");
}

function formatSmartResult(result, isAuto) {
  const snap = result.plan.snapshot;
  const lines = [
    `${isAuto ? '🤖' : '🚜'} <b>${isAuto ? 'Auto Smart Cycle' : 'Smart Farming Cycle'}</b>`,
    `📊 Score: ${result.plan.score}/100  |  HC: ${formatNumber(snap.offchainBalance)}  |  Pending: ${formatNumber(result.pending)} HC`,
    `🌍 World: ${snap.season}/${snap.weather} ×${formatNumber(snap.multiplier)}`
  ];

  if (result.executed.length > 0) {
    lines.push('', '✅ <b>Executed</b>');
    for (const item of result.executed) {
      lines.push(`  • <b>${escapeHtml(item.action.type)}</b> — ${escapeHtml(item.action.reason)}`);
    }
  } else {
    lines.push('', '💤 No action needs to be executed right now.');
  }

  if (result.skipped.length > 0) {
    lines.push('', '⏭️ <b>Skipped</b>');
    for (const item of result.skipped.slice(0, 4)) {
      lines.push(`  • ${escapeHtml(item.type)}: ${escapeHtml(item.reason)}`);
    }
  }

  return lines.join('\n');
}

function formatSnapshot(snapshot) {
  return [
    `Wallet: ${shorten(snapshot.wallet)}`,
    `Balance: onchain ${formatNumber(snapshot.onchainBalance)} | offchain ${formatNumber(snapshot.offchainBalance)}`,
    `Harvested: ${formatNumber(snapshot.totalHarvested)}`,
    `World: ${snapshot.season} / ${snapshot.weather} / mult ${formatNumber(snapshot.multiplier)}`,
    `Plots/Pens: ${snapshot.plots}/${snapshot.maxPlots} | ${snapshot.pens}/${snapshot.maxPens}`,
    `Ready: ${snapshot.harvestable} | Alerts: ${snapshot.alerts}`,
    `Autopilot: ${snapshot.autopilot || "-"} | Planned spend: ${formatNumber(snapshot.projectedSpend || 0)} HC`
  ].join("\n");
}

function formatNotifications(data) {
  const notifications = Array.isArray(data.notifications) ? data.notifications.slice(0, 8) : [];
  const lines = [`<b>Notifications</b>`, `Unread: ${data.unread ?? 0}`];
  for (const item of notifications) {
    lines.push(`- ${escapeHtml(item.type || "info")}: ${escapeHtml(item.message || "")}`);
  }
  return lines.join("\n");
}

function formatHarvest(data) {
  return [
    '📦 <b>Harvest Complete</b>',
    `✅ Dipanen: <b>${formatNumber(data.harvested)} HC</b>`,
    `📊 Total harvested ever: ${formatNumber(data.user?.totalHarvested)} HC`,
    `💰 HC balance now: ${formatNumber(data.user?.offchainBalance)} HC`
  ].join('\n');
}

function formatShop(data) {
  const items = Array.isArray(data.items) ? data.items : [];
  const lines = ["<b>Live Shop Prices</b>"];
  for (const item of items) {
    lines.push(`- ${escapeHtml(item.name || item.id)}: ${formatNumber(item.price)} HC`);
  }
  return lines.join("\n");
}

function formatEconomy(dashboard, world) {
  const breakdown = Array.isArray(dashboard.breakdown) ? dashboard.breakdown : [];
  const lines = [
    '💹 <b>Economy Dashboard</b>',
    '',
    `⚡ Rate:  <b>${formatNumber(dashboard.totalRate)} HC/h</b>`,
    `⏳ Pending: <b>${formatNumber(dashboard.pending)} HC</b>`,
    `📊 Proyeksi:`,
    `   Harian   : <b>${formatNumber(dashboard.daily)} HC</b>`,
    `   Mingguan : <b>${formatNumber(dashboard.weekly)} HC</b>`,
    `   Bulanan  : <b>${formatNumber(dashboard.monthly)} HC</b>`,
    '',
    `🌍 World: <b>${world.season} / ${world.weather}</b>  Mult: ×${formatNumber(world.mult)}`,
    `   Season mod: ×${formatNumber(world.seasonMod)}  |  Weather mod: ×${formatNumber(world.weatherMod)}`,
    '',
    `🏷️ Tax: deposit ${formatNumber(economy.taxes.deposit * 100)}%  |  withdraw ${formatNumber(economy.taxes.withdraw * 100)}%`
  ];
  if (breakdown.length) {
    lines.push('', '<b>Asset Breakdown</b>');
    for (const b of breakdown) {
      const em = rarityEmoji ? rarityEmoji(b.rarity) : '';
      lines.push(`  ${em} ${escapeHtml(b.rarity||'')} ${escapeHtml(b.key||'')} — ${formatNumber(b.eff)} HC/h`);
    }
  }
  return lines.join('\n');
}

function formatReferral(data) {
  return [
    "<b>Referral</b>",
    `Earnings: ${formatNumber(data.earnings)}`,
    `Referrals: ${formatNumber(data.referrals)}`,
    `Rewarded: ${formatNumber(data.rewarded)}`
  ].join("\n");
}

function formatJson(title, data) {
  return `<b>${escapeHtml(title)}</b>\n<pre>${escapeHtml(JSON.stringify(data, null, 2))}</pre>`;
}


function formatNumber(value) {
  if (value === null || value === undefined || value === "") return "-";
  const number = Number(value);
  if (!Number.isFinite(number)) return String(value);
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 }).format(number);
}

function shorten(value) {
  if (!value) return "-";
  const text = String(value);
  if (text.length <= 12) return escapeHtml(text);
  return `${escapeHtml(text.slice(0, 6))}...${escapeHtml(text.slice(-4))}`;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
