import { config } from "./config.js";

const SHOP = {
  seed: 50,
  egg: 80,
  water: 2,
  feed: 3,
  scarecrow: 40,
  fertilizer: 12,
  medicine: 10,
  plot: 20,
  pen: 20
};

const RARITY_SCORE = {
  common: 1,
  uncommon: 2,
  rare: 3,
  epic: 4,
  legendary: 5,
  mythic: 6,
  celestial: 7
};

// From frontend RE: Bp = 24 * 3600 * 1000 (water/feed interval = 24h)
// Dead mechanic: dead=true → rate=0 permanently until removed
// needsWater/needsFood → rate STOPS (0), not reduced — must act within 24h
const WATER_INTERVAL_MS = 24 * 3600 * 1000;
const WATER_WARN_MS = 20 * 3600 * 1000;      // warn at 20h (4h before death-of-rate)
const WATER_CRITICAL_MS = 22 * 3600 * 1000;  // critical at 22h — buy+water NOW
const FEED_INTERVAL_MS = 24 * 3600 * 1000;
const FEED_WARN_MS = 20 * 3600 * 1000;
const FEED_CRITICAL_MS = 22 * 3600 * 1000;

// Minimum HC reserve after all spending
const SAFE_RESERVE_HC = config.autoMinHcReserve ?? 2;

/**
 * Analisis water/feed urgency berdasarkan lastWatered/lastFed timestamp.
 * Returns: { level: "ok"|"warn"|"critical"|"overdue", ageMs }
 */
function waterUrgency(plot, now) {
  if (!plot) return { level: "ok", ageMs: 0 };
  if (plot.dead) return { level: "dead", ageMs: 0 };
  if (plot.needsWater) return { level: "overdue", ageMs: WATER_INTERVAL_MS + 1 };
  const ref = plot.lastWatered ?? plot.plantedAt;
  if (!ref) return { level: "ok", ageMs: 0 };
  const ageMs = now - new Date(ref).getTime();
  if (ageMs >= WATER_CRITICAL_MS) return { level: "critical", ageMs };
  if (ageMs >= WATER_WARN_MS) return { level: "warn", ageMs };
  return { level: "ok", ageMs };
}

function feedUrgency(pen, now) {
  if (!pen) return { level: "ok", ageMs: 0 };
  if (pen.dead) return { level: "dead", ageMs: 0 };
  if (pen.needsFood) return { level: "overdue", ageMs: FEED_INTERVAL_MS + 1 };
  const ref = pen.lastFed ?? pen.bornAt;
  if (!ref) return { level: "ok", ageMs: 0 };
  const ageMs = now - new Date(ref).getTime();
  if (ageMs >= FEED_CRITICAL_MS) return { level: "critical", ageMs };
  if (ageMs >= FEED_WARN_MS) return { level: "warn", ageMs };
  return { level: "ok", ageMs };
}

/**
 * Compute remaining life in hours. Returns Infinity if lifeHours is unavailable.
 */
function lifeRemainingHours(asset, now) {
  const lifeHours = Number(asset.lifeHours || 0);
  if (!lifeHours) return Infinity;
  const bornTs = new Date(asset.plantedAt ?? asset.bornAt ?? Date.now()).getTime();
  const elapsedH = (now - bornTs) / 3600000;
  return Math.max(0, lifeHours - elapsedH);
}

export function buildPlan(state, { now = Date.now() } = {}) {
  const user = state.user || {};
  const inventory = state.inventory || {};
  const world = state.world || {};
  const alerts = state.alerts || {};
  const plots = Array.isArray(state.plots) ? state.plots : [];
  const pens = Array.isArray(state.pens) ? state.pens : [];
  const scarecrow = state.scarecrow || {};
  const harvestable = [...plots, ...pens].filter(isHarvestable);
  const totalAccrued = [...plots, ...pens].reduce((sum, a) => sum + Number(a.accrued || 0), 0);
  const harvestThreshold = Math.max(0, Number(config.harvestMinPending || 0));
  const totalAlerts = Number(alerts.total || 0);
  const openPlots = Math.max(0, Number(user.maxPlots || 0) - plots.length);
  const openPens = Math.max(0, Number(user.maxPens || 0) - pens.length);
  const firstOpenPlot = firstOpenIndex(plots, "plotIndex", Number(user.maxPlots || 0));
  const firstOpenPen = firstOpenIndex(pens, "penIndex", Number(user.maxPens || 0));
  const worldMult = Number(world.mult ?? world.globalMultiplier ?? 1);
  let spendableHc = Math.max(0, Number(user.offchainBalance || 0) - SAFE_RESERVE_HC);
  const inGameAuto = config.autoManageInGame;

  const actions = [];
  const add = (action) => actions.push(action);
  const canSpend = (amount) => spendableHc >= amount;
  const reserve = (amount) => { spendableHc -= amount; return true; };

  // ─── DEAD STATUS CHECK ────────────────────────────────────────────────────
  const deadPlots = plots.filter(p => p.dead);
  const deadPens = pens.filter(p => p.dead);
  const deadWarnings = [];
  if (deadPlots.length > 0) deadWarnings.push(`${deadPlots.length} crop DEAD (rate=0, recycle slot)`);
  if (deadPens.length > 0) deadWarnings.push(`${deadPens.length} animal DEAD (rate=0, recycle slot)`);

  // Auto-recycle: remove dead assets so the slot can be replanted next cycle.
  if (config.autoRemoveDead) {
    for (const p of deadPlots) {
      add({ type: "remove_plot", priority: 85, plotIndex: p.plotIndex, reason: `Remove dead ${p.rarity || ""} ${p.crop || "crop"} #${p.plotIndex} (rate 0; recycle slot)` });
    }
    for (const p of deadPens) {
      add({ type: "remove_pen", priority: 84, penIndex: p.penIndex, reason: `Remove dead ${p.rarity || ""} ${p.species || p.animal || "animal"} #${p.penIndex} (rate 0; recycle slot)` });
    }
  }

  // ─── HARVEST (batched: only when pending reaches threshold) ────────────────
  if (harvestable.length > 0 && totalAccrued >= harvestThreshold) {
    add({ type: "harvest", priority: 100, reason: `${totalAccrued.toFixed(4)} HC pending from ${harvestable.length} asset(s) ready to harvest` });
  }

  // ─── WATER: OVERDUE & CRITICAL — handle sebelum buy_water biasa ──────────
  const overdueWaterPlots = plots.filter(p => !p.dead && p.needsWater);
  const criticalWaterPlots = plots.filter(p => {
    if (p.dead || p.needsWater) return false;
    const u = waterUrgency(p, now);
    return u.level === "critical";
  });
  const warnWaterPlots = plots.filter(p => {
    if (p.dead || p.needsWater) return false;
    const u = waterUrgency(p, now);
    return u.level === "warn";
  });

  const needWaterNow = overdueWaterPlots.length + criticalWaterPlots.length;
  if (needWaterNow > 0) {
    if (Number(inventory.water || 0) > 0) {
      add({ type: "water_all", priority: 99, reason: `${needWaterNow} plant(s) need water NOW (rate stopped)` });
    } else if (inGameAuto && canSpend(SHOP.water) && reserve(SHOP.water)) {
      add({ type: "buy_water_then_water", priority: 99, cost: SHOP.water, reason: `${needWaterNow} plant(s) need water NOW; buy Water x5 then water-all` });
    }
  } else if (Number(alerts.water || 0) > 0) {
    if (Number(inventory.water || 0) > 0) {
      add({ type: "water_all", priority: 98, reason: `${alerts.water} plant alert water` });
    } else if (inGameAuto && canSpend(SHOP.water) && reserve(SHOP.water)) {
      add({ type: "buy_water_then_water", priority: 97, cost: SHOP.water, reason: `${alerts.water} plant(s) need water; buy Water x5 then water-all` });
    }
  }

  // ─── FEED: OVERDUE & CRITICAL ─────────────────────────────────────────────
  const overdrueFeedPens = pens.filter(p => !p.dead && p.needsFood);
  const criticalFeedPens = pens.filter(p => {
    if (p.dead || p.needsFood) return false;
    const u = feedUrgency(p, now);
    return u.level === "critical";
  });

  const needFeedNow = overdrueFeedPens.length + criticalFeedPens.length;
  if (needFeedNow > 0) {
    if (Number(inventory.feed || 0) > 0) {
      add({ type: "feed_all", priority: 96, reason: `${needFeedNow} animal(s) need feed NOW (rate stopped)` });
    } else if (inGameAuto && canSpend(SHOP.feed) && reserve(SHOP.feed)) {
      add({ type: "buy_feed_then_feed", priority: 96, cost: SHOP.feed, reason: `${needFeedNow} animal(s) need feed NOW; buy Feed x5 then feed-all` });
    }
  } else if (Number(alerts.hungry || 0) > 0) {
    if (Number(inventory.feed || 0) > 0) {
      add({ type: "feed_all", priority: 95, reason: `${alerts.hungry} animal hungry` });
    } else if (inGameAuto && canSpend(SHOP.feed) && reserve(SHOP.feed)) {
      add({ type: "buy_feed_then_feed", priority: 94, cost: SHOP.feed, reason: `${alerts.hungry} animal(s) hungry; buy Feed x5 then feed-all` });
    }
  }

  // ─── SICK ANIMAL ─────────────────────────────────────────────────────────
  const sickPen = pens.find(p => p.isSick || String(p.status||"").toLowerCase().includes("sick"));
  if (Number(alerts.sick || 0) > 0 && Number(inventory.medicine || 0) > 0) {
    add({ type: "heal_first", priority: 94, penIndex: sickPen?.penIndex ?? 0, reason: `${alerts.sick} animal(s) sick; heal now` });
  } else if (inGameAuto && Number(alerts.sick || 0) > 0 && canSpend(SHOP.medicine) && reserve(SHOP.medicine)) {
    add({ type: "buy_medicine_then_heal", priority: 93, cost: SHOP.medicine, penIndex: sickPen?.penIndex ?? 0, reason: `${alerts.sick} animal(s) sick; buy Medicine then heal` });
  }

  // ─── PEST / SCARECROW ─────────────────────────────────────────────────────
  const valuablePlot = bestPlotForBoost(plots);
  const hasMythicOrLegendary = valuablePlot?.score >= RARITY_SCORE.legendary;
  const shouldProtect = plots.length > 0 && !scarecrow.active && (Number(alerts.pest || 0) > 0 || hasMythicOrLegendary);

  if (config.autoUseScarecrow && shouldProtect && Number(inventory.scarecrow || 0) > 0) {
    add({ type: "scarecrow", priority: 92, reason: Number(alerts.pest || 0) > 0 ? `${alerts.pest} pest; activate scarecrow` : `Protect ${valuablePlot.rarity} crop` });
  } else if (inGameAuto && config.autoBuyProtection && shouldProtect && canSpend(SHOP.scarecrow) && reserve(SHOP.scarecrow)) {
    add({ type: "buy_scarecrow", priority: 91, cost: SHOP.scarecrow, reason: Number(alerts.pest || 0) > 0 ? `Pest active; buy + activate Scarecrow` : `Crop ${valuablePlot?.rarity} worth protecting; buy Scarecrow` });
  }

  // ─── FERTILIZER (only when world mult is good + high rarity) ─────────────
  const fertilizerPlot = bestPlotForFertilizer(plots);
  const canFertilize = config.autoBuyFertilizer
    && fertilizerPlot
    && worldMult >= (config.fertilizerMinWorldMult ?? 1.2)
    && fertilizerPlot.score >= RARITY_SCORE.legendary;
  if (canFertilize && Number(inventory.fertilizer || 0) > 0) {
    add({ type: "fertilize", priority: 88, plotIndex: fertilizerPlot.plotIndex, reason: `${fertilizerPlot.rarity} crop at world x${worldMult}; use fertilizer` });
  } else if (inGameAuto && canFertilize && canSpend(SHOP.fertilizer) && reserve(SHOP.fertilizer)) {
    add({ type: "buy_fertilizer", priority: 87, cost: SHOP.fertilizer, plotIndex: fertilizerPlot.plotIndex, reason: `${fertilizerPlot.rarity} crop at world x${worldMult}; buy fertilizer` });
  }

  // ─── PROACTIVE RESTOCK — before running out ───────────────────────────────
  // Restock water when stock < number of active plants (always keep some)
  const activePlots = plots.filter(p => !p.dead).length;
  const activePens = pens.filter(p => !p.dead).length;
  const needWaterRestock = inGameAuto && activePlots > 0 && Number(inventory.water || 0) < Math.max(2, activePlots) && needWaterNow === 0;
  const needFeedRestock = inGameAuto && activePens > 0 && Number(inventory.feed || 0) < Math.max(2, activePens) && needFeedNow === 0;

  if (needWaterRestock && canSpend(SHOP.water) && reserve(SHOP.water)) {
    add({ type: "buy_water", priority: 72, cost: SHOP.water, reason: `Restock Water x5 (stock ${inventory.water||0}, active plants ${activePlots})` });
  }
  if (needFeedRestock && canSpend(SHOP.feed) && reserve(SHOP.feed)) {
    add({ type: "buy_feed", priority: 71, cost: SHOP.feed, reason: `Restock Feed x5 (stock ${inventory.feed||0}, active animals ${activePens})` });
  }

  // ─── PROACTIVE WARN: plant/animal in warning state but alert not yet triggered ───
  if (warnWaterPlots.length > 0 && !actions.some(a => a.type.includes("water"))) {
    const hoursLeft = warnWaterPlots.map(p => {
      const u = waterUrgency(p, now);
      return ((WATER_INTERVAL_MS - u.ageMs) / 3600000).toFixed(1);
    });
    add({
      type: "warn_water_soon",
      priority: 0,
      dryOnly: true,
      reason: `⚠️ ${warnWaterPlots.length} plant(s) approaching water need (~${Math.min(...hoursLeft.map(Number)).toFixed(1)}h left)`
    });
  }

  // ROI guard: don't spend HC on expansion when the world multiplier is bad
  // (e.g. winter/snow). Planting from already-owned inventory is still allowed.
  const worldOkToExpand = worldMult >= (config.minExpandWorldMult ?? 0.8);

  // ─── EXPAND: seed/crop ────────────────────────────────────────────────────
  if (inGameAuto && config.autoExpandCrops && openPlots > 0 && firstOpenPlot !== null) {
    if (Number(inventory.seed || 0) > 0) {
      add({ type: "plant", priority: 66, plotIndex: firstOpenPlot, reason: `${openPlots} empty plot(s); plant from seed inventory` });
    } else if (worldOkToExpand && canSpend(SHOP.seed) && reserve(SHOP.seed)) {
      add({ type: "buy_seed_plant", priority: 65, cost: SHOP.seed, plotIndex: firstOpenPlot, reason: `${openPlots} empty plot(s); buy Seed Pack then plant #${firstOpenPlot}` });
    } else if (!worldOkToExpand && Number(inventory.seed || 0) === 0 && canSpend(SHOP.seed)) {
      add({ type: "warn_hold_expand", priority: 0, dryOnly: true, reason: `⏸️ Holding off on seed: world mult ×${worldMult} < ${config.minExpandWorldMult ?? 0.8}` });
    }
  }

  // ─── EXPAND: animal ──────────────────────────────────────────────────────
  if (inGameAuto && config.autoExpandAnimals && openPens > 0 && firstOpenPen !== null) {
    if (Number(inventory.egg || 0) > 0) {
      add({ type: "hatch", priority: 61, penIndex: firstOpenPen, reason: `${openPens} empty pen(s); hatch from egg inventory` });
    } else if (worldOkToExpand && canSpend(SHOP.egg) && reserve(SHOP.egg)) {
      add({ type: "buy_egg_hatch", priority: 60, cost: SHOP.egg, penIndex: firstOpenPen, reason: `${openPens} empty pen(s); buy Animal Egg then hatch #${firstOpenPen}` });
    }
  }

  if (actions.filter(a => !a.dryOnly).length === 0) {
    actions.push({ type: "hold", priority: 1, reason: "All good, no action needed" });
  }

  // ─── LIFE EXPIRY WARNINGS ────────────────────────────────────────────────
  const expiryWarnings = [];
  [...plots, ...pens].forEach(asset => {
    if (asset.dead) return;
    const remH = lifeRemainingHours(asset, now);
    const name = asset.crop || asset.animal || "asset";
    const rarity = asset.rarity || "?";
    if (remH <= 6) expiryWarnings.push(`🚨 ${rarity} ${name} dies in ${remH.toFixed(1)}h!`);
    else if (remH <= 24) expiryWarnings.push(`⚠️ ${rarity} ${name} ${remH.toFixed(1)}h left`);
  });

  return {
    score: scorePlan({ harvestable, totalAlerts, openPlots, openPens, world }),
    actions: actions.filter(a => !a.dryOnly).sort((a, b) => b.priority - a.priority),
    warnings: [
      ...deadWarnings,
      ...expiryWarnings,
      ...actions.filter(a => a.dryOnly).map(a => a.reason)
    ],
    snapshot: {
      wallet: user.wallet,
      offchainBalance: user.offchainBalance || 0,
      onchainBalance: user.onchainBalance || 0,
      totalHarvested: user.totalHarvested || 0,
      plots: plots.length,
      maxPlots: user.maxPlots || 0,
      pens: pens.length,
      maxPens: user.maxPens || 0,
      harvestable: harvestable.length,
      alerts: totalAlerts,
      deadAssets: deadPlots.length + deadPens.length,
      overdueWater: overdueWaterPlots.length,
      overdueFeed: overdrueFeedPens.length,
      inventory,
      autopilot: inGameAuto ? "ON" : "OFF",
      projectedSpend: Math.max(0, Number(user.offchainBalance || 0) - SAFE_RESERVE_HC - spendableHc),
      season: world.season || "-",
      weather: world.weather || "-",
      multiplier: world.mult ?? world.globalMultiplier ?? "-"
    }
  };
}

export async function runSmartCycle(client, store, options = {}) {
  const now = Date.now();
  const [state, dashboard] = await Promise.all([
    client.state(),
    client.dashboard().catch(() => null)
  ]);
  const plan = buildPlan(state, { now });

  // Compute pending HC
  const allAssets = [...(state.plots||[]), ...(state.pens||[])];
  const accruedFallback = allAssets.reduce((s, a) => s + Number(a.accrued||0), 0);
  const pending = Number(dashboard?.pending ?? accruedFallback);

  // Inject a harvest action when pending >= threshold but none exists yet
  if (pending >= config.harvestMinPending && !plan.actions.some(a => a.type === "harvest")) {
    plan.actions.unshift({ type: "harvest", priority: 110, reason: `${pending.toFixed(4)} HC pending >= threshold ${config.harvestMinPending}` });
  }

  const executed = [];
  const skipped = [];
  const dryRun = Boolean(options.dryRun);

  for (const action of plan.actions) {
    if (action.type === "hold") { skipped.push(action); continue; }
    if (action.manual) { skipped.push({ ...action, reason: `${action.reason}; needs manual` }); continue; }
    if (!canRunAction(store, action.type, now)) { skipped.push({ ...action, reason: `${action.reason}; cooldown active` }); continue; }
    if (dryRun) { skipped.push({ ...action, reason: `${action.reason}; dry run` }); continue; }

    try {
      if (action.type === "harvest") {
        const result = await client.harvestAll();
        markAction(store, "harvest", now);
        store.incrementCounter("harvests");
        executed.push({ action, result });
      } else if (action.type === "scarecrow" && config.autoUseScarecrow) {
        const result = await client.scarecrow();
        markAction(store, "scarecrow", now);
        store.incrementCounter("scarecrows");
        executed.push({ action, result });
      } else if (action.type === "buy_scarecrow" && config.autoManageInGame && config.autoBuyProtection) {
        const buy = await client.buy("scarecrow", 1);
        await sleep(jitter(800));
        const use = await client.scarecrow();
        markAction(store, "buy_scarecrow", now);
        markAction(store, "scarecrow", now);
        store.incrementCounter("buys");
        store.incrementCounter("scarecrows");
        executed.push({ action, result: { buy, use } });
      } else if (action.type === "buy_plot" && config.autoBuyPlots) {
        const result = await client.buy("plot", 1);
        markAction(store, "buy_plot", now);
        store.incrementCounter("buys");
        executed.push({ action, result });
      } else if (action.type === "water_all") {
        const result = await client.waterAll();
        markAction(store, "water_all", now);
        executed.push({ action, result });
      } else if (action.type === "feed_all") {
        const result = await client.feedAll();
        markAction(store, "feed_all", now);
        executed.push({ action, result });
      } else if (action.type === "heal_first") {
        const result = await client.heal(action.penIndex ?? 0);
        markAction(store, "heal_first", now);
        executed.push({ action, result });
      } else if (action.type === "buy_water" && config.autoManageInGame) {
        const result = await client.buy("water", 1);
        markAction(store, "buy_water", now);
        store.incrementCounter("buys");
        executed.push({ action, result });
      } else if (action.type === "buy_water_then_water" && config.autoManageInGame) {
        const buy = await client.buy("water", 1);
        await sleep(jitter(800));
        const water = await client.waterAll();
        markAction(store, "buy_water", now);
        markAction(store, "water_all", now);
        store.incrementCounter("buys");
        executed.push({ action, result: { buy, water } });
      } else if (action.type === "buy_feed" && config.autoManageInGame) {
        const result = await client.buy("feed", 1);
        markAction(store, "buy_feed", now);
        store.incrementCounter("buys");
        executed.push({ action, result });
      } else if (action.type === "buy_feed_then_feed" && config.autoManageInGame) {
        const buy = await client.buy("feed", 1);
        await sleep(jitter(800));
        const feed = await client.feedAll();
        markAction(store, "buy_feed", now);
        markAction(store, "feed_all", now);
        store.incrementCounter("buys");
        executed.push({ action, result: { buy, feed } });
      } else if (action.type === "buy_medicine" && config.autoManageInGame) {
        const result = await client.buy("medicine", 1);
        markAction(store, "buy_medicine", now);
        store.incrementCounter("buys");
        executed.push({ action, result });
      } else if (action.type === "buy_medicine_then_heal" && config.autoManageInGame) {
        const buy = await client.buy("medicine", 1);
        await sleep(jitter(800));
        const heal = await client.heal(action.penIndex ?? 0);
        markAction(store, "buy_medicine", now);
        markAction(store, "heal_first", now);
        store.incrementCounter("buys");
        executed.push({ action, result: { buy, heal } });
      } else if (action.type === "fertilize") {
        const result = await client.fertilize(action.plotIndex);
        markAction(store, "fertilize", now);
        executed.push({ action, result });
      } else if (action.type === "buy_fertilizer" && config.autoManageInGame && config.autoBuyFertilizer) {
        const buy = await client.buy("fertilizer", 1);
        await sleep(jitter(800));
        const use = await client.fertilize(action.plotIndex);
        markAction(store, "buy_fertilizer", now);
        markAction(store, "fertilize", now);
        store.incrementCounter("buys");
        executed.push({ action, result: { buy, use } });
      } else if (action.type === "plant") {
        const result = await client.plant(action.plotIndex);
        markAction(store, "plant", now);
        executed.push({ action, result });
      } else if (action.type === "buy_seed_plant" && config.autoManageInGame && config.autoExpandCrops) {
        const buy = await client.buy("seed", 1);
        await sleep(jitter(800));
        const plant = await client.plant(action.plotIndex);
        markAction(store, "buy_seed_plant", now);
        markAction(store, "plant", now);
        store.incrementCounter("buys");
        executed.push({ action, result: { buy, plant } });
      } else if (action.type === "hatch") {
        const result = await client.hatch(action.penIndex);
        markAction(store, "hatch", now);
        executed.push({ action, result });
      } else if (action.type === "buy_egg_hatch" && config.autoManageInGame && config.autoExpandAnimals) {
        const buy = await client.buy("egg", 1);
        await sleep(jitter(800));
        const hatch = await client.hatch(action.penIndex);
        markAction(store, "buy_egg_hatch", now);
        markAction(store, "hatch", now);
        store.incrementCounter("buys");
        executed.push({ action, result: { buy, hatch } });
      } else if (action.type === "remove_plot" && config.autoRemoveDead) {
        const result = await client.removePlant(action.plotIndex);
        markAction(store, "remove_plot", now);
        store.incrementCounter("removes");
        executed.push({ action, result });
      } else if (action.type === "remove_pen" && config.autoRemoveDead) {
        const result = await client.removeAnimal(action.penIndex);
        markAction(store, "remove_pen", now);
        store.incrementCounter("removes");
        executed.push({ action, result });
      } else {
        skipped.push({ ...action, reason: `${action.reason}; not executed (config/guard)` });
        continue;
      }
    } catch (err) {
      skipped.push({ ...action, reason: `${action.reason}; ERROR: ${err.message}` });
    }
  }

  store.data.lastSmartRunAt = new Date(now).toISOString();
  store.incrementCounter("smartRuns");
  store.save();

  return { state, plan, executed, skipped, pending };
}

// ─── HELPERS ───────────────────────────────────────────────────────────────

function canRunAction(store, action, now) {
  const last = Number(store.data.lastActionAt?.[action] || 0);
  return now - last >= config.minActionIntervalMs;
}

function markAction(store, action, now) {
  store.data.lastActionAt ||= {};
  store.data.lastActionAt[action] = now;
  store.save();
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Anti-ban: spread fixed delays by ±35% so inter-action timing isn't a constant fingerprint.
function jitter(ms) {
  if (!config.jitterEnabled) return ms;
  const delta = ms * 0.35;
  return Math.round(ms - delta + Math.random() * delta * 2);
}

function scorePlan({ harvestable, totalAlerts, openPlots, openPens, world }) {
  let score = 50;
  score += harvestable.length * 10;
  score -= totalAlerts * 6;
  score -= openPlots > 0 ? 3 : 0;
  score -= openPens > 0 ? 2 : 0;
  const mult = Number(world.mult ?? world.globalMultiplier ?? 1);
  if (Number.isFinite(mult)) score += Math.round((mult - 1) * 10);
  return Math.max(0, Math.min(100, score));
}

function isHarvestable(asset) {
  if (!asset || typeof asset !== "object") return false;
  if (asset.dead) return false;
  if (Number(asset.accrued || 0) > 0) return true;
  const status = String(asset.status || asset.state || "").toLowerCase();
  if (["ready", "mature", "harvestable", "complete", "done"].includes(status)) return true;
  const now = Date.now();
  const readyFields = ["readyAt", "harvestAt", "maturesAt", "endsAt", "completeAt"];
  return readyFields.some(field => {
    if (!asset[field]) return false;
    const time = new Date(asset[field]).getTime();
    return Number.isFinite(time) && time <= now;
  });
}

function firstOpenIndex(items, indexKey, max) {
  if (!Number.isFinite(max) || max <= 0) return null;
  const used = new Set(items.map(item => Number(item[indexKey])).filter(Number.isFinite));
  for (let i = 0; i < max; i++) if (!used.has(i)) return i;
  return null;
}

function bestPlotForBoost(plots) {
  return plots
    .filter(p => !p.dead)
    .map(p => ({ ...p, score: rarityScore(p.rarity), rate: Number(p.currentRate ?? p.baseFarmRate ?? 0) }))
    .sort((a, b) => b.score - a.score || b.rate - a.rate)[0] || null;
}

function bestPlotForFertilizer(plots) {
  return bestPlotForBoost(plots.filter(p => !p.fertilizerUntil));
}

function rarityScore(value) {
  return RARITY_SCORE[String(value || "").toLowerCase()] || 0;
}
