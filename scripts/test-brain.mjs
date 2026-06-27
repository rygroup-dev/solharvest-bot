// Logic verification for farmingBrain against the live API state shape.
// Run: node scripts/test-brain.mjs
import { buildPlan } from "../src/farmingBrain.js";

let pass = 0, fail = 0;
function check(name, cond) {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}`); }
}

const base = () => ({
  user: { wallet: "abc", offchainBalance: 200, maxPlots: 6, maxPens: 6 },
  inventory: { seed: 0, egg: 0, water: 5, feed: 5, scarecrow: 0, fertilizer: 0, medicine: 0 },
  world: { season: "summer", weather: "sunny", mult: 1.2 },
  scarecrow: { active: false, expiresAt: null },
  plots: [], pens: [],
  alerts: { water: 0, pest: 0, sick: 0, hungry: 0, dead: 0, total: 0 }
});

console.log("1. Harvest batching (threshold)");
{
  const s = base();
  s.plots = [{ plotIndex: 0, crop: "tomato", rarity: "Common", accrued: 0.002, currentRate: 1, lastWatered: new Date().toISOString(), plantedAt: new Date().toISOString() }];
  const plan = buildPlan(s);
  check("tiny accrued (0.002 < 1 HC) → NO harvest action", !plan.actions.some(a => a.type === "harvest"));
}
{
  const s = base();
  s.plots = [{ plotIndex: 0, crop: "wheat", rarity: "Mythic", accrued: 3.4, currentRate: 12, lastWatered: new Date().toISOString(), plantedAt: new Date().toISOString() }];
  const plan = buildPlan(s);
  check("accrued 3.4 (>= 1 HC) → harvest action present", plan.actions.some(a => a.type === "harvest"));
}

console.log("2. Dead asset auto-recycle");
{
  const s = base();
  s.plots = [{ plotIndex: 0, crop: "tomato", rarity: "Common", dead: true, accrued: 0 }];
  const plan = buildPlan(s);
  check("dead plot → remove_plot action", plan.actions.some(a => a.type === "remove_plot" && a.plotIndex === 0));
}
{
  const s = base();
  s.pens = [{ penIndex: 1, species: "fox", rarity: "Legendary", dead: true, accrued: 0 }];
  const plan = buildPlan(s);
  check("dead pen → remove_pen action", plan.actions.some(a => a.type === "remove_pen" && a.penIndex === 1));
}

console.log("3. Pest protection (buy scarecrow when affordable)");
{
  const s = base();
  s.user.offchainBalance = 200;
  s.plots = [{ plotIndex: 1, crop: "celery", rarity: "Rare", hasPest: true, status: "pest", accrued: 0, currentRate: 0, lastWatered: new Date().toISOString(), plantedAt: new Date().toISOString() }];
  s.alerts = { ...s.alerts, pest: 1, total: 1 };
  const plan = buildPlan(s);
  check("pest + funds → buy_scarecrow action", plan.actions.some(a => a.type === "buy_scarecrow"));
}
{
  const s = base();
  s.user.offchainBalance = 5; // < 40 scarecrow
  s.plots = [{ plotIndex: 1, crop: "celery", rarity: "Rare", hasPest: true, status: "pest", accrued: 0, currentRate: 0, lastWatered: new Date().toISOString(), plantedAt: new Date().toISOString() }];
  s.alerts = { ...s.alerts, pest: 1, total: 1 };
  const plan = buildPlan(s);
  check("pest + broke → NO scarecrow purchase (cannot overspend)", !plan.actions.some(a => a.type === "buy_scarecrow"));
}

console.log("4. Expansion ROI guard (bad world)");
{
  const s = base();
  s.world = { season: "winter", weather: "snow", mult: 0.6 }; // < 0.8
  const plan = buildPlan(s);
  check("world ×0.6 → NO buy_seed_plant", !plan.actions.some(a => a.type === "buy_seed_plant"));
}
{
  const s = base();
  s.world = { season: "summer", weather: "rain", mult: 1.38 };
  const plan = buildPlan(s);
  check("world ×1.38 + open plots → buy_seed_plant present", plan.actions.some(a => a.type === "buy_seed_plant"));
}

console.log("5. No overspend invariant");
{
  const s = base();
  s.user.offchainBalance = 50; // only one 50 HC seed affordable after reserve? 50-2=48 spendable
  const plan = buildPlan(s);
  const spend = plan.snapshot.projectedSpend;
  check("projected spend never exceeds spendable balance", spend <= 50);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
